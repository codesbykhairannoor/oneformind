'use client';

import React, { useState } from 'react';
import { Bot, CheckCircle2, Lock, ShieldAlert, ShieldCheck, ExternalLink } from 'lucide-react';

interface OAuthAuthorizeClientProps {
  locale: string;
  clientName: string;
  redirectHost: string;
  userEmail: string | null;
  validationError: string | null;
  currentRelativePath: string;
  oauthParams: {
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    codeChallengeMethod: string;
    state: string;
    requestedScope: 'read' | 'read,write';
  };
}

export default function OAuthAuthorizeClient({
  locale,
  clientName,
  redirectHost,
  userEmail,
  validationError,
  currentRelativePath,
  oauthParams,
}: OAuthAuthorizeClientProps) {
  const isId = locale === 'id';
  const [scope, setScope] = useState<'read' | 'read,write'>(oauthParams.requestedScope);
  const [submitting, setSubmitting] = useState<'approve' | 'deny' | null>(null);
  const [error, setError] = useState<string | null>(validationError);

  const loginUrl = `${isId ? '/id/login' : '/login'}?next=${encodeURIComponent(currentRelativePath)}`;

  const handleDecision = async (decision: 'approve' | 'deny') => {
    setSubmitting(decision);
    setError(null);
    try {
      const res = await fetch('/api/oauth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: oauthParams.clientId,
          redirect_uri: oauthParams.redirectUri,
          code_challenge: oauthParams.codeChallenge,
          code_challenge_method: oauthParams.codeChallengeMethod,
          state: oauthParams.state,
          scope,
          decision,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.redirectTo) {
        throw new Error(
          data?.error ||
            (isId ? 'Gagal memproses otorisasi MCP.' : 'Failed to process MCP authorization.')
        );
      }
      window.location.assign(data.redirectTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-xs font-bold">
            <Bot size={14} />
            <span>Tranvas MCP · OAuth 2.1</span>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Lock size={12} />
            PKCE S256
          </span>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {isId ? `Hubungkan ${clientName} ke Tranvas?` : `Connect ${clientName} to Tranvas?`}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {isId
              ? 'Aplikasi AI ini meminta izin untuk terhubung ke workspace Tranvas Anda melalui Model Context Protocol (MCP).'
              : 'This AI application is requesting permission to connect to your Tranvas workspace via Model Context Protocol (MCP).'}
          </p>
        </div>

        {redirectHost && (
          <div className="px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 flex items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              {isId ? 'Tujuan Redirect' : 'Redirect Host'}
            </span>
            <span className="font-mono font-bold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 truncate">
              <ExternalLink size={12} className="shrink-0 text-indigo-500" />
              {redirectHost}
            </span>
          </div>
        )}

        {error && (
          <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm flex items-start gap-2.5">
            <ShieldAlert size={18} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {!validationError && !userEmail && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {isId
                ? 'Silakan masuk ke akun Tranvas Anda terlebih dahulu untuk melanjutkan persetujuan akses.'
                : 'Please sign in to your Tranvas account first to approve this connection.'}
            </p>
            <a
              href={loginUrl}
              className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm text-center block transition-colors"
            >
              {isId ? 'Masuk ke Tranvas' : 'Sign in to Tranvas'}
            </a>
          </div>
        )}

        {!validationError && userEmail && (
          <div className="space-y-5">
            <div className="px-4 py-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/30 flex items-center gap-2.5 text-sm text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 size={16} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate">
                {isId ? 'Masuk sebagai ' : 'Signed in as '}
                <strong>{userEmail}</strong>
              </span>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {isId ? 'Pilih Tingkat Akses (8 Tab Tranvas)' : 'Choose Access Level (All 8 Tabs)'}
              </p>

              <label
                className={`block p-3.5 rounded-2xl border cursor-pointer transition-colors ${
                  scope === 'read,write'
                    ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-500/10'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="radio"
                    name="scope"
                    value="read,write"
                    checked={scope === 'read,write'}
                    onChange={() => setScope('read,write')}
                    className="mt-1 accent-indigo-600"
                  />
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {isId ? 'Read & Write (Direkomendasikan)' : 'Read & Write (Recommended)'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {isId
                        ? 'AI dapat membaca serta menambah/memperbarui Planner, Habits, Finance, Journal, Goals, Jobs, Study, dan Calendar.'
                        : 'AI can read and create/update Planner, Habits, Finance, Journal, Goals, Jobs, Study, and Calendar.'}
                    </p>
                  </div>
                </div>
              </label>

              <label
                className={`block p-3.5 rounded-2xl border cursor-pointer transition-colors ${
                  scope === 'read'
                    ? 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-500/10'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="radio"
                    name="scope"
                    value="read"
                    checked={scope === 'read'}
                    onChange={() => setScope('read')}
                    className="mt-1 accent-indigo-600"
                  />
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {isId ? 'Read Only (Hanya Baca)' : 'Read Only'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {isId
                        ? 'AI hanya dapat membaca data dan membuat ringkasan tanpa mengubah data apa pun.'
                        : 'AI can only inspect data and summarize insights without making any edits.'}
                    </p>
                  </div>
                </div>
              </label>
            </div>

            <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck size={15} className="shrink-0 mt-0.5 text-indigo-500" />
              <span>
                {isId
                  ? 'Akses ini membuat token personal bernama "OAuth: ..." yang bisa Anda cabut kapan saja lewat Settings -> AI Agent / MCP.'
                  : 'This creates a revocable personal token named "OAuth: ..." that you can revoke anytime in Settings -> AI Agent / MCP.'}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => handleDecision('deny')}
                className="flex-1 py-3 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-bold text-sm transition-colors disabled:opacity-50"
              >
                {submitting === 'deny'
                  ? '...'
                  : isId
                    ? 'Tolak'
                    : 'Deny'}
              </button>
              <button
                type="button"
                disabled={submitting !== null}
                onClick={() => handleDecision('approve')}
                className="flex-1 py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm shadow-md shadow-indigo-200 dark:shadow-none transition-colors disabled:opacity-50"
              >
                {submitting === 'approve'
                  ? isId
                    ? 'Menghubungkan...'
                    : 'Authorizing...'
                  : isId
                    ? 'Izinkan Akses'
                    : 'Authorize'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
