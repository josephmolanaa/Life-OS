export type Task = { id: string; label: string; done: boolean; priority: 'LOW' | 'MEDIUM' | 'HIGH'; due_date?: string | null; due_time?: string | null; start_time?: string | null; end_time?: string | null; created_at?: string };
export type TaskView = 'inbox' | 'today' | 'upcoming' | 'timeline';
export function validTaskDate(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1000-01-01') return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function validTaskTime(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== 'string') return false;
  const match = value.match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  return !!match;
}
export function validTimeRange(start: unknown, end: unknown): boolean {
  if (!start && !end) return true;
  if (start && !validTaskTime(start)) return false;
  if (end && !validTaskTime(end)) return false;
  if (start && end) return String(start) <= String(end);
  return true;
}
export function parseTodoRow<T extends { label: string; start_time?: string | null; end_time?: string | null }>(todo: T): T {
  if (!todo) return todo;
  if (todo.start_time) return todo;
  if (!todo.label) return todo;
  const match = todo.label.match(/\s*\[time:([0-9:]*)-([0-9:]*)\]$/);
  if (match) {
    return {
      ...todo,
      label: todo.label.replace(match[0], '').trim(),
      start_time: match[1] || null,
      end_time: match[2] || null
    };
  }
  return todo;
}
export function encodeTimeMetadata(label: string, start?: unknown, end?: unknown): string {
  const clean = label.replace(/\s*\[time:[^\]]*\]$/, '').trim();
  const s = typeof start === 'string' && start.trim() ? start.trim() : '';
  const e = typeof end === 'string' && end.trim() ? end.trim() : '';
  if (!s && !e) return clean;
  return `${clean} [time:${s}-${e}]`;
}
export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function addDays(value: string, days: number) {
  const date = new Date(`${value}T12:00:00`);
  date.setDate(date.getDate() + days);
  return localDate(date);
}
export function shiftMonth(value: string, delta: number) {
  const date = new Date(`${value.slice(0, 7)}-01T12:00:00`);
  date.setMonth(date.getMonth() + delta);
  return localDate(date);
}

export function weekStart(value: string) {
  const offset = (new Date(`${value}T12:00:00`).getDay() + 6) % 7;
  return addDays(value, -offset);
}

export function monthGrid(value: string) {
  const monday = weekStart(`${value.slice(0, 7)}-01`);
  return Array.from({ length: 42 }, (_, i) => addDays(monday, i));
}

const HOUR = 60 * 60 * 1000;
type ScheduledTask = Pick<Task, 'due_date' | 'due_time' | 'start_time' | 'end_time' | 'done'>;
const progressAt = (done: boolean, now: number, from: number, to: number) => done ? 100 : Math.max(0, Math.min(100, (now - from) / (to - from) * 100));

export function dailyTimeline(now: number) {
  const start = now - 3 * HOUR;
  const end = now + 24 * HOUR;
  const hour = new Date(start);
  // Subtract elapsed minutes so the second occurrence of a repeated DST hour stays distinct.
  const firstHour = start - hour.getMinutes() * 60_000 - hour.getSeconds() * 1000 - hour.getMilliseconds();
  const columns = Array.from({ length: Math.ceil((end - firstHour) / HOUR) }, (_, index) => {
    const time = firstHour + index * HOUR;
    const from = Math.max(time, start);
    return { time, from, to: Math.min(time + HOUR, end) };
  });
  return { start, end, hour: HOUR, columns };
}

const DAY = 24 * HOUR;
const dayStamp = (date: string) => Date.parse(`${date}T00:00:00Z`);
const clockStamp = (time: string) => Date.parse(`1970-01-01T${time}Z`);
const endsNextDay = (start: string, end: string) => clockStamp(end) < clockStamp(start);

export function dueTaskReminders(tasks: readonly (ScheduledTask & Pick<Task, 'id' | 'label'>)[], now: number) {
  const lead = 5 * 60_000;
  return tasks.flatMap(task => {
    if (task.done || !task.due_date) return [];
    const time = task.start_time || task.due_time;
    if (!time || !validTaskTime(time)) return [];
    const start = new Date(`${task.due_date}T${time}`).getTime();
    const events = [{ phase: 'start' as const, at: start, from: start - lead }];
    const end = task.start_time && task.end_time && validTaskTime(task.end_time)
      ? new Date(`${endsNextDay(time, task.end_time) ? addDays(task.due_date, 1) : task.due_date}T${task.end_time}`).getTime()
      : NaN;
    return [...events, { phase: 'end' as const, at: end, from: Math.max(start, end - lead) }]
      .filter(event => event.from <= now && now < event.at)
      .map(event => ({ ...event, key: `${task.id}:${event.phase}:${event.at}`, label: task.label }));
  }).sort((a, b) => a.at - b.at);
}

export function dailyTaskBar(task: ScheduledTask, { start, end }: ReturnType<typeof dailyTimeline>, now: number) {
  if (!task.due_date) return null;
  const taskStart = new Date(`${task.due_date}T${task.start_time || task.due_time || '09:00'}`).getTime();
  let taskEnd = taskStart + HOUR;
  if (task.start_time && task.end_time) {
    const endDate = endsNextDay(task.start_time, task.end_time) ? addDays(task.due_date, 1) : task.due_date;
    taskEnd = Math.max(taskStart + 60_000, new Date(`${endDate}T${task.end_time}`).getTime());
  }
  const from = Math.max(taskStart, start);
  const to = Math.min(taskEnd, end);
  if (!(to > from)) return null;
  return { offset: (from - start) / HOUR, duration: (to - from) / HOUR, progress: progressAt(task.done, now, from, to) };
}

// Weekly columns have equal widths even when the local clock changes for DST.
export function weeklyTaskBar(task: ScheduledTask, firstDay: string, days: number, now: Date) {
  if (!task.due_date) return null;
  const origin = dayStamp(firstDay);
  const day = dayStamp(task.due_date) - origin;
  const from = day + clockStamp(task.start_time || task.due_time || '12:00');
  const to = task.start_time && task.end_time
    ? day + clockStamp(task.end_time) + (endsNextDay(task.start_time, task.end_time) ? DAY : 0)
    : from;
  const rangeEnd = days * DAY;
  const clock = dayStamp(localDate(now)) - origin + now.getHours() * HOUR + now.getMinutes() * 60_000;
  if (to === from) {
    if (!(from >= 0 && from < rangeEnd)) return null;
    return { offset: from / DAY, duration: 0, progress: task.done || clock >= from ? 100 : 0 };
  }
  const visibleStart = Math.max(0, from);
  const visibleEnd = Math.min(rangeEnd, to);
  if (!(visibleEnd > visibleStart)) return null;
  return { offset: visibleStart / DAY, duration: (visibleEnd - visibleStart) / DAY, progress: progressAt(task.done, clock, visibleStart, visibleEnd) };
}

export function visibleTasks(tasks: Task[], view: TaskView, today: string, start: string, completed: boolean, priority: string, search: string, sort: string, end?: string) {
  const ranks = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  return tasks.filter(task => (completed || !task.done) && (priority === 'all' || task.priority === priority) && task.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) &&
    (view === 'inbox' || view === 'timeline' || (view === 'today' ? !!task.due_date && task.due_date <= today : !!task.due_date && task.due_date >= start && task.due_date <= (end || addDays(start, 6)))))
    .sort((a, b) => Number(a.done) - Number(b.done) || (sort === 'priority' ? ranks[a.priority] - ranks[b.priority] : sort === 'title' ? a.label.localeCompare(b.label) : sort === 'date' ? (a.due_date || '9999').localeCompare(b.due_date || '9999') || (a.due_time || '99:99').localeCompare(b.due_time || '99:99') : (a.due_time || '99:99').localeCompare(b.due_time || '99:99')));
}

const DAY_INDICES: Record<string, number> = {
  senin: 1, monday: 1, mon: 1,
  selasa: 2, tuesday: 2, tue: 2,
  rabu: 3, wednesday: 3, wed: 3,
  kamis: 4, thursday: 4, thu: 4,
  jumat: 5, "jum'at": 5, friday: 5, fri: 5,
  sabtu: 6, saturday: 6, sat: 6,
  minggu: 7, ahad: 7, sunday: 7, sun: 7
};

export function parseTaskDateInput(text: string, baseDate = localDate()): { label: string; dueDate: string | null; dueTime: string | null } {
  let working = text.trim();
  if (!working) return { label: '', dueDate: null, dueTime: null };

  let extractedTime: string | null = null;

  // 0. Deteksi pola waktu (jam)
  // Format 12-jam: "jam 3 sore", "jam 8 malam", "jam 7 pagi", "jam 1 siang", "at 5pm", "at 10:00 am", "5:30 pm"
  const timePeriodRegex = /\b(?:(?:jam|pukul|at)\s+)?([1-9]|1[0-2])(?::([0-5]\d))?\s*(pagi|siang|sore|malam|am|pm)\b/i;
  const timePeriodMatch = working.match(timePeriodRegex);
  if (timePeriodMatch) {
    let hours = Number(timePeriodMatch[1]);
    const minutes = timePeriodMatch[2] ? String(Number(timePeriodMatch[2])).padStart(2, '0') : '00';
    const period = timePeriodMatch[3].toLowerCase();

    if (['malam', 'pm'].includes(period) && hours < 12) hours += 12;
    else if (['malam', 'pm'].includes(period) && hours === 12) hours = 0; // jam 12 malam = tengah malam 00:00
    else if (['sore'].includes(period) && hours < 12) hours += 12;
    else if (['siang'].includes(period) && hours < 12 && hours !== 12) hours += (hours <= 3 ? 12 : 0);
    else if (['pagi', 'am'].includes(period) && hours === 12) hours = 0;

    extractedTime = `${String(hours).padStart(2, '0')}:${minutes}`;
    working = working.replace(timePeriodMatch[0], ' ');
  } else {
    // Format: "jam 14:30", "jam 14.30", "pukul 15:00", "at 14:00"
    const timeExactRegex = /\b(?:jam|pukul|at)\s+([01]?\d|2[0-3])[:.]([0-5]\d)\b/i;
    const timeExactMatch = working.match(timeExactRegex);
    if (timeExactMatch) {
      const hours = String(Number(timeExactMatch[1])).padStart(2, '0');
      const minutes = String(Number(timeExactMatch[2])).padStart(2, '0');
      extractedTime = `${hours}:${minutes}`;
      working = working.replace(timeExactMatch[0], ' ');
    } else {
      // Format 24-jam langsung: "14:30" atau "20.15"
      const direct24Regex = /\b([01]\d|2[0-3])[:.]([0-5]\d)\b/;
      const direct24Match = working.match(direct24Regex);
      if (direct24Match) {
        extractedTime = `${direct24Match[1]}:${direct24Match[2]}`;
        working = working.replace(direct24Match[0], ' ');
      }
    }
  }

  working = working.replace(/\s{2,}/g, ' ').trim();

  const base = new Date(`${baseDate}T12:00:00`);
  const currentDay = base.getDay() === 0 ? 7 : base.getDay(); // 1=Mon, 7=Sun

  // 1. Hari ini / today / nanti / later
  const todayRegex = /\b(?:hari\s+ini|today|nanti(?:\s+(?:siang|sore|malam))?|later)\b/i;
  if (todayRegex.test(working)) {
    return {
      label: working.replace(todayRegex, '').replace(/\b(?:di|pada|on)\s*$/i, '').replace(/\b(?:di|pada|on)\s+/i, '').replace(/\s{2,}/g, ' ').trim(),
      dueDate: baseDate,
      dueTime: extractedTime
    };
  }

  // 2. Lusa / day after tomorrow
  const lusaRegex = /\b(?:lusa|day\s+after\s+tomorrow)\b/i;
  if (lusaRegex.test(working)) {
    return {
      label: working.replace(lusaRegex, '').replace(/\b(?:di|pada|on)\s*$/i, '').replace(/\b(?:di|pada|on)\s+/i, '').replace(/\s{2,}/g, ' ').trim(),
      dueDate: addDays(baseDate, 2),
      dueTime: extractedTime
    };
  }

  // 3. Besok / tomorrow
  const besokRegex = /\b(?:besok|tomorrow)\b/i;
  if (besokRegex.test(working)) {
    return {
      label: working.replace(besokRegex, '').replace(/\b(?:di|pada|on)\s*$/i, '').replace(/\b(?:di|pada|on)\s+/i, '').replace(/\s{2,}/g, ' ').trim(),
      dueDate: addDays(baseDate, 1),
      dueTime: extractedTime
    };
  }

  // 4. [hari] depan / next [day]
  const nextDayRegex = /\b(?:next\s+(senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|ahad|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|(senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|ahad|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+depan)\b/i;
  const nextMatch = working.match(nextDayRegex);
  if (nextMatch) {
    const rawDay = (nextMatch[1] || nextMatch[2]).toLowerCase();
    const targetIdx = DAY_INDICES[rawDay];
    if (targetIdx !== undefined) {
      let diff = targetIdx - currentDay;
      if (diff <= 0) diff += 7;
      diff += 7; // minggu berikutnya
      return {
        label: working.replace(nextMatch[0], '').replace(/\b(?:di|pada|on)\s*$/i, '').replace(/\b(?:di|pada|on)\s+/i, '').replace(/\s{2,}/g, ' ').trim(),
        dueDate: addDays(baseDate, diff),
        dueTime: extractedTime
      };
    }
  }

  // 5. Nama hari biasa: "di hari jumat", "pada jumat", "hari jumat", "jumat"
  const dayRegex = /\b(?:(?:di|pada)\s+)?(?:hari\s+)?(senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|ahad|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
  const dayMatch = working.match(dayRegex);
  if (dayMatch) {
    const rawDay = dayMatch[1].toLowerCase();
    const targetIdx = DAY_INDICES[rawDay];
    if (targetIdx !== undefined) {
      let diff = targetIdx - currentDay;
      if (diff <= 0) diff += 7; // hari terdekat mendatang
      return {
        label: working.replace(dayMatch[0], '').replace(/\b(?:di|pada|on)\s*$/i, '').replace(/\b(?:di|pada|on)\s+/i, '').replace(/\s{2,}/g, ' ').trim(),
        dueDate: addDays(baseDate, diff),
        dueTime: extractedTime
      };
    }
  }

  // 6. Jika hanya ada jam tanpa tanggal, default-kan tanggal ke hari ini (baseDate)
  if (extractedTime) {
    return {
      label: working.replace(/\b(?:di|pada|on)\s*$/i, '').trim(),
      dueDate: baseDate,
      dueTime: extractedTime
    };
  }

  return { label: working.replace(/\b(?:di|pada|on)\s*$/i, '').trim(), dueDate: null, dueTime: null };
}


