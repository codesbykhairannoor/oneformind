import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveGoApiBaseCandidates, resolveSafeGoApiBase, createTranvasApiCaller, TranvasApiError } from '@/lib/mcp/client';
import { handleMcpPayload } from '@/lib/mcp/server';
import { MCP_TOOLS, executeMcpTool, getVisibleTools, hasWriteScope } from '@/lib/mcp/tools';
import type { McpApiCallOptions, McpApiCaller, McpAuthContext } from '@/lib/mcp/types';

const readOnlyAuth: McpAuthContext = {
  userId: 10,
  email: 'reader@tranvas.com',
  name: 'Reader User',
  authSource: 'mcp-token',
  scopes: 'read',
  tokenId: 1,
  bearerToken: 'trv_live_mock_read',
};

const readWriteAuth: McpAuthContext = {
  userId: 10,
  email: 'owner@tranvas.com',
  name: 'Owner User',
  authSource: 'mcp-token',
  scopes: 'read,write',
  tokenId: 2,
  bearerToken: 'trv_live_mock_rw',
};

function createMockCaller(responses: Record<string, unknown> = {}) {
  const calls: McpApiCallOptions[] = [];
  const callApi: McpApiCaller = vi.fn(async (opts: McpApiCallOptions) => {
    calls.push(opts);
    const key = `${opts.method || 'GET'} ${opts.route}`;
    if (key in responses) {
      const val = responses[key];
      if (val instanceof Error) throw val;
      return val as never;
    }
    if (opts.route in responses) {
      const val = responses[opts.route];
      if (val instanceof Error) throw val;
      return val as never;
    }
    return [] as never;
  });
  return { callApi, calls };
}

describe('Tranvas MCP Server & 8-Module Tools', () => {
  it('covers all 8 core modules plus overview and relations', () => {
    const modules = new Set(MCP_TOOLS.map((t) => t.module));
    for (const required of [
      'overview',
      'planner',
      'habits',
      'finance',
      'journal',
      'goals',
      'jobs',
      'study',
      'calendar',
      'relations',
    ]) {
      expect(modules.has(required as never)).toBe(true);
    }
    expect(MCP_TOOLS.length).toBeGreaterThanOrEqual(40);
  });

  it('negotiates initialize handshake and capabilities', async () => {
    const { callApi } = createMockCaller();
    const res = await handleMcpPayload(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26', clientInfo: { name: 'test-client', version: '1.0' } },
      },
      readWriteAuth,
      callApi
    );
    expect(res).not.toBeNull();
    expect(Array.isArray(res)).toBe(false);
    const single = res as { result: { protocolVersion: string; serverInfo: { name: string }; capabilities: Record<string, unknown> } };
    expect(single.result.protocolVersion).toBe('2025-03-26');
    expect(single.result.serverInfo.name).toBe('tranvas-life-os');
    expect(single.result.capabilities.tools).toBeDefined();
    expect(single.result.capabilities.resources).toBeDefined();
    expect(single.result.capabilities.prompts).toBeDefined();
  });

  it('returns null for notifications/initialized', async () => {
    const { callApi } = createMockCaller();
    const res = await handleMcpPayload(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      readWriteAuth,
      callApi
    );
    expect(res).toBeNull();
  });

  it('filters write tools out for read-only tokens and blocks direct write calls', async () => {
    expect(hasWriteScope('read')).toBe(false);
    expect(hasWriteScope('read,write')).toBe(true);

    const readTools = getVisibleTools(readOnlyAuth);
    const writeTools = getVisibleTools(readWriteAuth);
    expect(readTools.length).toBeLessThan(writeTools.length);
    expect(readTools.every((t) => t.annotations.readOnlyHint)).toBe(true);

    const { callApi, calls } = createMockCaller();
    const exec = await executeMcpTool(
      'create_planner_task',
      { title: 'Should fail', date: '2026-12-31' },
      readOnlyAuth,
      callApi
    );
    expect(exec.isError).toBe(true);
    expect(exec.text).toContain('Insufficient scope');
    expect(calls.length).toBe(0);
  });

  it('validates tool arguments with Zod before calling Go API', async () => {
    const { callApi, calls } = createMockCaller();
    const badDate = await executeMcpTool(
      'create_planner_task',
      { title: 'Bad date task', date: '31-12-2026' },
      readWriteAuth,
      callApi
    );
    expect(badDate.isError).toBe(true);
    expect(badDate.text).toContain('Invalid arguments');
    expect(calls.length).toBe(0);

    const badTimeOrder = await executeMcpTool(
      'create_planner_task',
      { title: 'Reversed times', date: '2026-12-31', startTime: '15:00', endTime: '10:00' },
      readWriteAuth,
      callApi
    );
    expect(badTimeOrder.isError).toBe(true);
    expect(badTimeOrder.text).toContain('startTime must be before endTime');
    expect(calls.length).toBe(0);
  });

  it('merges existing planner-daily fields safely on partial update', async () => {
    const { callApi, calls } = createMockCaller({
      'GET planner-daily': {
        notes: 'Keep my morning reflection',
        waterGlasses: 3,
        meals: { breakfast: 'Oats' },
        inbox: [{ text: 'Call dentist' }],
      },
      'PUT planner-daily': { id: 7, success: true },
    });

    const exec = await executeMcpTool(
      'update_planner_daily',
      { date: '2026-12-31', waterGlasses: 6 },
      readWriteAuth,
      callApi
    );
    expect(exec.isError).toBe(false);
    expect(calls).toHaveLength(2);
    expect(calls[1].method).toBe('PUT');
    expect(calls[1].body).toEqual({
      date: '2026-12-31',
      notes: 'Keep my morning reflection',
      waterGlasses: 6,
      meals: { breakfast: 'Oats' },
      inbox: [{ text: 'Call dentist' }],
    });
  });

  it('normalizes YYYY-MM-DD dates to RFC3339 for calendar and journal POST', async () => {
    const { callApi, calls } = createMockCaller({
      'POST calendar': { id: 10 },
      'POST journals': { id: 20 },
    });

    await executeMcpTool(
      'create_calendar_event',
      { title: 'Sprint Review', startDate: '2026-12-31', startTime: '14:00', endTime: '15:00' },
      readWriteAuth,
      callApi
    );
    expect(calls[0].body).toMatchObject({
      startDate: '2026-12-31T00:00:00Z',
      startTime: '2026-12-31T14:00:00Z',
      endTime: '2026-12-31T15:00:00Z',
      isAllDay: false,
    });

    await executeMcpTool(
      'create_journal',
      { date: '2026-12-31', title: 'Year End', content: 'Grateful for progress.' },
      readWriteAuth,
      callApi
    );
    expect(calls[1].body).toMatchObject({
      date: '2026-12-31T00:00:00Z',
      title: 'Year End',
    });
  });

  it('aggregates all 8 tabs gracefully in get_workspace_overview even if one module returns 403', async () => {
    const { callApi } = createMockCaller({
      'planner-tasks': [{ id: 1, title: 'Ship MCP' }],
      'planner-daily': { waterGlasses: 4 },
      habits: [
        {
          id: 1,
          name: 'Read 20 pages',
          status: 'active',
          monthlyTarget: 25,
          logs: [{ date: '2026-12-31T00:00:00Z', status: 'completed' }],
        },
      ],
      'finance-transactions': [
        { amount: 5000000, type: 'income', category: 'Salary' },
        { amount: 200000, type: 'expense', category: 'Food' },
      ],
      'finance-budgets': [{ id: 1, category: 'Food', limitAmount: 1000000, month: '2026-12' }],
      'finance-savings': [{ id: 1, title: 'Emergency', targetAmount: 10000000, currentAmount: 4000000 }],
      'finance-assets': [{ id: 1, name: 'Cash', value: 8000000 }],
      journals: [{ id: 1, title: 'Daily note' }],
      goals: [{ id: 1, title: 'Launch v2', status: 'active' }],
      jobs: new Error('Forbidden: Jobs requires Architect tier'),
      'study-courses': [{ id: 1, courseName: 'Algorithms' }],
      calendar: { events: [{ id: 1, title: 'Demo Day' }] },
    });

    const exec = await executeMcpTool(
      'get_workspace_overview',
      { date: '2026-12-31', month: '2026-12' },
      readOnlyAuth,
      callApi
    );

    expect(exec.isError).toBe(false);
    const data = exec.data as Record<string, Record<string, unknown>>;
    expect(data.habits.completedToday).toBe(1);
    expect(data.finance.netCashflow).toBe(4800000);
    expect(data.finance.assets).toMatchObject({ totalValue: 8000000 });
    expect(data.goals.activeCount).toBe(1);
    expect(data.study.totalCourses).toBe(1);
    expect(data.jobs.error).toContain('Forbidden');
  });

  it('aggregates yearly category totals and transactions in a single get_finance_yearly call', async () => {
    const { callApi } = createMockCaller({
      'finance-yearly': {
        year: '2026',
        monthlyStats: { '2026-10': { income: 5000000, expense: 1200000 } },
      },
      'finance-transactions': [
        { id: 1, title: 'Gaji', amount: 5000000, type: 'income', category: 'Salary' },
        { id: 2, title: 'Makan', amount: 700000, type: 'expense', category: 'makan' },
        { id: 3, title: 'Jajan', amount: 500000, type: 'expense', category: 'jajan' },
      ],
    });

    const exec = await executeMcpTool(
      'get_finance_yearly',
      { year: '2026' },
      readOnlyAuth,
      callApi
    );

    expect(exec.isError).toBe(false);
    const data = exec.data as Record<string, unknown>;
    expect(data.totalIncome).toBe(5000000);
    expect(data.totalExpense).toBe(1200000);
    expect(data.netCashflow).toBe(3800000);
    expect(data.transactionCount).toBe(3);
    expect(data.spentByCategory).toEqual({ makan: 700000, jajan: 500000 });
    expect(data.incomeByCategory).toEqual({ Salary: 5000000 });
    expect((data.transactions as unknown[]).length).toBe(3);
  });

  it('supports universal batch_read across all modules and blocks write tools inside batch_read', async () => {
    const { callApi } = createMockCaller({
      goals: [{ id: 1, title: 'Goal A', status: 'active' }],
      jobs: [{ id: 2, title: 'Engineer', status: 'applied' }],
      'study-courses': [{ id: 3, courseName: 'Algorithms' }],
    });

    const exec = await executeMcpTool(
      'batch_read',
      {
        operations: [
          { tool: 'list_goals', arguments: {} },
          { tool: 'list_jobs', arguments: {} },
          { tool: 'list_study_courses', arguments: {} },
          { tool: 'create_goal', arguments: { title: 'Blocked' } },
          { tool: 'batch_read', arguments: { operations: [{ tool: 'list_jobs' }] } },
        ],
      },
      readOnlyAuth,
      callApi
    );

    expect(exec.isError).toBe(false);
    const payload = exec.data as { count: number; results: Array<{ tool: string; isError: boolean }> };
    expect(payload.count).toBe(5);
    expect(payload.results[0].isError).toBe(false);
    expect(payload.results[1].isError).toBe(false);
    expect(payload.results[2].isError).toBe(false);
    expect(payload.results[3].isError).toBe(true);
    expect(payload.results[4].isError).toBe(true);
  });

  it('supports universal batch_write for multi-module mutations and hides it from read-only tokens', async () => {
    expect(getVisibleTools(readOnlyAuth).some((t) => t.name === 'batch_write')).toBe(false);
    expect(getVisibleTools(readOnlyAuth).some((t) => t.name === 'batch_read')).toBe(true);
    expect(getVisibleTools(readWriteAuth).some((t) => t.name === 'batch_write')).toBe(true);

    const { callApi, calls } = createMockCaller({
      'POST habits': { ok: true },
      'POST planner-tasks': { id: 9, title: 'Task 1' },
      'POST finance-transactions': { id: 10, title: 'Lunch' },
    });

    const exec = await executeMcpTool(
      'batch_write',
      {
        operations: [
          { tool: 'log_habit', arguments: { habitId: 5, date: '2026-12-31', status: 'completed' } },
          { tool: 'create_planner_task', arguments: { title: 'Task 1', date: '2026-12-31' } },
          {
            tool: 'create_finance_transaction',
            arguments: { title: 'Lunch', amount: 25000, type: 'expense', category: 'Food' },
          },
        ],
      },
      readWriteAuth,
      callApi
    );

    expect(exec.isError).toBe(false);
    expect(calls).toHaveLength(3);
  });

  it('supports resources/list, resources/read, prompts/list, prompts/get, and batch calls', async () => {
    const { callApi } = createMockCaller({
      goals: [{ id: 1, title: 'Active Goal', status: 'active' }],
    });

    const batch = (await handleMcpPayload(
      [
        { jsonrpc: '2.0', id: 1, method: 'resources/list' },
        { jsonrpc: '2.0', id: 2, method: 'resources/read', params: { uri: 'tranvas://goals/active' } },
        { jsonrpc: '2.0', id: 3, method: 'prompts/list' },
        { jsonrpc: '2.0', id: 4, method: 'prompts/get', params: { name: 'daily_briefing', arguments: { date: '2026-12-31' } } },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
      ],
      readOnlyAuth,
      callApi
    )) as Array<{ id: number; result: Record<string, unknown> }>;

    expect(batch).toHaveLength(4);
    expect((batch[0].result.resources as unknown[]).length).toBeGreaterThanOrEqual(6);
    expect((batch[1].result.contents as Array<{ text: string }>)[0].text).toContain('Active Goal');
    expect((batch[2].result.prompts as unknown[]).length).toBeGreaterThanOrEqual(3);
    expect((batch[3].result.messages as Array<{ content: { text: string } }>)[0].content.text).toContain('2026-12-31');
  });

  describe('resolveSafeGoApiBase & network fallback', () => {
    const origEnv = { ...process.env };

    afterEach(() => {
      process.env = { ...origEnv };
      vi.unstubAllGlobals();
    });

    it('never picks docker internal api:8080 when running on Vercel', () => {
      process.env.VERCEL = '1';
      process.env.NEXT_PUBLIC_API_URL = 'http://api:8080/api';
      process.env.APP_URL = 'https://tranvas.com';

      const req = new Request('https://tranvas.com/api/mcp', {
        headers: { 'x-forwarded-host': 'tranvas.com' },
      });

      const resolved = resolveSafeGoApiBase(req);
      expect(resolved).toBe('https://tranvas.com/api');
      expect(resolveGoApiBaseCandidates(req)).not.toContain('http://api:8080/api');
    });

    it('ignores relative NEXT_PUBLIC_API_URL values and falls back cleanly', () => {
      delete process.env.VERCEL;
      delete process.env.VERCEL_ENV;
      delete process.env.VERCEL_URL;
      process.env.NEXT_PUBLIC_API_URL = '/api';

      const req = new Request('http://localhost:3000/api/mcp', {
        headers: { host: 'localhost:3000' },
      });

      expect(resolveSafeGoApiBase(req)).toBe('http://localhost:3000/api');
    });

    it('falls back to secondary Go API candidate if primary throws a network error', async () => {
      delete process.env.VERCEL;
      delete process.env.VERCEL_ENV;
      delete process.env.VERCEL_URL;
      process.env.NEXT_PUBLIC_API_URL = 'http://api:8080/api';
      process.env.APP_URL = 'https://tranvas.com';

      const fetchMock = vi.fn(async (input: string | URL) => {
        const urlStr = String(input);
        if (urlStr.startsWith('http://api:8080')) {
          throw new TypeError('fetch failed');
        }
        return new Response(JSON.stringify({ authenticated: true, userId: 1 }), { status: 200 });
      });
      vi.stubGlobal('fetch', fetchMock);

      const req = new Request('https://tranvas.com/api/mcp', {
        headers: { host: 'tranvas.com' },
      });
      const callApi = createTranvasApiCaller(req, 'trv_live_test');
      const result = await callApi<{ authenticated: boolean; userId: number }>({ route: 'mcp-whoami' });

      expect(result.authenticated).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('throws 502 TranvasApiError when all upstream Go API candidates fail', async () => {
      process.env.VERCEL = '1';
      vi.stubGlobal('fetch', vi.fn(async () => {
        throw new TypeError('fetch failed');
      }));

      const req = new Request('https://tranvas.com/api/mcp', {
        headers: { host: 'tranvas.com' },
      });
      const callApi = createTranvasApiCaller(req, 'trv_live_test');

      await expect(callApi({ route: 'mcp-whoami' })).rejects.toMatchObject<Partial<TranvasApiError>>({
        status: 502,
      });
    });
  });
});
