import { createClient } from '@/utils/supabase/server';
import {
  isValidPkceChallenge,
  normalizeOAuthScope,
  resolveAuthorizedClient,
} from '@/lib/mcp/oauth';
import OAuthAuthorizeClient from './OAuthAuthorizeClient';

export const dynamic = 'force-dynamic';

type SearchParamsInput = Promise<Record<string, string | string[] | undefined>>;

function getParam(params: Record<string, string | string[] | undefined>, key: string): string {
  const val = params[key];
  if (Array.isArray(val)) return String(val[0] || '').trim();
  return String(val || '').trim();
}

export default async function OAuthAuthorizePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: SearchParamsInput;
}) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  const isId = locale === 'id';

  const responseType = getParam(query, 'response_type');
  const clientId = getParam(query, 'client_id');
  const redirectUri = getParam(query, 'redirect_uri');
  const codeChallenge = getParam(query, 'code_challenge');
  const codeChallengeMethod = getParam(query, 'code_challenge_method') || 'S256';
  const state = getParam(query, 'state');
  const requestedScope = normalizeOAuthScope(getParam(query, 'scope'));

  let validationError: string | null = null;
  let clientName = 'AI MCP Client';
  let redirectHost = '';

  if (responseType !== 'code') {
    validationError = isId
      ? 'Parameter response_type harus bernilai "code".'
      : 'Unsupported response_type (must be "code").';
  } else if (codeChallengeMethod !== 'S256' || !isValidPkceChallenge(codeChallenge)) {
    validationError = isId
      ? 'Permintaan OAuth wajib menyertakan PKCE S256 (code_challenge).'
      : 'PKCE with code_challenge_method=S256 is required.';
  } else {
    const clientRes = resolveAuthorizedClient(clientId, redirectUri);
    if (!clientRes.ok) {
      validationError = clientRes.error;
    } else {
      clientName = clientRes.clientName;
      try {
        redirectHost = new URL(redirectUri).host;
      } catch {
        redirectHost = redirectUri;
      }
    }
  }

  let userEmail: string | null = null;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user?.email) {
      userEmail = user.email;
    }
  } catch {
    userEmail = null;
  }

  const returnQuery = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    const first = Array.isArray(v) ? v[0] : v;
    if (first !== undefined && first !== '') {
      returnQuery.set(k, String(first));
    }
  }
  const currentRelativePath = `${isId ? '/id' : ''}/oauth/authorize${returnQuery.toString() ? `?${returnQuery.toString()}` : ''}`;

  return (
    <OAuthAuthorizeClient
      locale={locale}
      clientName={clientName}
      redirectHost={redirectHost}
      userEmail={userEmail}
      validationError={validationError}
      currentRelativePath={currentRelativePath}
      oauthParams={{
        clientId,
        redirectUri,
        codeChallenge,
        codeChallengeMethod,
        state,
        requestedScope,
      }}
    />
  );
}
