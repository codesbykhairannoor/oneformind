import { z } from 'zod';

export type McpApiMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface McpAuthContext {
  userId: number;
  email: string;
  name: string;
  authSource: 'supabase-jwt' | 'mcp-token' | string;
  scopes: string;
  tokenId?: number;
  bearerToken: string;
}

export interface McpApiCallOptions {
  route: string;
  method?: McpApiMethod;
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
}

export type McpApiCaller = <T = unknown>(options: McpApiCallOptions) => Promise<T>;

export interface JsonSchemaObject {
  type: 'object';
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface McpToolDef<TInput = Record<string, unknown>> {
  name: string;
  title: string;
  description: string;
  module:
    | 'overview'
    | 'planner'
    | 'habits'
    | 'finance'
    | 'journal'
    | 'goals'
    | 'jobs'
    | 'study'
    | 'calendar'
    | 'relations';
  readOnly: boolean;
  inputSchema: JsonSchemaObject;
  schema: z.ZodType<TInput>;
  handler: (input: TInput, ctx: McpAuthContext, callApi: McpApiCaller) => Promise<unknown>;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: JsonRpcError;
}

export const MCP_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;
export const MCP_SERVER_INFO = {
  name: 'tranvas-life-os',
  version: '1.0.0',
} as const;
