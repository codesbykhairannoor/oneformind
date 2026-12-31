package shareddb

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

const (
	// MCPTokenPrefix identifies Tranvas Personal Access Tokens for MCP / AI agents.
	MCPTokenPrefix = "trv_live_"

	AuthSourceSupabase = "supabase-jwt"
	AuthSourceMCPToken = "mcp-token"

	mcpAuditMaxRowsPerUser = 500
	mcpAuditRetentionDays  = 30
	mcpAuditPruneInterval  = 50
)

type verifiedUser struct {
	Email     string
	Name      string
	ExpiresAt time.Time
}

type cachedMCPToken struct {
	Identity  AuthIdentity
	TokenHash string
	ExpiresAt time.Time
	CacheExp  time.Time
}

// AuthIdentity describes the authenticated caller resolved by Bearer auth.
type AuthIdentity struct {
	UserID  int    `json:"userId"`
	Email   string `json:"email"`
	Name    string `json:"name"`
	Source  string `json:"authSource"`
	Scopes  string `json:"scopes"`
	TokenID int    `json:"tokenId,omitempty"`
}

var (
	tokenVerifyCache sync.Map // sha256(jwt) -> verifiedUser
	mcpTokenCache    sync.Map // sha256(pat) -> cachedMCPToken
	userIDCache      sync.Map // lower(email) -> int
	ensureTablesMu   sync.Mutex
	ensureTablesDone bool
	authHTTPClient   = &http.Client{Timeout: 6 * time.Second}
)

// HashAPIToken returns the lowercase SHA-256 hex digest of a raw token.
func HashAPIToken(raw string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(raw)))
	return hex.EncodeToString(sum[:])
}

// GenerateAPIToken creates a cryptographically random Tranvas MCP token.
// Only the SHA-256 hash and safe display prefix should be persisted in Postgres.
func GenerateAPIToken() (raw string, prefix string, hash string, err error) {
	buf := make([]byte, 32)
	if _, err = rand.Read(buf); err != nil {
		return "", "", "", fmt.Errorf("failed to generate random token: %w", err)
	}
	raw = MCPTokenPrefix + hex.EncodeToString(buf)
	prefix = raw[:len(MCPTokenPrefix)+8] + "..."
	hash = HashAPIToken(raw)
	return raw, prefix, hash, nil
}

// NormalizeScopes restricts scopes to explicit, supported permission levels.
func NormalizeScopes(raw string) (string, bool) {
	s := strings.ToLower(strings.TrimSpace(raw))
	s = strings.ReplaceAll(s, " ", "")
	switch s {
	case "read":
		return "read", true
	case "read,write", "write,read", "write":
		return "read,write", true
	default:
		return "", false
	}
}

// HasScope checks whether a comma-separated scopes string includes required.
func HasScope(scopes, required string) bool {
	req := strings.ToLower(strings.TrimSpace(required))
	if req == "" {
		return true
	}
	for _, part := range strings.Split(scopes, ",") {
		p := strings.ToLower(strings.TrimSpace(part))
		if p == req {
			return true
		}
		if req == "read" && p == "write" {
			return true
		}
	}
	return false
}

// EnsureMCPTables idempotently creates user_api_tokens and mcp_audit_logs if missing.
func EnsureMCPTables(db *sql.DB) error {
	if db == nil {
		return fmt.Errorf("database connection not available")
	}
	ensureTablesMu.Lock()
	defer ensureTablesMu.Unlock()
	if ensureTablesDone {
		return nil
	}
	stmts := []string{
		`CREATE TABLE IF NOT EXISTS public.user_api_tokens (
			id SERIAL PRIMARY KEY,
			user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
			name VARCHAR(100) NOT NULL,
			token_prefix VARCHAR(24) NOT NULL,
			token_hash CHAR(64) NOT NULL UNIQUE,
			scopes VARCHAR(64) NOT NULL DEFAULT 'read',
			last_used_at TIMESTAMPTZ,
			expires_at TIMESTAMPTZ,
			revoked_at TIMESTAMPTZ,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
			CONSTRAINT chk_user_api_tokens_scopes CHECK (scopes IN ('read', 'read,write', 'write'))
		)`,
		`CREATE TABLE IF NOT EXISTS public.mcp_audit_logs (
			id SERIAL PRIMARY KEY,
			user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
			token_id INTEGER REFERENCES public.user_api_tokens(id) ON DELETE SET NULL,
			method VARCHAR(16) NOT NULL,
			route VARCHAR(64) NOT NULL,
			action VARCHAR(128),
			status_code INTEGER,
			created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		)`,
		`CREATE INDEX IF NOT EXISTS idx_user_api_tokens_user_id ON public.user_api_tokens(user_id)`,
		`CREATE INDEX IF NOT EXISTS idx_user_api_tokens_token_hash ON public.user_api_tokens(token_hash)`,
		`CREATE INDEX IF NOT EXISTS idx_mcp_audit_logs_user_created ON public.mcp_audit_logs(user_id, created_at DESC)`,
	}
	for _, stmt := range stmts {
		if _, err := db.Exec(stmt); err != nil {
			return err
		}
	}
	ensureTablesDone = true
	return nil
}

// InvalidateMCPTokenCache removes cached entries for a revoked token ID.
func InvalidateMCPTokenCache(tokenID int) {
	mcpTokenCache.Range(func(key, value interface{}) bool {
		if entry, ok := value.(cachedMCPToken); ok && entry.Identity.TokenID == tokenID {
			mcpTokenCache.Delete(key)
		}
		return true
	})
}

// VerifyAPIToken validates a Tranvas MCP Personal Access Token against Postgres.
func VerifyAPIToken(db *sql.DB, rawToken string) (*AuthIdentity, error) {
	rawToken = strings.TrimSpace(rawToken)
	if !strings.HasPrefix(rawToken, MCPTokenPrefix) || len(rawToken) < len(MCPTokenPrefix)+32 {
		return nil, fmt.Errorf("invalid API token format")
	}

	tokenHash := HashAPIToken(rawToken)
	now := time.Now()

	if cached, ok := mcpTokenCache.Load(tokenHash); ok {
		entry := cached.(cachedMCPToken)
		if now.Before(entry.CacheExp) && (entry.ExpiresAt.IsZero() || now.Before(entry.ExpiresAt)) {
			if subtle.ConstantTimeCompare([]byte(entry.TokenHash), []byte(tokenHash)) == 1 {
				idCopy := entry.Identity
				go touchTokenLastUsed(db, idCopy.TokenID)
				return &idCopy, nil
			}
		}
		mcpTokenCache.Delete(tokenHash)
	}

	if err := EnsureMCPTables(db); err != nil {
		return nil, fmt.Errorf("token store unavailable: %w", err)
	}

	var (
		tokenID    int
		userID     int
		storedHash string
		scopes     string
		expiresAt  sql.NullTime
		revokedAt  sql.NullTime
		email      sql.NullString
		name       sql.NullString
	)

	err := db.QueryRow(`
		SELECT t.id, t.user_id, t.token_hash, t.scopes, t.expires_at, t.revoked_at, u.email, u.name
		FROM public.user_api_tokens t
		JOIN public.users u ON u.id = t.user_id
		WHERE t.token_hash = $1
		LIMIT 1
	`, tokenHash).Scan(&tokenID, &userID, &storedHash, &scopes, &expiresAt, &revokedAt, &email, &name)
	if err != nil {
		return nil, fmt.Errorf("invalid or unknown API token")
	}

	storedHash = strings.TrimSpace(storedHash)
	if subtle.ConstantTimeCompare([]byte(storedHash), []byte(tokenHash)) != 1 {
		return nil, fmt.Errorf("invalid API token")
	}
	if revokedAt.Valid {
		return nil, fmt.Errorf("API token has been revoked")
	}
	if expiresAt.Valid && now.After(expiresAt.Time) {
		return nil, fmt.Errorf("API token has expired")
	}

	identity := AuthIdentity{
		UserID:  userID,
		Email:   email.String,
		Name:    name.String,
		Source:  AuthSourceMCPToken,
		Scopes:  scopes,
		TokenID: tokenID,
	}

	var exp time.Time
	if expiresAt.Valid {
		exp = expiresAt.Time
	}
	mcpTokenCache.Store(tokenHash, cachedMCPToken{
		Identity:  identity,
		TokenHash: storedHash,
		ExpiresAt: exp,
		CacheExp:  now.Add(15 * time.Second),
	})

	go touchTokenLastUsed(db, tokenID)
	return &identity, nil
}

func touchTokenLastUsed(db *sql.DB, tokenID int) {
	if db == nil || tokenID <= 0 {
		return
	}
	_, _ = db.Exec(`UPDATE public.user_api_tokens SET last_used_at = NOW(), updated_at = NOW() WHERE id = $1`, tokenID)
}

// ShouldAuditMCPRoute skips noisy internal token handshake checks so audit logs
// stay focused on actual module operations and keep Supabase storage lean.
func ShouldAuditMCPRoute(route string) bool {
	trimmed := strings.TrimSpace(route)
	return trimmed != "" && trimmed != "mcp-whoami"
}

func shouldPruneAuditLogID(insertedID int64) bool {
	return insertedID > 0 && insertedID%mcpAuditPruneInterval == 0
}

// LogMCPAudit persists a lightweight audit trail record asynchronously and
// periodically prunes old rows to cap Supabase table growth per user.
func LogMCPAudit(db *sql.DB, userID int, tokenID int, method string, route string, action string, statusCode int) {
	if db == nil || userID <= 0 || !ShouldAuditMCPRoute(route) {
		return
	}
	go func() {
		var tok interface{} = nil
		if tokenID > 0 {
			tok = tokenID
		}
		var act interface{} = nil
		if action != "" {
			if len(action) > 120 {
				action = action[:120]
			}
			act = action
		}
		var insertedID int64
		err := db.QueryRow(
			`INSERT INTO public.mcp_audit_logs (user_id, token_id, method, route, action, status_code, created_at) VALUES ($1, $2, $3, $4, $5, $6, NOW()) RETURNING id`,
			userID, tok, method, route, act, statusCode,
		).Scan(&insertedID)
		if err == nil && shouldPruneAuditLogID(insertedID) {
			_, _ = db.Exec(
				`DELETE FROM public.mcp_audit_logs
				WHERE user_id = $1
				  AND (
					created_at < NOW() - make_interval(days => $2)
					OR id NOT IN (
						SELECT id FROM public.mcp_audit_logs
						WHERE user_id = $1
						ORDER BY created_at DESC, id DESC
						LIMIT $3
					)
				  )`,
				userID, mcpAuditRetentionDays, mcpAuditMaxRowsPerUser,
			)
		}
	}()
}

// StripClientIdentityHeaders removes client-supplied identity headers and query params
// before authentication runs, preventing horizontal privilege escalation / IDOR.
func StripClientIdentityHeaders(r *http.Request) {
	r.Header.Del("X-User-Id")
	r.Header.Del("X-Auth-Source")
	r.Header.Del("X-MCP-Scopes")
	r.Header.Del("X-MCP-Token-Id")

	q := r.URL.Query()
	for k := range q {
		if strings.EqualFold(k, "userId") {
			q.Del(k)
		}
	}
	r.URL.RawQuery = q.Encode()
}

// AuthenticateBearerRequest validates either a Supabase JWT or a Tranvas MCP API token,
// enforces route/method scopes, and injects verified identity headers onto r.
func AuthenticateBearerRequest(db *sql.DB, r *http.Request, route string) (*AuthIdentity, int, string) {
	StripClientIdentityHeaders(r)

	authHeader := r.Header.Get("Authorization")
	parts := strings.SplitN(authHeader, " ", 2)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") || strings.TrimSpace(parts[1]) == "" {
		return nil, http.StatusUnauthorized, "Unauthorized"
	}
	rawToken := strings.TrimSpace(parts[1])

	if db == nil {
		return nil, http.StatusServiceUnavailable, "Database connection not available"
	}

	var identity *AuthIdentity

	if strings.HasPrefix(rawToken, MCPTokenPrefix) {
		id, err := VerifyAPIToken(db, rawToken)
		if err != nil {
			return nil, http.StatusUnauthorized, "Unauthorized: " + err.Error()
		}

		// Security guardrail: API tokens can NEVER manage API tokens or trigger payments.
		if route == "mcp-tokens" || strings.HasPrefix(route, "payment-") {
			return nil, http.StatusForbidden, "Forbidden: API tokens cannot access this endpoint"
		}

		// Enforce read vs write scope based on HTTP method.
		if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions {
			if !HasScope(id.Scopes, "write") {
				return nil, http.StatusForbidden, "Forbidden: API token is read-only. Create a read,write token in Settings -> AI Agent / MCP."
			}
		} else if !HasScope(id.Scopes, "read") {
			return nil, http.StatusForbidden, "Forbidden: API token lacks read scope"
		}

		identity = id
		LogMCPAudit(db, id.UserID, id.TokenID, r.Method, route, r.URL.Query().Get("action"), http.StatusOK)
	} else {
		email, displayName, err := VerifySupabaseToken(rawToken)
		if err != nil || email == "" {
			return nil, http.StatusUnauthorized, "Unauthorized: Invalid or expired token"
		}

		emailKey := strings.ToLower(email)
		var internalID int
		if cached, ok := userIDCache.Load(emailKey); ok {
			internalID = cached.(int)
		} else {
			errDB := db.QueryRow(`SELECT id FROM "users" WHERE LOWER(email) = LOWER($1)`, email).Scan(&internalID)
			if errDB == sql.ErrNoRows {
				_ = db.QueryRow(`INSERT INTO "users" (name, email, created_at, updated_at) VALUES ($1, $2, NOW(), NOW()) RETURNING id`, displayName, email).Scan(&internalID)
			}
			if internalID > 0 {
				userIDCache.Store(emailKey, internalID)
			}
		}

		if internalID <= 0 {
			return nil, http.StatusUnauthorized, "Unauthorized: Could not resolve user"
		}

		identity = &AuthIdentity{
			UserID: internalID,
			Email:  email,
			Name:   displayName,
			Source: AuthSourceSupabase,
			Scopes: "read,write",
		}
	}

	idStr := fmt.Sprintf("%d", identity.UserID)
	r.Header.Set("X-User-Id", idStr)
	r.Header.Set("X-Auth-Source", identity.Source)
	r.Header.Set("X-MCP-Scopes", identity.Scopes)
	if identity.TokenID > 0 {
		r.Header.Set("X-MCP-Token-Id", fmt.Sprintf("%d", identity.TokenID))
	}

	q := r.URL.Query()
	q.Set("userId", idStr)
	r.URL.RawQuery = q.Encode()

	return identity, http.StatusOK, ""
}

// VerifySupabaseToken cryptographically validates a Supabase JWT (HS256 or ES256)
// by calling Supabase Auth's authoritative /auth/v1/user endpoint, with a 60s in-memory cache.
// Forged, unsigned, expired, or revoked tokens are strictly rejected.
func VerifySupabaseToken(tokenString string) (email string, name string, err error) {
	tokenString = strings.TrimSpace(tokenString)
	if tokenString == "" || strings.Count(tokenString, ".") != 2 {
		return "", "", fmt.Errorf("invalid bearer token format")
	}

	sum := sha256.Sum256([]byte(tokenString))
	cacheKey := hex.EncodeToString(sum[:])

	if cached, ok := tokenVerifyCache.Load(cacheKey); ok {
		vu := cached.(verifiedUser)
		if time.Now().Before(vu.ExpiresAt) {
			return vu.Email, vu.Name, nil
		}
		tokenVerifyCache.Delete(cacheKey)
	}

	supabaseURL := strings.TrimRight(os.Getenv("NEXT_PUBLIC_SUPABASE_URL"), "/")
	if supabaseURL == "" {
		supabaseURL = strings.TrimRight(os.Getenv("SUPABASE_URL"), "/")
	}
	if supabaseURL == "" {
		supabaseURL = "https://esahuobozjxkyjvpxslu.supabase.co"
	}

	supabaseAnonKey := os.Getenv("NEXT_PUBLIC_SUPABASE_ANON_KEY")
	if supabaseAnonKey == "" {
		supabaseAnonKey = os.Getenv("SUPABASE_ANON_KEY")
	}
	if supabaseAnonKey == "" {
		supabaseAnonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVzYWh1b2Jvemp4a3lqdnB4c2x1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njg5MDk3NzMsImV4cCI6MjA4NDQ4NTc3M30.V6ZBvGe00D7HsduaxstN8bquN8-Snnl61LbwPVSi3ks"
	}

	req, err := http.NewRequest(http.MethodGet, supabaseURL+"/auth/v1/user", nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Authorization", "Bearer "+tokenString)
	req.Header.Set("apikey", supabaseAnonKey)

	resp, err := authHTTPClient.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("auth verification request failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", "", fmt.Errorf("token rejected by identity provider (status %d)", resp.StatusCode)
	}

	var payload struct {
		ID           string                 `json:"id"`
		Email        string                 `json:"email"`
		UserMetadata map[string]interface{} `json:"user_metadata"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return "", "", fmt.Errorf("invalid identity provider response")
	}
	if payload.ID == "" || payload.Email == "" {
		return "", "", fmt.Errorf("verified token missing user identity")
	}

	resolvedName := payload.Email
	if payload.UserMetadata != nil {
		if fn, ok := payload.UserMetadata["full_name"].(string); ok && fn != "" {
			resolvedName = fn
		} else if n, ok := payload.UserMetadata["name"].(string); ok && n != "" {
			resolvedName = n
		}
	}

	tokenVerifyCache.Store(cacheKey, verifiedUser{
		Email:     payload.Email,
		Name:      resolvedName,
		ExpiresAt: time.Now().Add(60 * time.Second),
	})

	return payload.Email, resolvedName, nil
}
