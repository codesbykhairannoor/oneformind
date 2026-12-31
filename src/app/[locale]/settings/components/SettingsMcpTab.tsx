'use client';

import React, { useState, useEffect, useCallback, useSyncExternalStore } from 'react';
import { useLocale } from 'next-intl';
import {
  Bot,
  Copy,
  Check,
  KeyRound,
  Plus,
  Trash2,
  ShieldAlert,
  Activity,
  Terminal,
  RefreshCw,
} from 'lucide-react';

interface ApiTokenItem {
  id: number;
  name: string;
  tokenPrefix: string;
  scopes: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface AuditLogItem {
  id: number;
  tokenId: number | null;
  method: string;
  route: string;
  action: string | null;
  statusCode: number | null;
  createdAt: string;
}

const MODULES_SUMMARY = [
  { id: 'planner', en: 'Planner', idLabel: 'Planner', descEn: 'Tasks, timeboxes, daily notes, water & meals', descId: 'Tugas, timebox, catatan harian, air & makan' },
  { id: 'habits', en: 'Habits', idLabel: 'Habits', descEn: 'Habit matrix, streaks & daily check-ins', descId: 'Matriks habit, streak & check-in harian' },
  { id: 'finance', en: 'Finance', idLabel: 'Finance', descEn: 'Cashflow, transactions, budgets, savings & assets', descId: 'Arus kas, transaksi, budget, tabungan & aset' },
  { id: 'journal', en: 'Journal', idLabel: 'Journal', descEn: 'Reflections, mood tracking & archives', descId: 'Refleksi, mood tracker & arsip' },
  { id: 'goals', en: 'Goals', idLabel: 'Goals', descEn: 'Goals, progress updates & milestones', descId: 'Target, progres & milestone' },
  { id: 'jobs', en: 'Jobs', idLabel: 'Jobs', descEn: 'Career pipeline & interview stages', descId: 'Pipeline karir & tahap interview' },
  { id: 'study', en: 'Study', idLabel: 'Study', descEn: 'Courses, credits & study archives', descId: 'Mata kuliah, SKS & arsip materi' },
  { id: 'calendar', en: 'Calendar', idLabel: 'Calendar', descEn: 'Unified timeline & events', descId: 'Timeline terpadu & event' },
];

const subscribeNoop = () => () => {};
const getClientEndpoint = () => `${window.location.origin}/api/mcp`;
const getServerEndpoint = () => 'https://tranvas.com/api/mcp';

export default function SettingsMcpTab() {
  const locale = useLocale();
  const isId = locale === 'id';

  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<'read' | 'read,write'>('read,write');
  const [expiresInDays, setExpiresInDays] = useState<string>('90');
  const [creating, setCreating] = useState(false);

  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [clientPreset, setClientPreset] = useState<'oauth' | 'antigravity' | 'http' | 'stdio'>('oauth');
  const endpointUrl = useSyncExternalStore(subscribeNoop, getClientEndpoint, getServerEndpoint);

  const loadTokensData = useCallback(async () => {
    const res = await fetch('/api/mcp/tokens?include=logs', { cache: 'no-store' });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || (isId ? 'Gagal memuat token MCP' : 'Failed to load MCP tokens'));
    }
    return {
      tokens: Array.isArray(data.tokens) ? (data.tokens as ApiTokenItem[]) : [],
      logs: Array.isArray(data.logs) ? (data.logs as AuditLogItem[]) : [],
    };
  }, [isId]);

  const fetchTokens = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await loadTokensData();
      setTokens(data.tokens);
      setLogs(data.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [loadTokensData]);

  useEffect(() => {
    let active = true;
    loadTokensData()
      .then((data) => {
        if (!active) return;
        setTokens(data.tokens);
        setLogs(data.logs);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadTokensData]);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    setNewlyCreatedToken(null);

    try {
      const res = await fetch('/api/mcp/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          scopes,
          expiresInDays: expiresInDays === 'never' ? null : Number(expiresInDays),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || (isId ? 'Gagal membuat token' : 'Failed to create token'));
      }
      setNewlyCreatedToken(data.rawToken);
      setName('');
      await fetchTokens();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: number) => {
    setRevokingId(id);
    setError(null);
    try {
      const res = await fetch(`/api/mcp/tokens?id=${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || (isId ? 'Gagal mencabut token' : 'Failed to revoke token'));
      }
      await fetchTokens();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRevokingId(null);
    }
  };

  const formatDate = (value: string | null) => {
    if (!value) return isId ? 'Tidak pernah' : 'Never';
    return new Date(value).toLocaleString(isId ? 'id-ID' : 'en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const tokenPlaceholder = newlyCreatedToken || 'trv_live_YOUR_TOKEN_HERE';

  const antigravityConfigJson = JSON.stringify(
    {
      mcpServers: {
        tranvas: {
          serverUrl: endpointUrl,
          headers: {
            Authorization: `Bearer ${tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2
  );

  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        tranvas: {
          url: endpointUrl,
          headers: {
            Authorization: `Bearer ${tokenPlaceholder}`,
          },
        },
      },
    },
    null,
    2
  );

  const stdioConfigJson = JSON.stringify(
    {
      mcpServers: {
        tranvas: {
          command: 'node',
          args: ['/path/to/tranvas/scripts/tranvas-mcp-stdio.mjs'],
          env: {
            TRANVAS_MCP_TOKEN: tokenPlaceholder,
            TRANVAS_MCP_URL: endpointUrl,
            TRANVAS_MCP_FALLBACK_URL: 'http://localhost:3000/api/mcp',
          },
        },
      },
    },
    null,
    2
  );

  const activeConfigSnippet =
    clientPreset === 'antigravity'
      ? antigravityConfigJson
      : clientPreset === 'stdio'
        ? stdioConfigJson
        : mcpConfigJson;

  const curlSnippet = `curl -X POST "${endpointUrl}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${tokenPlaceholder}" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'`;

  return (
    <div className="space-y-8 max-w-4xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-xs font-bold mb-3">
            <Bot size={14} />
            <span>MCP Streamable HTTP · OAuth 2.1 + PAT + stdio</span>
          </div>
          <h3 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {isId ? 'AI Agent & Koneksi MCP' : 'AI Agent & MCP Connection'}
          </h3>
          <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
            {isId
              ? 'Hubungkan Gemini Web, Claude, ChatGPT, Antigravity, Cursor, atau AI agent lain ke 8 tab Tranvas lewat OAuth 2.1 otomatis, token personal (PAT), atau bridge stdio.'
              : 'Connect Gemini Web, Claude, ChatGPT, Antigravity, Cursor, or any MCP client to all 8 Tranvas tabs via OAuth 2.1, personal tokens (PAT), or the universal stdio bridge.'}
          </p>
        </div>
        <button
          type="button"
          onClick={fetchTokens}
          className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-semibold transition-all"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          <span>{isId ? 'Muat Ulang' : 'Refresh'}</span>
        </button>
      </div>

      {/* Error banner */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm font-medium flex items-center gap-3">
          <ShieldAlert size={18} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Endpoint URL Card */}
      <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70">
        <p className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
          {isId ? 'URL Endpoint MCP Server' : 'MCP Server Endpoint URL'}
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <code className="flex-1 px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-mono text-slate-800 dark:text-slate-100 overflow-x-auto">
            {endpointUrl}
          </code>
          <button
            type="button"
            onClick={() => handleCopy(endpointUrl, 'endpoint')}
            className="shrink-0 px-4 py-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-bold flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
          >
            {copiedKey === 'endpoint' ? <Check size={16} /> : <Copy size={16} />}
            <span>{copiedKey === 'endpoint' ? (isId ? 'Tersalin' : 'Copied') : isId ? 'Salin' : 'Copy'}</span>
          </button>
        </div>
      </div>

      {/* Create Token Form */}
      <form
        onSubmit={handleCreate}
        className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/80 space-y-5"
      >
        <div className="flex items-center gap-2">
          <KeyRound size={18} className="text-indigo-600 dark:text-indigo-400" />
          <h4 className="text-base font-bold text-slate-900 dark:text-white">
            {isId ? 'Buat Token MCP Baru' : 'Generate New MCP Token'}
          </h4>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-1">
            <label className="block text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              {isId ? 'Nama Agent' : 'Token Name'}
            </label>
            <input
              type="text"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isId ? 'Misal: Claude Desktop' : 'e.g. Claude Desktop'}
              className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              {isId ? 'Hak Akses (Scope)' : 'Permissions (Scope)'}
            </label>
            <select
              value={scopes}
              onChange={(e) => setScopes(e.target.value as 'read' | 'read,write')}
              className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            >
              <option value="read,write">
                {isId ? 'Read & Write (Baca & Tulis 8 Tab)' : 'Read & Write (All 8 Tabs)'}
              </option>
              <option value="read">
                {isId ? 'Read Only (Hanya Baca)' : 'Read Only'}
              </option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              {isId ? 'Masa Berlaku' : 'Expiration'}
            </label>
            <select
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-white focus:ring-2 focus:ring-indigo-500 focus:outline-none"
            >
              <option value="30">{isId ? '30 hari' : '30 days'}</option>
              <option value="90">{isId ? '90 hari' : '90 days'}</option>
              <option value="365">{isId ? '1 tahun' : '1 year'}</option>
              <option value="never">{isId ? 'Tidak kedaluwarsa' : 'Never expire'}</option>
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={creating || !name.trim()}
          className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-sm shadow-md shadow-indigo-200 dark:shadow-none transition-all inline-flex items-center gap-2"
        >
          <Plus size={16} />
          <span>{creating ? (isId ? 'Membuat...' : 'Creating...') : isId ? 'Buat Token' : 'Generate Token'}</span>
        </button>
      </form>

      {/* One-time token reveal banner */}
      {newlyCreatedToken && (
        <div className="p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-300 dark:border-emerald-500/30 space-y-3">
          <div className="flex items-start gap-2.5 text-emerald-800 dark:text-emerald-200">
            <ShieldAlert size={18} className="shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-sm">
                {isId ? 'Simpan token ini sekarang — hanya ditampilkan sekali!' : 'Copy this token now — it will only be shown once!'}
              </p>
              <p className="text-xs opacity-90 mt-0.5">
                {isId
                  ? 'Kami hanya menyimpan hash SHA-256 token di database demi keamanan akun Anda.'
                  : 'For your security, only the SHA-256 hash of this token is stored in the database.'}
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <code className="flex-1 px-4 py-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-500/30 text-xs sm:text-sm font-mono text-emerald-900 dark:text-emerald-200 break-all">
              {newlyCreatedToken}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(newlyCreatedToken, 'newToken')}
              className="shrink-0 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              {copiedKey === 'newToken' ? <Check size={16} /> : <Copy size={16} />}
              <span>{copiedKey === 'newToken' ? (isId ? 'Tersalin' : 'Copied') : isId ? 'Salin Token' : 'Copy Token'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Client config snippets */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2">
            <Terminal size={18} className="text-slate-600 dark:text-slate-300" />
            <h4 className="text-base font-bold text-slate-900 dark:text-white">
              {isId ? 'Panduan Koneksi Multi-Client MCP' : 'Multi-Client MCP Connection Presets'}
            </h4>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'oauth', label: isId ? 'Gemini / Claude / ChatGPT Web' : 'Web AI (OAuth 2.1)' },
                { id: 'antigravity', label: 'Antigravity' },
                { id: 'http', label: 'Cursor / VS Code' },
                { id: 'stdio', label: 'Claude Desktop (stdio)' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setClientPreset(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                  clientPreset === tab.id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {clientPreset === 'oauth' ? (
          <div className="p-5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200/80 dark:border-indigo-500/30 space-y-3 text-sm text-slate-700 dark:text-slate-200">
            <p className="font-bold text-indigo-900 dark:text-indigo-200">
              {isId
                ? 'Koneksi Tanpa Copy Token (OAuth 2.1 + Dynamic Client Registration)'
                : 'Zero-Token Setup (OAuth 2.1 + Dynamic Client Registration)'}
            </p>
            <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm leading-relaxed">
              <li>
                {isId
                  ? 'Buka menu Custom Apps / Connectors di Gemini Web, Claude Web, atau ChatGPT Web.'
                  : 'Open Custom Apps / Connectors in Gemini Web, Claude Web, or ChatGPT Web.'}
              </li>
              <li>
                {isId ? 'Tempel URL MCP Server ini: ' : 'Paste this MCP Server URL: '}
                <code className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 font-mono text-indigo-700 dark:text-indigo-300">
                  {endpointUrl}
                </code>
              </li>
              <li>
                {isId
                  ? 'Pilih autentikasi OAuth — browser akan membuka layar persetujuan Tranvas (PKCE S256) dan otomatis membuat token revocable di daftar token di bawah.'
                  : 'Choose OAuth authentication — your browser opens the Tranvas consent screen (PKCE S256) and automatically creates a revocable token listed below.'}
              </li>
            </ol>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {clientPreset === 'antigravity'
                  ? isId
                    ? 'Tempel ke mcp_config.json Antigravity (memakai key serverUrl).'
                    : 'Paste into Antigravity mcp_config.json (uses native serverUrl key).'
                  : clientPreset === 'stdio'
                    ? isId
                      ? 'Untuk client stdio-only (Claude Desktop) sekaligus mendukung TRANVAS_MCP_FALLBACK_URL jika domain utama terblokir ISP.'
                      : 'For stdio-only clients (Claude Desktop) with automatic TRANVAS_MCP_FALLBACK_URL failover.'
                    : isId
                      ? 'Untuk Cursor, Windsurf, VS Code, atau client MCP Streamable HTTP lain.'
                      : 'For Cursor, Windsurf, VS Code, or any Streamable HTTP MCP client.'}
              </span>
              <button
                type="button"
                onClick={() => handleCopy(activeConfigSnippet, 'config')}
                className="shrink-0 text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
              >
                {copiedKey === 'config' ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedKey === 'config' ? (isId ? 'Tersalin' : 'Copied') : 'Copy JSON'}</span>
              </button>
            </div>
            <pre className="p-4 rounded-2xl bg-slate-950 text-slate-100 text-xs font-mono overflow-x-auto leading-relaxed">
              {activeConfigSnippet}
            </pre>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            {isId ? 'Uji Koneksi via cURL' : 'Quick Test via cURL'}
          </span>
          <button
            type="button"
            onClick={() => handleCopy(curlSnippet, 'curl')}
            className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
          >
            {copiedKey === 'curl' ? <Check size={14} /> : <Copy size={14} />}
            <span>{copiedKey === 'curl' ? (isId ? 'Tersalin' : 'Copied') : 'Copy cURL'}</span>
          </button>
        </div>
        <pre className="p-4 rounded-2xl bg-slate-950 text-emerald-300 text-xs font-mono overflow-x-auto leading-relaxed">
          {curlSnippet}
        </pre>
      </div>

      {/* Tokens List */}
      <div className="space-y-3">
        <h4 className="text-base font-bold text-slate-900 dark:text-white">
          {isId ? 'Daftar Token Anda' : 'Your MCP Tokens'}
        </h4>
        {loading ? (
          <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-700 text-sm text-slate-500 dark:text-slate-400">
            {isId ? 'Memuat token...' : 'Loading tokens...'}
          </div>
        ) : tokens.length === 0 ? (
          <div className="p-6 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-sm text-slate-500 dark:text-slate-400">
            {isId
              ? 'Belum ada token MCP. Buat token pertama Anda di atas untuk menghubungkan AI agent.'
              : 'No MCP tokens yet. Generate your first token above to connect an AI agent.'}
          </div>
        ) : (
          <div className="space-y-3">
            {tokens.map((tok) => {
              const isRevoked = Boolean(tok.revokedAt);
              const isWrite = tok.scopes.includes('write');
              return (
                <div
                  key={tok.id}
                  className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                    isRevoked
                      ? 'bg-slate-50/70 dark:bg-slate-800/30 border-slate-200/70 dark:border-slate-800 opacity-70'
                      : 'bg-white dark:bg-slate-900/50 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-slate-900 dark:text-white">
                        {tok.name}
                      </span>
                      <span
                        className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                          isWrite
                            ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {isWrite ? 'READ & WRITE' : 'READ ONLY'}
                      </span>
                      {isRevoked && (
                        <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                          {isId ? 'DICABUT' : 'REVOKED'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      {tok.tokenPrefix}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {isId ? 'Terakhir dipakai:' : 'Last used:'} {formatDate(tok.lastUsedAt)} ·{' '}
                      {isId ? 'Kedaluwarsa:' : 'Expires:'}{' '}
                      {tok.expiresAt ? formatDate(tok.expiresAt) : isId ? 'Tidak pernah' : 'Never'}
                    </p>
                  </div>

                  {!isRevoked && (
                    <button
                      type="button"
                      disabled={revokingId === tok.id}
                      onClick={() => handleRevoke(tok.id)}
                      className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      <Trash2 size={14} />
                      <span>{revokingId === tok.id ? '...' : isId ? 'Cabut' : 'Revoke'}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Connected 8 modules summary */}
      <div className="space-y-3">
        <h4 className="text-base font-bold text-slate-900 dark:text-white">
          {isId ? 'Cakupan 8 Modul Tranvas' : '8 Connected Tranvas Modules'}
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {MODULES_SUMMARY.map((mod) => (
            <div
              key={mod.id}
              className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/60"
            >
              <p className="font-bold text-sm text-slate-900 dark:text-white">
                {isId ? mod.idLabel : mod.en}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {isId ? mod.descId : mod.descEn}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Audit Logs */}
      {logs.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Activity size={18} className="text-slate-600 dark:text-slate-300" />
            <h4 className="text-base font-bold text-slate-900 dark:text-white">
              {isId ? 'Aktivitas AI Agent Terbaru' : 'Recent AI Agent Activity'}
            </h4>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase font-bold">
                <tr>
                  <th className="px-4 py-3">{isId ? 'Waktu' : 'Time'}</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Route</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((log) => (
                  <tr key={log.id} className="text-slate-700 dark:text-slate-300">
                    <td className="px-4 py-2.5 whitespace-nowrap">{formatDate(log.createdAt)}</td>
                    <td className="px-4 py-2.5 font-mono font-bold">{log.method}</td>
                    <td className="px-4 py-2.5 font-mono">{log.route}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{log.action || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
