import { NextRequest, NextResponse } from 'next/server';
import { verifyMcpBearerAuth, TranvasApiError } from '@/lib/mcp/client';
import { handleMcpPayload } from '@/lib/mcp/server';
import { MCP_TOOLS } from '@/lib/mcp/tools';
import { MCP_RESOURCES, MCP_PROMPTS } from '@/lib/mcp/resources';
import { MCP_PROTOCOL_VERSIONS, MCP_SERVER_INFO } from '@/lib/mcp/types';

export const dynamic = 'force-dynamic';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id',
  'Cache-Control': 'private, no-store, no-cache',
};

function jsonWithCors(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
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

export async function GET() {
  return jsonWithCors({
    name: MCP_SERVER_INFO.name,
    version: MCP_SERVER_INFO.version,
    transport: 'streamable-http',
    protocolVersions: MCP_PROTOCOL_VERSIONS,
    authentication: 'Authorization: Bearer <trv_live_token_or_supabase_jwt>',
    docs: 'Generate a personal MCP access token in Tranvas Settings -> AI Agent / MCP.',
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
            'Unauthorized: missing Authorization Bearer token. Generate one in Tranvas Settings -> AI Agent / MCP.',
        },
      },
      401
    );
  }

  let verified;
  try {
    verified = await verifyMcpBearerAuth(req, bearerToken);
  } catch (err) {
    const status = err instanceof TranvasApiError ? err.status : 401;
    const message = err instanceof Error ? err.message : 'Unauthorized';
    return jsonWithCors(
      {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32001,
          message,
        },
      },
      status >= 400 && status < 600 ? status : 401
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
