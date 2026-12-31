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
 * RFC 9728 OAuth 2.0 Protected Resource Metadata for Tranvas MCP.
 * Advertises the authorization server supporting OAuth 2.1 + PKCE + DCR.
 */
export async function GET(req: NextRequest) {
  const issuer = resolveOAuthIssuer(req as unknown as Request);

  const metadata = {
    resource: `${issuer}/api/mcp`,
    authorization_servers: [issuer],
    bearer_methods_supported: ['header'],
    resource_documentation: `${issuer}/resources/api`,
    scopes_supported: ['read', 'write'],
  };

  return NextResponse.json(metadata, { status: 200, headers: CORS_HEADERS });
}
