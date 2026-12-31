#!/usr/bin/env node
/**
 * Tranvas Universal MCP stdio Bridge
 *
 * Bridges any stdio-only MCP client (Claude Desktop, Cursor, Windsurf, Antigravity,
 * VS Code, etc.) to a Tranvas Streamable HTTP MCP server with optional multi-endpoint
 * failover (e.g. primary https://tranvas.com/api/mcp + fallback *.vercel.app or localhost).
 *
 * Environment variables:
 *   TRANVAS_MCP_TOKEN         - Required personal access token (trv_live_...)
 *   TRANVAS_MCP_URL           - Primary MCP endpoint (default: https://tranvas.com/api/mcp)
 *   TRANVAS_MCP_FALLBACK_URL  - Optional comma-separated fallback MCP URL(s)
 */

import readline from 'node:readline';
import { pathToFileURL } from 'node:url';

export function buildEndpointCandidates(env = process.env) {
  const primary = (env.TRANVAS_MCP_URL || 'https://tranvas.com/api/mcp').trim();
  const fallbacks = (env.TRANVAS_MCP_FALLBACK_URL || '')
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);

  const seen = new Set();
  const result = [];
  for (const raw of [primary, ...fallbacks]) {
    if (!raw || !/^https?:\/\//i.test(raw)) continue;
    const normalized = raw.replace(/\/$/, '');
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result.length > 0 ? result : ['https://tranvas.com/api/mcp'];
}

export async function forwardMcpRequest(payload, options) {
  const {
    token,
    endpoints,
    fetchImpl = globalThis.fetch,
    timeoutMs = 30000,
  } = options;

  let lastErr = null;
  for (const endpoint of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      clearTimeout(timer);

      if (res.status === 202 || res.status === 204) {
        return { endpoint, response: null };
      }

      const text = await res.text();
      if (!text.trim()) {
        return { endpoint, response: null };
      }

      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error(`Invalid JSON from ${endpoint} (HTTP ${res.status})`);
      }

      return { endpoint, response: parsed };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }
  }

  const msg = lastErr instanceof Error ? lastErr.message : String(lastErr || 'Network error');
  throw new Error(`All Tranvas MCP endpoints failed (${endpoints.join(', ')}): ${msg}`);
}

async function runStdioBridge() {
  const token = (process.env.TRANVAS_MCP_TOKEN || '').trim();
  if (!token) {
    process.stderr.write(
      '[tranvas-mcp-stdio] Missing TRANVAS_MCP_TOKEN environment variable. Generate one in Tranvas Settings -> AI Agent / MCP.\n'
    );
    process.exit(1);
  }

  let endpoints = buildEndpointCandidates(process.env);

  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  const writeOut = (obj) => {
    if (obj !== null && obj !== undefined) {
      process.stdout.write(`${JSON.stringify(obj)}\n`);
    }
  };

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      writeOut({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON on stdin' },
      });
      return;
    }

    try {
      const { endpoint, response } = await forwardMcpRequest(msg, { token, endpoints });
      // Promote working endpoint to front for subsequent calls
      if (endpoints[0] !== endpoint) {
        endpoints = [endpoint, ...endpoints.filter((e) => e !== endpoint)];
      }
      if (response !== null) {
        writeOut(response);
      }
    } catch (err) {
      const id = msg && typeof msg === 'object' && 'id' in msg ? msg.id : null;
      if (id !== null && id !== undefined) {
        writeOut({
          jsonrpc: '2.0',
          id,
          error: {
            code: -32000,
            message: err instanceof Error ? err.message : 'Tranvas MCP bridge error',
          },
        });
      } else {
        process.stderr.write(
          `[tranvas-mcp-stdio] Notification error: ${err instanceof Error ? err.message : String(err)}\n`
        );
      }
    }
  });
}

const isMain =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  runStdioBridge();
}
