'use client';

import { useState, useRef, useEffect } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { ChevronDown, CheckCircle2, Circle, Clock, Flame, Briefcase, Sparkles, Check, ArrowRight, X, Video, BookOpen } from 'lucide-react';
import { TaskItem, ScheduledHabitItem, ScheduledInterviewItem, ScheduledStudyItem } from '../types';
import { normalizeDate } from '../utils/plannerMath';

const VIEW_LIMIT = 24;
const TIME_COL_WIDTH = 76;

const parseTimeMinutes = (timeStr: any): number => {
    if (!timeStr) return 0;
    const clean = String(timeStr).trim();
    let timePart = clean;
    if (clean.includes('T')) {
        timePart = clean.split('T')[1];
    }
    const parts = timePart.split(':');
    const h = parseInt(parts[0] || '0', 10);
    const m = parseInt(parts[1] || '0', 10);
    return (isNaN(h) ? 0 : h) * 60 + (isNaN(m) ? 0 : m);
};

const formatDisplayTime = (timeStr: any): string => {
    if (!timeStr) return '';
    const clean = String(timeStr).trim();
    let timePart = clean;
    if (clean.includes('T')) {
        timePart = clean.split('T')[1];
    }
    const parts = timePart.split(':');
    const h = String(parseInt(parts[0] || '0', 10)).padStart(2, '0');
    const m = String(parseInt(parts[1] || '0', 10)).padStart(2, '0');
    return `${h}:${m}`;
};

const getEffectiveZoom = (el?: HTMLElement | null): number => {
    if (typeof window === 'undefined') return 1;
    if (el && (el as any).currentCSSZoom) {
        return (el as any).currentCSSZoom;
    }
    const computed = parseFloat(window.getComputedStyle(document.documentElement).zoom || '1');
    return isNaN(computed) || computed <= 0 ? 1 : computed;
};

interface PlannerTimelineProps {
    tasks: any[];
    scheduledHabits?: ScheduledHabitItem[];
    onToggleHabit?: (habitId: number) => void;
    onHabitClick?: (habit: ScheduledHabitItem) => void;
    onScheduleHabit?: (habitId: number, startTime: string) => void;
    scheduledInterviews?: ScheduledInterviewItem[];
    onInterviewClick?: (interview: ScheduledInterviewItem) => void;
    onToggleInterviewCompleted?: (jobId: string | number, roundId: string | number) => void;
    scheduledStudyTasks?: ScheduledStudyItem[];
    onStudyClick?: (study: ScheduledStudyItem) => void;
    onToggleStudyCompleted?: (assignmentId: string) => void;
    onScheduleStudyAssignment?: (assignmentId: string, startTime: string) => void;
    onScheduleGoalMilestone?: (milestone: any, goal: any, startTime: string) => void;
    selectedDate: string;
    now: Date;
    startHour: number;
    setStartHour: (val: number) => void;
    editTask: (task: any) => void;
    toggleTask: (id: number) => void;
    onOpenTaskModal: (defaultTime?: string) => void;
    onMoveTask: (taskId: number, newStartTime: string) => void;
    onScheduleInboxTask?: (inboxTaskId: number | string, startTime: string) => void;
    showRolloverBanner?: boolean;
    unfinishedYesterdayTasks?: TaskItem[];
    onAcceptRollover?: () => void;
    onDismissRollover?: () => void;
    onFocusTask?: (taskTitle: string) => void;
}

export default function PlannerTimeline({
    tasks,
    scheduledHabits = [],
    onToggleHabit,
    onHabitClick,
    onScheduleHabit,
    scheduledInterviews = [],
    onInterviewClick,
    onToggleInterviewCompleted,
    scheduledStudyTasks = [],
    onStudyClick,
    onToggleStudyCompleted,
    onScheduleStudyAssignment,
    onScheduleGoalMilestone,
    selectedDate,
    now,
    startHour,
    setStartHour,
    editTask,
    toggleTask,
    onOpenTaskModal,
    onMoveTask,
    onScheduleInboxTask,
    showRolloverBanner,
    unfinishedYesterdayTasks = [],
    onAcceptRollover,
    onDismissRollover,
    onFocusTask
}: PlannerTimelineProps) {
    const t = useTranslations();
    const locale = useLocale();
    const isIndo = locale === 'id';

    const [isStartHourOpen, setIsStartHourOpen] = useState(false);
    const [density, setDensity] = useState<'compact' | 'normal'>('compact');
    const [isMobile, setIsMobile] = useState(false);
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const [dragIndicator, setDragIndicator] = useState<{ top: number, time: string, endTime?: string } | null>(null);

    // Desktop / Laptop Pointer Drag-to-Scroll (Panning)
    const [isDraggingMouse, setIsDraggingMouse] = useState(false);
    const startYRef = useRef(0);
    const scrollTopRef = useRef(0);
    const hasDraggedRef = useRef(false);

    const isInteractiveElement = (el: HTMLElement | null): boolean => {
        if (!el) return false;
        return !!(
            el.closest('button') ||
            el.closest('input') ||
            el.closest('a') ||
            el.closest('[draggable="true"]') ||
            el.closest('[data-timeline-card="true"]')
        );
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        // Only pan with left mouse button; touch/pen use native browser touch-pan-y scrolling
        if (e.pointerType !== 'mouse' || e.button !== 0) return;

        const container = scrollContainerRef.current;
        if (!container) return;

        const target = e.target as HTMLElement;
        // Never hijack clicks directly on the scroll container itself (native scrollbar track/thumb)
        if (target === container) return;

        // Guard against native scrollbar area on browsers that hit-test inner children near the right edge
        const rect = container.getBoundingClientRect();
        const zoom = getEffectiveZoom(container);
        const scrollbarWidth = container.offsetWidth - container.clientWidth;
        if (scrollbarWidth > 0 && e.clientX >= rect.right - scrollbarWidth * zoom - 2) {
            return;
        }

        if (isInteractiveElement(target)) return;

        // Prevent native text selection or ghost dragging
        if (e.cancelable) {
            e.preventDefault();
        }

        setIsDraggingMouse(true);
        startYRef.current = e.clientY;
        scrollTopRef.current = container.scrollTop || 0;
        hasDraggedRef.current = false;
    };

    useEffect(() => {
        if (!isDraggingMouse) return;

        const handleWindowPointerMove = (e: PointerEvent) => {
            if (!scrollContainerRef.current) return;
            const zoom = getEffectiveZoom(scrollContainerRef.current);
            const dy = (e.clientY - startYRef.current) / zoom;
            if (Math.abs(dy) > 3) {
                hasDraggedRef.current = true;
            }
            scrollContainerRef.current.scrollTop = scrollTopRef.current - dy;
        };

        const handleWindowPointerUp = () => {
            setIsDraggingMouse(false);
            setTimeout(() => {
                hasDraggedRef.current = false;
            }, 80);
        };

        window.addEventListener('pointermove', handleWindowPointerMove);
        window.addEventListener('pointerup', handleWindowPointerUp);
        window.addEventListener('pointercancel', handleWindowPointerUp);

        return () => {
            window.removeEventListener('pointermove', handleWindowPointerMove);
            window.removeEventListener('pointerup', handleWindowPointerUp);
            window.removeEventListener('pointercancel', handleWindowPointerUp);
        };
    }, [isDraggingMouse]);

    const activeTasks = tasks.filter((t: any) => normalizeDate(t.date) === normalizeDate(selectedDate));

    const hourHeight = density === 'compact' ? 52 : 72;
    const timeColWidth = isMobile ? 56 : 74;

    useEffect(() => {
        const checkMobile = () => setIsMobile(window.innerWidth < 640);
        checkMobile();
        window.addEventListener('resize', checkMobile);
        return () => window.removeEventListener('resize', checkMobile);
    }, []);

    useEffect(() => {
        try {
            const saved = localStorage.getItem('planner_timeline_density');
            if (saved === 'normal' || saved === 'compact') {
                setDensity(saved);
            }
        } catch (e) { }
    }, []);

    const toggleDensity = (newDensity: 'compact' | 'normal') => {
        setDensity(newDensity);
        try {
            localStorage.setItem('planner_timeline_density', newDensity);
        } catch (e) { }
    };

    const prevDensityRef = useRef<'compact' | 'normal' | null>(null);
    const prevContextKeyRef = useRef<string | null>(null);

    const scrollToCurrentTime = (smooth = true) => {
        if (!scrollContainerRef.current) return;
        const currentH = now.getHours();
        const currentM = now.getMinutes();
        let diff = currentH - startHour;
        if (diff < 0) diff += 24;
        const targetMinutes = Math.max(0, diff * 60 + currentM - 40);
        const scrollTarget = (targetMinutes / 60) * hourHeight;
        scrollContainerRef.current.scrollTo({
            top: scrollTarget,
            behavior: smooth ? 'smooth' : 'auto'
        });
    };

    useEffect(() => {
        const container = scrollContainerRef.current;
        if (!container) return;

        const contextKey = `${selectedDate}|${startHour}`;
        const prevDensity = prevDensityRef.current;
        const prevContext = prevContextKeyRef.current;

        // When user only switches Kompak <-> Standar, keep them at the exact same hour
        // instead of snapping the timeline back up to current time.
        if (prevContext === contextKey && prevDensity && prevDensity !== density) {
            const oldHourHeight = prevDensity === 'compact' ? 52 : 72;
            const ratio = container.scrollTop / oldHourHeight;
            container.scrollTop = ratio * hourHeight;
        } else if (prevContext !== contextKey) {
            scrollToCurrentTime(false);
        }

        prevDensityRef.current = density;
        prevContextKeyRef.current = contextKey;
    }, [startHour, density, selectedDate, hourHeight]);

    const handleDragStart = (e: React.DragEvent, taskId: number) => {
        e.dataTransfer.effectAllowed = 'copyMove';
        e.dataTransfer.setData('text/plain', taskId.toString());

        const task = activeTasks.find(t => t.id === taskId);
        if (typeof document !== 'undefined') {
            const ghost = document.createElement('div');
            ghost.style.position = 'fixed';
            ghost.style.top = '-9999px';
            ghost.style.left = '-9999px';
            ghost.style.padding = '8px 14px';
            ghost.style.background = '#4f46e5';
            ghost.style.color = '#ffffff';
            ghost.style.borderRadius = '12px';
            ghost.style.fontSize = '12px';
            ghost.style.fontWeight = '700';
            ghost.style.boxShadow = '0 10px 25px -5px rgba(79, 70, 229, 0.4)';
            ghost.style.display = 'flex';
            ghost.style.alignItems = 'center';
            ghost.style.gap = '8px';
            ghost.style.pointerEvents = 'none';
            ghost.style.zIndex = '9999';
            const cleanTitle = (task?.title || (isIndo ? 'Tugas' : 'Task')).slice(0, 22);
            ghost.innerHTML = `<span style="font-size: 14px;">📋</span><span>${cleanTitle}</span>`;
            document.body.appendChild(ghost);

            e.dataTransfer.setDragImage(ghost, 20, 18);
            setTimeout(() => {
                if (document.body.contains(ghost)) {
                    document.body.removeChild(ghost);
                }
            }, 0);
        }
    };

    const handleDrop = (e: React.DragEvent, newStartTime: string) => {
        e.preventDefault();

        // Check if dragged from Inbox, Study, or Goals Tray
        const jsonStr = e.dataTransfer.getData('application/json');
        if (jsonStr) {
            try {
                const parsed = JSON.parse(jsonStr);
                if (parsed && parsed.type === 'INBOX_TASK' && onScheduleInboxTask) {
                    onScheduleInboxTask(parsed.id, newStartTime);
                    return;
                }
                if (parsed && parsed.type === 'HABIT' && onScheduleHabit) {
                    onScheduleHabit(Number(parsed.id), newStartTime);
                    return;
                }
                if (parsed && parsed.type === 'STUDY_ASSIGNMENT' && onScheduleStudyAssignment) {
                    onScheduleStudyAssignment(parsed.id, newStartTime);
                    return;
                }
                if (parsed && parsed.type === 'GOAL_MILESTONE' && onScheduleGoalMilestone) {
                    onScheduleGoalMilestone(parsed.milestone, parsed.goal, newStartTime);
                    return;
                }
            } catch (err) { }
        }

        // Standard timeline move
        const taskIdStr = e.dataTransfer.getData('text/plain');
        if (!taskIdStr) return;
        const taskId = parseInt(taskIdStr);
        if (!isNaN(taskId)) {
            onMoveTask(taskId, newStartTime);
        }
    };

    // Helpers
    const getTaskTheme = (type: number) => {
        switch (type) {
            case 1:
                return {
                    icon: '🔥',
                    label: 'Urgent',
                    card: 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/20 hover:border-rose-300 dark:hover:border-rose-500/40',
                    text: 'text-rose-900 dark:text-rose-100',
                    subtext: 'text-rose-500 dark:text-rose-400',
                    badge: 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/20',
                    check: 'text-rose-300 dark:text-rose-700 border-rose-300 dark:border-rose-800 hover:bg-rose-100 dark:hover:bg-rose-900/40'
                };
            case 2:
                return {
                    icon: '💼',
                    label: 'Work',
                    card: 'bg-indigo-50 dark:bg-indigo-500/10 border-indigo-200 dark:border-indigo-500/20 hover:border-indigo-300 dark:hover:border-indigo-500/40',
                    text: 'text-indigo-900 dark:text-indigo-100',
                    subtext: 'text-indigo-500 dark:text-indigo-400',
                    badge: 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/20',
                    check: 'text-indigo-300 dark:text-indigo-700 border-indigo-300 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/40'
                };
            case 3:
                return {
                    icon: '🌱',
                    label: 'Normal',
                    card: 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/20 hover:border-emerald-300 dark:hover:border-emerald-500/40',
                    text: 'text-emerald-900 dark:text-emerald-100',
                    subtext: 'text-emerald-500 dark:text-emerald-400',
                    badge: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/20',
                    check: 'text-emerald-300 dark:text-emerald-700 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
                };
            default:
                return {
                    icon: '📝',
                    label: isIndo ? 'Tugas' : 'Task',
                    card: 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-sm',
                    text: 'text-slate-800 dark:text-white',
                    subtext: 'text-slate-500 dark:text-slate-400',
                    badge: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700',
                    check: 'text-slate-300 dark:text-slate-700 border-slate-300 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                };
        }
    };

    const getDurationMinutes = (task: any) => {
        const rawStart = task.start_time || task.startTime;
        const rawEnd = task.end_time || task.endTime;
        if (!rawStart) return 30;

        const startM = parseTimeMinutes(rawStart);
        let endM = rawEnd ? parseTimeMinutes(rawEnd) : startM + 30;
        let duration = endM - startM;
        if (duration < 0) duration += 1440;
        if (duration === 0) duration = 30;
        return duration;
    };

    const getTaskStyle = (task: any) => {
        const rawStart = task.start_time || task.startTime;
        const rawEnd = task.end_time || task.endTime;
        if (!rawStart) return { display: 'none' };

        const taskStartMinutes = parseTimeMinutes(rawStart);
        let duration = getDurationMinutes(task);

        const viewStartMinutes = startHour * 60;

        let relStart = taskStartMinutes - viewStartMinutes;
        if (relStart < 0) relStart += 1440;

        if (relStart >= VIEW_LIMIT * 60) return { display: 'none' };

        const renderStart = Math.max(0, relStart);
        const renderEnd = Math.min(VIEW_LIMIT * 60, relStart + duration);
        const renderDuration = renderEnd - renderStart;

        if (renderDuration <= 0) return { display: 'none' };

        const topPx = (renderStart / 60) * hourHeight;
        const heightPx = (renderDuration / 60) * hourHeight;
        const padding = density === 'compact' ? 4 : 8;
        const minH = density === 'compact' ? 24 : 28;
        const finalHeight = Math.max(heightPx - padding, minH);

        return {
            top: `${topPx}px`,
            height: `${finalHeight}px`,
            left: `${timeColWidth + 6}px`,
            right: '8px',
            zIndex: duration < 30 ? 20 : 10
        };
    };

    const getTimelineSlotStyle = (rawStart: string, rawEnd?: string, zIndex = 15) => {
        if (!rawStart) return { display: 'none' };

        const startM = parseTimeMinutes(rawStart);
        let endM = rawEnd ? parseTimeMinutes(rawEnd) : startM + 30;
        let duration = endM - startM;
        if (duration < 0) duration += 1440;
        if (duration === 0) duration = 30;

        const viewStartMinutes = startHour * 60;
        let relStart = startM - viewStartMinutes;
        if (relStart < 0) relStart += 1440;

        if (relStart >= VIEW_LIMIT * 60) return { display: 'none' };

        const renderStart = Math.max(0, relStart);
        const renderEnd = Math.min(VIEW_LIMIT * 60, relStart + duration);
        const renderDuration = renderEnd - renderStart;

        if (renderDuration <= 0) return { display: 'none' };

        const topPx = (renderStart / 60) * hourHeight;
        const heightPx = (renderDuration / 60) * hourHeight;
        const padding = density === 'compact' ? 4 : 8;
        const minH = density === 'compact' ? 26 : 32;
        const finalHeight = Math.max(heightPx - padding, minH);

        return {
            top: `${topPx}px`,
            height: `${finalHeight}px`,
            left: `${timeColWidth + 6}px`,
            right: '8px',
            zIndex
        };
    };

    const getHabitStyle = (habit: ScheduledHabitItem) => getTimelineSlotStyle(habit.startTime, habit.endTime, 15);
    const getInterviewStyle = (interview: ScheduledInterviewItem) => getTimelineSlotStyle(interview.startTime, interview.endTime, 16);
    const getStudyStyle = (study: ScheduledStudyItem) => getTimelineSlotStyle(study.startTime, study.endTime, 15);

    const isToday = (() => {
        const today = new Date();
        const m = String(today.getMonth() + 1).padStart(2, '0');
        const d = String(today.getDate()).padStart(2, '0');
        return normalizeDate(selectedDate) === `${today.getFullYear()}-${m}-${d}`;
    })();

    const getCurrentTimeIndicatorStyle = () => {
        if (!isToday) return { display: 'none' };

        const currentH = now.getHours();
        const currentM = now.getMinutes();
        let diff = currentH - startHour;
        if (diff < 0) diff += 24;
        if (diff >= VIEW_LIMIT) return { display: 'none' };
        const minutesFromStart = (diff * 60) + currentM;
        return { top: `${(minutesFromStart / 60) * hourHeight}px`, left: `0px`, right: '0px' };
    };

    const timeSlots = Array.from({ length: VIEW_LIMIT }, (_, i) => {
        const h = (startHour + i) % 24;
        return `${String(h).padStart(2, '0')}:00`;
    });

    const handleTimelineDragOver = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';

        const rect = e.currentTarget.getBoundingClientRect();
        const zoom = getEffectiveZoom(e.currentTarget);
        const y = Math.max(0, (e.clientY - rect.top) / zoom);

        const hoursFromTop = y / hourHeight;
        let totalHours = startHour + hoursFromTop;

        let absoluteHours = Math.floor(totalHours);
        let remainder = totalHours - absoluteHours;
        let absoluteMinutes = remainder < 0.5 ? 0 : 30;

        if (absoluteHours >= 24) absoluteHours -= 24;

        const newStartTime = `${String(absoluteHours).padStart(2, '0')}:${String(absoluteMinutes).padStart(2, '0')}`;

        let endHours = absoluteHours + 1;
        if (endHours >= 24) endHours -= 24;
        const newEndTime = `${String(endHours).padStart(2, '0')}:${String(absoluteMinutes).padStart(2, '0')}`;

        let relStart = absoluteHours * 60 + absoluteMinutes - (startHour * 60);
        if (relStart < 0) relStart += 1440;
        const topPx = (relStart / 60) * hourHeight;

        setDragIndicator({ top: topPx, time: newStartTime, endTime: newEndTime });
    };

    const handleTimelineDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setDragIndicator(null);
        }
    };

    const handleTimelineDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setDragIndicator(null);

        const rect = e.currentTarget.getBoundingClientRect();
        const zoom = getEffectiveZoom(e.currentTarget);
        const y = Math.max(0, (e.clientY - rect.top) / zoom);

        const hoursFromTop = y / hourHeight;
        let totalHours = startHour + hoursFromTop;

        let absoluteHours = Math.floor(totalHours);
        let remainder = totalHours - absoluteHours;
        let absoluteMinutes = remainder < 0.5 ? 0 : 30;

        if (absoluteHours >= 24) absoluteHours -= 24;

        const newStartTime = `${String(absoluteHours).padStart(2, '0')}:${String(absoluteMinutes).padStart(2, '0')}`;
        handleDrop(e, newStartTime);
    };

    return (
        <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] shadow-sm border border-slate-200 dark:border-slate-800 overflow-hidden select-none flex flex-col h-full transition-colors duration-500">

            {/* Timeline Header */}
            <div className="px-3 sm:px-5 py-2.5 sm:py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 z-50 shadow-sm dark:shadow-none flex min-w-0 justify-between items-center gap-2 shrink-0 transition-colors duration-500">
                <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 shrink-0 rounded-xl bg-indigo-600 text-white flex items-center justify-center text-sm sm:text-base shadow-indigo-200 dark:shadow-none shadow-md">
                        📅
                    </div>
                    <div className="min-w-0">
                        <h3 className="min-w-0 truncate font-black text-slate-800 dark:text-white text-xs sm:text-sm leading-none transition-colors duration-500">
                            {t('timeline_title') || 'Timeline'}
                        </h3>
                        <p className="text-[10px] text-slate-400 font-bold mt-0.5 truncate">
                            {activeTasks.length + scheduledHabits.length} {isIndo ? 'kegiatan' : 'items'}
                            {scheduledHabits.length > 0 && (
                                <span className="text-emerald-600 dark:text-emerald-400 ml-1 font-semibold">
                                    ({scheduledHabits.length} habit)
                                </span>
                            )}
                        </p>
                    </div>
                </div>

                {/* Header Controls: Now Jump + Density Switcher + Start Hour */}
                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                    {isToday && (
                        <button
                            onClick={() => scrollToCurrentTime(true)}
                            title={isIndo ? "Gulir ke jam saat ini" : "Scroll to current time"}
                            className="px-2 py-1 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-200/60 dark:border-rose-500/20 text-[10px] font-black hover:bg-rose-100 transition active:scale-95 flex items-center gap-1"
                        >
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                            <span className="hidden xs:inline">{isIndo ? 'Sekarang' : 'Now'}</span>
                        </button>
                    )}

                    {/* Density Switcher */}
                    <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200/80 dark:border-slate-700/80">
                        <button
                            onClick={() => toggleDensity('compact')}
                            title={isIndo ? "Tampilan Kompak (52px / jam) - Lebih hemat ruang" : "Compact View (52px / hr)"}
                            className={`px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-black transition ${density === 'compact' ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}
                        >
                            {isIndo ? 'Kompak' : 'Compact'}
                        </button>
                        <button
                            onClick={() => toggleDensity('normal')}
                            title={isIndo ? "Tampilan Standar (72px / jam) - Ruang kartu lebih lega" : "Normal View (72px / hr)"}
                            className={`px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-lg text-[10px] font-black transition ${density === 'normal' ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}
                        >
                            {isIndo ? 'Standar' : 'Normal'}
                        </button>
                    </div>

                    {/* Start Hour Selector */}
                    <div className="relative shrink-0">
                        <button onClick={() => setIsStartHourOpen(!isStartHourOpen)} className="flex items-center bg-slate-100 dark:bg-slate-800 p-0.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700 transition-all group">
                            <span className="hidden sm:inline text-[10px] font-black text-slate-400 dark:text-slate-500 px-1.5 uppercase tracking-tighter transition-colors duration-500">
                                {isIndo ? 'Mulai' : 'Start'}
                            </span>
                            <div className="bg-white dark:bg-slate-900 px-1.5 sm:px-2 py-0.5 rounded-lg shadow-sm dark:shadow-none border border-slate-200 dark:border-slate-700 flex items-center gap-1 transition-colors duration-500">
                                <span className="text-[10px] sm:text-[11px] font-black text-indigo-600 dark:text-indigo-400 font-mono">{String(startHour).padStart(2, '0')}:00</span>
                                <ChevronDown size={10} strokeWidth={3} className={`text-slate-400 dark:text-slate-600 group-hover:text-indigo-500 transition-transform ${isStartHourOpen ? 'rotate-180' : ''}`} />
                            </div>
                        </button>

                        {isStartHourOpen && (
                            <div className="absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-2rem)] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl dark:shadow-none border border-slate-100 dark:border-slate-800 p-3 z-[60] animate-in fade-in zoom-in-95 duration-200 transition-colors duration-500">
                                <div className="flex justify-between items-center mb-2.5 px-1">
                                    <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest transition-colors duration-500">
                                        {isIndo ? 'Mulai dari Jam' : 'Start at Hour'}
                                    </span>
                                    <button onClick={() => setIsStartHourOpen(false)} className="text-slate-300 dark:text-slate-700 hover:text-rose-500 dark:hover:text-rose-400 transition-colors">
                                        <X size={14} strokeWidth={3} />
                                    </button>
                                </div>
                                <div className="grid grid-cols-4 gap-1">
                                    {Array.from({ length: 24 }).map((_, h) => (
                                        <button
                                            key={h}
                                            onClick={() => { setStartHour(h); setIsStartHourOpen(false); }}
                                            className={`py-1.5 flex items-center justify-center rounded-xl text-[10px] font-black font-mono transition-all border ${startHour === h ? 'bg-indigo-600 border-indigo-600 text-white shadow-md' : 'bg-slate-50 dark:bg-slate-800 border-transparent text-slate-500 dark:text-slate-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 hover:text-indigo-600'}`}
                                        >
                                            {String(h).padStart(2, '0')}:00
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                        {isStartHourOpen && <div className="fixed inset-0 z-50" onClick={() => setIsStartHourOpen(false)} />}
                    </div>
                </div>
            </div>

            {/* UNFINISHED TASKS ROLLOVER BANNER */}
            {showRolloverBanner && unfinishedYesterdayTasks.length > 0 && (
                <div className="mx-3 sm:mx-6 mt-3 p-3 sm:p-3.5 rounded-2xl bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-950/30 dark:to-orange-950/30 border border-amber-200/80 dark:border-amber-800/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm animate-in fade-in slide-in-from-top-2 duration-300">
                    <div className="flex items-center gap-2.5 sm:gap-3">
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 text-xs sm:text-sm font-bold shadow-md shadow-amber-500/20">
                            ⚡
                        </div>
                        <div>
                            <p className="text-xs font-black text-amber-900 dark:text-amber-200">
                                {isIndo ? `Ada ${unfinishedYesterdayTasks.length} tugas kemarin yang belum selesai` : `You have ${unfinishedYesterdayTasks.length} unfinished tasks from yesterday`}
                            </p>
                            <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium truncate max-w-xs sm:max-w-md">
                                {unfinishedYesterdayTasks.map(t => t.title).join(', ')}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                        <button
                            onClick={onDismissRollover}
                            className="px-3 py-1.5 rounded-xl text-[11px] font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-black/5 dark:hover:bg-white/5 transition"
                        >
                            {isIndo ? 'Abaikan' : 'Dismiss'}
                        </button>
                        <button
                            onClick={onAcceptRollover}
                            className="px-3.5 py-1.5 rounded-xl text-[11px] font-black bg-amber-500 hover:bg-amber-600 text-white shadow-md shadow-amber-500/20 transition active:scale-95 flex items-center gap-1.5"
                        >
                            <span>{isIndo ? 'Pindahkan' : 'Rollover'}</span>
                            <ArrowRight size={13} strokeWidth={2.5} />
                        </button>
                    </div>
                </div>
            )}

            {/* Timeline Body */}
            <div
                ref={scrollContainerRef}
                onPointerDown={handlePointerDown}
                className={`flex-1 relative w-full bg-white dark:bg-slate-900 overflow-y-auto overflow-x-hidden transition-colors duration-500 custom-scrollbar select-none touch-pan-y ${dragIndicator ? 'cursor-copy' : (isDraggingMouse ? 'cursor-grabbing' : 'cursor-grab')}`}
            >
                <div
                    className="relative w-full"
                    style={{ height: `${VIEW_LIMIT * hourHeight}px` }}
                    onDragOver={handleTimelineDragOver}
                    onDragLeave={handleTimelineDragLeave}
                    onDrop={handleTimelineDrop}
                >

                    {/* Drag Drop Indicator - High Precision Timeblock Ghost */}
                    {dragIndicator && (
                        <div
                            className="absolute z-40 rounded-2xl border-2 border-dashed border-indigo-500 dark:border-indigo-400 bg-indigo-50/85 dark:bg-indigo-950/70 backdrop-blur-[2px] flex flex-col justify-between p-2.5 pointer-events-none shadow-lg shadow-indigo-500/10 transition-none"
                            style={{
                                top: `${dragIndicator.top}px`,
                                height: `${hourHeight}px`,
                                left: `${timeColWidth + 6}px`,
                                right: '8px'
                            }}
                        >
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-sm shrink-0">🎯</span>
                                    <span className="text-xs font-black text-indigo-950 dark:text-indigo-100 truncate">
                                        {isIndo ? 'Jadwalkan Tugas' : 'Schedule Task'}
                                    </span>
                                </div>
                                <span className="text-[10px] font-mono font-black text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900 px-2 py-0.5 rounded-md shadow-sm border border-indigo-200 dark:border-indigo-800 shrink-0">
                                    {dragIndicator.time} - {dragIndicator.endTime}
                                </span>
                            </div>
                            <div className="flex items-center justify-between text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                                <span className="flex items-center gap-1">
                                    <span>✨</span>
                                    <span>{isIndo ? 'Lepaskan untuk menjadwalkan' : 'Release to schedule'}</span>
                                </span>
                                <span className="text-[9px] bg-indigo-100 dark:bg-indigo-900/60 px-2 py-0.5 rounded font-semibold text-indigo-800 dark:text-indigo-200">
                                    1 Jam (60m)
                                </span>
                            </div>
                        </div>
                    )}

                    {/* Grid Lines & Time Slots */}
                    {timeSlots.map((time, i) => (
                        <div key={time} className="absolute w-full flex border-b border-slate-100 dark:border-slate-800" style={{ top: `${i * hourHeight}px`, height: `${hourHeight}px` }}>
                            <div
                                style={{ width: `${timeColWidth}px` }}
                                className="shrink-0 border-r border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/40 flex justify-center pt-2 transition-colors duration-500"
                            >
                                <span className="text-[10px] sm:text-[11px] font-bold text-slate-400 dark:text-slate-500 font-mono transition-colors duration-500">{time}</span>
                            </div>
                            <div
                                onClick={() => {
                                    if (hasDraggedRef.current) {
                                        hasDraggedRef.current = false;
                                        return;
                                    }
                                    onOpenTaskModal(time);
                                }}
                                className="flex-1 relative group/slot cursor-pointer hover:bg-indigo-50/15 dark:hover:bg-indigo-500/10 transition-all"
                            >
                                <div className="absolute inset-x-2 top-0.5 bottom-0.5 rounded-xl border border-transparent group-hover/slot:border-indigo-200/60 dark:group-hover/slot:border-indigo-500/30 flex items-center justify-center transition-all">
                                    <span className="opacity-0 group-hover/slot:opacity-100 text-indigo-500 dark:text-indigo-400 text-[10px] font-black tracking-wider bg-white/80 dark:bg-slate-900/80 px-2.5 py-0.5 rounded-full shadow-sm">
                                        + {time}
                                    </span>
                                </div>
                            </div>
                        </div>
                    ))}

                    {/* Current Time Indicator */}
                    <div className="absolute z-30 flex items-center pointer-events-none w-full" style={getCurrentTimeIndicatorStyle()}>
                        <div style={{ width: `${timeColWidth}px` }} className="flex justify-end pr-1 sm:pr-2">
                            <span className="text-[8px] sm:text-[9px] font-black text-white bg-rose-500 px-1 sm:px-1.5 rounded shadow-sm">
                                {isIndo ? 'Sekarang' : 'Now'}
                            </span>
                        </div>
                        <div className="flex-1 h-[2px] bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.6)]" />
                    </div>

                    {/* Tasks */}
                    {activeTasks.map((task) => {
                        const theme = getTaskTheme(task.type);
                        const style = getTaskStyle(task);
                        const duration = getDurationMinutes(task);
                        const cardHeight = typeof style.height === 'string' ? parseFloat(style.height) : 60;
                        const viewMode = (cardHeight < 46 || duration < 40) ? 'MICRO' : 'NORMAL';

                        return (
                            <div
                                key={task.id}
                                data-timeline-card="true"
                                onClick={() => editTask(task)}
                                draggable
                                onDragStart={(e) => handleDragStart(e, task.id)}
                                className={`group absolute rounded-2xl border px-0 py-0 shadow-sm cursor-pointer overflow-hidden transition-all hover:shadow-md hover:scale-[1.003] ${theme.card} ${task.completed ? 'opacity-60 grayscale filter' : ''} select-none`}
                                style={style}
                            >
                                <div className="w-full h-full relative" title={task.notes ? `📝 ${task.notes}` : ''}>

                                    {viewMode === 'MICRO' ? (
                                        <div className="flex items-center justify-between h-full px-3 gap-2">
                                            <div className="flex items-center gap-2 overflow-hidden flex-1 min-w-0">
                                                <span className="text-xs shrink-0 opacity-90">{theme.icon}</span>
                                                <span className={`font-bold text-xs truncate leading-none ${theme.text} ${task.completed ? 'line-through' : ''}`}>
                                                    {task.title}
                                                </span>
                                                <span className={`text-[10px] font-mono opacity-60 whitespace-nowrap shrink-0 ${theme.subtext}`}>
                                                    ({formatDisplayTime(task.start_time || task.startTime)} - {formatDisplayTime(task.end_time || task.endTime) || '??'})
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                {onFocusTask && (
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onFocusTask(task.title);
                                                        }}
                                                        title={isIndo ? "Fokus tugas ini dengan timer" : "Focus on task with timer"}
                                                        className="w-5 h-5 rounded-md flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 text-xs transition"
                                                    >
                                                        🎯
                                                    </button>
                                                )}
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); toggleTask(task.id); }}
                                                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors bg-white dark:bg-slate-800 hover:scale-110 ${task.completed ? 'bg-emerald-500 border-emerald-500 text-white' : theme.check}`}
                                                >
                                                    {task.completed && <Check size={10} strokeWidth={4} />}
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col justify-between h-full px-3.5 py-2.5 gap-1">
                                            <div className="flex justify-between items-center shrink-0 gap-2">
                                                <div className="flex items-center gap-2 flex-1 min-w-0 overflow-hidden">
                                                    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-lg border flex items-center gap-1 shadow-sm opacity-90 shrink-0 ${theme.badge}`}>
                                                        {theme.icon} {theme.label}
                                                    </span>
                                                    <h4 className={`font-black text-sm leading-tight truncate flex-1 min-w-0 ${theme.text} ${task.completed ? 'line-through opacity-50' : ''}`}>
                                                        {task.title}
                                                    </h4>
                                                    <span className={`text-[10px] font-mono font-bold opacity-60 shrink-0 ${theme.text}`}>
                                                        {formatDisplayTime(task.start_time || task.startTime)} - {formatDisplayTime(task.end_time || task.endTime) || '??'}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                    {onFocusTask && (
                                                        <button
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                onFocusTask(task.title);
                                                            }}
                                                            title={isIndo ? "Fokus dengan timer" : "Focus with timer"}
                                                            className="px-2 py-0.5 rounded-lg bg-white/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[10px] font-black text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 opacity-0 group-hover:opacity-100 transition shadow-sm flex items-center gap-1"
                                                        >
                                                            <span>{isIndo ? '🎯 Fokus' : '🎯 Focus'}</span>
                                                        </button>
                                                    )}
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); toggleTask(task.id); }}
                                                        className={`w-5 h-5 rounded-lg border bg-white dark:bg-slate-800 flex items-center justify-center hover:scale-110 transition-transform shrink-0 shadow-sm ${task.completed ? 'bg-emerald-500 border-emerald-500 text-white' : theme.check}`}
                                                    >
                                                        {task.completed && <Check size={12} strokeWidth={4} />}
                                                    </button>
                                                </div>
                                            </div>
                                            {task.notes && (
                                                <div className="min-h-0 flex-1 overflow-hidden mt-0.5">
                                                    <p className={`text-[11px] leading-relaxed italic opacity-75 line-clamp-1 ${theme.text}`}>
                                                        "{task.notes}"
                                                    </p>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                </div>
                            </div>
                        );
                    })}

                    {/* Scheduled Habits from Habits Domain (Virtual Projection - Zero Duplicate DB Tasks!) */}
                    {scheduledHabits.map((habit) => {
                        const style = getHabitStyle(habit);

                        return (
                            <div
                                key={`habit-${habit.id}`}
                                data-timeline-card="true"
                                draggable
                                onDragStart={(e) => {
                                    e.dataTransfer.dropEffect = 'move';
                                    e.dataTransfer.effectAllowed = 'copyMove';
                                    e.dataTransfer.setData('application/json', JSON.stringify({
                                        type: 'HABIT',
                                        id: habit.id,
                                        name: habit.name,
                                        icon: habit.icon,
                                        color: habit.color
                                    }));
                                    e.dataTransfer.setData('text/plain', habit.name);
                                }}
                                onClick={() => onHabitClick ? onHabitClick(habit) : (onToggleHabit && onToggleHabit(habit.id))}
                                className={`group absolute rounded-2xl border px-3 py-1.5 shadow-sm cursor-grab active:cursor-grabbing overflow-hidden transition-all hover:shadow-md hover:scale-[1.003] select-none ${habit.completed
                                    ? 'bg-slate-50/85 dark:bg-slate-900/60 border-slate-200/90 dark:border-slate-800 opacity-60 grayscale filter'
                                    : 'bg-emerald-50/85 dark:bg-emerald-950/25 border-emerald-300/80 dark:border-emerald-800/60 hover:border-emerald-400 dark:hover:border-emerald-700'
                                    }`}
                                style={style}
                                title={habit.notes ? `🌱 ${habit.name}: ${habit.notes}` : `🌱 Rutinitas Habit: ${habit.name}`}
                            >
                                <div className="w-full h-full flex items-center justify-between gap-2">
                                    {/* Left side: Icon, Badge, Name, Streak, Time */}
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                        {/* Badge */}
                                        <span className="px-1.5 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-wider bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border border-emerald-300/50 dark:border-emerald-700/50 flex items-center gap-1 shrink-0">
                                            <span>{habit.icon || '🌱'}</span>
                                            <span className="hidden xs:inline">HABIT</span>
                                        </span>

                                        {/* Name */}
                                        <span className={`font-black text-xs sm:text-sm truncate ${habit.completed ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'
                                            }`}>
                                            {habit.name}
                                        </span>

                                        {/* Streak */}
                                        {habit.streak > 0 && (
                                            <span className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-200/60 dark:border-amber-800/40 text-[9px] font-black shrink-0">
                                                🔥 {habit.streak}d
                                            </span>
                                        )}

                                        {/* Time */}
                                        <span className="text-[10px] font-mono font-bold text-slate-400 dark:text-slate-500 shrink-0 ml-auto hidden md:inline">
                                            {habit.startTime} - {habit.endTime}
                                        </span>
                                    </div>

                                    {/* Right side: Checkbox */}
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (onToggleHabit) onToggleHabit(habit.id);
                                        }}
                                        className="p-1 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition shrink-0"
                                        title={habit.completed ? (isIndo ? 'Batalkan selesai' : 'Mark uncompleted') : (isIndo ? 'Tandai selesai' : 'Mark completed')}
                                    >
                                        {habit.completed ? (
                                            <CheckCircle2 size={19} className="text-emerald-500 transition-transform active:scale-90" />
                                        ) : (
                                            <Circle size={19} className="text-slate-300 dark:text-slate-600 hover:text-emerald-500 transition-transform active:scale-90" />
                                        )}
                                    </button>
                                </div>
                            </div>
                        );
                    })}

                    {/* Scheduled Job Interviews (Virtual Projection) */}
                    {scheduledInterviews.map((interview) => {
                        const style = getInterviewStyle(interview);
                        const isDone = interview.status === 'completed' || interview.status === 'passed';

                        return (
                            <div
                                key={`interview-${interview.id}`}
                                data-timeline-card="true"
                                onClick={() => onInterviewClick && onInterviewClick(interview)}
                                className={`group absolute rounded-2xl border px-3 py-1.5 shadow-sm cursor-pointer overflow-hidden transition-all hover:shadow-md hover:scale-[1.003] select-none ${isDone
                                    ? 'bg-slate-50/85 dark:bg-slate-900/60 border-slate-200/90 dark:border-slate-800 opacity-60 grayscale filter'
                                    : 'bg-blue-50/90 dark:bg-blue-950/30 border-blue-300/80 dark:border-blue-800/60 hover:border-blue-400 dark:hover:border-blue-700'
                                    }`}
                                style={style}
                                title={`💼 ${interview.company} • ${interview.roundTitle}`}
                            >
                                <div className="w-full h-full flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                        <span className="px-1.5 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-wider bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 border border-blue-300/50 dark:border-blue-700/50 flex items-center gap-1 shrink-0">
                                            <Briefcase size={10} strokeWidth={2.5} />
                                            <span>INTERVIEW</span>
                                        </span>

                                        <span className={`font-black text-xs sm:text-sm truncate ${isDone ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'
                                            }`}>
                                            {interview.company} • {interview.roundTitle}
                                        </span>

                                        {interview.meetingLink && (
                                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-100/70 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-[9px] font-bold shrink-0">
                                                <Video size={10} />
                                                <span className="hidden sm:inline">Online</span>
                                            </span>
                                        )}

                                        <span className="text-[10px] font-mono font-bold text-slate-400 dark:text-slate-500 shrink-0 ml-auto hidden md:inline">
                                            {interview.startTime} - {interview.endTime}
                                        </span>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (onToggleInterviewCompleted) onToggleInterviewCompleted(interview.jobId, interview.id);
                                        }}
                                        className="p-1 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition shrink-0"
                                        title={isDone ? (isIndo ? 'Batalkan selesai' : 'Mark uncompleted') : (isIndo ? 'Tandai selesai' : 'Mark completed')}
                                    >
                                        {isDone ? (
                                            <CheckCircle2 size={19} className="text-blue-500 transition-transform active:scale-90" />
                                        ) : (
                                            <Circle size={19} className="text-slate-300 dark:text-slate-600 hover:text-blue-500 transition-transform active:scale-90" />
                                        )}
                                    </button>
                                </div>
                            </div>
                        );
                    })}

                    {/* Scheduled Study Assignments (Virtual Projection) */}
                    {scheduledStudyTasks.map((study) => {
                        const style = getStudyStyle(study);

                        return (
                            <div
                                key={`study-${study.id}`}
                                data-timeline-card="true"
                                onClick={() => onStudyClick && onStudyClick(study)}
                                className={`group absolute rounded-2xl border px-3 py-1.5 shadow-sm cursor-pointer overflow-hidden transition-all hover:shadow-md hover:scale-[1.003] select-none ${study.completed
                                    ? 'bg-slate-50/85 dark:bg-slate-900/60 border-slate-200/90 dark:border-slate-800 opacity-60 grayscale filter'
                                    : 'bg-purple-50/90 dark:bg-purple-950/30 border-purple-300/80 dark:border-purple-800/60 hover:border-purple-400 dark:hover:border-purple-700'
                                    }`}
                                style={style}
                                title={`📚 ${study.courseName}: ${study.title}`}
                            >
                                <div className="w-full h-full flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                        <span className="px-1.5 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-wider bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 border border-purple-300/50 dark:border-purple-700/50 flex items-center gap-1 shrink-0">
                                            <BookOpen size={10} strokeWidth={2.5} />
                                            <span>STUDY</span>
                                        </span>

                                        <span className={`font-black text-xs sm:text-sm truncate ${study.completed ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-slate-100'
                                            }`}>
                                            {study.courseName}: {study.title}
                                        </span>

                                        {study.priority === 'urgent' && (
                                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-400 text-[9px] font-black shrink-0">
                                                🚨 Urgent
                                            </span>
                                        )}

                                        <span className="text-[10px] font-mono font-bold text-slate-400 dark:text-slate-500 shrink-0 ml-auto hidden md:inline">
                                            {study.startTime} - {study.endTime}
                                        </span>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            if (onToggleStudyCompleted) onToggleStudyCompleted(study.id);
                                        }}
                                        className="p-1 rounded-xl hover:bg-black/5 dark:hover:bg-white/5 transition shrink-0"
                                        title={study.completed ? (isIndo ? 'Batalkan selesai' : 'Mark uncompleted') : (isIndo ? 'Tandai selesai' : 'Mark completed')}
                                    >
                                        {study.completed ? (
                                            <CheckCircle2 size={19} className="text-purple-500 transition-transform active:scale-90" />
                                        ) : (
                                            <Circle size={19} className="text-slate-300 dark:text-slate-600 hover:text-purple-500 transition-transform active:scale-90" />
                                        )}
                                    </button>
                                </div>
                            </div>
                        );
                    })}

                </div>
            </div>
        </div>
    );
}
