'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import { useLocale } from 'next-intl';
import {
    Target, Calendar, Award, Trash2, Edit3,
    ChevronRight, Zap, CheckCircle2, Sparkles, Star,
    Heart, DollarSign, Briefcase, GraduationCap, Users,
    Plane, Palette, Dumbbell, Music, Code, Camera, BookOpen,
    Gamepad2, ShieldAlert, Compass, Plus, Minus, Link2, Layers,
    FileText, Clock, PauseCircle, XCircle, MoreHorizontal, RotateCcw
} from 'lucide-react';
import MilestoneItem, { Milestone } from './MilestoneItem';
import {
    GoalItem,
    calculateGoalProgress,
    calculateGoalPace
} from '../lib/goalPaceCalculator';
import { useActiveModules } from '@/hooks/useActiveModules';

const fetcher = (url: string) => fetch(url).then(r => r.json());

export type { GoalItem };

interface GoalCardProps {
    goal: GoalItem;
    onEdit?: (goal: GoalItem) => void;
    onDelete?: (id: number | string) => void;
    onOpenNotes?: (goal: GoalItem) => void;
    onToggleMilestone?: (goal: GoalItem, m: Milestone) => void;
    onAddMilestone?: (goal: GoalItem) => void;
    onSaveMilestone?: (goal: GoalItem, data: Milestone) => void;
    onDeleteMilestone?: (goal: GoalItem, mId: number | string | null | undefined) => void;
    onCompleteGoal?: (goal: GoalItem) => void;
    onMarkAsActive?: (goal: GoalItem) => void;
    onPauseGoal?: (goal: GoalItem) => void;
    onExtendGoal?: (goal: GoalItem) => void;
    onFailGoal?: (goal: GoalItem) => void;
    onToggleNorthStar?: (goal: GoalItem) => void;
    onQuickIncrement?: (goal: GoalItem, delta: number) => void;
    onToggleHabitToday?: (habitId: number | string, currentDone: boolean) => void;
    isExplorer?: boolean;
    onOpenPreview?: () => void;
}

export default function GoalCard({
    goal,
    onEdit,
    onDelete,
    onOpenNotes,
    onToggleMilestone,
    onAddMilestone,
    onSaveMilestone,
    onDeleteMilestone,
    onCompleteGoal,
    onMarkAsActive,
    onPauseGoal,
    onExtendGoal,
    onFailGoal,
    onToggleNorthStar,
    onQuickIncrement,
    onToggleHabitToday,
    isExplorer,
    onOpenPreview
}: GoalCardProps) {
    const locale = useLocale();
    const isIndo = locale === 'id';
    const { isTabActive } = useActiveModules();
    const isHabitActive = isTabActive('habit');
    const isFinanceActive = isTabActive('finance');

    const [showDetails, setShowDetails] = useState(false);
    const [showStatusMenu, setShowStatusMenu] = useState(false);

    const progress = calculateGoalProgress(goal);
    const pace = calculateGoalPace(goal);
    const milestones = goal.milestones || [];
    const themeColor = goal.color || '#6366f1';

    const hasLinkedHabits = Boolean(goal.linked_habits && goal.linked_habits.length > 0);
    const hasMilestones = Boolean(milestones && milestones.length > 0);
    const isHabitDriven = goal.type === 'habit_frequency' || (hasLinkedHabits && !hasMilestones);
    const isMilestoneDriven = (goal.type === 'milestones' || (!goal.type && !isHabitDriven)) && goal.type !== 'numeric' && goal.type !== 'currency' && goal.type !== 'boolean';

    const formatDateDisplay = (dateStr?: string | null) => {
        if (!dateStr) return null;
        try {
            return new Date(dateStr).toLocaleDateString(isIndo ? 'id-ID' : 'en-US', {
                day: 'numeric',
                month: 'short'
            });
        } catch {
            return dateStr;
        }
    };

    const formatCurrency = (val?: number, currency = 'IDR') => {
        const num = Number(val) || 0;
        if (currency === 'IDR') {
            return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num);
        }
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(num);
    };

    const getPriorityLabel = () => {
        const p = goal.priority || 'important';
        switch (p) {
            case 'vital': return { text: 'Vital 🔥', class: 'bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-100 dark:border-rose-500/20' };
            case 'optional': return { text: 'Optional', class: 'bg-slate-50 dark:bg-slate-800/50 text-slate-400 dark:text-slate-500 border-slate-100 dark:border-slate-700' };
            default: return { text: isIndo ? 'Penting' : 'Important', class: 'bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-100 dark:border-indigo-500/20' };
        }
    };

    const getTimeHorizonLabel = (th?: string) => {
        switch (th) {
            case 'weekly': return isIndo ? '📅 Mingguan' : '📅 Weekly';
            case 'monthly': return isIndo ? '🗓️ Bulanan' : '🗓️ Monthly';
            case 'sprint': return isIndo ? '⚡ Sprint' : '⚡ Sprint';
            case 'quarterly': return isIndo ? '📊 Kuartal' : '📊 Quarterly';
            case 'lifetime': return isIndo ? '🌌 Seumur Hidup' : '🌌 Lifetime';
            default: return isIndo ? '🎯 Tahunan' : '🎯 Yearly';
        }
    };

    const getCategoryIcon = (cat?: string) => {
        switch (cat) {
            case 'fitness': return Dumbbell;
            case 'wealth': return DollarSign;
            case 'career': return Briefcase;
            case 'learning': return GraduationCap;
            case 'spiritual': return Sparkles;
            case 'social': return Users;
            case 'travel': return Plane;
            case 'creative': return Palette;
            case 'health': return Heart;
            case 'coding': return Code;
            case 'music': return Music;
            case 'reading': return BookOpen;
            case 'photography': return Camera;
            case 'gaming': return Gamepad2;
            default: return Target;
        }
    };

    const priorityLabel = getPriorityLabel();
    const IconComp = getCategoryIcon(goal.category);
    const isSavingOrTemp = goal.is_saving || String(goal.id).startsWith('temp_');

    const meshGradientStyle: React.CSSProperties = {
        background: `radial-gradient(at 0% 0%, ${themeColor}33 0px, transparent 50%),
                    radial-gradient(at 100% 0%, ${themeColor}66 0px, transparent 50%),
                    radial-gradient(at 100% 100%, ${themeColor}33 0px, transparent 50%),
                    radial-gradient(at 0% 100%, ${themeColor}1a 0px, transparent 50%),
                    ${themeColor}05`
    };

    return (
        <div className="group bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200/80 dark:border-slate-800 shadow-sm hover:shadow-2xl hover:shadow-indigo-500/10 dark:hover:shadow-indigo-500/5 transition-all duration-500 flex flex-col overflow-hidden h-full">

            {/* Vision Banner / Header */}
            <div className="relative h-36 md:h-44 shrink-0 overflow-hidden bg-slate-50 dark:bg-slate-950">
                {goal.cover_image_url ? (
                    <>
                        <img src={goal.cover_image_url} alt={goal.title} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent"></div>
                    </>
                ) : (
                    <div style={meshGradientStyle} className="w-full h-full flex items-center justify-center transition-transform duration-700 relative group-hover:scale-105">
                        <div className="relative z-10 w-16 h-16 rounded-full bg-white/20 dark:bg-black/20 border border-white/30 dark:border-white/10 flex items-center justify-center text-white shadow-xl">
                            {goal.icon ? (
                                <span className="text-3xl select-none">{goal.icon}</span>
                            ) : (
                                <IconComp className="w-8 h-8 stroke-[2.5]" style={{ color: themeColor }} />
                            )}
                        </div>
                    </div>
                )}

                {/* North Star Toggle Star in Top Left */}
                <div className="absolute top-4 left-4 z-20">
                    <button
                        type="button"
                        onClick={() => onToggleNorthStar?.(goal)}
                        className={`p-2 rounded-full backdrop-blur-md border transition-all duration-300 ${goal.is_north_star
                                ? 'bg-amber-400 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/30 scale-105'
                                : 'bg-black/30 text-white/70 border-white/20 hover:text-amber-300 hover:bg-black/50'
                            }`}
                        title={goal.is_north_star ? (isIndo ? 'Visi Utama (North Star)' : 'North Star Goal') : (isIndo ? 'Jadikan Visi Utama' : 'Set as North Star')}
                    >
                        <Star className={`w-3.5 h-3.5 ${goal.is_north_star ? 'fill-current' : ''}`} />
                    </button>
                </div>

                {/* Notes, Edit & Delete Actions in Top Right */}
                <div className="absolute top-4 right-4 flex gap-1.5 z-20">
                    <button
                        type="button"
                        onClick={() => !isSavingOrTemp && onOpenNotes?.(goal)}
                        className={`w-8 h-8 rounded-full border text-white flex items-center justify-center transition-all shadow-md relative ${isSavingOrTemp
                                ? 'bg-white/10 cursor-not-allowed opacity-50'
                                : goal.notes
                                    ? 'bg-indigo-600 border-indigo-400 text-white shadow-indigo-500/30'
                                    : 'bg-black/40 border-white/20 hover:bg-white hover:text-indigo-600'
                            }`}
                        title={isIndo ? "Catatan & Refleksi Target" : "Goal Notes & Reflection"}
                    >
                        <FileText className="w-3.5 h-3.5" />
                        {goal.notes && (
                            <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 border border-white" />
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => !isSavingOrTemp && onEdit?.(goal)}
                        className={`w-8 h-8 rounded-full border text-white flex items-center justify-center transition-all shadow-md ${isSavingOrTemp
                                ? 'bg-white/10 cursor-not-allowed opacity-50'
                                : 'bg-black/40 border-white/20 hover:bg-white hover:text-indigo-600'
                            }`}
                        title={isIndo ? "Edit Target" : "Edit Goal"}
                    >
                        <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => !isSavingOrTemp && onDelete?.(goal.id)}
                        className={`w-8 h-8 rounded-full border text-white flex items-center justify-center transition-all shadow-md ${isSavingOrTemp
                                ? 'bg-white/10 cursor-not-allowed opacity-50'
                                : 'bg-black/40 border-white/20 hover:bg-rose-500 hover:text-white'
                            }`}
                        title={isIndo ? "Hapus Target" : "Delete Goal"}
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                    </button>
                </div>

                {/* Header Content Overlay */}
                <div className="absolute inset-x-5 bottom-3 flex flex-col z-10">
                    <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest border transition-colors ${goal.cover_image_url ? 'bg-white/10 text-white border-white/20' : priorityLabel.class
                            }`}>
                            {priorityLabel.text}
                        </span>

                        <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest bg-black/30 text-white border border-white/10">
                            {getTimeHorizonLabel(goal.time_horizon)}
                        </span>

                        {goal.end_date && (
                            <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest bg-black/30 text-white border border-white/10 flex items-center gap-1">
                                <Calendar className="w-2.5 h-2.5" />
                                {formatDateDisplay(goal.end_date)}
                            </span>
                        )}

                        {isFinanceActive && goal.linked_source === 'finance_savings' && (
                            <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest bg-emerald-500/90 text-white border border-emerald-400/40 flex items-center gap-1 shadow-sm">
                                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>
                                <span>💰 Live Sync</span>
                            </span>
                        )}

                        {goal.child_goals_count && goal.child_goals_count > 0 ? (
                            <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest bg-indigo-600/90 text-white border border-indigo-400/40 flex items-center gap-1 shadow-sm">
                                <span>🌱 {goal.child_goals_count} {isIndo ? 'Sub-Target' : 'Sub-Goals'}</span>
                            </span>
                        ) : null}

                        {goal.parent_goal_title ? (
                            <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-widest bg-purple-600/90 text-white border border-purple-400/40 flex items-center gap-1 shadow-sm">
                                <Link2 className="w-2.5 h-2.5" />
                                <span>{isIndo ? 'Sub-Target' : 'Sub-Goal'}</span>
                            </span>
                        ) : null}
                    </div>

                    <h3 className={`text-lg sm:text-xl font-black truncate drop-shadow-sm transition-colors flex items-center gap-1.5 ${goal.cover_image_url ? 'text-white' : 'text-slate-800 dark:text-white'
                        }`}>
                        {goal.icon && <span className="shrink-0">{goal.icon}</span>}
                        <span className="truncate">{goal.title}</span>
                    </h3>
                </div>
            </div>

            {/* Card Body */}
            <div className="p-5 sm:p-6 flex flex-col flex-1 space-y-4">

                {/* Parent Goal Hierarchy Link */}
                {goal.parent_goal_title && (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200/60 dark:border-indigo-800/50 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                        <Link2 className="w-3 h-3 text-indigo-500 shrink-0" />
                        <span className="truncate">
                            {isIndo ? 'Sub-target dari:' : 'Sub-goal of:'} <span className="font-extrabold underline">{goal.parent_goal_title}</span>
                        </span>
                    </div>
                )}

                {/* 1. Progress Header & Mark Done */}
                <div className="flex items-center justify-between">
                    <div className="space-y-0.5">
                        <span className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest block">
                            {isIndo ? 'Tingkat Capaian' : 'Manifestation'}
                        </span>
                        <div className="flex items-center gap-2">
                            <span className="text-sm sm:text-base font-black font-mono text-slate-800 dark:text-white">
                                {progress}%
                            </span>
                            <span className={`px-2 py-0.5 rounded-md text-[9px] font-bold border ${pace.paceColor}`}>
                                {isIndo ? pace.paceLabel.id : pace.paceLabel.en}
                            </span>
                        </div>
                    </div>

                    <div className="flex items-center gap-1.5 relative">
                        {goal.status === 'completed' ? (
                            <button
                                type="button"
                                onClick={() => !isSavingOrTemp && onMarkAsActive?.(goal)}
                                disabled={isSavingOrTemp}
                                className="px-3 py-1.5 rounded-xl border border-slate-500/20 bg-slate-100 dark:bg-slate-800 hover:bg-slate-500 hover:text-white text-slate-600 dark:text-slate-400 text-[10px] font-black uppercase tracking-widest transition-all disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                            >
                                <Zap className="w-3 h-3 stroke-[3]" />
                                <span>{isIndo ? 'Aktifkan' : 'Active'}</span>
                            </button>
                        ) : (goal.status === 'failed' || goal.status === 'cancelled') ? (
                            <>
                                <button
                                    type="button"
                                    onClick={() => !isSavingOrTemp && (onExtendGoal ? onExtendGoal(goal) : onMarkAsActive?.(goal))}
                                    disabled={isSavingOrTemp}
                                    className="px-3 py-1.5 rounded-xl border border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 hover:bg-indigo-600 hover:text-white text-indigo-600 dark:text-indigo-400 text-[10px] font-black uppercase tracking-widest transition-all disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                                >
                                    <RotateCcw className="w-3 h-3 stroke-[3]" />
                                    <span>{isIndo ? 'Coba Lagi' : 'Retry'}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => !isSavingOrTemp && onCompleteGoal?.(goal)}
                                    disabled={isSavingOrTemp}
                                    className="p-1.5 rounded-xl border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 hover:bg-emerald-500 hover:text-white text-emerald-600 dark:text-emerald-400 transition-all disabled:opacity-50 shadow-sm"
                                    title={isIndo ? 'Tandai Selesai' : 'Mark Complete'}
                                >
                                    <CheckCircle2 className="w-3.5 h-3.5 stroke-[2.5]" />
                                </button>
                            </>
                        ) : goal.status === 'paused' ? (
                            <>
                                <button
                                    type="button"
                                    onClick={() => !isSavingOrTemp && onMarkAsActive?.(goal)}
                                    disabled={isSavingOrTemp}
                                    className="px-3 py-1.5 rounded-xl border border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 hover:bg-indigo-600 hover:text-white text-indigo-600 dark:text-indigo-400 text-[10px] font-black uppercase tracking-widest transition-all disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                                >
                                    <Zap className="w-3 h-3 stroke-[3]" />
                                    <span>{isIndo ? 'Lanjutkan' : 'Resume'}</span>
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                onClick={() => !isSavingOrTemp && onCompleteGoal?.(goal)}
                                disabled={isSavingOrTemp}
                                className="px-3 py-1.5 rounded-xl border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 hover:bg-emerald-500 hover:text-white text-emerald-600 dark:text-emerald-400 text-[10px] font-black uppercase tracking-widest transition-all disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                            >
                                <CheckCircle2 className="w-3.5 h-3.5 stroke-[3]" />
                                <span>{isIndo ? 'Selesai' : 'Complete'}</span>
                            </button>
                        )}

                        {goal.status !== 'completed' && (onExtendGoal || onPauseGoal || onFailGoal) && (
                            <div className="relative">
                                <button
                                    type="button"
                                    disabled={isSavingOrTemp}
                                    onClick={() => setShowStatusMenu(!showStatusMenu)}
                                    className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 transition-all disabled:opacity-50 shadow-sm"
                                    title={isIndo ? 'Opsi target (Perpanjang, Jeda, Belum Tercapai)' : 'Goal options (Extend, Pause, Missed)'}
                                    aria-label={isIndo ? 'Opsi status target' : 'Goal status options'}
                                >
                                    <MoreHorizontal className="w-3.5 h-3.5" />
                                </button>

                                {showStatusMenu && (
                                    <>
                                        <div className="fixed inset-0 z-30" onClick={() => setShowStatusMenu(false)} />
                                        <div className="absolute right-0 top-full mt-1.5 w-52 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-1.5 z-40 animate-in fade-in zoom-in-95 duration-150 space-y-0.5">
                                            {onExtendGoal && (
                                                <button
                                                    type="button"
                                                    onClick={() => { setShowStatusMenu(false); onExtendGoal(goal); }}
                                                    className="w-full px-3 py-2 rounded-xl text-left text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 flex items-center gap-2 transition"
                                                >
                                                    <Clock size={13} />
                                                    <span>{isIndo ? 'Perpanjang Tenggat' : 'Extend Deadline'}</span>
                                                </button>
                                            )}
                                            {goal.status !== 'paused' && onPauseGoal && (
                                                <button
                                                    type="button"
                                                    onClick={() => { setShowStatusMenu(false); onPauseGoal(goal); }}
                                                    className="w-full px-3 py-2 rounded-xl text-left text-xs font-bold text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 flex items-center gap-2 transition"
                                                >
                                                    <PauseCircle size={13} />
                                                    <span>{isIndo ? 'Jeda Sementara' : 'Pause Goal'}</span>
                                                </button>
                                            )}
                                            {goal.status !== 'failed' && goal.status !== 'cancelled' && onFailGoal && (
                                                <button
                                                    type="button"
                                                    onClick={() => { setShowStatusMenu(false); onFailGoal(goal); }}
                                                    className="w-full px-3 py-2 rounded-xl text-left text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2 transition"
                                                >
                                                    <XCircle size={13} />
                                                    <span>{isIndo ? 'Tandai Belum Tercapai' : 'Mark as Missed'}</span>
                                                </button>
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {/* 2. Progress Bar */}
                <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden p-0.5">
                    <div
                        className="h-full rounded-full transition-all duration-1000 ease-out shadow-[0_0_10px_rgba(99,102,241,0.2)]"
                        style={{ width: `${progress}%`, backgroundColor: themeColor }}
                    />
                </div>

                {/* Failure / Post-Mortem Reflection Box */}
                {(goal.status === 'failed' || goal.status === 'cancelled') && goal.failure_reason && (
                    <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/40 text-[11px] text-rose-800 dark:text-rose-300 leading-snug">
                        <span className="font-black uppercase text-[9px] tracking-wider block mb-0.5">
                            {isIndo ? 'Evaluasi / Kendala:' : 'Reflection / Blocker:'}
                        </span>
                        <span className="italic">"{goal.failure_reason}"</span>
                    </div>
                )}

                {/* 3. Run-Rate Notice (Pace Velocity Guidance) */}
                {pace.runRateNotice && goal.status !== 'completed' && (
                    <div className={`text-[11px] font-medium p-2.5 rounded-xl border leading-snug flex flex-col gap-2 ${pace.paceStatus === 'overdue'
                            ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200/70 dark:border-rose-900/50 text-rose-700 dark:text-rose-300'
                            : 'bg-slate-50 dark:bg-slate-800/60 border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                        }`}>
                        <p>💡 {isIndo ? pace.runRateNotice.id : pace.runRateNotice.en}</p>
                        {pace.paceStatus === 'overdue' && (onExtendGoal || onFailGoal) && (
                            <div className="flex items-center gap-1.5 flex-wrap">
                                {onExtendGoal && (
                                    <button
                                        type="button"
                                        onClick={() => onExtendGoal(goal)}
                                        className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black flex items-center gap-1 transition shadow-xs"
                                    >
                                        <Clock size={11} />
                                        <span>{isIndo ? 'Perpanjang Tenggat' : 'Extend Deadline'}</span>
                                    </button>
                                )}
                                {onFailGoal && (
                                    <button
                                        type="button"
                                        onClick={() => onFailGoal(goal)}
                                        className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-950 text-rose-600 dark:text-rose-400 text-[10px] font-bold flex items-center gap-1 transition"
                                    >
                                        <XCircle size={11} />
                                        <span>{isIndo ? 'Tandai Gagal' : 'Mark Missed'}</span>
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {/* 3b. Interactive Habit Engine Steps (Leading Measures) */}
                {isHabitActive && (isHabitDriven || hasLinkedHabits) && (
                    <div className="space-y-2 pt-1">
                        <div className="flex items-center justify-between px-0.5">
                            <h4 className="text-[10px] font-black text-indigo-600 dark:text-indigo-400 uppercase tracking-widest flex items-center gap-1.5">
                                <Sparkles size={12} className="text-indigo-500" />
                                <span>{isIndo ? 'Rutinitas Pelaksana (Habit Steps)' : 'Habit Routine Steps'}</span>
                            </h4>
                            <Link
                                href={`/${locale}/habits`}
                                className="text-[9px] font-bold text-slate-400 hover:text-indigo-500 transition flex items-center gap-0.5"
                            >
                                <span>{isIndo ? 'Tracker' : 'Tracker'}</span>
                                <span>↗</span>
                            </Link>
                        </div>

                        {hasLinkedHabits ? (
                            <div className="space-y-2">
                                {goal.linked_habits!.map(h => (
                                    <div
                                        key={h.id}
                                        className="p-3 rounded-2xl bg-slate-50/80 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 transition-all hover:border-indigo-300 dark:hover:border-indigo-700/60 shadow-xs"
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                            <span className="w-8 h-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center text-sm shadow-xs shrink-0">
                                                {h.icon || '🌱'}
                                            </span>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate block">
                                                        {h.name}
                                                    </span>
                                                    {h.streak > 0 && (
                                                        <span className="px-1.5 py-0.2 rounded-md text-[9px] font-black bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border border-amber-200/60 dark:border-amber-900/60 font-mono shrink-0">
                                                            🔥 {h.streak}d
                                                        </span>
                                                    )}
                                                    {Boolean(h.targetCount) && (
                                                        <span className="px-1.5 py-0.2 rounded-md text-[9px] font-black bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-900/60 font-mono shrink-0">
                                                            ⚡ {h.completedCount || 0}/{h.targetCount} {isIndo ? 'centang' : 'checks'}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-2 mt-1">
                                                    <div className="h-1.5 flex-1 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                                        <div
                                                            className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 rounded-full transition-all duration-500"
                                                            style={{ width: `${Math.min(100, h.consistencyPercent || 0)}%` }}
                                                        />
                                                    </div>
                                                    <span className="text-[10px] font-black font-mono text-indigo-600 dark:text-indigo-400 shrink-0">
                                                        {h.consistencyPercent || 0}%
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Actionable Today's Checkbox */}
                                        <button
                                            type="button"
                                            onClick={() => !isSavingOrTemp && onToggleHabitToday?.(h.id, Boolean(h.completedToday))}
                                            disabled={isSavingOrTemp}
                                            className={`px-3 py-1.5 rounded-xl text-[10px] font-black tracking-wide transition-all active:scale-95 flex items-center gap-1.5 shrink-0 shadow-xs border ${h.completedToday
                                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-emerald-500/20'
                                                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-500 hover:text-emerald-600 dark:hover:border-emerald-500'
                                                }`}
                                            title={h.completedToday ? (isIndo ? 'Selesai hari ini! Klik untuk batalkan' : 'Done today! Click to undo') : (isIndo ? 'Klik untuk selesaikan hari ini' : 'Click to complete today')}
                                        >
                                            <CheckCircle2 className={`w-3.5 h-3.5 ${h.completedToday ? 'text-white' : 'text-slate-400'}`} />
                                            <span>{h.completedToday ? (isIndo ? 'Selesai Hari Ini' : 'Done Today') : (isIndo ? 'Centang Hari Ini' : 'Check Today')}</span>
                                        </button>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            !isSavingOrTemp && onEdit && goal.status !== 'completed' && (
                                <button
                                    type="button"
                                    onClick={() => onEdit(goal)}
                                    className="w-full py-2.5 px-3 rounded-2xl border border-dashed border-indigo-300 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/20 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100/50 dark:hover:bg-indigo-900/30 text-xs font-bold flex items-center justify-center gap-1.5 transition active:scale-95"
                                >
                                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                                    <span>{isIndo ? '+ Hubungkan Kebiasaan Penggerak' : '+ Select Supporting Habits'}</span>
                                </button>
                            )
                        )}
                    </div>
                )}

                {/* 4. DYNAMIC TARGET TYPES */}

                {/* A. Numeric Target Type */}
                {goal.type === 'numeric' && (
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 space-y-3">
                        <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-400">
                                {isIndo ? 'Kemajuan Angka' : 'Metric Progress'}:
                            </span>
                            <span className="font-black font-mono text-slate-800 dark:text-slate-100 text-sm">
                                {goal.current_value || 0} / {goal.target_value || 0} {goal.unit || ''}
                            </span>
                        </div>

                        {onQuickIncrement && goal.status !== 'completed' && (
                            <div className="flex items-center gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => onQuickIncrement(goal, -1)}
                                    className="p-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-rose-50 hover:text-rose-600 transition active:scale-95 text-xs font-bold"
                                    title="-1"
                                >
                                    <Minus size={13} />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onQuickIncrement(goal, 1)}
                                    className="flex-1 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 transition active:scale-95 text-xs font-black flex items-center justify-center gap-1"
                                >
                                    <Plus size={13} />
                                    <span>+1 {goal.unit || ''}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onQuickIncrement(goal, 5)}
                                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 hover:text-indigo-600 transition active:scale-95 text-xs font-black"
                                >
                                    +5
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {/* B. Currency Target Type */}
                {goal.type === 'currency' && (
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 space-y-3">
                        <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-400">
                                {isIndo ? 'Terkumpul' : 'Saved / Raised'}:
                            </span>
                            <span className="font-black font-mono text-emerald-600 dark:text-emerald-400 text-xs sm:text-sm">
                                {formatCurrency(goal.current_value, goal.currency)}
                            </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                            <span>{isIndo ? 'Target Akhir' : 'Target Goal'}:</span>
                            <span>{formatCurrency(goal.target_value, goal.currency)}</span>
                        </div>

                        {isFinanceActive && goal.linked_source === 'finance_savings' ? (
                            <div className="pt-1 flex items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-800/60">
                                <div className="space-y-0.5 min-w-0">
                                    <div className="flex items-center gap-1.5">
                                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0"></span>
                                        <span className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-300 tracking-wider truncate">
                                            {goal.linked_account_title || (isIndo ? 'Tabungan Finansial' : 'Finance Savings')}
                                        </span>
                                    </div>
                                    <span className="text-[9px] text-slate-500 dark:text-slate-400 block truncate">
                                        {isIndo ? 'Auto-sync dari tabungan Finance' : 'Auto-synced from Finance savings'}
                                    </span>
                                </div>
                                <Link
                                    href={`/${locale}/finance`}
                                    className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-black tracking-wider uppercase flex items-center gap-1 shrink-0 transition shadow-sm"
                                >
                                    <span>{isIndo ? 'Kelola di Finance' : 'Manage in Finance'}</span>
                                    <span>↗</span>
                                </Link>
                            </div>
                        ) : onQuickIncrement && goal.status !== 'completed' && (
                            <div className="flex items-center gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => onQuickIncrement(goal, 100000)}
                                    className="flex-1 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 transition active:scale-95 text-[11px] font-black"
                                >
                                    +100k
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onQuickIncrement(goal, 500000)}
                                    className="flex-1 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 transition active:scale-95 text-[11px] font-black"
                                >
                                    +500k
                                </button>
                                <button
                                    type="button"
                                    onClick={() => onQuickIncrement(goal, 1000000)}
                                    className="flex-1 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 transition active:scale-95 text-[11px] font-black"
                                >
                                    +1 Juta
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {/* C. Milestones Target Type (Checklist OKR) */}
                {isMilestoneDriven && (
                    <div className="flex-1 space-y-2">
                        <div className="flex items-center justify-between px-1">
                            <h4 className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                                {isIndo ? 'Tahapan Target (Milestones)' : 'Milestone Steps'}
                            </h4>
                            <button
                                type="button"
                                onClick={() => !isSavingOrTemp && onAddMilestone?.(goal)}
                                disabled={isSavingOrTemp}
                                className={`text-[9px] font-black uppercase tracking-widest transition-all ${isSavingOrTemp
                                        ? 'text-slate-300 dark:text-slate-700 cursor-not-allowed'
                                        : 'text-indigo-500 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300'
                                    }`}
                            >
                                {isIndo ? '+ Tambah Langkah' : '+ New Step'}
                            </button>
                        </div>

                        <div className="space-y-1 max-h-[200px] overflow-y-auto pr-1 custom-scrollbar">
                            {milestones.map((m, idx) => (
                                <MilestoneItem
                                    key={m._key || m.id || idx}
                                    milestone={m}
                                    onToggle={() => onToggleMilestone?.(goal, m)}
                                    onSave={(data) => onSaveMilestone?.(goal, data)}
                                    onDelete={() => onDeleteMilestone?.(goal, m.id)}
                                />
                            ))}

                            {milestones.length === 0 && (
                                goal.child_goals && goal.child_goals.length > 0 ? (
                                    <div className="space-y-1.5 pt-1">
                                        <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 dark:text-slate-400">
                                            <span className="flex items-center gap-1">
                                                <Layers size={12} className="text-indigo-500" />
                                                <span>{isIndo ? 'Sub-Target Pelaksana' : 'Linked Sub-Goals'}</span>
                                                {Boolean(goal.child_goals_expected_count && goal.child_goals_expected_count > (goal.child_goals_count || 0)) && (
                                                    <span className="text-[9px] font-bold text-slate-400 dark:text-slate-500">
                                                        ({goal.child_goals_count}/{goal.child_goals_expected_count} {isIndo ? 'minggu/fase' : 'phases'})
                                                    </span>
                                                )}
                                            </span>
                                            <span className="font-mono text-indigo-600 dark:text-indigo-400 font-black">
                                                {goal.child_goals_avg_progress || 0}%
                                            </span>
                                        </div>
                                        <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-0.5 custom-scrollbar">
                                            {goal.child_goals.map((cg) => {
                                                const horizonLabel = cg.time_horizon === 'weekly' ? (isIndo ? 'Mingguan' : 'Weekly') :
                                                    cg.time_horizon === 'monthly' ? (isIndo ? 'Bulanan' : 'Monthly') :
                                                        cg.time_horizon === 'quarterly' ? (isIndo ? 'Kuartal' : 'Quarterly') : (isIndo ? 'Target' : 'Goal');
                                                return (
                                                    <div
                                                        key={cg.id}
                                                        className="p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2 shadow-xs"
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="text-[8px] font-black uppercase px-1 py-0.2 rounded bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 font-mono shrink-0">
                                                                    {horizonLabel}
                                                                </span>
                                                                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate block">
                                                                    {cg.title}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center gap-2 mt-1">
                                                                <div className="h-1 flex-1 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                                                    <div
                                                                        className="h-full bg-gradient-to-r from-indigo-500 to-emerald-500 rounded-full transition-all duration-500"
                                                                        style={{ width: `${Math.min(100, cg.progress || 0)}%` }}
                                                                    />
                                                                </div>
                                                                <span className="text-[9px] font-bold font-mono text-slate-500 dark:text-slate-400 shrink-0">
                                                                    {cg.progress || 0}%
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => !isSavingOrTemp && onAddMilestone?.(goal)}
                                        disabled={isSavingOrTemp}
                                        className="w-full py-3 px-3 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700/60 bg-slate-50/50 dark:bg-slate-800/30 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-95"
                                    >
                                        <Plus size={13} />
                                        <span>{isIndo ? 'Tambah Checklist Langkah' : 'Add First Milestone Step'}</span>
                                    </button>
                                )
                            )}
                        </div>
                    </div>
                )}

                {/* 5. NOTES & REFLECTION BUTTON */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                        type="button"
                        onClick={() => onOpenNotes?.(goal)}
                        className="w-full py-2 px-3 rounded-xl border border-indigo-100 dark:border-indigo-900/40 bg-indigo-50/40 dark:bg-indigo-950/20 hover:bg-indigo-100/60 dark:hover:bg-indigo-900/40 transition flex items-center justify-between text-xs font-bold text-indigo-700 dark:text-indigo-300 group/notes"
                    >
                        <span className="flex items-center gap-1.5 min-w-0">
                            <FileText size={13} className="text-indigo-500 shrink-0" />
                            <span className="truncate">{isIndo ? 'Catatan & Log Refleksi' : 'Notes & Reflection Log'}</span>
                        </span>
                        <span className="text-[10px] font-black uppercase text-indigo-500 flex items-center gap-1 group-hover/notes:translate-x-0.5 transition-transform shrink-0">
                            <span>{goal.notes ? (isIndo ? 'Lihat / Edit' : 'View / Edit') : (isIndo ? '+ Tulis' : '+ Write')}</span>
                            <ChevronRight size={11} />
                        </span>
                    </button>
                    {goal.notes && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 italic px-1 pt-1">
                            "{goal.notes}"
                        </p>
                    )}
                </div>

                {/* 6. PSYCHOLOGICAL "THE WHY" & WOOP ACCORDION */}
                {(goal.core_why || goal.obstacle || goal.reward) && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        <button
                            type="button"
                            onClick={() => setShowDetails(!showDetails)}
                            className="w-full flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
                        >
                            <span className="flex items-center gap-1">
                                <Compass size={12} className="text-indigo-500" />
                                {isIndo ? 'Motivasi & Rencana WOOP' : 'Core Why & WOOP Plan'}
                            </span>
                            <ChevronRight size={12} className={`transform transition-transform ${showDetails ? 'rotate-90' : ''}`} />
                        </button>

                        {showDetails && (
                            <div className="space-y-2 p-3 rounded-2xl bg-indigo-50/40 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/30 text-xs text-slate-700 dark:text-slate-300 animate-in fade-in duration-200">
                                {goal.core_why && (
                                    <div>
                                        <span className="text-[10px] font-black uppercase text-indigo-600 dark:text-indigo-400 block">
                                            {isIndo ? 'Alasan Utama (The Why):' : 'Core Motivation:'}
                                        </span>
                                        <p className="italic font-medium text-[11px]">"{goal.core_why}"</p>
                                    </div>
                                )}

                                {goal.obstacle && (
                                    <div className="pt-1 border-t border-indigo-100/60 dark:border-indigo-900/30">
                                        <span className="text-[10px] font-black uppercase text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                            <ShieldAlert size={10} />
                                            {isIndo ? 'Hambatan & Antisipasi:' : 'Obstacle & Plan:'}
                                        </span>
                                        <p className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                                            {goal.obstacle}
                                            {goal.obstacle_plan && (
                                                <span className="block text-indigo-600 dark:text-indigo-400 font-bold mt-0.5">
                                                    ➔ {goal.obstacle_plan}
                                                </span>
                                            )}
                                        </p>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {/* 6. Footer Victory Reward */}
                {goal.reward && (
                    <div className="pt-2 flex items-center gap-2 text-xs">
                        <div className="w-6 h-6 rounded-lg bg-amber-50 dark:bg-amber-500/10 flex items-center justify-center shrink-0 border border-amber-200/50 text-amber-500">
                            <Award className="w-3.5 h-3.5" />
                        </div>
                        <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400 truncate italic">
                            "{goal.reward}"
                        </p>
                    </div>
                )}

            </div>
        </div>
    );
}
