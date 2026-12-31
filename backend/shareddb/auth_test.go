package shareddb

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestGenerateAndHashAPIToken(t *testing.T) {
	raw1, prefix1, hash1, err := GenerateAPIToken()
	if err != nil {
		t.Fatalf("GenerateAPIToken failed: %v", err)
	}
	raw2, _, hash2, err := GenerateAPIToken()
	if err != nil {
		t.Fatalf("second GenerateAPIToken failed: %v", err)
	}

	if !strings.HasPrefix(raw1, MCPTokenPrefix) {
		t.Fatalf("expected raw token to start with %s, got %s", MCPTokenPrefix, raw1)
	}
	if len(raw1) != len(MCPTokenPrefix)+64 {
		t.Fatalf("expected raw token length %d, got %d", len(MCPTokenPrefix)+64, len(raw1))
	}
	if !strings.HasPrefix(prefix1, MCPTokenPrefix) || !strings.HasSuffix(prefix1, "...") {
		t.Fatalf("unexpected prefix format: %s", prefix1)
	}
	if len(hash1) != 64 {
		t.Fatalf("expected SHA-256 hex digest length 64, got %d", len(hash1))
	}
	if hash1 != HashAPIToken(raw1) {
		t.Fatalf("HashAPIToken mismatch for generated token")
	}
	if raw1 == raw2 || hash1 == hash2 {
		t.Fatalf("expected cryptographically distinct tokens")
	}
}

func TestNormalizeAndHasScope(t *testing.T) {
	cases := []struct {
		in   string
		want string
		ok   bool
	}{
		{"read", "read", true},
		{" READ ", "read", true},
		{"read,write", "read,write", true},
		{"write, read", "read,write", true},
		{"write", "read,write", true},
		{"admin", "", false},
		{"", "", false},
	}

	for _, tc := range cases {
		got, ok := NormalizeScopes(tc.in)
		if got != tc.want || ok != tc.ok {
			t.Errorf("NormalizeScopes(%q) = (%q, %v), want (%q, %v)", tc.in, got, ok, tc.want, tc.ok)
		}
	}

	if !HasScope("read", "read") {
		t.Error("expected read to include read")
	}
	if HasScope("read", "write") {
		t.Error("expected read NOT to include write")
	}
	if !HasScope("read,write", "read") || !HasScope("read,write", "write") {
		t.Error("expected read,write to include both read and write")
	}
	if !HasScope("write", "read") {
		t.Error("expected write to imply read")
	}
}

func TestStripClientIdentityHeaders(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api?route=habits&userId=999&UserID=123&period=2026-12", nil)
	req.Header.Set("X-User-Id", "999")
	req.Header.Set("X-Auth-Source", "supabase-jwt")
	req.Header.Set("X-MCP-Scopes", "read,write")
	req.Header.Set("X-MCP-Token-Id", "42")

	StripClientIdentityHeaders(req)

	for _, h := range []string{"X-User-Id", "X-Auth-Source", "X-MCP-Scopes", "X-MCP-Token-Id"} {
		if got := req.Header.Get(h); got != "" {
			t.Errorf("expected header %s to be stripped, got %q", h, got)
		}
	}
	if req.URL.Query().Get("userId") != "" || req.URL.Query().Get("UserID") != "" {
		t.Errorf("expected userId query params to be stripped, got %q", req.URL.RawQuery)
	}
	if req.URL.Query().Get("period") != "2026-12" {
		t.Errorf("expected non-identity query param to remain, got %q", req.URL.RawQuery)
	}
}

func TestAuthenticateBearerRequestRejectsMissingOrBadToken(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/api?route=habits", nil)
	_, status, msg := AuthenticateBearerRequest(nil, req, "habits")
	if status != http.StatusUnauthorized || msg == "" {
		t.Fatalf("expected 401 for missing auth header, got %d (%s)", status, msg)
	}

	req2 := httptest.NewRequest(http.MethodGet, "/api?route=habits", nil)
	req2.Header.Set("Authorization", "Bearer trv_live_short")
	_, status, msg = AuthenticateBearerRequest(nil, req2, "habits")
	if status != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 when DB is nil, got %d (%s)", status, msg)
	}
}

func TestShouldAuditMCPRouteAndPruneCadence(t *testing.T) {
	if ShouldAuditMCPRoute("") {
		t.Error("expected empty route NOT to be audited")
	}
	if ShouldAuditMCPRoute("mcp-whoami") {
		t.Error("expected mcp-whoami NOT to be audited")
	}
	if !ShouldAuditMCPRoute("planner-tasks") || !ShouldAuditMCPRoute("habits") {
		t.Error("expected module routes to be audited")
	}

	if shouldPruneAuditLogID(0) || shouldPruneAuditLogID(1) || shouldPruneAuditLogID(49) {
		t.Error("expected non-interval audit log IDs not to trigger prune")
	}
	if !shouldPruneAuditLogID(50) || !shouldPruneAuditLogID(100) {
		t.Error("expected interval audit log IDs (multiples of 50) to trigger prune")
	}
}
