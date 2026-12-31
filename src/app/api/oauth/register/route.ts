import { NextRequest, NextResponse } from 'next/server';
import { issueDynamicClient } from '@/lib/mcp/oauth';

export const dynamic = 'force-dynamic';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Cache-Control': 'no-store',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * RFC 7591 Dynamic Client Registration (DCR) for remote MCP clients
 * (Gemini Web, Claude Web, ChatGPT Web, Cursor, mcp-remote, etc.).
 */
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'invalid_client_metadata', error_description: 'Invalid JSON request body' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const redirectUris = Array.isArray(body.redirect_uris)
    ? body.redirect_uris.map((u) => String(u || '').trim())
    : [];

  if (redirectUris.length === 0) {
    return NextResponse.json(
      {
        error: 'invalid_redirect_uri',
        error_description: 'redirect_uris must be a non-empty array of HTTPS or localhost URLs',
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    const registration = issueDynamicClient({
      clientName: typeof body.client_name === 'string' ? body.client_name : undefined,
      redirectUris,
      tokenEndpointAuthMethod:
        typeof body.token_endpoint_auth_method === 'string'
          ? body.token_endpoint_auth_method
          : undefined,
    });
    return NextResponse.json(registration, { status: 201, headers: CORS_HEADERS });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'invalid_redirect_uri',
        error_description: err instanceof Error ? err.message : 'Invalid client metadata',
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }
}
