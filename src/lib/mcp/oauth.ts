import crypto from 'crypto';

const ALLOWED_ISSUER_HOST_RE =
  /^(?:(?:www\.)?tranvas\.com|[a-z0-9-]+\.vercel\.app|localhost(?::\d+)?|127\.0\.0\.1(?::\d+)?)$/i;

const STATIC_ALLOWED_REDIRECT_HOSTS = new Set([
  'oauth-redirect.googleusercontent.com',
  'vertexaisearch.cloud.google.com',
  'gemini.google.com',
  'aistudio.google.com',
  'claude.ai',
  'chatgpt.com',
  'chat.openai.com',
  'localhost',
  '127.0.0.1',
]);

function isTrustedStaticRedirectHost(host: string): boolean {
  const normalized = host.toLowerCase();
  return (
    STATIC_ALLOWED_REDIRECT_HOSTS.has(normalized) ||
    normalized.endsWith('.googleusercontent.com')
  );
}

const DYNAMIC_CLIENT_PREFIX = 'trv_oauth_';
const DYNAMIC_SECRET_PREFIX = 'trv_sec_';
const AUTH_CODE_PREFIX = 'trv_code_';
const AUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_USED_JTIS = 2000;

const usedCodeJtis = new Map<string, number>();

export type OAuthTokenAuthMethod = 'none' | 'client_secret_post' | 'client_secret_basic';

export interface DynamicOAuthClientPayload {
  v: 1;
  n: string;
  r: string[];
  m?: OAuthTokenAuthMethod;
  iat: number;
}

export interface AuthorizationCodePayload {
  v: 1;
  jti: string;
  cid: string;
  ru: string;
  cc: string;
  ccm: 'S256';
  sc: 'read' | 'read,write';
  tok: string;
  exp: number;
}

function getOAuthMasterSecret(): string {
  const secret =
    process.env.AUTH_SECRET ||
    process.env.SUPABASE_JWT_SECRET ||
    process.env.MCP_OAUTH_SECRET ||
    '';

  if (secret.trim().length >= 16) {
    return secret.trim();
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Server OAuth secret (AUTH_SECRET or SUPABASE_JWT_SECRET) is not configured');
  }
  return 'tranvas-dev-only-oauth-secret-change-in-prod';
}

function deriveKey(purpose: string): Buffer {
  return crypto
    .createHmac('sha256', getOAuthMasterSecret())
    .update(`tranvas-mcp-oauth-v1:${purpose}`)
    .digest();
}

function base64UrlEncode(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

function base64UrlDecode(str: string): Buffer {
  return Buffer.from(str, 'base64url');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function resolveOAuthIssuer(req: Request): string {
  const rawHost = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '')
    .split(',')[0]
    .trim();
  if (rawHost && ALLOWED_ISSUER_HOST_RE.test(rawHost)) {
    const proto =
      rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1') ? 'http' : 'https';
    return `${proto}://${rawHost}`;
  }
  return (process.env.APP_URL || 'https://tranvas.com').replace(/\/$/, '');
}

export function isValidRedirectUri(rawUri: string): boolean {
  if (!rawUri || rawUri.length > 1024) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUri);
  } catch {
    return false;
  }

  if (parsed.hash || parsed.username || parsed.password) {
    return false;
  }

  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol === 'https:') {
    return Boolean(host);
  }
  if (parsed.protocol === 'http:') {
    return host === 'localhost' || host === '127.0.0.1';
  }
  return false;
}

export function normalizeOAuthScope(rawScope: string | null | undefined): 'read' | 'read,write' {
  const cleaned = (rawScope || '').toLowerCase();
  if (!cleaned) return 'read,write';
  const parts = cleaned
    .split(/[\s,]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return 'read,write';
  const wantsWrite = parts.some((p) => p === 'write' || p.endsWith(':write') || p === 'read,write');
  return wantsWrite ? 'read,write' : 'read';
}

export function formatOAuthScopeResponse(scope: 'read' | 'read,write'): string {
  return scope === 'read,write' ? 'read write' : 'read';
}

export function deriveDynamicClientSecret(clientId: string): string {
  const sig = crypto
    .createHmac('sha256', deriveKey('dcr-client-secret'))
    .update(clientId)
    .digest('base64url');
  return `${DYNAMIC_SECRET_PREFIX}${sig}`;
}

export function verifyDynamicClientSecret(clientId: string, providedSecret: string): boolean {
  if (!clientId.startsWith(DYNAMIC_CLIENT_PREFIX) || !providedSecret) return false;
  return timingSafeEqualStr(providedSecret, deriveDynamicClientSecret(clientId));
}

export function issueDynamicClient(input: {
  clientName?: string;
  redirectUris: string[];
  tokenEndpointAuthMethod?: string;
}): {
  client_id: string;
  client_secret?: string;
  client_secret_expires_at?: number;
  client_name: string;
  redirect_uris: string[];
  grant_types: string[];
  response_types: string[];
  token_endpoint_auth_method: OAuthTokenAuthMethod;
  scope: string;
  client_id_issued_at: number;
} {
  const cleanUris = Array.from(
    new Set(input.redirectUris.map((u) => String(u || '').trim()).filter(isValidRedirectUri))
  ).slice(0, 10);

  if (cleanUris.length === 0) {
    throw new Error('At least one valid HTTPS or localhost redirect_uri is required');
  }

  const clientName =
    String(input.clientName || 'AI MCP Client')
      .replace(/[^\w\s.\-:/()]/g, '')
      .trim()
      .slice(0, 64) || 'AI MCP Client';

  const rawMethod = String(input.tokenEndpointAuthMethod || '').trim().toLowerCase();
  const authMethod: OAuthTokenAuthMethod =
    rawMethod === 'none'
      ? 'none'
      : rawMethod === 'client_secret_post'
        ? 'client_secret_post'
        : 'client_secret_basic';

  const iat = Math.floor(Date.now() / 1000);
  const payload: DynamicOAuthClientPayload = {
    v: 1,
    n: clientName,
    r: cleanUris,
    m: authMethod,
    iat,
  };

  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', deriveKey('dcr-client')).update(encoded).digest('base64url');
  const clientId = `${DYNAMIC_CLIENT_PREFIX}${encoded}.${sig}`;

  const baseResponse = {
    client_id: clientId,
    client_name: clientName,
    redirect_uris: cleanUris,
    grant_types: ['authorization_code'],
    response_types: ['code'],
    token_endpoint_auth_method: authMethod,
    scope: 'read write',
    client_id_issued_at: iat,
  };

  if (authMethod !== 'none') {
    return {
      ...baseResponse,
      client_secret: deriveDynamicClientSecret(clientId),
      client_secret_expires_at: 0,
    };
  }

  return baseResponse;
}

export function verifyDynamicClient(clientId: string): DynamicOAuthClientPayload | null {
  if (!clientId || !clientId.startsWith(DYNAMIC_CLIENT_PREFIX)) return null;
  const body = clientId.slice(DYNAMIC_CLIENT_PREFIX.length);
  const dotIdx = body.indexOf('.');
  if (dotIdx <= 0 || dotIdx >= body.length - 1) return null;

  const encoded = body.slice(0, dotIdx);
  const providedSig = body.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', deriveKey('dcr-client'))
    .update(encoded)
    .digest('base64url');

  if (!timingSafeEqualStr(providedSig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded).toString('utf8')) as DynamicOAuthClientPayload;
    if (parsed?.v !== 1 || !Array.isArray(parsed.r) || parsed.r.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function resolveAuthorizedClient(
  clientId: string,
  redirectUri: string
): { ok: true; clientName: string; isDynamic: boolean } | { ok: false; error: string } {
  if (!clientId || clientId.length > 2048) {
    return { ok: false, error: 'Missing or invalid client_id' };
  }
  if (!isValidRedirectUri(redirectUri)) {
    return { ok: false, error: 'Invalid redirect_uri (must be HTTPS or localhost)' };
  }

  if (clientId.startsWith(DYNAMIC_CLIENT_PREFIX)) {
    const dcr = verifyDynamicClient(clientId);
    if (!dcr) {
      return { ok: false, error: 'Invalid or tampered dynamic client_id' };
    }
    if (!dcr.r.includes(redirectUri)) {
      return { ok: false, error: 'redirect_uri does not match registered client redirect_uris' };
    }
    return { ok: true, clientName: dcr.n, isDynamic: true };
  }

  // Allow known pre-configured web AI & local loopback clients (e.g. Gemini Enterprise manual Client ID)
  const parsed = new URL(redirectUri);
  const host = parsed.hostname.toLowerCase();
  if (!isTrustedStaticRedirectHost(host)) {
    return {
      ok: false,
      error: 'Unregistered client_id: register via /api/oauth/register (DCR) first',
    };
  }

  const label = host.includes('google')
    ? 'Google Gemini'
    : host.includes('claude')
      ? 'Claude'
      : host.includes('openai') || host.includes('chatgpt')
        ? 'ChatGPT'
        : clientId.slice(0, 48);

  return { ok: true, clientName: label, isDynamic: false };
}

export function computePkceS256Challenge(codeVerifier: string): string {
  return crypto.createHash('sha256').update(codeVerifier).digest('base64url');
}

export function isValidPkceChallenge(challenge: string): boolean {
  return /^[A-Za-z0-9\-_]{43,128}$/.test(challenge);
}

export function isValidPkceVerifier(verifier: string): boolean {
  return /^[A-Za-z0-9\-._~]{43,128}$/.test(verifier);
}

export function issueAuthorizationCode(params: {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: 'read' | 'read,write';
  accessToken: string;
  ttlMs?: number;
}): string {
  if (!isValidPkceChallenge(params.codeChallenge)) {
    throw new Error('Invalid PKCE S256 code_challenge');
  }

  const payload: AuthorizationCodePayload = {
    v: 1,
    jti: crypto.randomBytes(12).toString('base64url'),
    cid: params.clientId,
    ru: params.redirectUri,
    cc: params.codeChallenge,
    ccm: 'S256',
    sc: params.scope,
    tok: params.accessToken,
    exp: Date.now() + (params.ttlMs ?? AUTH_CODE_TTL_MS),
  };

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey('auth-code-aes'), iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${AUTH_CODE_PREFIX}${Buffer.concat([iv, tag, encrypted]).toString('base64url')}`;
}

function pruneExpiredJtis(now: number) {
  if (usedCodeJtis.size < MAX_USED_JTIS) return;
  for (const [jti, exp] of usedCodeJtis.entries()) {
    if (exp <= now) usedCodeJtis.delete(jti);
  }
}

export function consumeAuthorizationCode(params: {
  code: string;
  clientId: string;
  redirectUri: string;
  codeVerifier: string;
}):
  | { ok: true; accessToken: string; scope: 'read' | 'read,write' }
  | { ok: false; error: string; errorDescription: string } {
  const { code, clientId, redirectUri, codeVerifier } = params;

  if (!code || !code.startsWith(AUTH_CODE_PREFIX)) {
    return { ok: false, error: 'invalid_grant', errorDescription: 'Malformed authorization code' };
  }
  if (!isValidPkceVerifier(codeVerifier)) {
    return {
      ok: false,
      error: 'invalid_grant',
      errorDescription: 'Missing or invalid PKCE code_verifier',
    };
  }

  let payload: AuthorizationCodePayload;
  try {
    const raw = base64UrlDecode(code.slice(AUTH_CODE_PREFIX.length));
    if (raw.length <= 28) {
      return { ok: false, error: 'invalid_grant', errorDescription: 'Corrupted authorization code' };
    }
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey('auth-code-aes'), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    payload = JSON.parse(decrypted.toString('utf8')) as AuthorizationCodePayload;
  } catch {
    return {
      ok: false,
      error: 'invalid_grant',
      errorDescription: 'Invalid or tampered authorization code',
    };
  }

  const now = Date.now();
  if (payload.v !== 1 || !payload.exp || now > payload.exp) {
    return { ok: false, error: 'invalid_grant', errorDescription: 'Authorization code has expired' };
  }

  if (!timingSafeEqualStr(payload.cid, clientId)) {
    return { ok: false, error: 'invalid_grant', errorDescription: 'client_id mismatch' };
  }

  if (!timingSafeEqualStr(payload.ru, redirectUri)) {
    return { ok: false, error: 'invalid_grant', errorDescription: 'redirect_uri mismatch' };
  }

  const computedChallenge = computePkceS256Challenge(codeVerifier);
  if (!timingSafeEqualStr(computedChallenge, payload.cc)) {
    return { ok: false, error: 'invalid_grant', errorDescription: 'PKCE code_verifier mismatch' };
  }

  pruneExpiredJtis(now);
  if (usedCodeJtis.has(payload.jti)) {
    return {
      ok: false,
      error: 'invalid_grant',
      errorDescription: 'Authorization code has already been used',
    };
  }
  usedCodeJtis.set(payload.jti, payload.exp);

  return {
    ok: true,
    accessToken: payload.tok,
    scope: payload.sc,
  };
}
