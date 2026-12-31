import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization',
  'Cache-Control': 'no-store',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * RFC 7009 OAuth 2.0 Token Revocation endpoint.
 * Tokens can also be revoked immediately anytime in Tranvas Settings -> AI Agent / MCP.
 */
export async function POST() {
  return new NextResponse(null, { status: 200, headers: CORS_HEADERS });
}
