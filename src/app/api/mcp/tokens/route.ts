import { NextRequest, NextResponse } from 'next/server';
import { proxyToGo } from '@/lib/proxy';
import { getAuthToken } from '@/lib/auth-edge';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const token = await getAuthToken(req);
  if (!token?.sub) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return proxyToGo(req as unknown as Request, 'mcp-tokens', req.nextUrl.searchParams.toString(), token.accessToken);
}

export async function POST(req: NextRequest) {
  const token = await getAuthToken(req);
  if (!token?.sub) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return proxyToGo(req as unknown as Request, 'mcp-tokens', req.nextUrl.searchParams.toString(), token.accessToken);
}

export async function DELETE(req: NextRequest) {
  const token = await getAuthToken(req);
  if (!token?.sub) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return proxyToGo(req as unknown as Request, 'mcp-tokens', req.nextUrl.searchParams.toString(), token.accessToken);
}
