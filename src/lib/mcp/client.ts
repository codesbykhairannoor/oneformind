import type { McpApiCallOptions, McpApiCaller, McpAuthContext } from './types';

const ALLOWED_HOST_RE =
  /^(?:(?:www\.)?tranvas\.com|[a-z0-9-]+\.vercel\.app|localhost(?::\d+)?|127\.0\.0\.1(?::\d+)?)$/i;

export class TranvasApiError extends Error {
  status: number;
  body: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = 'TranvasApiError';
    this.status = status;
    this.body = body;
  }
}

export function resolveSafeGoApiBase(req: Request): string {
  if (process.env.NEXT_PUBLIC_API_URL && !process.env.NEXT_PUBLIC_API_URL.includes('api:8080')) {
    const raw = process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, '');
    return raw.endsWith('/api') ? raw : `${raw}/api`;
  }
  if (process.env.NEXT_PUBLIC_API_URL && process.env.NEXT_PUBLIC_API_URL.includes('api:8080')) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/$/, '');
  }
  const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
  const rawHost = (req.headers.get('x-forwarded-host') || req.headers.get('host') || '')
    .split(',')[0]
    .trim();
  if (rawHost && ALLOWED_HOST_RE.test(rawHost)) {
    const proto =
      rawHost.startsWith('localhost') || rawHost.startsWith('127.0.0.1') ? 'http' : 'https';
    return `${proto}://${rawHost}/api`;
  }
  return `${appUrl || 'https://tranvas.com'}/api`;
}

export function createTranvasApiCaller(req: Request, bearerToken: string): McpApiCaller {
  const baseApi = resolveSafeGoApiBase(req);

  return async function callTranvasApi<T = unknown>(options: McpApiCallOptions): Promise<T> {
    const safeRoute = (options.route || '').replace(/[^a-zA-Z0-9_\-]/g, '');
    if (!safeRoute) {
      throw new TranvasApiError('Invalid API route', 400);
    }

    const url = new URL(baseApi);
    url.searchParams.set('route', safeRoute);

    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v === undefined || v === null || v === '') continue;
        if (k === 'route' || k.toLowerCase() === 'userid') continue;
        url.searchParams.set(k, String(v));
      }
    }

    const method = options.method || 'GET';
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${bearerToken}`,
    };

    const fetchOptions: RequestInit = {
      method,
      headers,
      cache: 'no-store',
    };

    if (method !== 'GET' && options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      fetchOptions.body = JSON.stringify(options.body);
    }

    const res = await fetch(url.toString(), fetchOptions);
    const rawText = await res.text();

    let parsed: unknown = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = rawText;
      }
    }

    if (!res.ok) {
      const errMsg =
        typeof parsed === 'object' && parsed !== null && 'error' in parsed
          ? String((parsed as { error: unknown }).error)
          : typeof parsed === 'string' && parsed.trim()
            ? parsed.trim()
            : `Backend request failed (${res.status})`;
      throw new TranvasApiError(errMsg, res.status, parsed);
    }

    return parsed as T;
  };
}

export async function verifyMcpBearerAuth(
  req: Request,
  bearerToken: string
): Promise<{ auth: McpAuthContext; callApi: McpApiCaller }> {
  const callApi = createTranvasApiCaller(req, bearerToken);
  const whoami = await callApi<{
    authenticated: boolean;
    userId: number;
    email: string;
    name: string;
    authSource: string;
    scopes: string;
    tokenId?: number;
  }>({
    route: 'mcp-whoami',
    method: 'GET',
  });

  if (!whoami || !whoami.authenticated || !whoami.userId) {
    throw new TranvasApiError('Unauthorized: could not verify token', 401);
  }

  return {
    auth: {
      userId: whoami.userId,
      email: whoami.email || '',
      name: whoami.name || '',
      authSource: whoami.authSource || 'mcp-token',
      scopes: whoami.scopes || 'read',
      tokenId: whoami.tokenId,
      bearerToken,
    },
    callApi,
  };
}
