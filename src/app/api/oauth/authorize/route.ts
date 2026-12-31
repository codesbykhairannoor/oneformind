import { NextRequest, NextResponse } from 'next/server';
import { getAuthToken } from '@/lib/auth-edge';
import { createTranvasApiCaller } from '@/lib/mcp/client';
import {
  isValidPkceChallenge,
  issueAuthorizationCode,
  normalizeOAuthScope,
  resolveAuthorizedClient,
} from '@/lib/mcp/oauth';

export const dynamic = 'force-dynamic';

/**
 * Approves an OAuth 2.1 MCP consent request for the currently signed-in user:
 * mints a real revocable `trv_live_` PAT in Go backend so the user can view/revoke
 * it anytime from Settings -> AI Agent / MCP, then wraps it in a 5-minute PKCE code.
 */
export async function POST(req: NextRequest) {
  const session = await getAuthToken(req);
  if (!session?.sub || !session.accessToken) {
    return NextResponse.json({ error: 'Unauthorized: please sign in to Tranvas first' }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const clientId = String(body.client_id || '').trim();
  const redirectUri = String(body.redirect_uri || '').trim();
  const codeChallenge = String(body.code_challenge || '').trim();
  const codeChallengeMethod = String(body.code_challenge_method || 'S256').trim();
  const state = typeof body.state === 'string' ? body.state : '';
  const scope = normalizeOAuthScope(typeof body.scope === 'string' ? body.scope : 'read,write');
  const decision = String(body.decision || 'approve').trim().toLowerCase();

  const clientCheck = resolveAuthorizedClient(clientId, redirectUri);
  if (!clientCheck.ok) {
    return NextResponse.json({ error: clientCheck.error }, { status: 400 });
  }

  if (decision === 'deny') {
    const denyUrl = new URL(redirectUri);
    denyUrl.searchParams.set('error', 'access_denied');
    denyUrl.searchParams.set('error_description', 'User denied access to Tranvas MCP');
    if (state) denyUrl.searchParams.set('state', state);
    return NextResponse.json({ redirectTo: denyUrl.toString() }, { status: 200 });
  }

  if (codeChallengeMethod !== 'S256' || !isValidPkceChallenge(codeChallenge)) {
    return NextResponse.json(
      { error: 'PKCE with code_challenge_method=S256 is required' },
      { status: 400 }
    );
  }

  try {
    const callApi = createTranvasApiCaller(req as unknown as Request, session.accessToken);
    const tokenName = `OAuth: ${clientCheck.clientName}`.slice(0, 75);
    const created = await callApi<{ rawToken?: string; error?: string }>({
      route: 'mcp-tokens',
      method: 'POST',
      body: {
        name: tokenName,
        scopes: scope,
        expiresInDays: 90,
      },
    });

    if (!created?.rawToken) {
      return NextResponse.json(
        { error: created?.error || 'Failed to mint Tranvas MCP token' },
        { status: 500 }
      );
    }

    const code = issueAuthorizationCode({
      clientId,
      redirectUri,
      codeChallenge,
      scope,
      accessToken: created.rawToken,
    });

    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    if (state) target.searchParams.set('state', state);

    return NextResponse.json(
      { redirectTo: target.toString() },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Authorization failed' },
      { status: 500 }
    );
  }
}
