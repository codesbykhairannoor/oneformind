'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useLocale } from 'next-intl';
import {
    X, Clock, Calendar, AlertTriangle, RefreshCw,
    RotateCcw, CheckCircle2, Sparkles, Compass
} from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { GoalItem, calculateGoalProgress } from '../lib/goalPaceCalculator';

export type GoalOutcomeMode = 'extend' | 'fail';

interface GoalOutcomeModalProps {
    isOpen: boolean;
    mode: GoalOutcomeMode;
    goal: GoalItem | null;
    onClose: () => void;
    onConfirmExtend: (goal: GoalItem, newEndDate: string, reactivate: boolean) => Promise<void>;
    onConfirmFail: (goal: GoalItem, reason: string, duplicateRetry: boolean) => Promise<void>;
}

function addDaysToIso(baseIso: string, days: number): string {
    const [y, m, d] = baseIso.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, (d || 1) + days);
    const yy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
}

function getEndOfMonthIso(baseIso: string): string {
    const [y, m] = baseIso.split('-').map(Number);
    const dt = new Date(y, m || 1, 0);
    const yy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
}

export default function GoalOutcomeModal({
    isOpen,
    mode,
    goal,
    onClose,
    onConfirmExtend,
    onConfirmFail,
}: GoalOutcomeModalProps) {
    const locale = useLocale();
    const isIndo = locale === 'id';

    const todayStr = useMemo(() => {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }, []);

    // Extend state
    const [newEndDate, setNewEndDate] = useState('');
    const [reactivateGoal, setReactivateGoal] = useState(true);

    // Fail / Post-Mortem state
    const [failureReason, setFailureReason] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!isOpen || !goal) return;
        const base = goal.end_date && goal.end_date > todayStr ? goal.end_date : todayStr;
        setNewEndDate(addDaysToIso(base, 7));
        setReactivateGoal(goal.status !== 'active');
        setFailureReason(goal.failure_reason || '');
        setIsSubmitting(false);
    }, [isOpen, goal, todayStr]);

    if (!isOpen || !goal) return null;

    const progress = calculateGoalProgress(goal);
    const baseReference = goal.end_date && goal.end_date > todayStr ? goal.end_date : todayStr;

    const extendPresets = [
        { label: isIndo ? '+7 Hari' : '+7 Days', date: addDaysToIso(baseReference, 7) },
        { label: isIndo ? '+14 Hari' : '+14 Days', date: addDaysToIso(baseReference, 14) },
        { label: isIndo ? '+30 Hari' : '+30 Days', date: addDaysToIso(baseReference, 30) },
        { label: isIndo ? '+90 Hari' : '+90 Days', date: addDaysToIso(baseReference, 90) },
        { label: isIndo ? 'Akhir Bulan' : 'End of Month', date: getEndOfMonthIso(baseReference) },
    ];

    const reasonChips = isIndo
        ? [
            'Target waktu terlalu ketat',
            'Prioritas hidup berubah',
            'Ritme habit belum konsisten',
            'Ada kendala eksternal mendadak',
        ]
        : [
            'Timeline was too aggressive',
            'Priorities shifted',
            'Daily habit rhythm slipped',
            'Unexpected external blocker',
        ];

    const formatReadableDate = (iso?: string | null) => {
        if (!iso) return isIndo ? 'Belum ditentukan' : 'Not set';
        try {
            return new Date(iso).toLocaleDateString(isIndo ? 'id-ID' : 'en-US', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
            });
        } catch {
            return iso;
        }
    };

    const handleExtendSubmit = async () => {
        if (!newEndDate) return;
        setIsSubmitting(true);
        try {
            await onConfirmExtend(goal, newEndDate, reactivateGoal || goal.status !== 'active');
            onClose();
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleFailSubmit = async (duplicateRetry: boolean) => {
        setIsSubmitting(true);
        try {
            await onConfirmFail(goal, failureReason.trim(), duplicateRetry);
            onClose();
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <ModalPortal>
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4">
                <div
                    className="absolute inset-0 bg-slate-950/70 backdrop-blur-md transition-opacity"
                    onClick={onClose}
                />

                <div
                    onClick={(e) => e.stopPropagation()}
                    className="relative w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.25rem] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200"
                >
                    {/* Header */}
                    <div className="px-6 py-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900">
                        <div className="flex items-center gap-3 min-w-0">
                            <div
                                className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                                    mode === 'extend'
                                        ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400'
                                        : 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                                }`}
                            >
                                {mode === 'extend' ? <Clock size={19} /> : <AlertTriangle size={19} />}
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-base font-black text-slate-900 dark:text-white truncate">
                                    {mode === 'extend'
                                        ? (isIndo ? 'Perpanjang Tenggat Target' : 'Extend Goal Deadline')
                                        : (isIndo ? 'Tandai Belum Tercapai & Evaluasi' : 'Mark as Missed & Reflect')}
                                </h2>
                                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                                    {goal.icon || '🎯'} {goal.title} ({progress}%)
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                            aria-label={isIndo ? 'Tutup' : 'Close'}
                        >
                            <X size={18} />
                        </button>
                    </div>

                    {/* Body */}
                    {mode === 'extend' ? (
                        <div className="p-6 space-y-5">
                            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 flex items-center justify-between text-xs">
                                <span className="font-bold text-slate-500 dark:text-slate-400">
                                    {isIndo ? 'Tenggat Sebelumnya:' : 'Previous Deadline:'}
                                </span>
                                <span className="font-black font-mono text-slate-800 dark:text-slate-100">
                                    {formatReadableDate(goal.end_date)}
                                    {Boolean(goal.extension_count) && (
                                        <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400">
                                            {isIndo ? `Diperpanjang ${goal.extension_count}x` : `Extended ${goal.extension_count}x`}
                                        </span>
                                    )}
                                </span>
                            </div>

                            <div className="space-y-2">
                                <label className="text-[11px] font-black uppercase tracking-wider text-slate-400 block">
                                    {isIndo ? 'Perpanjang Cepat' : 'Quick Extend Presets'}
                                </label>
                                <div className="flex flex-wrap gap-2">
                                    {extendPresets.map((preset) => (
                                        <button
                                            key={preset.label}
                                            type="button"
                                            onClick={() => setNewEndDate(preset.date)}
                                            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                                                newEndDate === preset.date
                                                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
                                            }`}
                                        >
                                            {preset.label}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                    <Calendar size={13} className="text-indigo-500" />
                                    <span>{isIndo ? 'Tanggal Tenggat Baru' : 'New Target Deadline'}</span>
                                </label>
                                <input
                                    type="date"
                                    value={newEndDate}
                                    min={todayStr}
                                    onChange={(e) => setNewEndDate(e.target.value)}
                                    className="w-full h-11 px-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500/30"
                                />
                            </div>

                            {goal.status !== 'active' && (
                                <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={reactivateGoal}
                                        onChange={(e) => setReactivateGoal(e.target.checked)}
                                        className="rounded text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                                        {isIndo
                                            ? 'Aktifkan kembali target ini ke tab Sedang Berjalan'
                                            : 'Reactivate this goal back to In Progress'}
                                    </span>
                                </label>
                            )}

                            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white transition"
                                >
                                    {isIndo ? 'Batal' : 'Cancel'}
                                </button>
                                <button
                                    type="button"
                                    disabled={isSubmitting || !newEndDate}
                                    onClick={handleExtendSubmit}
                                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md shadow-indigo-500/20 flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50"
                                >
                                    <CheckCircle2 size={14} />
                                    <span>{isIndo ? 'Simpan Tenggat Baru' : 'Save New Deadline'}</span>
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="p-6 space-y-5">
                            <div className="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 flex items-start gap-2.5">
                                <Compass size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                                <p className="text-xs font-medium text-amber-900 dark:text-amber-200 leading-relaxed">
                                    {isIndo
                                        ? 'Target yang belum tercapai tetap menyimpan riwayat progres Anda di tab "Belum Tercapai"—bukan dihapus permanen—supaya Anda bisa belajar dari kendalanya atau mencoba ulang kapan saja.'
                                        : 'Missed goals stay archived with your progress history instead of vanishing—so you can log what got in the way or start a fresh retry anytime.'}
                                </p>
                            </div>

                            <div className="space-y-2">
                                <label className="text-[11px] font-black uppercase tracking-wider text-slate-400 block">
                                    {isIndo ? 'Pilih Alasan Cepat (Opsional)' : 'Quick Reflection Tags (Optional)'}
                                </label>
                                <div className="flex flex-wrap gap-1.5">
                                    {reasonChips.map((chip) => (
                                        <button
                                            key={chip}
                                            type="button"
                                            onClick={() => setFailureReason(chip)}
                                            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition ${
                                                failureReason === chip
                                                    ? 'bg-rose-600 text-white border-rose-600'
                                                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-rose-400'
                                            }`}
                                        >
                                            {chip}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="space-y-1.5">
                                <label className="text-[11px] font-black uppercase tracking-wider text-slate-400 block">
                                    {isIndo ? 'Evaluasi / Pelajaran yang Didapat (Post-Mortem)' : 'Post-Mortem / Key Lesson'}
                                </label>
                                <textarea
                                    rows={3}
                                    value={failureReason}
                                    onChange={(e) => setFailureReason(e.target.value)}
                                    placeholder={isIndo
                                        ? 'Apa kendala terbesarnya? Apa yang perlu diubah kalau dicoba lagi nanti?'
                                        : 'What blocked execution? What would you adjust on the next attempt?'}
                                    className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-rose-500/20"
                                />
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                                <button
                                    type="button"
                                    onClick={onClose}
                                    className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white transition text-center"
                                >
                                    {isIndo ? 'Batal' : 'Cancel'}
                                </button>
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                                    <button
                                        type="button"
                                        disabled={isSubmitting}
                                        onClick={() => handleFailSubmit(false)}
                                        className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md shadow-rose-500/20 flex items-center justify-center gap-1.5 transition active:scale-95 disabled:opacity-50"
                                    >
                                        <AlertTriangle size={14} />
                                        <span>{isIndo ? 'Tandai Belum Tercapai' : 'Archive as Missed'}</span>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={isSubmitting}
                                        onClick={() => handleFailSubmit(true)}
                                        className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md shadow-indigo-500/20 flex items-center justify-center gap-1.5 transition active:scale-95 disabled:opacity-50"
                                    >
                                        <RotateCcw size={14} />
                                        <span>{isIndo ? 'Arsipkan & Buat Ulang (+30 Hari)' : 'Archive & Retry (+30 Days)'}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </ModalPortal>
    );
}
