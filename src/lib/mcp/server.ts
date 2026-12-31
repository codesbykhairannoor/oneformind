import { MCP_PROMPTS, MCP_RESOURCES } from './resources';
import { executeMcpTool, getVisibleTools, hasWriteScope } from './tools';
import {
  MCP_PROTOCOL_VERSIONS,
  MCP_SERVER_INFO,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type McpApiCaller,
  type McpAuthContext,
} from './types';

function okResponse(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

function errorResponse(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown
): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

function isValidRequest(msg: unknown): msg is JsonRpcRequest {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { jsonrpc?: unknown }).jsonrpc === '2.0' &&
    typeof (msg as { method?: unknown }).method === 'string'
  );
}

export async function handleSingleJsonRpc(
  req: unknown,
  auth: McpAuthContext,
  callApi: McpApiCaller
): Promise<JsonRpcResponse | null> {
  if (!isValidRequest(req)) {
    return errorResponse(null, -32600, 'Invalid Request: expected JSON-RPC 2.0 object');
  }

  const isNotification = req.id === undefined;
  const id = req.id ?? null;
  const params = (req.params || {}) as Record<string, unknown>;

  try {
    switch (req.method) {
      case 'initialize': {
        const requestedVersion =
          typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        const protocolVersion = (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(
          requestedVersion
        )
          ? requestedVersion
          : MCP_PROTOCOL_VERSIONS[0];

        const canWrite = hasWriteScope(auth.scopes);
        return okResponse(id, {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: MCP_SERVER_INFO,
          instructions: `Connected to Tranvas Life OS as ${auth.email || `user #${auth.userId}`} (scopes: ${auth.scopes}${canWrite ? ', read & write enabled' : ', read-only'}). CRITICAL ANTI-LOOP POLICY: Minimize tool calls to avoid repeated confirmation prompts across ALL 8 modules. (1) NEVER loop day-by-day, month-by-month, or item-by-item: pass month/period="YYYY" or "all" in ONE call for Planner, Habits, Finance, Budgets, Journal, and Calendar. (2) Use get_workspace_overview (supports month="YYYY-MM", "YYYY", or "all") for cross-module snapshots in ONE call. (3) Whenever you need 2+ different read tools at once, wrap them into a SINGLE batch_read call. (4) Whenever you need 2+ creates/updates/habit check-ins at once, wrap them into a SINGLE batch_write call.`,
        });
      }

      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null;

      case 'ping':
        return okResponse(id, {});

      case 'tools/list':
        return okResponse(id, { tools: getVisibleTools(auth) });

      case 'tools/call': {
        const toolName = typeof params.name === 'string' ? params.name : '';
        if (!toolName) {
          return errorResponse(id, -32602, 'Missing required parameter: name');
        }
        const exec = await executeMcpTool(toolName, params.arguments, auth, callApi);
        return okResponse(id, {
          content: [{ type: 'text', text: exec.text }],
          structuredContent: exec.data,
          isError: exec.isError,
        });
      }

      case 'resources/list':
        return okResponse(id, {
          resources: MCP_RESOURCES.map(({ uri, name, description, mimeType }) => ({
            uri,
            name,
            description,
            mimeType,
          })),
        });

      case 'resources/read': {
        const uri = typeof params.uri === 'string' ? params.uri : '';
        const resource = MCP_RESOURCES.find((r) => r.uri === uri);
        if (!resource) {
          return errorResponse(id, -32002, `Resource not found: ${uri}`);
        }
        const data = await resource.read(auth, callApi);
        return okResponse(id, {
          contents: [
            {
              uri: resource.uri,
              mimeType: resource.mimeType,
              text: JSON.stringify(data, null, 2),
            },
          ],
        });
      }

      case 'prompts/list':
        return okResponse(id, {
          prompts: MCP_PROMPTS.map(({ name, description, arguments: args }) => ({
            name,
            description,
            arguments: args,
          })),
        });

      case 'prompts/get': {
        const name = typeof params.name === 'string' ? params.name : '';
        const prompt = MCP_PROMPTS.find((p) => p.name === name);
        if (!prompt) {
          return errorResponse(id, -32602, `Prompt not found: ${name}`);
        }
        const rawArgs = (params.arguments || {}) as Record<string, unknown>;
        const strArgs: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawArgs)) {
          if (typeof v === 'string') strArgs[k] = v;
        }
        return okResponse(id, {
          description: prompt.description,
          messages: prompt.buildMessages(strArgs),
        });
      }

      default:
        if (isNotification) return null;
        return errorResponse(id, -32601, `Method not found: ${req.method}`);
    }
  } catch (err) {
    if (isNotification) return null;
    const message = err instanceof Error ? err.message : 'Internal server error';
    return errorResponse(id, -32603, message);
  }
}

export async function handleMcpPayload(
  payload: unknown,
  auth: McpAuthContext,
  callApi: McpApiCaller
): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return errorResponse(null, -32600, 'Invalid Request: empty batch');
    }
    const results = await Promise.all(
      payload.map((item) => handleSingleJsonRpc(item, auth, callApi))
    );
    const filtered = results.filter((r): r is JsonRpcResponse => r !== null);
    return filtered.length > 0 ? filtered : null;
  }
  return handleSingleJsonRpc(payload, auth, callApi);
}
