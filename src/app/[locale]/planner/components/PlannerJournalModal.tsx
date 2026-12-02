'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useLocale } from 'next-intl';
import useSWR from 'swr';
import { Link } from '@/i18n/routing';
import {
    X, BookOpen, Sparkles, ArrowRight, Loader2,
    CheckCircle2, ExternalLink, AlertCircle
} from 'lucide-react';
import ModalPortal from '@/components/ModalPortal';
import { buildCleanPlannerJournalSummary, filterMonthActiveHabits } from '../utils/plannerJournalSummary';

const fetcher = (url: string) => fetch(url).then((r) => r.json());

interface PlannerJournalModalProps {
    isOpen: boolean;
    onClose: () => void;
    selectedDate: string;
    tasks: any[];
    habits: any[];
    notes: string;
    meals: { breakfast: string; lunch: string; dinner: string };
    waterGlasses: number;
    isHabitActive: boolean;
}

export default function PlannerJournalModal({
    isOpen,
    onClose,
    selectedDate,
    tasks,
    habits,
    notes,
    meals,
    waterGlasses,
    isHabitActive,
}: PlannerJournalModalProps) {
    const locale = useLocale();
    const isIndo = locale === 'id';

    const [journalMode, setJournalMode] = useState<'new' | 'existing'>('new');
    const [newTitle, setNewTitle] = useState('');
    const [mood, setMood] = useState<'awesome' | 'good' | 'okay' | 'sad' | 'angry'>('good');
    const [includeHabits, setIncludeHabits] = useState(true);
    const [summaryText, setSummaryText] = useState('');
    const [selectedJournalId, setSelectedJournalId] = useState<string>('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [successInfo, setSuccessInfo] = useState<{ message: string; journalId?: string | number } | null>(null);

    const { data: rawJournals, mutate: mutateJournals } = useSWR(
        isOpen ? '/api/journals' : null,
        fetcher
    );

    const existingJournals = useMemo(() => {
        if (!rawJournals || !Array.isArray(rawJournals)) return [];
        return rawJournals.map((j: any) => ({
            id: String(j.id),
            title: j.title || (isIndo ? 'Jurnal Tanpa Judul' : 'Untitled Journal'),
            content: j.content || '',
            date: j.date || j.created_at || '',
            mood: j.mood || 'good',
        }));
    }, [rawJournals, isIndo]);

    useEffect(() => {
        if (existingJournals.length > 0 && !selectedJournalId) {
            setSelectedJournalId(existingJournals[0].id);
        }
    }, [existingJournals, selectedJournalId]);

    const currentMonthPeriod = (selectedDate || new Date().toISOString().split('T')[0]).slice(0, 7);
    const activeMonthHabits = useMemo(
        () => filterMonthActiveHabits(habits, currentMonthPeriod),
        [habits, currentMonthPeriod]
    );

    const compiled = useMemo(
        () =>
            buildCleanPlannerJournalSummary({
                dateStr: selectedDate,
                isIndo,
                tasks,
                habits: activeMonthHabits,
                includeHabits: isHabitActive && includeHabits,
                isPlannerActive: true,
                isHabitActive,
                waterGlasses,
                meals,
                notes,
            }),
        [selectedDate, isIndo, tasks, activeMonthHabits, includeHabits, isHabitActive, waterGlasses, meals, notes]
    );

    useEffect(() => {
        if (!isOpen) return;
        setNewTitle(compiled.title);
        setMood(compiled.mood);
        setSummaryText(compiled.content);
        setErrorMsg(null);
        setSuccessInfo(null);
    }, [isOpen, selectedDate]);

    // Regenerate preview smoothly when user toggles includeHabits
    const handleToggleIncludeHabits = (checked: boolean) => {
        setIncludeHabits(checked);
        const nextCompiled = buildCleanPlannerJournalSummary({
            dateStr: selectedDate,
            isIndo,
            tasks,
            habits: activeMonthHabits,
            includeHabits: isHabitActive && checked,
            isPlannerActive: true,
            isHabitActive,
            waterGlasses,
            meals,
            notes,
        });
        setSummaryText(nextCompiled.content);
    };

    if (!isOpen) return null;

    const handleSync = async () => {
        setErrorMsg(null);
        const trimmedBody = summaryText.trim();
        if (!trimmedBody) {
            setErrorMsg(isIndo ? 'Isi refleksi masih kosong.' : 'Reflection content cannot be empty.');
            return;
        }

        setIsSubmitting(true);
        try {
            if (journalMode === 'new') {
                const res = await fetch('/api/journals', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        title: newTitle.trim() || compiled.title,
                        content: trimmedBody,
                        date: selectedDate ? `${selectedDate}T12:00:00.000Z` : new Date().toISOString(),
                        mood,
                        imagePath: '',
                        image_url: '',
                        aiSentiment: '',
                    }),
                });

                if (!res.ok) {
                    const errText = await res.text().catch(() => '');
                    throw new Error(errText || `HTTP ${res.status}`);
                }

                const created = await res.json().catch(() => null);
                await mutateJournals();
                setSuccessInfo({
                    message: isIndo ? 'Berhasil membuat entri jurnal baru!' : 'Successfully created a new journal entry!',
                    journalId: created?.id,
                });
            } else {
                if (!selectedJournalId) {
                    setErrorMsg(isIndo ? 'Pilih salah satu jurnal tujuan.' : 'Please select an existing journal entry.');
                    setIsSubmitting(false);
                    return;
                }

                const target = existingJournals.find((j) => j.id === selectedJournalId);
                if (!target) {
                    throw new Error(isIndo ? 'Jurnal pilihan tidak ditemukan.' : 'Selected journal not found.');
                }

                const cleanAppend = target.content.trim()
                    ? `${target.content.trim()}\n\n${trimmedBody}`
                    : trimmedBody;

                const res = await fetch(`/api/journals/${selectedJournalId}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        title: target.title,
                        content: cleanAppend,
                        mood: target.mood || mood,
                    }),
                });

                if (!res.ok) {
                    const errText = await res.text().catch(() => '');
                    throw new Error(errText || `HTTP ${res.status}`);
                }

                await mutateJournals();
                setSuccessInfo({
                    message: isIndo ? `Rekap berhasil ditambahkan ke "${target.title}"!` : `Recap successfully appended to "${target.title}"!`,
                    journalId: target.id,
                });
            }
        } catch (err: any) {
            setErrorMsg(
                isIndo
                    ? `Gagal mengirim ke jurnal (${err?.message || 'Kesalahan server'}).`
                    : `Failed to sync to journal (${err?.message || 'Server error'}).`
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    const moodOptions: { id: 'awesome' | 'good' | 'okay' | 'sad' | 'angry'; label: string }[] = [
        { id: 'awesome', label: isIndo ? '🔥 Hebat' : '🔥 Awesome' },
        { id: 'good', label: isIndo ? '😊 Baik' : '😊 Good' },
        { id: 'okay', label: isIndo ? '😐 Biasa' : '😐 Okay' },
        { id: 'sad', label: isIndo ? '🌧️ Lelah' : '🌧️ Low' },
    ];

    return (
        <ModalPortal>
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-5 bg-slate-950/70 backdrop-blur-md animate-in fade-in duration-200">
                <div
                    onClick={(e) => e.stopPropagation()}
                    className="relative w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
                >
                    {/* Header */}
                    <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/60 dark:bg-slate-900">
                        <div className="flex items-center gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center text-base shadow-md shrink-0">
                                🌙
                            </div>
                            <div className="min-w-0">
                                <h2 className="text-base font-black text-slate-900 dark:text-white truncate">
                                    {isIndo ? 'Kirim Rekap Planner ke Jurnal' : 'Send Planner Recap to Journal'}
                                </h2>
                                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                    {isIndo
                                        ? 'Pilih buat jurnal baru atau tempel ke jurnal yang sudah ada'
                                        : 'Choose to create a new journal entry or append to an existing one'}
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
                    <div className="p-5 sm:p-6 space-y-4 overflow-y-auto custom-scrollbar">
                        {/* Destination Mode Switcher */}
                        <div className="space-y-2">
                            <label className="text-[11px] font-black uppercase tracking-wider text-slate-400 block">
                                {isIndo ? 'Pilih Tujuan Jurnal' : 'Choose Journal Destination'}
                            </label>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <label
                                    className={`p-3 rounded-2xl border cursor-pointer transition flex items-start gap-2.5 ${
                                        journalMode === 'new'
                                            ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-500 shadow-sm'
                                            : 'bg-slate-50/60 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name="plannerJournalMode"
                                        checked={journalMode === 'new'}
                                        onChange={() => setJournalMode('new')}
                                        className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                                    />
                                    <div>
                                        <span className="text-xs font-black text-slate-800 dark:text-white block">
                                            {isIndo ? '🆕 Buat Jurnal Baru' : '🆕 Create New Journal'}
                                        </span>
                                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                                            {isIndo ? 'Simpan sebagai entri refleksi baru' : 'Saves as a brand new reflection entry'}
                                        </span>
                                    </div>
                                </label>

                                <label
                                    className={`p-3 rounded-2xl border cursor-pointer transition flex items-start gap-2.5 ${
                                        journalMode === 'existing'
                                            ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-500 shadow-sm'
                                            : 'bg-slate-50/60 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                                    }`}
                                >
                                    <input
                                        type="radio"
                                        name="plannerJournalMode"
                                        checked={journalMode === 'existing'}
                                        onChange={() => setJournalMode('existing')}
                                        className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                                    />
                                    <div>
                                        <span className="text-xs font-black text-slate-800 dark:text-white block">
                                            {isIndo ? '📚 Jurnal yang Sudah Ada' : '📚 Append to Existing'}
                                        </span>
                                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                                            {isIndo ? 'Tempelkan ke jurnal pilihanmu' : 'Appends cleanly to a chosen journal'}
                                        </span>
                                    </div>
                                </label>
                            </div>
                        </div>

                        {/* Destination Inputs */}
                        {journalMode === 'new' ? (
                            <div className="space-y-3 p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800">
                                <div className="space-y-1">
                                    <label className="text-[10px] font-black uppercase text-slate-400 block">
                                        {isIndo ? 'Judul Jurnal Baru' : 'New Journal Title'}
                                    </label>
                                    <input
                                        type="text"
                                        value={newTitle}
                                        onChange={(e) => setNewTitle(e.target.value)}
                                        className="w-full h-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500"
                                    />
                                </div>

                                <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] font-bold text-slate-400 mr-1">Mood:</span>
                                    {moodOptions.map((m) => (
                                        <button
                                            key={m.id}
                                            type="button"
                                            onClick={() => setMood(m.id)}
                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-black transition ${
                                                mood === m.id
                                                    ? 'bg-indigo-600 text-white'
                                                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                            }`}
                                        >
                                            {m.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-2 p-4 rounded-2xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800">
                                <label className="text-[10px] font-black uppercase text-slate-400 block">
                                    {isIndo ? 'Pilih Jurnal Tujuan' : 'Select Target Journal'}
                                </label>
                                {existingJournals.length > 0 ? (
                                    <select
                                        value={selectedJournalId}
                                        onChange={(e) => setSelectedJournalId(e.target.value)}
                                        className="w-full h-10 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 text-xs font-bold text-slate-800 dark:text-white outline-none focus:border-indigo-500 cursor-pointer"
                                    >
                                        <option value="">{isIndo ? '-- Pilih Entri Jurnal --' : '-- Select Journal Entry --'}</option>
                                        {existingJournals.map((j) => (
                                            <option key={j.id} value={j.id}>
                                                {j.date ? `${new Date(j.date).toLocaleDateString(isIndo ? 'id-ID' : 'en-US')} - ` : ''}
                                                {j.title}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-xs font-semibold">
                                        {isIndo
                                            ? 'Belum ada entri jurnal ditemukan. Gunakan opsi "Buat Jurnal Baru".'
                                            : 'No existing journals found yet. Choose "Create New Journal" instead.'}
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Habit Scope Control (Only this month's habits OR optional) */}
                        {isHabitActive && (
                            <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-800/50 cursor-pointer">
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <input
                                        type="checkbox"
                                        checked={includeHabits}
                                        onChange={(e) => handleToggleIncludeHabits(e.target.checked)}
                                        className="rounded text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <div className="min-w-0">
                                        <span className="text-xs font-black text-emerald-900 dark:text-emerald-200 block">
                                            {isIndo
                                                ? `Sertakan rekap kebiasaan bulan ini (${activeMonthHabits.length} habit aktif)`
                                                : `Include this month's habits recap (${activeMonthHabits.length} active)`}
                                        </span>
                                        <span className="text-[10px] text-emerald-700/80 dark:text-emerald-400/80 block">
                                            {isIndo
                                                ? 'Hanya menampilkan habit aktif bulan berjalan (tidak mencampur habit bulan lama/arsip).'
                                                : 'Only includes active habits for the selected month—never old or archived months.'}
                                        </span>
                                    </div>
                                </div>
                            </label>
                        )}

                        {/* Editable Clean Preview */}
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                                <label className="text-[11px] font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                    <BookOpen size={13} className="text-indigo-500" />
                                    <span>{isIndo ? 'Pratinjau Teks Rapi (Bisa Diedit)' : 'Clean Text Preview (Editable)'}</span>
                                </label>
                                <Link
                                    href={`/journal/write?source=planner&date=${selectedDate || ''}&includeHabits=${includeHabits ? '1' : '0'}`}
                                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
                                >
                                    <span>{isIndo ? 'Buka Editor Penuh' : 'Open Full Editor'}</span>
                                    <ExternalLink size={11} />
                                </Link>
                            </div>
                            <textarea
                                rows={8}
                                value={summaryText}
                                onChange={(e) => setSummaryText(e.target.value)}
                                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 leading-relaxed outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                        </div>

                        {errorMsg && (
                            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-2">
                                <AlertCircle size={15} className="shrink-0" />
                                <span>{errorMsg}</span>
                            </div>
                        )}

                        {successInfo && (
                            <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-between gap-3">
                                <span className="flex items-center gap-2">
                                    <CheckCircle2 size={16} className="shrink-0" />
                                    <span>{successInfo.message}</span>
                                </span>
                                <Link
                                    href={successInfo.journalId ? `/journal/write/${successInfo.journalId}` : '/journal'}
                                    onClick={onClose}
                                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black shrink-0 flex items-center gap-1"
                                >
                                    <span>{isIndo ? 'Buka Jurnal' : 'Open Journal'}</span>
                                    <ArrowRight size={12} />
                                </Link>
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="px-5 sm:px-6 py-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white transition"
                        >
                            {isIndo ? 'Tutup' : 'Close'}
                        </button>
                        <button
                            type="button"
                            onClick={handleSync}
                            disabled={isSubmitting || (journalMode === 'existing' && existingJournals.length === 0)}
                            className="h-10 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-md shadow-indigo-500/20 flex items-center gap-2 active:scale-95 transition disabled:opacity-50"
                        >
                            {isSubmitting ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                            <span>
                                {journalMode === 'new'
                                    ? (isIndo ? 'Simpan ke Jurnal Baru' : 'Save as New Journal')
                                    : (isIndo ? 'Konfirmasi & Kirim ke Jurnal' : 'Confirm & Sync to Journal')}
                            </span>
                        </button>
                    </div>
                </div>
            </div>
        </ModalPortal>
    );
}
