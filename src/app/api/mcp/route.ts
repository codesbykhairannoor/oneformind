import { NextRequest, NextResponse } from 'next/server';
import { verifyMcpBearerAuth, TranvasApiError } from '@/lib/mcp/client';
import { resolveOAuthIssuer } from '@/lib/mcp/oauth';
import { handleMcpPayload } from '@/lib/mcp/server';
import { MCP_TOOLS } from '@/lib/mcp/tools';
import { MCP_RESOURCES, MCP_PROMPTS } from '@/lib/mcp/resources';
import { MCP_PROTOCOL_VERSIONS, MCP_SERVER_INFO } from '@/lib/mcp/types';

export const dynamic = 'force-dynamic';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, WWW-Authenticate',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Cache-Control': 'private, no-store, no-cache',
};

function jsonWithCors(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: extraHeaders ? { ...CORS_HEADERS, ...extraHeaders } : CORS_HEADERS,
  });
}

function buildWwwAuthenticateHeader(req: NextRequest): string {
  const issuer = resolveOAuthIssuer(req as unknown as Request);
  return `Bearer realm="tranvas-mcp", resource_metadata="${issuer}/.well-known/oauth-protected-resource/api/mcp", scope="read write"`;
}

function extractBearerToken(req: NextRequest): string | null {
  const header = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  const token = header.slice(7).trim();
  return token || null;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  const accept = (req.headers.get('accept') || '').toLowerCase();
  const hasMcpProtocolHeader = Boolean(req.headers.get('mcp-protocol-version'));
  const bearerToken = extractBearerToken(req);

  // Per MCP Streamable HTTP spec (2025-03-26 / 2025-06-18 / 2025-11-25):
  // - Unauthenticated MCP probes must receive 401 + WWW-Authenticate (RFC 9728) to trigger OAuth discovery.
  // - Authenticated GET SSE stream probes on stateless servers must receive 405 Method Not Allowed.
  if (accept.includes('text/event-stream') || hasMcpProtocolHeader) {
    if (!bearerToken) {
      return jsonWithCors(
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32001,
            message: 'Unauthorized: authenticate via OAuth 2.1 or Bearer token.',
          },
        },
        401,
        { 'WWW-Authenticate': buildWwwAuthenticateHeader(req) }
      );
    }
    return new NextResponse(null, {
      status: 405,
      headers: { ...CORS_HEADERS, Allow: 'POST, DELETE, OPTIONS' },
    });
  }

  const issuer = resolveOAuthIssuer(req as unknown as Request);
  return jsonWithCors({
    name: MCP_SERVER_INFO.name,
    version: MCP_SERVER_INFO.version,
    transport: 'streamable-http',
    protocolVersions: MCP_PROTOCOL_VERSIONS,
    authentication: {
      bearer: 'Authorization: Bearer <trv_live_token_or_supabase_jwt>',
      oauth2: {
        flow: 'OAuth 2.1 Authorization Code + PKCE S256 + RFC 7591 DCR',
        protectedResourceMetadata: `${issuer}/.well-known/oauth-protected-resource/api/mcp`,
        authorizationServerMetadata: `${issuer}/.well-known/oauth-authorization-server`,
      },
    },
    docs: 'Connect via OAuth 2.1 (Gemini/Claude/ChatGPT Web) or generate a personal token in Tranvas Settings -> AI Agent / MCP.',
    counts: {
      tools: MCP_TOOLS.length,
      readTools: MCP_TOOLS.filter((t) => t.readOnly).length,
      writeTools: MCP_TOOLS.filter((t) => !t.readOnly).length,
      resources: MCP_RESOURCES.length,
      prompts: MCP_PROMPTS.length,
    },
  });
}

export async function DELETE() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function POST(req: NextRequest) {
  const bearerToken = extractBearerToken(req);
  if (!bearerToken) {
    return jsonWithCors(
      {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32001,
          message:
            'Unauthorized: missing Authorization Bearer token. Authenticate via OAuth 2.1 or generate a token in Tranvas Settings -> AI Agent / MCP.',
        },
      },
      401,
      { 'WWW-Authenticate': buildWwwAuthenticateHeader(req) }
    );
  }

  let verified;
  try {
    verified = await verifyMcpBearerAuth(req, bearerToken);
  } catch (err) {
    const status = err instanceof TranvasApiError ? err.status : 401;
    const message = err instanceof Error ? err.message : 'Unauthorized';
    const extraHeaders =
      status === 401 ? { 'WWW-Authenticate': buildWwwAuthenticateHeader(req) } : undefined;
    return jsonWithCors(
      {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32001,
          message,
        },
      },
      status >= 400 && status < 600 ? status : 401,
      extraHeaders
    );
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return jsonWithCors(
      {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON body' },
      },
      400
    );
  }

  const response = await handleMcpPayload(payload, verified.auth, verified.callApi);
  if (response === null) {
    return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
  }

  return jsonWithCors(response, 200);
}
