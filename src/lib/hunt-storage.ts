'use client';

import { localDate, addDays } from '@/lib/todoist';
import { NIGHT_FALLBACK_CUTOFF_HOUR, type ManualDayStart } from '@/lib/hunt-score';

const ACTIVE_DATE_KEY = 'lifeos-hunt-active-date';
const WATER_KEY_PREFIX = 'lifeos-duckies-water-';
const DAY_START_KEY_PREFIX = 'lifeos-hunt-day-start-';
const PILLARS_KEY_PREFIX = 'lifeos-hunt-pillars-';
export const BOUNTY_KEY_PREFIX = 'lifeos-hunt-bounty-';
export const MERGE_SHIFT_KEY_PREFIX = 'lifeos-hunt-merge-shift-';

export const HUNT_STORAGE_EVENT = 'lifeos-hunt-storage-sync';

export type HuntPillarsSnapshot = {
  work: number;
  water: number;
  diary: number;
  bounty: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateKey(value: unknown): value is string {
  return typeof value === 'string' && DATE_RE.test(value);
}

function dateToLegacyDayString(date: string): string {
  return new Date(`${date}T12:00:00`).toDateString();
}

export function waterKey(date: string): string {
  return `${WATER_KEY_PREFIX}${date}`;
}

export function dayStartKey(calendarDate: string): string {
  return `${DAY_START_KEY_PREFIX}${calendarDate}`;
}

export function bountyKey(date: string): string {
  return `${BOUNTY_KEY_PREFIX}${date}`;
}

export function mergeShiftKey(date: string): string {
  return `${MERGE_SHIFT_KEY_PREFIX}${date}`;
}

export function pillarsKey(date: string): string {
  return `${PILLARS_KEY_PREFIX}${date}`;
}

function emitLocalSync() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(HUNT_STORAGE_EVENT));
}

export function readManualDayStart(calendarDate: string): ManualDayStart | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(dayStartKey(calendarDate));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ManualDayStart>;
    if (
      parsed.calendarDate !== calendarDate ||
      typeof parsed.cutoffHour !== 'number' ||
      !Number.isInteger(parsed.cutoffHour) ||
      parsed.cutoffHour < 0 ||
      parsed.cutoffHour > 23 ||
      typeof parsed.baselineMinutesInCutoffHour !== 'number' ||
      parsed.baselineMinutesInCutoffHour < 0
    ) {
      return null;
    }
    return {
      calendarDate,
      cutoffHour: parsed.cutoffHour,
      baselineMinutesInCutoffHour: parsed.baselineMinutesInCutoffHour,
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function writeManualDayStart(calendarDate: string, value: ManualDayStart | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (value) {
      localStorage.setItem(dayStartKey(calendarDate), JSON.stringify(value));
      writeActiveHuntDate(calendarDate, calendarDate);
    } else {
      localStorage.removeItem(dayStartKey(calendarDate));
    }
    emitLocalSync();
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

export function writeActiveHuntDate(calendarDate: string, huntDate: string): void {
  if (typeof window === 'undefined') return;
  try {
    const prev = localStorage.getItem(ACTIVE_DATE_KEY);
    const next = JSON.stringify({ calendarDate, huntDate });
    if (prev !== next) {
      localStorage.setItem(ACTIVE_DATE_KEY, next);
      emitLocalSync();
    }
  } catch {
    // Ignore storage failures.
  }
}

/**
 * Resolves the active logical hunt date shared by Dashboard, Duckies, and Diary.
 * Priority:
 * 1. User's explicit "Start new day" for today -> calendarDate.
 * 2. Last active date resolved by Dashboard's ActivityWatch shift detector for today.
 * 3. Fallback when Dashboard hasn't run yet today: before 05:00 stays on yesterday.
 */
export function getActiveHuntDate(now = new Date()): string {
  const calDate = localDate(now);
  if (typeof window === 'undefined') return calDate;

  if (readManualDayStart(calDate)) return calDate;

  try {
    const raw = localStorage.getItem(ACTIVE_DATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { calendarDate?: unknown; huntDate?: unknown };
      if (
        parsed.calendarDate === calDate &&
        isValidDateKey(parsed.huntDate) &&
        (parsed.huntDate === calDate || parsed.huntDate === addDays(calDate, -1))
      ) {
        return parsed.huntDate;
      }
    }
  } catch {
    // Ignore corrupt value.
  }

  return now.getHours() < NIGHT_FALLBACK_CUTOFF_HOUR ? addDays(calDate, -1) : calDate;
}

export function readWaterGoal(): number {
  if (typeof window === 'undefined') return 2000;
  try {
    const goal = Number(localStorage.getItem('lifeos-duckies-water-goal'));
    return Number.isFinite(goal) && goal >= 250 && goal <= 10000 ? goal : 2000;
  } catch {
    return 2000;
  }
}

/**
 * Reads water ml for a specific logical date (YYYY-MM-DD), falling back smoothly
 * to the legacy single-slot `lifeos-duckies-state` key for backward compatibility.
 */
export function readWaterForDate(date: string): { ml: number; goal: number } {
  const goal = readWaterGoal();
  if (typeof window === 'undefined') return { ml: 0, goal };
  try {
    const perDate = localStorage.getItem(waterKey(date));
    if (perDate !== null) {
      const parsed = Number(perDate);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 10000) {
        return { ml: parsed, goal };
      }
    }
    const legacy = JSON.parse(localStorage.getItem('lifeos-duckies-state') || '{}');
    if (
      Number.isInteger(legacy.water) &&
      legacy.water >= 0 &&
      legacy.water <= 10000 &&
      (legacy.date === date || legacy.day === dateToLegacyDayString(date))
    ) {
      return { ml: legacy.water, goal };
    }
  } catch {
    // Fallback to zero.
  }
  return { ml: 0, goal };
}

/**
 * Persists water ml per logical date (YYYY-MM-DD) so midnight never wipes an
 * active night-owl session's hydration progress.
 */
export function writeWaterForDate(date: string, ml: number, seconds?: number): void {
  if (typeof window === 'undefined') return;
  const clamped = Math.min(10000, Math.max(0, Math.round(ml)));
  try {
    localStorage.setItem(waterKey(date), String(clamped));
    const existing = JSON.parse(localStorage.getItem('lifeos-duckies-state') || '{}');
    const nextSeconds = typeof seconds === 'number' && Number.isInteger(seconds)
      ? seconds
      : (Number.isInteger(existing.seconds) ? existing.seconds : 1500);
    localStorage.setItem(
      'lifeos-duckies-state',
      JSON.stringify({
        seconds: nextSeconds,
        water: clamped,
        day: dateToLegacyDayString(date),
        date,
      }),
    );
    emitLocalSync();
    pruneOldHuntKeys();
  } catch {
    // Ignore storage failures.
  }
}

export function readPillarsSnapshot(date: string): HuntPillarsSnapshot {
  if (typeof window === 'undefined') return { work: 0, water: 0, diary: 0, bounty: 0 };
  try {
    const raw = JSON.parse(localStorage.getItem(pillarsKey(date)) || '{}') as Partial<HuntPillarsSnapshot>;
    return {
      work: typeof raw.work === 'number' && raw.work >= 0 && raw.work <= 2 ? raw.work : 0,
      water: raw.water === 1 ? 1 : 0,
      diary: raw.diary === 1 ? 1 : 0,
      bounty: raw.bounty === 1 ? 1 : 0,
    };
  } catch {
    return { work: 0, water: 0, diary: 0, bounty: 0 };
  }
}

export function writePillarsSnapshot(date: string, next: HuntPillarsSnapshot): HuntPillarsSnapshot {
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(pillarsKey(date), JSON.stringify(next));
    } catch {
      // Ignore storage failures.
    }
  }
  return next;
}

/**
 * Updates one or more local hunt pillars for `date` (used by Duckies & Diary
 * when the Dashboard isn't mounted) and pushes the combined score safely to
 * `/api/hunt` with `mode: 'max'` (or `'exact'` only on explicit user undo).
 */
export async function syncHuntPillar(
  date: string,
  patch: Partial<HuntPillarsSnapshot>,
  mode: 'max' | 'exact' = 'max',
): Promise<number | null> {
  if (typeof window === 'undefined' || !isValidDateKey(date)) return null;
  const current = readPillarsSnapshot(date);
  const waterState = readWaterForDate(date);
  let bountyDone = current.bounty === 1;
  try {
    const b = JSON.parse(localStorage.getItem(bountyKey(date)) || 'null');
    if (b && typeof b.done === 'boolean') bountyDone = b.done;
  } catch {
    // Keep cached bounty state.
  }
  const merged: HuntPillarsSnapshot = {
    work: patch.work !== undefined ? patch.work : current.work,
    water: patch.water !== undefined ? patch.water : (waterState.ml >= waterState.goal ? 1 : current.water),
    diary: patch.diary !== undefined ? patch.diary : current.diary,
    bounty: patch.bounty !== undefined ? patch.bounty : (bountyDone ? 1 : 0),
  };
  writePillarsSnapshot(date, merged);
  const total = Math.min(5, Math.max(0, merged.work + merged.water + merged.diary + merged.bounty));

  try {
    const res = await fetch('/api/hunt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        total,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        date,
        mode,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { total?: number };
    return typeof data.total === 'number' ? data.total : total;
  } catch {
    return null;
  }
}

let lastPruneDate = '';
function pruneOldHuntKeys(): void {
  if (typeof window === 'undefined') return;
  const today = localDate();
  if (lastPruneDate === today) return;
  lastPruneDate = today;
  const cutoff = addDays(today, -14);
  const prefixes = [WATER_KEY_PREFIX, DAY_START_KEY_PREFIX, PILLARS_KEY_PREFIX, MERGE_SHIFT_KEY_PREFIX];
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      for (const prefix of prefixes) {
        if (key.startsWith(prefix)) {
          const suffix = key.slice(prefix.length);
          if (DATE_RE.test(suffix) && suffix < cutoff) toRemove.push(key);
          break;
        }
      }
    }
    for (const key of toRemove) localStorage.removeItem(key);
  } catch {
    // Ignore storage iteration failures.
  }
}
