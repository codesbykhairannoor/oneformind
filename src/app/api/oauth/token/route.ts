import { NextRequest, NextResponse } from 'next/server';
import { consumeAuthorizationCode } from '@/lib/mcp/oauth';

export const dynamic = 'force-dynamic';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization',
  'Cache-Control': 'no-store',
  Pragma: 'no-cache',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

async function parseTokenParams(req: NextRequest): Promise<Record<string, string>> {
  const contentType = (req.headers.get('content-type') || '').toLowerCase();
  const params: Record<string, string> = {};

  if (contentType.includes('application/json')) {
    const json = (await req.json()) as Record<string, unknown>;
    for (const [k, v] of Object.entries(json || {})) {
      if (v !== undefined && v !== null) params[k] = String(v);
    }
  } else {
    const raw = await req.text();
    const form = new URLSearchParams(raw);
    form.forEach((v, k) => {
      params[k] = v;
    });
  }

  // Also support HTTP Basic client_id per RFC 6749 section 2.3.1
  if (!params.client_id) {
    const auth = req.headers.get('authorization') || '';
    if (auth.toLowerCase().startsWith('basic ')) {
      try {
        const decoded = Buffer.from(auth.slice(6).trim(), 'base64').toString('utf8');
        const colon = decoded.indexOf(':');
        if (colon > 0) {
          params.client_id = decodeURIComponent(decoded.slice(0, colon));
        }
      } catch {
        // ignore malformed basic header
      }
    }
  }

  return params;
}

/**
 * RFC 6749 + RFC 7636 PKCE S256 Token Exchange Endpoint for MCP OAuth 2.1 clients.
 */
export async function POST(req: NextRequest) {
  let params: Record<string, string>;
  try {
    params = await parseTokenParams(req);
  } catch {
    return NextResponse.json(
      { error: 'invalid_request', error_description: 'Could not parse token request body' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  if (params.grant_type !== 'authorization_code') {
    return NextResponse.json(
      {
        error: 'unsupported_grant_type',
        error_description: 'Only grant_type=authorization_code with PKCE S256 is supported',
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const result = consumeAuthorizationCode({
    code: params.code || '',
    clientId: params.client_id || '',
    redirectUri: params.redirect_uri || '',
    codeVerifier: params.code_verifier || '',
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, error_description: result.errorDescription },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  return NextResponse.json(
    {
      access_token: result.accessToken,
      token_type: 'Bearer',
      expires_in: 90 * 24 * 60 * 60,
      scope: result.scope,
    },
    { status: 200, headers: CORS_HEADERS }
  );
}
