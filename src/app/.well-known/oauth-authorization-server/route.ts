import { NextRequest, NextResponse } from 'next/server';
import { resolveOAuthIssuer } from '@/lib/mcp/oauth';

export const dynamic = 'force-dynamic';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, MCP-Protocol-Version',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * RFC 8414 OAuth 2.0 Authorization Server Metadata for Tranvas MCP.
 * Supports OAuth 2.1 + PKCE S256 + RFC 7591 Dynamic Client Registration so
 * Gemini Web, Claude Web, ChatGPT Web, and desktop MCP clients connect seamlessly.
 */
export async function GET(req: NextRequest) {
  const issuer = resolveOAuthIssuer(req as unknown as Request);

  const metadata = {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/api/oauth/token`,
    registration_endpoint: `${issuer}/api/oauth/register`,
    revocation_endpoint: `${issuer}/api/oauth/revoke`,
    service_documentation: `${issuer}/resources/api`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: ['read', 'write'],
  };

  return NextResponse.json(metadata, { status: 200, headers: CORS_HEADERS });
}
