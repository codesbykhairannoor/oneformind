import { describe, it, expect, vi } from 'vitest';
import {
  computePkceS256Challenge,
  consumeAuthorizationCode,
  formatOAuthScopeResponse,
  isValidRedirectUri,
  issueAuthorizationCode,
  issueDynamicClient,
  normalizeOAuthScope,
  resolveAuthorizedClient,
  verifyDynamicClient,
  verifyDynamicClientSecret,
} from '@/lib/mcp/oauth';
import { buildEndpointCandidates, forwardMcpRequest } from '../scripts/tranvas-mcp-stdio.mjs';

describe('Tranvas MCP OAuth 2.1, DCR & PKCE S256', () => {
  it('validates redirect URIs strictly (HTTPS or loopback only)', () => {
    expect(isValidRedirectUri('https://oauth-redirect.googleusercontent.com/r/tranvas')).toBe(true);
    expect(isValidRedirectUri('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(isValidRedirectUri('http://localhost:8787/callback')).toBe(true);
    expect(isValidRedirectUri('http://127.0.0.1:4242/cb')).toBe(true);

    expect(isValidRedirectUri('http://evil.example.com/callback')).toBe(false);
    expect(isValidRedirectUri('javascript:alert(1)')).toBe(false);
    expect(isValidRedirectUri('https://claude.ai/cb#fragment')).toBe(false);
    expect(isValidRedirectUri('https://user:pass@claude.ai/cb')).toBe(false);
  });

  it('issues and verifies stateless HMAC-signed Dynamic Client Registrations (RFC 7591)', () => {
    // RFC 7591 default when token_endpoint_auth_method is omitted is client_secret_basic + client_secret
    const reg = issueDynamicClient({
      clientName: 'Google Gemini Web',
      redirectUris: ['https://oauth-redirect.googleusercontent.com/r/demo'],
    });

    expect(reg.client_id).toMatch(/^trv_oauth_/);
    expect(reg.token_endpoint_auth_method).toBe('client_secret_basic');
    expect(reg.client_secret).toMatch(/^trv_sec_/);
    expect(reg.client_secret_expires_at).toBe(0);
    expect(verifyDynamicClientSecret(reg.client_id, reg.client_secret!)).toBe(true);
    expect(verifyDynamicClientSecret(reg.client_id, 'trv_sec_wrong')).toBe(false);

    // Explicit public client (token_endpoint_auth_method: 'none') omits client_secret
    const publicReg = issueDynamicClient({
      clientName: 'Public PKCE Client',
      redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
      tokenEndpointAuthMethod: 'none',
    });
    expect(publicReg.token_endpoint_auth_method).toBe('none');
    expect(publicReg.client_secret).toBeUndefined();

    const verified = verifyDynamicClient(reg.client_id);
    expect(verified).not.toBeNull();
    expect(verified?.n).toBe('Google Gemini Web');

    // Tampering with the signature must fail verification
    const tampered = `${reg.client_id.slice(0, -4)}XXXX`;
    expect(verifyDynamicClient(tampered)).toBeNull();

    // Exact redirect_uri match succeeds; mismatched redirect_uri fails
    expect(
      resolveAuthorizedClient(reg.client_id, 'https://oauth-redirect.googleusercontent.com/r/demo')
    ).toMatchObject({ ok: true, clientName: 'Google Gemini Web', isDynamic: true });

    expect(
      resolveAuthorizedClient(reg.client_id, 'https://attacker.example.com/steal')
    ).toMatchObject({ ok: false });

    expect(formatOAuthScopeResponse('read,write')).toBe('read write');
    expect(formatOAuthScopeResponse('read')).toBe('read');
  });

  it('allows pre-configured Gemini/Claude/ChatGPT redirect hosts for non-DCR clients and blocks unknown hosts', () => {
    expect(
      resolveAuthorizedClient('gemini-enterprise-client', 'https://vertexaisearch.cloud.google.com/oauth-redirect')
    ).toMatchObject({ ok: true, clientName: 'Google Gemini', isDynamic: false });

    expect(
      resolveAuthorizedClient('unknown-client', 'https://random-evil-site.com/callback')
    ).toMatchObject({ ok: false });
  });

  it('completes AES-256-GCM authorization code + PKCE S256 exchange once and blocks replay or wrong verifier', () => {
    const verifier = 'a'.repeat(48) + '_tranvas_pkce_verifier_12345';
    const challenge = computePkceS256Challenge(verifier);
    const reg = issueDynamicClient({
      clientName: 'Claude Web',
      redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
    });

    const code = issueAuthorizationCode({
      clientId: reg.client_id,
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      codeChallenge: challenge,
      scope: 'read,write',
      accessToken: 'trv_live_fake_token_1234567890',
    });

    // Wrong verifier fails
    expect(
      consumeAuthorizationCode({
        code,
        clientId: reg.client_id,
        redirectUri: 'https://claude.ai/api/mcp/auth_callback',
        codeVerifier: 'b'.repeat(48) + '_wrong_pkce_verifier_12345',
      })
    ).toMatchObject({ ok: false, error: 'invalid_grant' });

    // Wrong redirect_uri fails
    expect(
      consumeAuthorizationCode({
        code,
        clientId: reg.client_id,
        redirectUri: 'https://claude.ai/other',
        codeVerifier: verifier,
      })
    ).toMatchObject({ ok: false, error: 'invalid_grant' });

    // Valid exchange succeeds
    const first = consumeAuthorizationCode({
      code,
      clientId: reg.client_id,
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      codeVerifier: verifier,
    });
    expect(first).toEqual({
      ok: true,
      accessToken: 'trv_live_fake_token_1234567890',
      scope: 'read,write',
    });

    // Replay of the exact same code fails
    const replay = consumeAuthorizationCode({
      code,
      clientId: reg.client_id,
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      codeVerifier: verifier,
    });
    expect(replay).toMatchObject({ ok: false, error: 'invalid_grant' });
  });

  it('rejects expired authorization codes', () => {
    const verifier = 'c'.repeat(50);
    const code = issueAuthorizationCode({
      clientId: 'gemini-client',
      redirectUri: 'https://oauth-redirect.googleusercontent.com/r/test',
      codeChallenge: computePkceS256Challenge(verifier),
      scope: 'read',
      accessToken: 'trv_live_expired',
      ttlMs: -1000,
    });

    expect(
      consumeAuthorizationCode({
        code,
        clientId: 'gemini-client',
        redirectUri: 'https://oauth-redirect.googleusercontent.com/r/test',
        codeVerifier: verifier,
      })
    ).toMatchObject({ ok: false, error: 'invalid_grant' });
  });

  it('normalizes OAuth scopes safely to read or read,write', () => {
    expect(normalizeOAuthScope('read')).toBe('read');
    expect(normalizeOAuthScope('openid profile:read')).toBe('read');
    expect(normalizeOAuthScope('read write')).toBe('read,write');
    expect(normalizeOAuthScope('tasks:write')).toBe('read,write');
    expect(normalizeOAuthScope('')).toBe('read,write');
  });
});

describe('Tranvas Universal stdio MCP Bridge', () => {
  it('builds deduplicated endpoint list with fallback URLs', () => {
    const list = buildEndpointCandidates({
      TRANVAS_MCP_URL: 'https://tranvas.com/api/mcp/',
      TRANVAS_MCP_FALLBACK_URL: 'https://tranvas.vercel.app/api/mcp, http://localhost:3000/api/mcp',
    });
    expect(list).toEqual([
      'https://tranvas.com/api/mcp',
      'https://tranvas.vercel.app/api/mcp',
      'http://localhost:3000/api/mcp',
    ]);
  });

  it('automatically fails over to fallback endpoint when primary throws a network/TLS error', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('tranvas.com')) {
        throw new TypeError('TLS cert mismatch');
      }
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26' } }),
        { status: 200 }
      );
    });

    const out = await forwardMcpRequest(
      { jsonrpc: '2.0', id: 1, method: 'initialize' },
      {
        token: 'trv_live_test',
        endpoints: ['https://tranvas.com/api/mcp', 'http://localhost:3000/api/mcp'],
        fetchImpl: fetchMock as unknown as typeof fetch,
      }
    );

    expect(out.endpoint).toBe('http://localhost:3000/api/mcp');
    expect(out.response).toMatchObject({ result: { protocolVersion: '2025-03-26' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
