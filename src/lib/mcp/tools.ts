import { z } from 'zod';
import type { McpApiCaller, McpAuthContext, McpToolDef } from './types';

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD');
const MonthOrYearOrAll = z
  .string()
  .regex(/^(\d{4}-\d{2}|\d{4}|all)$/, 'Must be YYYY-MM, YYYY, or all');
const TimeStr = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Must be HH:MM (24-hour)');

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function currentMonthStr(): string {
  return new Date().toISOString().slice(0, 7);
}

export function hasWriteScope(scopes: string): boolean {
  const parts = (scopes || '')
    .toLowerCase()
    .split(',')
    .map((p) => p.trim());
  return parts.includes('write');
}

function toRfc3339Date(date: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return `${date}T00:00:00Z`;
  }
  return date;
}

function toRfc3339Time(date: string, time?: string): string | undefined {
  if (!time) return undefined;
  if (/^([01]\d|2[0-3]):([0-5]\d)$/.test(time)) {
    return `${date}T${time}:00Z`;
  }
  return time;
}

function safeSettledValue<T>(res: PromiseSettledResult<T>, fallback: T): { data: T; error?: string } {
  if (res.status === 'fulfilled') {
    return { data: res.value };
  }
  const msg = res.reason instanceof Error ? res.reason.message : String(res.reason);
  return { data: fallback, error: msg };
}

function computeFinanceSummary(
  transactions: Array<{ amount?: number; type?: string; category?: string }>,
  budgets: Array<{ id?: number; category?: string; limitAmount?: number; month?: string }>,
  savings: Array<{ id?: number; title?: string; targetAmount?: number; currentAmount?: number }>,
  assets: Array<{ id?: number; name?: string; value?: number }>,
  month: string
) {
  let totalIncome = 0;
  let totalExpense = 0;
  const spentByCategory: Record<string, number> = {};

  for (const tx of Array.isArray(transactions) ? transactions : []) {
    const amt = Number(tx.amount || 0);
    if (tx.type === 'income') {
      totalIncome += amt;
    } else if (tx.type === 'expense') {
      totalExpense += amt;
      const cat = tx.category || 'Uncategorized';
      spentByCategory[cat] = (spentByCategory[cat] || 0) + amt;
    }
  }

  const budgetStatus = (Array.isArray(budgets) ? budgets : []).map((b) => {
    const cat = b.category || '';
    const limit = Number(b.limitAmount || 0);
    const spent = spentByCategory[cat] || 0;
    return {
      id: b.id,
      category: cat,
      limitAmount: limit,
      spent,
      remaining: limit - spent,
      utilizationPct: limit > 0 ? Math.round((spent / limit) * 1000) / 10 : 0,
    };
  });

  const totalSavingsCurrent = (Array.isArray(savings) ? savings : []).reduce(
    (sum, s) => sum + Number(s.currentAmount || 0),
    0
  );
  const totalSavingsTarget = (Array.isArray(savings) ? savings : []).reduce(
    (sum, s) => sum + Number(s.targetAmount || 0),
    0
  );
  const totalAssets = (Array.isArray(assets) ? assets : []).reduce(
    (sum, a) => sum + Number(a.value || 0),
    0
  );

  return {
    month,
    totalIncome,
    totalExpense,
    netCashflow: totalIncome - totalExpense,
    transactionCount: Array.isArray(transactions) ? transactions.length : 0,
    spentByCategory,
    budgets: budgetStatus,
    savings: {
      totalCurrent: totalSavingsCurrent,
      totalTarget: totalSavingsTarget,
      items: Array.isArray(savings) ? savings : [],
    },
    assets: {
      totalValue: totalAssets,
      items: Array.isArray(assets) ? assets : [],
    },
  };
}

function defineTool<T extends z.ZodTypeAny>(def: McpToolDef<z.infer<T>> & { schema: T }): McpToolDef {
  return def as unknown as McpToolDef;
}

export const MCP_TOOLS: McpToolDef[] = [
  // --------------------------------------------------------------------------
  // 0. CROSS-MODULE OVERVIEW, USER PROFILE & RELATIONS
  // --------------------------------------------------------------------------
  defineTool({
    name: 'get_workspace_overview',
    title: 'Get Workspace Overview',
    description:
      'Fetch a unified snapshot across all 8 Tranvas tabs (Planner, Habits, Finance, Journal, Goals, Jobs, Study, Calendar) in ONE single call. Supports month="YYYY-MM", full year "YYYY", or "all". Always prefer this over calling multiple list_* tools separately.',
    module: 'overview',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Target date in YYYY-MM-DD (defaults to today UTC).' },
        month: { type: 'string', description: 'Target period: YYYY-MM, full year YYYY, or "all" (defaults to date month).' },
      },
      additionalProperties: false,
    },
    schema: z.object({
      date: DateStr.optional(),
      month: MonthOrYearOrAll.optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const date = input.date || todayIsoDate();
      const month = input.month || date.slice(0, 7);
      const plannerQuery = input.month ? { month } : { date };

      const [
        plannerTasksRes,
        plannerDailyRes,
        habitsRes,
        txsRes,
        budgetsRes,
        savingsRes,
        assetsRes,
        journalsRes,
        goalsRes,
        jobsRes,
        coursesRes,
        calendarRes,
      ] = await Promise.allSettled([
        callApi<unknown[]>({ route: 'planner-tasks', query: plannerQuery }),
        callApi<Record<string, unknown>>({ route: 'planner-daily', query: { date } }),
        callApi<Array<{ id: number; name: string; status: string; monthlyTarget: number; logs?: Array<{ date: string; status: string }> }>>({
          route: 'habits',
          query: { period: month, archived: 'false' },
        }),
        callApi<Array<{ amount?: number; type?: string; category?: string }>>({
          route: 'finance-transactions',
          query: { month },
        }),
        callApi<Array<{ id?: number; category?: string; limitAmount?: number; month?: string }>>({
          route: 'finance-budgets',
          query: { month },
        }),
        callApi<Array<{ id?: number; title?: string; targetAmount?: number; currentAmount?: number }>>({
          route: 'finance-savings',
        }),
        callApi<Array<{ id?: number; name?: string; value?: number }>>({
          route: 'finance-assets',
        }),
        callApi<Array<Record<string, unknown>>>({
          route: 'journals',
          query: { month },
        }),
        callApi<Array<{ status?: string } & Record<string, unknown>>>({
          route: 'goals',
        }),
        callApi<Array<{ status?: string } & Record<string, unknown>>>({
          route: 'jobs',
        }),
        callApi<Array<Record<string, unknown>>>({
          route: 'study-courses',
        }),
        callApi<Record<string, unknown>>({
          route: 'calendar',
          query: { period: month },
        }),
      ]);

      const tasks = safeSettledValue(plannerTasksRes, []);
      const daily = safeSettledValue(plannerDailyRes, {});
      const habits = safeSettledValue(habitsRes, []);
      const txs = safeSettledValue(txsRes, []);
      const budgets = safeSettledValue(budgetsRes, []);
      const savings = safeSettledValue(savingsRes, []);
      const assets = safeSettledValue(assetsRes, []);
      const journals = safeSettledValue(journalsRes, []);
      const goals = safeSettledValue(goalsRes, []);
      const jobs = safeSettledValue(jobsRes, []);
      const courses = safeSettledValue(coursesRes, []);
      const calendar = safeSettledValue(calendarRes, {});

      const habitsSummary = habits.data.map((h) => {
        const logs = Array.isArray(h.logs) ? h.logs : [];
        const todayLog = logs.find((l) => String(l.date || '').slice(0, 10) === date);
        const completedCount = logs.filter((l) => l.status === 'completed').length;
        return {
          id: h.id,
          name: h.name,
          status: h.status,
          monthlyTarget: h.monthlyTarget,
          completedThisMonth: completedCount,
          todayStatus: todayLog ? todayLog.status : 'empty',
        };
      });

      const activeGoals = goals.data.filter((g) => g.status === 'active');

      const jobsByStatus: Record<string, number> = {};
      for (const j of jobs.data) {
        const st = String(j.status || 'unknown');
        jobsByStatus[st] = (jobsByStatus[st] || 0) + 1;
      }

      return {
        date,
        month,
        planner: {
          tasksToday: tasks.data,
          daily: daily.data,
          ...(tasks.error || daily.error ? { error: tasks.error || daily.error } : {}),
        },
        habits: {
          period: month,
          totalActive: habitsSummary.length,
          completedToday: habitsSummary.filter((h) => h.todayStatus === 'completed').length,
          items: habitsSummary,
          ...(habits.error ? { error: habits.error } : {}),
        },
        finance: {
          ...computeFinanceSummary(txs.data, budgets.data, savings.data, assets.data, month),
          ...(txs.error ? { error: txs.error } : {}),
        },
        journal: {
          countThisMonth: journals.data.length,
          recentEntries: journals.data.slice(0, 5),
          ...(journals.error ? { error: journals.error } : {}),
        },
        goals: {
          total: goals.data.length,
          activeCount: activeGoals.length,
          active: activeGoals,
          ...(goals.error ? { error: goals.error } : {}),
        },
        jobs: {
          total: jobs.data.length,
          byStatus: jobsByStatus,
          ...(jobs.error ? { error: jobs.error } : {}),
        },
        study: {
          totalCourses: courses.data.length,
          courses: courses.data,
          ...(courses.error ? { error: courses.error } : {}),
        },
        calendar: {
          events: (calendar.data as { events?: unknown[] }).events || [],
          ...(calendar.error ? { error: calendar.error } : {}),
        },
      };
    },
  }),

  defineTool({
    name: 'get_user_profile',
    title: 'Get User Profile',
    description: 'Read the authenticated Tranvas user profile, plan, and module settings.',
    module: 'overview',
    readOnly: true,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    handler: async (_input, _ctx, callApi) => callApi({ route: 'user', method: 'GET' }),
  }),

  defineTool({
    name: 'list_relations',
    title: 'List Entity Relations',
    description: 'List cross-module entity relations (e.g. links between habits, tasks, journals, and goals).',
    module: 'relations',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        sourceType: { type: 'string' },
        sourceId: { type: 'integer' },
        targetType: { type: 'string' },
        targetId: { type: 'integer' },
      },
      additionalProperties: false,
    },
    schema: z.object({
      sourceType: z.string().optional(),
      sourceId: z.number().int().positive().optional(),
      targetType: z.string().optional(),
      targetId: z.number().int().positive().optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({ route: 'relations', method: 'GET', query: input }),
  }),

  defineTool({
    name: 'create_relation',
    title: 'Create Entity Relation',
    description: 'Link two Tranvas entities across modules (e.g. sourceType="habit", targetType="goal").',
    module: 'relations',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        sourceType: { type: 'string', description: 'Source entity type (habit, task, goal, journal, job, etc.).' },
        sourceId: { type: 'integer' },
        targetType: { type: 'string' },
        targetId: { type: 'integer' },
      },
      required: ['sourceType', 'sourceId', 'targetType', 'targetId'],
      additionalProperties: false,
    },
    schema: z.object({
      sourceType: z.string().min(1).max(50),
      sourceId: z.number().int().positive(),
      targetType: z.string().min(1).max(50),
      targetId: z.number().int().positive(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({ route: 'relations', method: 'POST', body: input }),
  }),

  // --------------------------------------------------------------------------
  // 1. PLANNER MODULE
  // --------------------------------------------------------------------------
  defineTool({
    name: 'list_planner_tasks',
    title: 'List Planner Tasks',
    description:
      'List Daily Planner tasks in ONE call filtered by date (YYYY-MM-DD) or period (YYYY-MM, YYYY, or "all"). For multi-day or multi-month overviews, pass month="YYYY" or "all" — NEVER loop day-by-day or month-by-month.',
    module: 'planner',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD' },
        month: { type: 'string', description: 'YYYY-MM, YYYY, or all' },
      },
      additionalProperties: false,
    },
    schema: z.object({
      date: DateStr.optional(),
      month: MonthOrYearOrAll.optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({
        route: 'planner-tasks',
        method: 'GET',
        query: {
          date: input.date,
          month: input.month || (!input.date ? currentMonthStr() : undefined),
        },
      }),
  }),

  defineTool({
    name: 'create_planner_task',
    title: 'Create Planner Task',
    description: 'Create a new task in the Daily Planner with optional timebox and Eisenhower quadrant type (1=Do First, 2=Schedule, 3=Delegate, 4=Eliminate).',
    module: 'planner',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        startTime: { type: 'string', description: 'HH:MM (24-hour)' },
        endTime: { type: 'string', description: 'HH:MM (24-hour)' },
        notes: { type: 'string' },
        type: { type: 'integer', minimum: 1, maximum: 4, description: '1-4 quadrant type (default 1).' },
        isCompleted: { type: 'boolean' },
      },
      required: ['title', 'date'],
      additionalProperties: false,
    },
    schema: z
      .object({
        title: z.string().min(1).max(255),
        date: DateStr,
        startTime: TimeStr.optional(),
        endTime: TimeStr.optional(),
        notes: z.string().max(4000).optional(),
        type: z.number().int().min(1).max(4).optional(),
        isCompleted: z.boolean().optional(),
      })
      .refine((d) => !d.startTime || !d.endTime || d.startTime < d.endTime, {
        message: 'startTime must be before endTime',
        path: ['endTime'],
      }),
    handler: async (input, _ctx, callApi) =>
      callApi({ route: 'planner-tasks', method: 'POST', body: input }),
  }),

  defineTool({
    name: 'update_planner_task',
    title: 'Update Planner Task',
    description: 'Update or complete an existing Daily Planner task by ID.',
    module: 'planner',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        title: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        startTime: { type: 'string', description: 'HH:MM or empty string to clear' },
        endTime: { type: 'string', description: 'HH:MM or empty string to clear' },
        notes: { type: 'string' },
        type: { type: 'integer', minimum: 1, maximum: 4 },
        isCompleted: { type: 'boolean' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    schema: z.object({
      id: z.number().int().positive(),
      title: z.string().min(1).max(255).optional(),
      date: DateStr.optional(),
      startTime: z.union([TimeStr, z.literal('')]).optional(),
      endTime: z.union([TimeStr, z.literal('')]).optional(),
      notes: z.string().max(4000).optional(),
      type: z.number().int().min(1).max(4).optional(),
      isCompleted: z.boolean().optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const { id, ...body } = input;
      return callApi({ route: 'planner-tasks', method: 'PUT', query: { id }, body });
    },
  }),

  defineTool({
    name: 'get_planner_daily',
    title: 'Get Planner Daily Log',
    description: 'Get daily notes, water glasses, meals, and brain-dump inbox for a specific date.',
    module: 'planner',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (defaults to today UTC).' },
      },
      additionalProperties: false,
    },
    schema: z.object({ date: DateStr.optional() }),
    handler: async (input, _ctx, callApi) =>
      callApi({ route: 'planner-daily', method: 'GET', query: { date: input.date || todayIsoDate() } }),
  }),

  defineTool({
    name: 'update_planner_daily',
    title: 'Update Planner Daily Log',
    description: 'Safely update daily notes, water glasses, meals, or inbox items for a date without wiping omitted fields.',
    module: 'planner',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD' },
        notes: { type: 'string' },
        waterGlasses: { type: 'integer', minimum: 0, maximum: 50 },
        meals: { type: 'object' },
        inbox: { type: 'array', items: { type: 'object' } },
      },
      required: ['date'],
      additionalProperties: false,
    },
    schema: z.object({
      date: DateStr,
      notes: z.string().max(20000).optional(),
      waterGlasses: z.number().int().min(0).max(50).optional(),
      meals: z.record(z.string(), z.unknown()).optional(),
      inbox: z.array(z.unknown()).optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const existing = await callApi<{
        notes?: string | null;
        waterGlasses?: number;
        meals?: unknown;
        inbox?: unknown;
      }>({ route: 'planner-daily', method: 'GET', query: { date: input.date } });

      const merged = {
        date: input.date,
        notes: input.notes !== undefined ? input.notes : existing?.notes ?? '',
        waterGlasses:
          input.waterGlasses !== undefined ? input.waterGlasses : existing?.waterGlasses ?? 0,
        meals: input.meals !== undefined ? input.meals : existing?.meals ?? null,
        inbox: input.inbox !== undefined ? input.inbox : existing?.inbox ?? null,
      };
      return callApi({ route: 'planner-daily', method: 'PUT', body: merged });
    },
  }),

  // --------------------------------------------------------------------------
  // 2. HABITS MODULE
  // --------------------------------------------------------------------------
  defineTool({
    name: 'list_habits',
    title: 'List Habits',
    description:
      'List habits and all completion logs in ONE call for a period (YYYY-MM, full year YYYY, or "all"). Pass period="YYYY" or "all" (and archived="all") instead of looping month-by-month.',
    module: 'habits',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        period: { type: 'string', description: 'YYYY-MM, YYYY, or all (defaults to current month).' },
        archived: { type: 'string', enum: ['false', 'true', 'all'] },
      },
      additionalProperties: false,
    },
    schema: z.object({
      period: MonthOrYearOrAll.optional(),
      archived: z.enum(['false', 'true', 'all']).optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({
        route: 'habits',
        method: 'GET',
        query: {
          period: input.period || currentMonthStr(),
          archived: input.archived || 'false',
        },
      }),
  }),

  defineTool({
    name: 'create_habit',
    title: 'Create Habit',
    description: 'Create a new habit for a month period (YYYY-MM).',
    module: 'habits',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        period: { type: 'string', description: 'YYYY-MM (defaults to current month).' },
        color: { type: 'string', description: 'Hex color e.g. #10b981' },
        icon: { type: 'string', description: 'Emoji or icon name' },
        monthlyTarget: { type: 'integer', minimum: 1, maximum: 31 },
        status: { type: 'string' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    schema: z.object({
      name: z.string().min(1).max(120),
      period: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      color: z.string().min(1).max(32).optional(),
      icon: z.string().max(32).optional(),
      monthlyTarget: z.number().int().min(1).max(31).optional(),
      status: z.string().max(200).optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({
        route: 'habits',
        method: 'POST',
        body: {
          name: input.name,
          period: input.period || currentMonthStr(),
          color: input.color || '#10b981',
          icon: input.icon || '🌱',
          monthlyTarget: input.monthlyTarget ?? 20,
          status: input.status || 'active',
        },
      }),
  }),

  defineTool({
    name: 'update_habit',
    title: 'Update Habit',
    description: 'Update metadata or archive state of a habit by ID.',
    module: 'habits',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        habitId: { type: 'integer' },
        name: { type: 'string' },
        color: { type: 'string' },
        icon: { type: 'string' },
        monthlyTarget: { type: 'integer', minimum: 0, maximum: 31 },
        isArchived: { type: 'boolean' },
        status: { type: 'string' },
      },
      required: ['habitId'],
      additionalProperties: false,
    },
    schema: z.object({
      habitId: z.number().int().positive(),
      name: z.string().min(1).max(120).optional(),
      color: z.string().max(32).optional(),
      icon: z.string().max(32).optional(),
      monthlyTarget: z.number().int().min(0).max(31).optional(),
      isArchived: z.boolean().optional(),
      status: z.string().max(200).optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const { habitId, ...body } = input;
      return callApi({ route: 'habits', method: 'PUT', query: { habitId }, body });
    },
  }),

  defineTool({
    name: 'log_habit',
    title: 'Log Habit Check-in',
    description: 'Check in a habit for a specific date (YYYY-MM-DD) with status completed, skipped, rest, failed, or empty.',
    module: 'habits',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        habitId: { type: 'integer' },
        date: { type: 'string', description: 'YYYY-MM-DD (defaults to today UTC).' },
        status: { type: 'string', enum: ['completed', 'skipped', 'rest', 'failed', 'empty'] },
        notes: { type: 'string' },
      },
      required: ['habitId', 'status'],
      additionalProperties: false,
    },
    schema: z.object({
      habitId: z.number().int().positive(),
      date: DateStr.optional(),
      status: z.enum(['completed', 'skipped', 'rest', 'failed', 'empty']),
      notes: z.string().max(1000).optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({
        route: 'habits',
        method: 'POST',
        query: { habitId: input.habitId, action: 'logs' },
        body: {
          date: input.date || todayIsoDate(),
          status: input.status,
          notes: input.notes,
        },
      }),
  }),

  // --------------------------------------------------------------------------
  // 3. FINANCE MODULE
  // --------------------------------------------------------------------------
  defineTool({
    name: 'get_finance_summary',
    title: 'Get Finance Summary',
    description:
      'Compute income, expenses, net cashflow, budget utilization, savings progress, and total assets in ONE call for a month (YYYY-MM), full year (YYYY), or "all".',
    module: 'finance',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'YYYY-MM, full year YYYY, or "all" (defaults to current month).' },
      },
      additionalProperties: false,
    },
    schema: z.object({
      month: MonthOrYearOrAll.optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const month = input.month || currentMonthStr();
      const [transactions, budgets, savings, assets] = await Promise.all([
        callApi<Array<{ amount?: number; type?: string; category?: string }>>({
          route: 'finance-transactions',
          query: { month },
        }),
        callApi<Array<{ id?: number; category?: string; limitAmount?: number; month?: string }>>({
          route: 'finance-budgets',
          query: { month },
        }),
        callApi<Array<{ id?: number; title?: string; targetAmount?: number; currentAmount?: number }>>({
          route: 'finance-savings',
        }),
        callApi<Array<{ id?: number; name?: string; value?: number }>>({
          route: 'finance-assets',
        }),
      ]);
      return computeFinanceSummary(transactions, budgets, savings, assets, month);
    },
  }),

  defineTool({
    name: 'list_finance_transactions',
    title: 'List Finance Transactions',
    description:
      'List income and expense transactions in ONE call. For multiple months or full-year analysis, ALWAYS pass a 4-digit year (e.g. "2026") or "all" in a single call — NEVER call this tool repeatedly month-by-month.',
    module: 'finance',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        month: { type: 'string', description: 'YYYY-MM, full year YYYY (e.g. "2026"), or "all" — use YYYY or "all" to avoid repeated month calls.' },
        type: { type: 'string', enum: ['income', 'expense'] },
        category: { type: 'string' },
      },
      additionalProperties: false,
    },
    schema: z.object({
      month: MonthOrYearOrAll.optional(),
      type: z.enum(['income', 'expense']).optional(),
      category: z.string().optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const txs = await callApi<Array<{ type?: string; category?: string }>>({
        route: 'finance-transactions',
        query: { month: input.month || currentMonthStr() },
      });
      return (Array.isArray(txs) ? txs : []).filter((tx) => {
        if (input.type && tx.type !== input.type) return false;
        if (input.category && String(tx.category || '').toLowerCase() !== input.category.toLowerCase()) {
          return false;
        }
        return true;
      });
    },
  }),

  defineTool({
    name: 'create_finance_transaction',
    title: 'Create Finance Transaction',
    description: 'Record a new income or expense transaction.',
    module: 'finance',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        amount: { type: 'number', exclusiveMinimum: 0 },
        type: { type: 'string', enum: ['income', 'expense'] },
        category: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD (defaults to today UTC).' },
        notes: { type: 'string' },
      },
      required: ['title', 'amount', 'type', 'category'],
      additionalProperties: false,
    },
    schema: z.object({
      title: z.string().min(1).max(200),
      amount: z.number().positive(),
      type: z.enum(['income', 'expense']),
      category: z.string().min(1).max(100),
      date: DateStr.optional(),
      notes: z.string().max(1000).optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({
        route: 'finance-transactions',
        method: 'POST',
        body: { ...input, date: input.date || todayIsoDate() },
      }),
  }),

  defineTool({
    name: 'update_finance_transaction',
    title: 'Update Finance Transaction',
    description: 'Update an existing finance transaction by ID.',
    module: 'finance',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        title: { type: 'string' },
        amount: { type: 'number', exclusiveMinimum: 0 },
        type: { type: 'string', enum: ['income', 'expense'] },
        category: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        notes: { type: 'string' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    schema: z.object({
      id: z.number().int().positive(),
      title: z.string().min(1).max(200).optional(),
      amount: z.number().positive().optional(),
      type: z.enum(['income', 'expense']).optional(),
      category: z.string().min(1).max(100).optional(),
      date: DateStr.optional(),
      notes: z.string().max(1000).optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const { id, ...body } = input;
      return callApi({ route: 'finance-transactions', method: 'PUT', query: { id }, body });
    },
  }),

  defineTool({
    name: 'list_finance_budgets',
    title: 'List Finance Budgets',
    description:
      'List category budgets in ONE call for a month (YYYY-MM), full year (YYYY), or "all". NEVER loop month-by-month.',
    module: 'finance',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: { month: { type: 'string', description: 'YYYY-MM, full year YYYY, or "all"' } },
      additionalProperties: false,
    },
    schema: z.object({ month: MonthOrYearOrAll.optional() }),
    handler: async (input, _ctx, callApi) =>
      callApi({ route: 'finance-budgets', query: { month: input.month || currentMonthStr() } }),
  }),

  defineTool({
    name: 'upsert_finance_budget',
    title: 'Create or Update Finance Budget',
    description: 'Create a new budget or update an existing budget when id is provided.',
    module: 'finance',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'Provide to update an existing budget.' },
        category: { type: 'string' },
        limitAmount: { type: 'number', exclusiveMinimum: 0 },
        month: { type: 'string', description: 'YYYY-MM (defaults to current month).' },
      },
      required: ['category', 'limitAmount'],
      additionalProperties: false,
    },
    schema: z.object({
      id: z.number().int().positive().optional(),
      category: z.string().min(1).max(100),
      limitAmount: z.number().positive(),
      month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const month = input.month || currentMonthStr();
      if (input.id) {
        return callApi({
          route: 'finance-budgets',
          method: 'PUT',
          body: { id: input.id, category: input.category, limitAmount: input.limitAmount, month },
        });
      }
      return callApi({
        route: 'finance-budgets',
        method: 'POST',
        body: { category: input.category, limitAmount: input.limitAmount, month },
      });
    },
  }),

  defineTool({
    name: 'list_finance_savings',
    title: 'List Savings Goals',
    description: 'List all finance savings buckets and their current vs target amounts.',
    module: 'finance',
    readOnly: true,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    handler: async (_input, _ctx, callApi) => callApi({ route: 'finance-savings' }),
  }),

  defineTool({
    name: 'upsert_finance_saving',
    title: 'Create or Update Savings Goal',
    description: 'Create a new savings goal or update an existing one when id is provided.',
    module: 'finance',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        title: { type: 'string' },
        targetAmount: { type: 'number', minimum: 0 },
        currentAmount: { type: 'number', minimum: 0 },
        icon: { type: 'string' },
        color: { type: 'string' },
      },
      additionalProperties: false,
    },
    schema: z.object({
      id: z.number().int().positive().optional(),
      title: z.string().min(1).max(120).optional(),
      targetAmount: z.number().nonnegative().optional(),
      currentAmount: z.number().nonnegative().optional(),
      icon: z.string().max(32).optional(),
      color: z.string().max(32).optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      if (input.id) {
        return callApi({ route: 'finance-savings', method: 'PUT', body: input });
      }
      if (!input.title || input.targetAmount === undefined) {
        throw new Error('title and targetAmount are required when creating a savings goal');
      }
      return callApi({
        route: 'finance-savings',
        method: 'POST',
        body: { ...input, currentAmount: input.currentAmount ?? 0 },
      });
    },
  }),

  defineTool({
    name: 'list_finance_assets',
    title: 'List Finance Assets',
    description: 'List tracked wealth assets and their valuations.',
    module: 'finance',
    readOnly: true,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    handler: async (_input, _ctx, callApi) => callApi({ route: 'finance-assets' }),
  }),

  defineTool({
    name: 'list_finance_categories',
    title: 'List Finance Categories',
    description: 'List custom finance income/expense categories.',
    module: 'finance',
    readOnly: true,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    handler: async (_input, _ctx, callApi) => callApi({ route: 'finance-categories' }),
  }),

  defineTool({
    name: 'get_finance_yearly',
    title: 'Get Yearly Finance Stats',
    description:
      'Get 12-month income and expense aggregates, total savings, full category breakdowns (spentByCategory / incomeByCategory), and yearly transactions in ONE single call. Use this instead of calling list_finance_transactions across multiple months.',
    module: 'finance',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        year: { type: 'string', description: 'YYYY' },
        includeTransactions: {
          type: 'boolean',
          description: 'Include matching yearly transactions list (defaults to true, capped at 200 most recent rows).',
        },
      },
      additionalProperties: false,
    },
    schema: z.object({
      year: z.string().regex(/^\d{4}$/).optional(),
      includeTransactions: z.boolean().optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const year = input.year || String(new Date().getUTCFullYear());
      const includeTx = input.includeTransactions !== false;
      const [yearlyRes, txRes] = await Promise.allSettled([
        callApi<Record<string, unknown>>({ route: 'finance-yearly', query: { year } }),
        callApi<Array<{ amount?: number; type?: string; category?: string }>>({
          route: 'finance-transactions',
          query: { month: year },
        }),
      ]);

      const yearly = safeSettledValue(yearlyRes, {} as Record<string, unknown>);
      const txs = safeSettledValue(txRes, [] as Array<{ amount?: number; type?: string; category?: string }>);

      let totalIncome = 0;
      let totalExpense = 0;
      const spentByCategory: Record<string, number> = {};
      const incomeByCategory: Record<string, number> = {};

      for (const tx of txs.data) {
        const amt = Number(tx.amount || 0);
        const cat = tx.category || 'Uncategorized';
        if (tx.type === 'income') {
          totalIncome += amt;
          incomeByCategory[cat] = (incomeByCategory[cat] || 0) + amt;
        } else if (tx.type === 'expense') {
          totalExpense += amt;
          spentByCategory[cat] = (spentByCategory[cat] || 0) + amt;
        }
      }

      return {
        ...yearly.data,
        year,
        totalIncome,
        totalExpense,
        netCashflow: totalIncome - totalExpense,
        transactionCount: txs.data.length,
        spentByCategory,
        incomeByCategory,
        ...(includeTx ? { transactions: txs.data.slice(0, 200) } : {}),
        ...(yearly.error || txRes.status === 'rejected'
          ? { warning: yearly.error || txs.error }
          : {}),
      };
    },
  }),

  // --------------------------------------------------------------------------
  // 4. JOURNAL MODULE
  // --------------------------------------------------------------------------
  defineTool({
    name: 'list_journals',
    title: 'List Journal Entries',
    description:
      'List journal entries in ONE call filtered by month (YYYY-MM), full year (YYYY), or "all". Pass YYYY or "all" for multi-month requests instead of calling repeatedly.',
    module: 'journal',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: { month: { type: 'string', description: 'YYYY-MM, YYYY, or all' } },
      additionalProperties: false,
    },
    schema: z.object({ month: MonthOrYearOrAll.optional() }),
    handler: async (input, _ctx, callApi) =>
      callApi({ route: 'journals', query: { month: input.month || currentMonthStr() } }),
  }),

  defineTool({
    name: 'create_journal',
    title: 'Create Journal Entry',
    description: 'Create a new journal reflection entry with optional mood and moodScore (1-5).',
    module: 'journal',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (defaults to today UTC).' },
        title: { type: 'string' },
        content: { type: 'string' },
        mood: { type: 'string' },
        moodScore: { type: 'number', minimum: 1, maximum: 5 },
        isPinned: { type: 'boolean' },
      },
      required: ['content'],
      additionalProperties: false,
    },
    schema: z.object({
      date: DateStr.optional(),
      title: z.string().max(250).optional(),
      content: z.string().min(1).max(50000),
      mood: z.string().max(64).optional(),
      moodScore: z.number().min(1).max(5).optional(),
      isPinned: z.boolean().optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({
        route: 'journals',
        method: 'POST',
        body: {
          ...input,
          date: toRfc3339Date(input.date || todayIsoDate()),
        },
      }),
  }),

  defineTool({
    name: 'update_journal',
    title: 'Update Journal Entry',
    description: 'Update an existing journal entry by ID.',
    module: 'journal',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        title: { type: 'string' },
        content: { type: 'string' },
        mood: { type: 'string' },
        moodScore: { type: 'number', minimum: 1, maximum: 5 },
        isPinned: { type: 'boolean' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    schema: z.object({
      id: z.number().int().positive(),
      date: DateStr.optional(),
      title: z.string().max(250).optional(),
      content: z.string().max(50000).optional(),
      mood: z.string().max(64).optional(),
      moodScore: z.number().min(1).max(5).optional(),
      isPinned: z.boolean().optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const { id, ...body } = input;
      return callApi({
        route: 'journals',
        method: 'PUT',
        query: { id },
        body: body.date ? { ...body, date: toRfc3339Date(body.date) } : body,
      });
    },
  }),

  // --------------------------------------------------------------------------
  // 5. GOALS MODULE
  // --------------------------------------------------------------------------
  defineTool({
    name: 'list_goals',
    title: 'List Goals',
    description:
      'List ALL goals with nested milestones in ONE single call (omit status to get active, completed, paused, failed, and cancelled together). Never call once per status.',
    module: 'goals',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['active', 'completed', 'paused', 'failed', 'cancelled'] },
      },
      additionalProperties: false,
    },
    schema: z.object({
      status: z.enum(['active', 'completed', 'paused', 'failed', 'cancelled']).optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const goals = await callApi<Array<{ status?: string }>>({ route: 'goals' });
      const list = Array.isArray(goals) ? goals : [];
      return input.status ? list.filter((g) => g.status === input.status) : list;
    },
  }),

  defineTool({
    name: 'create_goal',
    title: 'Create Goal',
    description: 'Create a new strategic goal with optional target value, dates, priority, and initial milestones.',
    module: 'goals',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        category: { type: 'string' },
        type: { type: 'string', description: 'milestones, numeric, currency, boolean, daily, weekly, monthly, quarterly, yearly' },
        targetValue: { type: 'number' },
        currentValue: { type: 'number' },
        startDate: { type: 'string', description: 'YYYY-MM-DD' },
        endDate: { type: 'string', description: 'YYYY-MM-DD' },
        priority: { type: 'string', enum: ['vital', 'important', 'optional'] },
        reward: { type: 'string' },
        color: { type: 'string' },
        milestones: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              completed: { type: 'boolean' },
            },
            required: ['title'],
          },
        },
      },
      required: ['title'],
      additionalProperties: false,
    },
    schema: z.object({
      title: z.string().min(1).max(200),
      category: z.string().max(100).optional(),
      type: z.string().max(50).optional(),
      targetValue: z.number().optional(),
      currentValue: z.number().optional(),
      startDate: DateStr.optional(),
      endDate: DateStr.optional(),
      priority: z.enum(['vital', 'important', 'optional']).optional(),
      reward: z.string().max(255).optional(),
      color: z.string().max(32).optional(),
      milestones: z
        .array(
          z.object({
            title: z.string().min(1).max(200),
            completed: z.boolean().optional(),
          })
        )
        .optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({ route: 'goals', method: 'POST', body: input }),
  }),

  defineTool({
    name: 'update_goal',
    title: 'Update Goal',
    description: 'Update progress, status (active/completed/paused/failed/cancelled), dates, or metadata of a goal by ID.',
    module: 'goals',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        title: { type: 'string' },
        category: { type: 'string' },
        targetValue: { type: 'number' },
        currentValue: { type: 'number' },
        startDate: { type: 'string', description: 'YYYY-MM-DD' },
        endDate: { type: 'string', description: 'YYYY-MM-DD' },
        status: { type: 'string', enum: ['active', 'completed', 'paused', 'failed', 'cancelled'] },
        priority: { type: 'string', enum: ['vital', 'important', 'optional'] },
        reward: { type: 'string' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    schema: z.object({
      id: z.number().int().positive(),
      title: z.string().min(1).max(200).optional(),
      category: z.string().max(100).optional(),
      targetValue: z.number().optional(),
      currentValue: z.number().optional(),
      startDate: DateStr.optional(),
      endDate: DateStr.optional(),
      status: z.enum(['active', 'completed', 'paused', 'failed', 'cancelled']).optional(),
      priority: z.enum(['vital', 'important', 'optional']).optional(),
      reward: z.string().max(255).optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const { id, ...body } = input;
      return callApi({ route: 'goals', method: 'PUT', query: { id }, body });
    },
  }),

  defineTool({
    name: 'add_goal_milestone',
    title: 'Add Goal Milestone',
    description: 'Add a new milestone checklist item to a goal.',
    module: 'goals',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        goalId: { type: 'integer' },
        title: { type: 'string' },
        completed: { type: 'boolean' },
        order: { type: 'integer' },
      },
      required: ['goalId', 'title'],
      additionalProperties: false,
    },
    schema: z.object({
      goalId: z.number().int().positive(),
      title: z.string().min(1).max(200),
      completed: z.boolean().optional(),
      order: z.number().int().min(0).optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({
        route: 'goals-milestones',
        method: 'POST',
        query: { goalId: input.goalId, id: input.goalId },
        body: { title: input.title, completed: input.completed ?? false, order: input.order ?? 0 },
      }),
  }),

  defineTool({
    name: 'update_goal_milestone',
    title: 'Update Goal Milestone',
    description: 'Update or complete a goal milestone.',
    module: 'goals',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        goalId: { type: 'integer' },
        milestoneId: { type: 'integer' },
        title: { type: 'string' },
        completed: { type: 'boolean' },
        order: { type: 'integer' },
      },
      required: ['goalId', 'milestoneId'],
      additionalProperties: false,
    },
    schema: z.object({
      goalId: z.number().int().positive(),
      milestoneId: z.number().int().positive(),
      title: z.string().min(1).max(200).optional(),
      completed: z.boolean().optional(),
      order: z.number().int().min(0).optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const { goalId, milestoneId, ...body } = input;
      return callApi({
        route: 'goals-milestones',
        method: 'PUT',
        query: { goalId, id: goalId, milestoneId },
        body,
      });
    },
  }),

  // --------------------------------------------------------------------------
  // 6. JOBS MODULE
  // --------------------------------------------------------------------------
  defineTool({
    name: 'list_jobs',
    title: 'List Job Applications',
    description: 'List all job applications in the Career & Job Pipeline.',
    module: 'jobs',
    readOnly: true,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    handler: async (_input, _ctx, callApi) => callApi({ route: 'jobs' }),
  }),

  defineTool({
    name: 'create_job',
    title: 'Create Job Application',
    description: 'Add a new job application to the career pipeline.',
    module: 'jobs',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        company: { type: 'string' },
        status: { type: 'string', description: 'e.g. wishlist, applied, interview, offer, rejected' },
        salary: { type: 'number' },
        location: { type: 'string' },
        jobUrl: { type: 'string' },
        notes: { type: 'string' },
        appliedDate: { type: 'string', description: 'YYYY-MM-DD' },
      },
      required: ['title', 'company', 'status'],
      additionalProperties: false,
    },
    schema: z.object({
      title: z.string().min(1).max(200),
      company: z.string().min(1).max(200),
      status: z.string().min(1).max(60),
      salary: z.number().nonnegative().optional(),
      location: z.string().max(200).optional(),
      jobUrl: z.string().max(500).optional(),
      notes: z.string().max(10000).optional(),
      appliedDate: DateStr.optional(),
    }),
    handler: async (input, _ctx, callApi) => callApi({ route: 'jobs', method: 'POST', body: input }),
  }),

  defineTool({
    name: 'update_job',
    title: 'Update Job Application',
    description: 'Update stage, notes, salary, or details of a job application by ID.',
    module: 'jobs',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        title: { type: 'string' },
        company: { type: 'string' },
        status: { type: 'string' },
        salary: { type: 'number' },
        location: { type: 'string' },
        jobUrl: { type: 'string' },
        notes: { type: 'string' },
        appliedDate: { type: 'string', description: 'YYYY-MM-DD' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    schema: z.object({
      id: z.number().int().positive(),
      title: z.string().min(1).max(200).optional(),
      company: z.string().min(1).max(200).optional(),
      status: z.string().min(1).max(60).optional(),
      salary: z.number().nonnegative().optional(),
      location: z.string().max(200).optional(),
      jobUrl: z.string().max(500).optional(),
      notes: z.string().max(10000).optional(),
      appliedDate: DateStr.optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const { id, ...body } = input;
      return callApi({ route: 'jobs', method: 'PUT', query: { id }, body });
    },
  }),

  // --------------------------------------------------------------------------
  // 7. STUDY MODULE
  // --------------------------------------------------------------------------
  defineTool({
    name: 'list_study_courses',
    title: 'List Study Courses',
    description: 'List all courses in the Study Hub along with their attached archives.',
    module: 'study',
    readOnly: true,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    schema: z.object({}),
    handler: async (_input, _ctx, callApi) => callApi({ route: 'study-courses' }),
  }),

  defineTool({
    name: 'create_study_course',
    title: 'Create Study Course',
    description: 'Create a new course in the Study Hub.',
    module: 'study',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        courseName: { type: 'string' },
        semester: { type: 'integer', minimum: 1 },
        sks: { type: 'integer', minimum: 1 },
        grade: { type: 'string' },
      },
      required: ['courseName'],
      additionalProperties: false,
    },
    schema: z.object({
      courseName: z.string().min(1).max(200),
      semester: z.number().int().min(1).max(20).optional(),
      sks: z.number().int().min(1).max(24).optional(),
      grade: z.string().max(10).optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({
        route: 'study-courses',
        method: 'POST',
        body: { ...input, semester: input.semester ?? 1, sks: input.sks ?? 3 },
      }),
  }),

  defineTool({
    name: 'update_study_course',
    title: 'Update Study Course',
    description: 'Update an existing course in the Study Hub.',
    module: 'study',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        courseName: { type: 'string' },
        semester: { type: 'integer', minimum: 1 },
        sks: { type: 'integer', minimum: 1 },
        grade: { type: 'string' },
      },
      required: ['id', 'courseName'],
      additionalProperties: false,
    },
    schema: z.object({
      id: z.number().int().positive(),
      courseName: z.string().min(1).max(200),
      semester: z.number().int().min(1).max(20).optional(),
      sks: z.number().int().min(1).max(24).optional(),
      grade: z.string().max(10).optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({
        route: 'study-courses',
        method: 'PUT',
        body: { ...input, semester: input.semester ?? 1, sks: input.sks ?? 3 },
      }),
  }),

  defineTool({
    name: 'add_study_archive',
    title: 'Add Study Archive',
    description: 'Attach a study archive link or note reference to a course.',
    module: 'study',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        courseId: { type: 'integer' },
        meetingTag: { type: 'string', description: 'e.g. Week 1, Lecture 3' },
        type: { type: 'string', description: 'e.g. link, slide, note, video' },
        fileName: { type: 'string' },
        linkUrl: { type: 'string' },
      },
      required: ['courseId', 'meetingTag', 'type'],
      additionalProperties: false,
    },
    schema: z.object({
      courseId: z.number().int().positive(),
      meetingTag: z.string().min(1).max(100),
      type: z.string().min(1).max(50),
      fileName: z.string().max(255).optional(),
      linkUrl: z.string().max(1000).optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({ route: 'study-archives', method: 'POST', body: input }),
  }),

  // --------------------------------------------------------------------------
  // 8. CALENDAR MODULE
  // --------------------------------------------------------------------------
  defineTool({
    name: 'get_calendar_month',
    title: 'Get Unified Calendar',
    description:
      'Get unified calendar data (events, journals, plannerTasks, financeTransactions, habitLogs) in ONE call for YYYY-MM, full year YYYY, or "all". Pass YYYY or "all" instead of looping month-by-month.',
    module: 'calendar',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        period: { type: 'string', description: 'YYYY-MM, YYYY, or all (defaults to current month).' },
      },
      additionalProperties: false,
    },
    schema: z.object({ period: MonthOrYearOrAll.optional() }),
    handler: async (input, _ctx, callApi) =>
      callApi({ route: 'calendar', query: { period: input.period || currentMonthStr() } }),
  }),

  defineTool({
    name: 'create_calendar_event',
    title: 'Create Calendar Event',
    description: 'Create a new event on the Tranvas Calendar.',
    module: 'calendar',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        startDate: { type: 'string', description: 'YYYY-MM-DD' },
        endDate: { type: 'string', description: 'YYYY-MM-DD' },
        description: { type: 'string' },
        type: { type: 'string', description: 'e.g. event, deadline, meeting, reminder' },
        color: { type: 'string', description: 'Hex color e.g. #3b82f6' },
        isAllDay: { type: 'boolean' },
        startTime: { type: 'string', description: 'HH:MM (24-hour)' },
        endTime: { type: 'string', description: 'HH:MM (24-hour)' },
      },
      required: ['title', 'startDate'],
      additionalProperties: false,
    },
    schema: z.object({
      title: z.string().min(1).max(200),
      startDate: DateStr,
      endDate: DateStr.optional(),
      description: z.string().max(4000).optional(),
      type: z.string().max(50).optional(),
      color: z.string().max(32).optional(),
      isAllDay: z.boolean().optional(),
      startTime: TimeStr.optional(),
      endTime: TimeStr.optional(),
    }),
    handler: async (input, _ctx, callApi) =>
      callApi({
        route: 'calendar',
        method: 'POST',
        body: {
          title: input.title,
          description: input.description,
          type: input.type || 'event',
          color: input.color || '#3b82f6',
          isAllDay: input.isAllDay ?? !input.startTime,
          startDate: toRfc3339Date(input.startDate),
          endDate: input.endDate ? toRfc3339Date(input.endDate) : undefined,
          startTime: toRfc3339Time(input.startDate, input.startTime),
          endTime: toRfc3339Time(input.endDate || input.startDate, input.endTime),
        },
      }),
  }),

  defineTool({
    name: 'update_calendar_event',
    title: 'Update Calendar Event',
    description: 'Update an existing calendar event by ID.',
    module: 'calendar',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        title: { type: 'string' },
        startDate: { type: 'string', description: 'YYYY-MM-DD' },
        endDate: { type: 'string', description: 'YYYY-MM-DD' },
        description: { type: 'string' },
        type: { type: 'string' },
        color: { type: 'string' },
        isAllDay: { type: 'boolean' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    schema: z.object({
      id: z.number().int().positive(),
      title: z.string().min(1).max(200).optional(),
      startDate: DateStr.optional(),
      endDate: DateStr.optional(),
      description: z.string().max(4000).optional(),
      type: z.string().max(50).optional(),
      color: z.string().max(32).optional(),
      isAllDay: z.boolean().optional(),
    }),
    handler: async (input, _ctx, callApi) => {
      const { id, ...body } = input;
      return callApi({ route: 'calendar', method: 'PUT', query: { id }, body });
    },
  }),

  // --------------------------------------------------------------------------
  // 9. ANTI-LOOP BATCH TOOLS (ALL 8 MODULES IN ONE CALL)
  // --------------------------------------------------------------------------
  defineTool({
    name: 'batch_read',
    title: 'Batch Read Multiple Tools',
    description:
      'Execute up to 15 read-only Tranvas MCP tools across ANY of the 8 modules in ONE single call to avoid asking user permission multiple times. Only read-only tools are allowed.',
    module: 'overview',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        operations: {
          type: 'array',
          minItems: 1,
          maxItems: 15,
          items: {
            type: 'object',
            properties: {
              tool: { type: 'string', description: 'Read-only MCP tool name (e.g. list_goals, list_jobs, get_finance_yearly).' },
              arguments: { type: 'object', description: 'Arguments object for that tool.' },
            },
            required: ['tool'],
          },
        },
      },
      required: ['operations'],
      additionalProperties: false,
    },
    schema: z.object({
      operations: z
        .array(
          z.object({
            tool: z.string().min(1).max(80),
            arguments: z.record(z.string(), z.unknown()).optional(),
          })
        )
        .min(1)
        .max(15),
    }),
    handler: async (input, ctx, callApi) => {
      const results = await Promise.all(
        input.operations.map(async (op) => {
          if (op.tool === 'batch_read' || op.tool === 'batch_write') {
            return { tool: op.tool, isError: true, data: { error: 'Nested batch calls are not allowed' } };
          }
          const def = TOOL_MAP.get(op.tool);
          if (!def) {
            return { tool: op.tool, isError: true, data: { error: `Unknown tool: ${op.tool}` } };
          }
          if (!def.readOnly) {
            return {
              tool: op.tool,
              isError: true,
              data: { error: `Tool '${op.tool}' is a write tool; use batch_write instead` },
            };
          }
          const res = await executeMcpTool(op.tool, op.arguments ?? {}, ctx, callApi);
          return { tool: op.tool, isError: res.isError, data: res.data };
        })
      );
      return { count: results.length, results };
    },
  }),

  defineTool({
    name: 'batch_write',
    title: 'Batch Write Multiple Actions',
    description:
      'Execute up to 20 read or write Tranvas MCP operations across ANY of the 8 modules in ONE single call (e.g. check in multiple habits, create multiple planner tasks, or log multiple transactions together without repeated confirmation popups).',
    module: 'overview',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        operations: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              tool: { type: 'string', description: 'MCP tool name (e.g. log_habit, create_planner_task, create_finance_transaction).' },
              arguments: { type: 'object', description: 'Arguments object for that tool.' },
            },
            required: ['tool'],
          },
        },
      },
      required: ['operations'],
      additionalProperties: false,
    },
    schema: z.object({
      operations: z
        .array(
          z.object({
            tool: z.string().min(1).max(80),
            arguments: z.record(z.string(), z.unknown()).optional(),
          })
        )
        .min(1)
        .max(20),
    }),
    handler: async (input, ctx, callApi) => {
      const results: Array<{ tool: string; isError: boolean; data: unknown }> = [];
      for (const op of input.operations) {
        if (op.tool === 'batch_read' || op.tool === 'batch_write') {
          results.push({ tool: op.tool, isError: true, data: { error: 'Nested batch calls are not allowed' } });
          continue;
        }
        const res = await executeMcpTool(op.tool, op.arguments ?? {}, ctx, callApi);
        results.push({ tool: op.tool, isError: res.isError, data: res.data });
      }
      return { count: results.length, results };
    },
  }),
];

const TOOL_MAP = new Map<string, McpToolDef>(MCP_TOOLS.map((t) => [t.name, t]));

export function getVisibleTools(auth: McpAuthContext) {
  const canWrite = hasWriteScope(auth.scopes);
  return MCP_TOOLS.filter((tool) => canWrite || tool.readOnly).map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: {
      title: tool.title,
      readOnlyHint: tool.readOnly,
      destructiveHint: false,
      idempotentHint: tool.readOnly,
      openWorldHint: false,
    },
  }));
}

export async function executeMcpTool(
  toolName: string,
  rawArgs: unknown,
  auth: McpAuthContext,
  callApi: McpApiCaller
): Promise<{ isError: boolean; data: unknown; text: string }> {
  const tool = TOOL_MAP.get(toolName);
  if (!tool) {
    return {
      isError: true,
      data: { error: `Unknown tool: ${toolName}` },
      text: `Unknown tool: ${toolName}`,
    };
  }

  if (!tool.readOnly && !hasWriteScope(auth.scopes)) {
    const msg = `Insufficient scope: '${tool.name}' requires write permission. Create a read,write token in Settings -> AI Agent / MCP.`;
    return {
      isError: true,
      data: { error: msg },
      text: msg,
    };
  }

  const parsed = tool.schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
    const msg = `Invalid arguments for '${tool.name}': ${details}`;
    return {
      isError: true,
      data: { error: msg, issues: parsed.error.issues },
      text: msg,
    };
  }

  try {
    const result = await tool.handler(parsed.data, auth, callApi);
    return {
      isError: false,
      data: result,
      text: JSON.stringify(result, null, 2),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      isError: true,
      data: { error: msg },
      text: `Tool '${tool.name}' failed: ${msg}`,
    };
  }
}
