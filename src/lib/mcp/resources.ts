import type { McpApiCaller, McpAuthContext } from './types';
import { currentMonthStr, executeMcpTool, todayIsoDate } from './tools';

export interface McpResourceDef {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
  read: (auth: McpAuthContext, callApi: McpApiCaller) => Promise<unknown>;
}

export const MCP_RESOURCES: McpResourceDef[] = [
  {
    uri: 'tranvas://overview/today',
    name: 'Today Workspace Overview',
    description: 'Snapshot across all 8 Tranvas modules for today.',
    mimeType: 'application/json',
    read: async (auth, callApi) => {
      const res = await executeMcpTool('get_workspace_overview', { date: todayIsoDate() }, auth, callApi);
      return res.data;
    },
  },
  {
    uri: 'tranvas://planner/today',
    name: 'Today Planner Tasks & Daily Log',
    description: 'Daily tasks, notes, water intake, meals, and inbox for today.',
    mimeType: 'application/json',
    read: async (_auth, callApi) => {
      const date = todayIsoDate();
      const [tasks, daily] = await Promise.all([
        callApi({ route: 'planner-tasks', query: { date } }),
        callApi({ route: 'planner-daily', query: { date } }),
      ]);
      return { date, tasks, daily };
    },
  },
  {
    uri: 'tranvas://habits/current',
    name: 'Current Month Habits Matrix',
    description: 'Active habits and check-in logs for the current month.',
    mimeType: 'application/json',
    read: async (_auth, callApi) =>
      callApi({ route: 'habits', query: { period: currentMonthStr(), archived: 'false' } }),
  },
  {
    uri: 'tranvas://finance/summary',
    name: 'Current Month Finance Summary',
    description: 'Monthly income, expenses, budgets, savings, and assets summary.',
    mimeType: 'application/json',
    read: async (auth, callApi) => {
      const res = await executeMcpTool('get_finance_summary', { month: currentMonthStr() }, auth, callApi);
      return res.data;
    },
  },
  {
    uri: 'tranvas://goals/active',
    name: 'Active Goals & Milestones',
    description: 'All active strategic goals and nested milestone checklists.',
    mimeType: 'application/json',
    read: async (auth, callApi) => {
      const res = await executeMcpTool('list_goals', { status: 'active' }, auth, callApi);
      return res.data;
    },
  },
  {
    uri: 'tranvas://calendar/month',
    name: 'Current Month Unified Calendar',
    description: 'Unified calendar combining events, tasks, journals, transactions, and habit logs.',
    mimeType: 'application/json',
    read: async (_auth, callApi) =>
      callApi({ route: 'calendar', query: { period: currentMonthStr() } }),
  },
];

export interface McpPromptDef {
  name: string;
  description: string;
  arguments: Array<{ name: string; description: string; required?: boolean }>;
  buildMessages: (args: Record<string, string>) => Array<{
    role: 'user';
    content: { type: 'text'; text: string };
  }>;
}

export const MCP_PROMPTS: McpPromptDef[] = [
  {
    name: 'daily_briefing',
    description: 'Generate a prioritized daily game plan across Planner, Habits, Goals, Finance, and Calendar.',
    arguments: [{ name: 'date', description: 'Optional date (YYYY-MM-DD)', required: false }],
    buildMessages: (args) => [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Call get_workspace_overview${args.date ? ` with date="${args.date}"` : ''} and prepare a concise, prioritized daily briefing covering: (1) top 3 Planner priorities, (2) Habits due today, (3) upcoming Calendar events, (4) active Goal next steps, and (5) any Finance/budget alerts.`,
        },
      },
    ],
  },
  {
    name: 'weekly_review',
    description: 'Review progress across tasks, habits, journals, and goals for the current period.',
    arguments: [{ name: 'month', description: 'Optional month (YYYY-MM)', required: false }],
    buildMessages: (args) => [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Review my Tranvas workspace for ${args.month || currentMonthStr()} using list_planner_tasks, list_habits, list_journals, and list_goals. Summarize wins, bottlenecks, mood patterns, and 3 concrete adjustments for next week.`,
        },
      },
    ],
  },
  {
    name: 'finance_checkup',
    description: 'Analyze monthly cashflow, spending categories, budgets, and savings momentum.',
    arguments: [{ name: 'month', description: 'Optional month (YYYY-MM)', required: false }],
    buildMessages: (args) => [
      {
        role: 'user',
        content: {
          type: 'text',
          text: `Call get_finance_summary and list_finance_transactions for ${args.month || currentMonthStr()}. Highlight net cashflow, any budgets above 80% utilization, top spending categories, and practical recommendations.`,
        },
      },
    ],
  },
];
