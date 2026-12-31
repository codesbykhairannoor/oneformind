-- ==============================================================================
-- TRANVAS LIFE OS: MCP AI AGENT API TOKENS & AUDIT LOG SCHEMA
-- Run in Supabase SQL Editor (also auto-ensured idempotently by Go backend)
-- ==============================================================================

-- 1. PERSONAL ACCESS TOKENS FOR MCP / AI AGENTS
CREATE TABLE IF NOT EXISTS public.user_api_tokens (
    id              SERIAL PRIMARY KEY,
    user_id         INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    name            VARCHAR(100) NOT NULL,
    token_prefix    VARCHAR(24) NOT NULL,
    token_hash      CHAR(64) NOT NULL UNIQUE, -- SHA-256 hex digest of raw token
    scopes          VARCHAR(64) NOT NULL DEFAULT 'read', -- 'read' or 'read,write'
    last_used_at    TIMESTAMPTZ,
    expires_at      TIMESTAMPTZ,
    revoked_at      TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_user_api_tokens_scopes CHECK (scopes IN ('read', 'read,write', 'write'))
);

-- 2. AUDIT LOG FOR MCP AGENT REQUESTS
CREATE TABLE IF NOT EXISTS public.mcp_audit_logs (
    id              SERIAL PRIMARY KEY,
    user_id         INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    token_id        INTEGER REFERENCES public.user_api_tokens(id) ON DELETE SET NULL,
    method          VARCHAR(16) NOT NULL,
    route           VARCHAR(64) NOT NULL,
    action          VARCHAR(128),
    status_code     INTEGER,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- INDEXES
-- ==============================================================================
CREATE INDEX IF NOT EXISTS idx_user_api_tokens_user_id ON public.user_api_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_user_api_tokens_token_hash ON public.user_api_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_user_api_tokens_active ON public.user_api_tokens(user_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_mcp_audit_logs_user_created ON public.mcp_audit_logs(user_id, created_at DESC);

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS)
-- Strictly deny direct anon/client table tampering; all access goes through
-- verified Go backend / service role using owner checks.
-- ==============================================================================
ALTER TABLE public.user_api_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny direct public access to user_api_tokens" ON public.user_api_tokens;
CREATE POLICY "Deny direct public access to user_api_tokens"
    ON public.user_api_tokens
    FOR ALL
    USING (false)
    WITH CHECK (false);

DROP POLICY IF EXISTS "Deny direct public access to mcp_audit_logs" ON public.mcp_audit_logs;
CREATE POLICY "Deny direct public access to mcp_audit_logs"
    ON public.mcp_audit_logs
    FOR ALL
    USING (false)
    WITH CHECK (false);
