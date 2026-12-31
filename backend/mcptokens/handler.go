package mcptokens

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"tranvas-api/backend/shareddb"
)

type APITokenView struct {
	ID          int        `json:"id"`
	Name        string     `json:"name"`
	TokenPrefix string     `json:"tokenPrefix"`
	Scopes      string     `json:"scopes"`
	LastUsedAt  *time.Time `json:"lastUsedAt"`
	ExpiresAt   *time.Time `json:"expiresAt"`
	RevokedAt   *time.Time `json:"revokedAt"`
	CreatedAt   time.Time  `json:"createdAt"`
}

type AuditLogView struct {
	ID         int       `json:"id"`
	TokenID    *int      `json:"tokenId"`
	Method     string    `json:"method"`
	Route      string    `json:"route"`
	Action     *string   `json:"action"`
	StatusCode *int      `json:"statusCode"`
	CreatedAt  time.Time `json:"createdAt"`
}

func sendJSON(w http.ResponseWriter, status int, data interface{}) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "private, no-store, no-cache")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

// McpWhoamiHandler returns the verified caller identity and scopes.
// Used by /api/mcp to validate tokens and enforce read/write tool visibility.
func McpWhoamiHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		sendJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method not allowed"})
		return
	}
	userIDStr := r.Header.Get("X-User-Id")
	userID, err := strconv.Atoi(userIDStr)
	if err != nil || userID <= 0 {
		sendJSON(w, http.StatusUnauthorized, map[string]string{"error": "Unauthorized"})
		return
	}

	tokenID, _ := strconv.Atoi(r.Header.Get("X-MCP-Token-Id"))
	scopes := r.Header.Get("X-MCP-Scopes")
	if scopes == "" {
		scopes = "read"
	}
	source := r.Header.Get("X-Auth-Source")
	if source == "" {
		source = shareddb.AuthSourceSupabase
	}

	var email, name sql.NullString
	if db := shareddb.Get(); db != nil {
		_ = db.QueryRow(`SELECT email, name FROM public.users WHERE id = $1`, userID).Scan(&email, &name)
	}

	sendJSON(w, http.StatusOK, map[string]interface{}{
		"authenticated": true,
		"userId":        userID,
		"email":         email.String,
		"name":          name.String,
		"authSource":    source,
		"scopes":        scopes,
		"tokenId":       tokenID,
	})
}

// McpTokensHandler manages personal MCP API tokens for the authenticated Supabase user.
func McpTokensHandler(w http.ResponseWriter, r *http.Request) {
	// Strictly prevent API tokens from listing, creating, or revoking tokens.
	if r.Header.Get("X-Auth-Source") != shareddb.AuthSourceSupabase {
		sendJSON(w, http.StatusForbidden, map[string]string{
			"error": "Forbidden: Managing MCP tokens requires a logged-in web session",
		})
		return
	}

	userID, err := strconv.Atoi(r.Header.Get("X-User-Id"))
	if err != nil || userID <= 0 {
		sendJSON(w, http.StatusUnauthorized, map[string]string{"error": "Unauthorized"})
		return
	}

	db := shareddb.Get()
	if db == nil {
		sendJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "Database connection not available"})
		return
	}

	if err := shareddb.EnsureMCPTables(db); err != nil {
		sendJSON(w, http.StatusInternalServerError, map[string]string{"error": "Failed to initialize MCP token store"})
		return
	}

	switch r.Method {
	case http.MethodGet:
		handleListTokens(w, r, db, userID)
	case http.MethodPost:
		handleCreateToken(w, r, db, userID)
	case http.MethodDelete:
		handleRevokeToken(w, r, db, userID)
	default:
		w.Header().Set("Allow", "GET, POST, DELETE")
		sendJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method not allowed"})
	}
}

func handleListTokens(w http.ResponseWriter, r *http.Request, db *sql.DB, userID int) {
	rows, err := db.Query(`
		SELECT id, name, token_prefix, scopes, last_used_at, expires_at, revoked_at, created_at
		FROM public.user_api_tokens
		WHERE user_id = $1
		ORDER BY created_at DESC
	`, userID)
	if err != nil {
		sendJSON(w, http.StatusInternalServerError, map[string]string{"error": "Failed to query tokens"})
		return
	}
	defer rows.Close()

	tokens := []APITokenView{}
	for rows.Next() {
		var t APITokenView
		var lastUsed, expiresAt, revokedAt sql.NullTime
		if err := rows.Scan(&t.ID, &t.Name, &t.TokenPrefix, &t.Scopes, &lastUsed, &expiresAt, &revokedAt, &t.CreatedAt); err != nil {
			continue
		}
		if lastUsed.Valid {
			v := lastUsed.Time
			t.LastUsedAt = &v
		}
		if expiresAt.Valid {
			v := expiresAt.Time
			t.ExpiresAt = &v
		}
		if revokedAt.Valid {
			v := revokedAt.Time
			t.RevokedAt = &v
		}
		tokens = append(tokens, t)
	}

	resp := map[string]interface{}{
		"tokens": tokens,
	}

	if r.URL.Query().Get("include") == "logs" {
		logs := []AuditLogView{}
		logRows, err := db.Query(`
			SELECT id, token_id, method, route, action, status_code, created_at
			FROM public.mcp_audit_logs
			WHERE user_id = $1
			ORDER BY created_at DESC
			LIMIT 30
		`, userID)
		if err == nil {
			defer logRows.Close()
			for logRows.Next() {
				var l AuditLogView
				var tokenID, statusCode sql.NullInt64
				var action sql.NullString
				if err := logRows.Scan(&l.ID, &tokenID, &l.Method, &l.Route, &action, &statusCode, &l.CreatedAt); err != nil {
					continue
				}
				if tokenID.Valid {
					v := int(tokenID.Int64)
					l.TokenID = &v
				}
				if action.Valid {
					v := action.String
					l.Action = &v
				}
				if statusCode.Valid {
					v := int(statusCode.Int64)
					l.StatusCode = &v
				}
				logs = append(logs, l)
			}
		}
		resp["logs"] = logs
	}

	sendJSON(w, http.StatusOK, resp)
}

func handleCreateToken(w http.ResponseWriter, r *http.Request, db *sql.DB, userID int) {
	var body struct {
		Name          string `json:"name"`
		Scopes        string `json:"scopes"`
		ExpiresInDays *int   `json:"expiresInDays"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid JSON body"})
		return
	}

	name := strings.TrimSpace(body.Name)
	if name == "" {
		sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Token name is required"})
		return
	}
	if len(name) > 80 {
		name = name[:80]
	}

	scopesRaw := body.Scopes
	if scopesRaw == "" {
		scopesRaw = "read"
	}
	scopes, ok := shareddb.NormalizeScopes(scopesRaw)
	if !ok {
		sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Scopes must be 'read' or 'read,write'"})
		return
	}

	var activeCount int
	if err := db.QueryRow(`SELECT COUNT(*) FROM public.user_api_tokens WHERE user_id = $1 AND revoked_at IS NULL`, userID).Scan(&activeCount); err == nil && activeCount >= 20 {
		sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Maximum of 20 active MCP tokens reached. Revoke an unused token first."})
		return
	}

	var expiresAt interface{} = nil
	var expiresAtPtr *time.Time
	if body.ExpiresInDays != nil && *body.ExpiresInDays > 0 {
		days := *body.ExpiresInDays
		if days > 3650 {
			days = 3650
		}
		exp := time.Now().Add(time.Duration(days) * 24 * time.Hour)
		expiresAt = exp
		expiresAtPtr = &exp
	}

	rawToken, prefix, hash, err := shareddb.GenerateAPIToken()
	if err != nil {
		sendJSON(w, http.StatusInternalServerError, map[string]string{"error": "Failed to generate token"})
		return
	}

	var t APITokenView
	err = db.QueryRow(`
		INSERT INTO public.user_api_tokens (user_id, name, token_prefix, token_hash, scopes, expires_at, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
		RETURNING id, name, token_prefix, scopes, created_at
	`, userID, name, prefix, hash, scopes, expiresAt).Scan(&t.ID, &t.Name, &t.TokenPrefix, &t.Scopes, &t.CreatedAt)
	if err != nil {
		sendJSON(w, http.StatusInternalServerError, map[string]string{"error": "Failed to store token"})
		return
	}
	t.ExpiresAt = expiresAtPtr

	sendJSON(w, http.StatusCreated, map[string]interface{}{
		"token":    t,
		"rawToken": rawToken,
	})
}

func handleRevokeToken(w http.ResponseWriter, r *http.Request, db *sql.DB, userID int) {
	idStr := r.URL.Query().Get("id")
	tokenID, err := strconv.Atoi(idStr)
	if err != nil || tokenID <= 0 {
		sendJSON(w, http.StatusBadRequest, map[string]string{"error": "Invalid token ID"})
		return
	}

	res, err := db.Exec(`
		UPDATE public.user_api_tokens
		SET revoked_at = NOW(), updated_at = NOW()
		WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
	`, tokenID, userID)
	if err != nil {
		sendJSON(w, http.StatusInternalServerError, map[string]string{"error": "Failed to revoke token"})
		return
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		sendJSON(w, http.StatusNotFound, map[string]string{"error": "Token not found or already revoked"})
		return
	}

	shareddb.InvalidateMCPTokenCache(tokenID)
	sendJSON(w, http.StatusOK, map[string]interface{}{
		"success": true,
		"id":      tokenID,
	})
}
