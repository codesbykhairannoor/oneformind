export interface PlannerJournalSummaryInput {
    dateStr: string;
    isIndo: boolean;
    tasks?: any[];
    habits?: any[];
    includeHabits?: boolean;
    isPlannerActive?: boolean;
    isHabitActive?: boolean;
    waterGlasses?: number;
    meals?: { breakfast?: string; lunch?: string; dinner?: string } | null;
    notes?: string;
}

export interface CompiledPlannerJournalSummary {
    title: string;
    content: string;
    mood: 'awesome' | 'good' | 'okay';
}

export function filterMonthActiveHabits(habits: any[], targetMonth: string): any[] {
    if (!Array.isArray(habits)) return [];
    const seenIds = new Set<string>();
    const seenNames = new Set<string>();

    return habits.filter((h: any) => {
        if (!h) return false;
        if (h.isArchived || h.is_archived || h.archived) return false;

        let meta: Record<string, any> = {};
        if (typeof h.status === 'string' && h.status.startsWith('{')) {
            try { meta = JSON.parse(h.status); } catch { }
        } else if (typeof h.status === 'object' && h.status !== null) {
            meta = h.status;
        }
        if (h.status === 'graduated' || meta.status === 'graduated') return false;

        // Strictly scope to the selected month (YYYY-MM) when period is present
        if (targetMonth && h.period && h.period !== targetMonth) return false;

        const idKey = String(h.id || '');
        const nameKey = String(h.name || '').trim().toLowerCase();
        if (idKey && seenIds.has(idKey)) return false;
        if (nameKey && seenNames.has(nameKey)) return false;
        if (idKey) seenIds.add(idKey);
        if (nameKey) seenNames.add(nameKey);

        return true;
    });
}

export function buildCleanPlannerJournalSummary({
    dateStr,
    isIndo,
    tasks = [],
    habits = [],
    includeHabits = true,
    isPlannerActive = true,
    isHabitActive = true,
    waterGlasses = 0,
    meals = null,
    notes = '',
}: PlannerJournalSummaryInput): CompiledPlannerJournalSummary {
    const targetDate = dateStr || new Date().toISOString().split('T')[0];
    const targetMonth = targetDate.slice(0, 7);

    let displayDate = targetDate;
    try {
        const dateObj = new Date(`${targetDate}T12:00:00`);
        displayDate = dateObj.toLocaleDateString(isIndo ? 'id-ID' : 'en-US', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
        });
    } catch { }

    const dateTasks = (Array.isArray(tasks) ? tasks : []).filter((t: any) => {
        const tDate = t?.date ? String(t.date).split('T')[0] : targetDate;
        return tDate === targetDate;
    });

    const isTaskDone = (t: any) => Boolean(t?.isCompleted || t?.completed);
    const completedTasks = dateTasks.filter(isTaskDone);
    const pendingTasks = dateTasks.filter((t: any) => !isTaskDone(t));

    const formatTaskTime = (t: any) => {
        const start = t?.startTime || t?.start_time || '';
        const end = t?.endTime || t?.end_time || '';
        if (!start) return '';
        const cleanStart = String(start).includes('T') ? String(start).split('T')[1].slice(0, 5) : String(start).slice(0, 5);
        const cleanEnd = end ? (String(end).includes('T') ? String(end).split('T')[1].slice(0, 5) : String(end).slice(0, 5)) : '';
        return cleanEnd ? ` (${cleanStart} - ${cleanEnd})` : ` (${cleanStart})`;
    };

    const sections: string[] = [];
    sections.push(isIndo ? `Refleksi Harian — ${displayDate}` : `Daily Reflection — ${displayDate}`);

    if (isPlannerActive) {
        const taskBlock: string[] = [];
        taskBlock.push(isIndo
            ? `Eksekusi Tugas (${completedTasks.length}/${dateTasks.length} selesai)`
            : `Task Execution (${completedTasks.length}/${dateTasks.length} completed)`);

        if (completedTasks.length > 0) {
            taskBlock.push(isIndo ? 'Selesai:' : 'Completed:');
            completedTasks.forEach((t: any) => {
                taskBlock.push(`• ✓ ${t.title}${formatTaskTime(t)}`);
            });
        }

        if (pendingTasks.length > 0) {
            taskBlock.push(isIndo ? 'Belum selesai:' : 'Pending:');
            pendingTasks.forEach((t: any) => {
                taskBlock.push(`• ○ ${t.title}${formatTaskTime(t)}`);
            });
        }

        if (dateTasks.length === 0) {
            taskBlock.push(isIndo ? '• Belum ada tugas terjadwal hari ini.' : '• No tasks scheduled for this day.');
        }

        sections.push(taskBlock.join('\n'));
    }

    if (isHabitActive && includeHabits) {
        const monthHabits = filterMonthActiveHabits(habits, targetMonth);
        const habitBlock: string[] = [];
        habitBlock.push(isIndo ? 'Kebiasaan Bulan Ini' : 'Habits This Month');

        if (monthHabits.length > 0) {
            monthHabits.forEach((h: any) => {
                const isDone = Array.isArray(h.logs) && h.logs.some((l: any) => {
                    const lDate = l?.date ? String(l.date).split('T')[0] : '';
                    return lDate === targetDate && (l.status === 'completed' || l.completed || Number(l.value) > 0);
                });
                const statusText = isDone
                    ? (isIndo ? 'Selesai' : 'Done')
                    : (isIndo ? 'Belum' : 'Not yet');
                habitBlock.push(`• ${h.icon || '🌱'} ${h.name} — ${statusText}`);
            });
        } else {
            habitBlock.push(isIndo ? '• Tidak ada kebiasaan aktif di bulan ini.' : '• No active habits for this month.');
        }

        sections.push(habitBlock.join('\n'));
    }

    if (isPlannerActive) {
        const mealParts = [
            meals?.breakfast?.trim() ? `${isIndo ? 'Sarapan' : 'Breakfast'}: ${meals.breakfast.trim()}` : null,
            meals?.lunch?.trim() ? `${isIndo ? 'Siang' : 'Lunch'}: ${meals.lunch.trim()}` : null,
            meals?.dinner?.trim() ? `${isIndo ? 'Malam' : 'Dinner'}: ${meals.dinner.trim()}` : null,
        ].filter(Boolean);

        const healthBlock: string[] = [];
        healthBlock.push(isIndo ? 'Catatan & Kesehatan Harian' : 'Daily Notes & Wellness');
        healthBlock.push(isIndo
            ? `• Hidrasi: ${waterGlasses || 0} gelas air`
            : `• Hydration: ${waterGlasses || 0} glasses of water`);
        if (mealParts.length > 0) {
            healthBlock.push(isIndo
                ? `• Nutrisi: ${mealParts.join(' | ')}`
                : `• Nutrition: ${mealParts.join(' | ')}`);
        }
        if (notes && notes.trim()) {
            healthBlock.push(isIndo
                ? `• Catatan Harian: ${notes.trim()}`
                : `• Daily Notes: ${notes.trim()}`);
        }
        sections.push(healthBlock.join('\n'));
    }

    sections.push(
        isIndo
            ? `Refleksi Malam\n1. Kemenangan terbesar hari ini:\n2. Pelajaran atau kendala utama:\n3. Prioritas utama besok:`
            : `Evening Reflection\n1. Biggest win today:\n2. Main lesson or obstacle:\n3. Top priority for tomorrow:`
    );

    const mood: CompiledPlannerJournalSummary['mood'] =
        completedTasks.length >= 3 && pendingTasks.length === 0
            ? 'awesome'
            : completedTasks.length > 0
                ? 'good'
                : 'okay';

    return {
        title: isIndo ? `Refleksi Harian — ${displayDate}` : `Evening Reflection — ${displayDate}`,
        content: sections.join('\n\n'),
        mood,
    };
}
