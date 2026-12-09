// Daily "Hunter" score: everything auto-detected except the user's own bounty.
export type HuntInput = { workMinutes: number; waterMl: number; waterGoal: number; diary: boolean; bountyDone: boolean };

export const WORK_HOURS = [8, 16] as const;
export const SLEEP_GAP_HOURS = 5;
export const NIGHT_FALLBACK_CUTOFF_HOUR = 5;

export function workPoints(minutes: number) {
  return minutes >= WORK_HOURS[1] * 60 ? 2 : minutes >= WORK_HOURS[0] * 60 ? 1 : 0;
}

export function huntScore(input: HuntInput) {
  const parts = {
    work: workPoints(input.workMinutes),
    water: input.waterMl >= input.waterGoal ? 1 : 0,
    diary: input.diary ? 1 : 0,
    bounty: input.bountyDone ? 1 : 0,
  };
  return { ...parts, total: parts.work + parts.water + parts.diary + parts.bounty };
}

// Sum "work" minutes from /api/activitywatch-data timelineData buckets (already minutes).
export function workMinutesFrom(timeline: unknown): number {
  if (!Array.isArray(timeline)) return 0;
  return timeline.reduce((sum, bucket) => sum + (typeof bucket?.work === 'number' ? bucket.work : 0), 0);
}

export type ManualDayStart = {
  calendarDate: string;
  cutoffHour: number;
  baselineMinutesInCutoffHour: number;
  startedAt: string;
};

export type ShiftResult = {
  currentShiftMinutes: number;
  earlierShiftMinutes: number;
  hasEarlierShift: boolean;
  totalShiftMinutes: number;
  isBleedOver: boolean;
  anchorDateOffset: 0 | -1;
  manualNewDayActive: boolean;
  canRevertManualDay: boolean;
  includesPreDawn: boolean;
};

type TimelineSlot = { work?: unknown };

function readDaySlots(timeline: unknown): number[] {
  const arr = Array.isArray(timeline) ? (timeline as TimelineSlot[]) : [];
  return Array.from({ length: 24 }, (_, h) => Math.max(0, Number(arr[h]?.work) || 0));
}

/**
 * Compute where today's manual day count should begin when the user clicks
 * "Start new day" (e.g. after sleeping < 5 hours).
 * - If the current hour has 0m work, start cleanly at currentHour (baseline 0).
 * - If there was an idle (0m) hour earlier today before recent wake-up work,
 *   start right after the most recent idle hour so post-wake work is kept.
 * - If every hour since midnight had continuous work (no 0m gap, e.g. PC left
 *   awake on a work app), start at currentHour subtracting currentHour's
 *   already-logged minutes so today's counter starts at 0m from the click.
 */
export function computeManualDayCutoff(
  todayTimeline: unknown,
  currentHour = new Date().getHours(),
): { cutoffHour: number; baselineMinutesInCutoffHour: number } {
  const clampedHour = Math.min(23, Math.max(0, Math.floor(currentHour)));
  const todaySlots = readDaySlots(todayTimeline);

  if (todaySlots[clampedHour] === 0) {
    return { cutoffHour: clampedHour, baselineMinutesInCutoffHour: 0 };
  }

  // Look backward from clampedHour - 1 for the latest idle hour (sleep boundary).
  for (let h = clampedHour - 1; h >= 0; h--) {
    if (todaySlots[h] === 0) {
      return { cutoffHour: h + 1, baselineMinutesInCutoffHour: 0 };
    }
  }

  // No idle hour found between 00:00 and clampedHour: reset counter to 0m from now.
  return { cutoffHour: clampedHour, baselineMinutesInCutoffHour: todaySlots[clampedHour] };
}

/**
 * Compute yesterday's final shift work minutes before a manual day split,
 * including overnight hours up to (but excluding) today's new shift.
 */
export function computeYesterdayFinalWorkMinutes(
  yesterdayTimeline: unknown,
  todayTimeline: unknown,
  cutoff: { cutoffHour: number; baselineMinutesInCutoffHour: number },
): number {
  const ySlots = readDaySlots(yesterdayTimeline);
  const tSlots = readDaySlots(todayTimeline);
  const slots: Array<{ idx: number; work: number }> = [];

  for (let h = 0; h < 24; h++) {
    if (ySlots[h] > 0) slots.push({ idx: h, work: ySlots[h] });
  }
  for (let h = 0; h <= Math.min(23, cutoff.cutoffHour); h++) {
    const work = h < cutoff.cutoffHour ? tSlots[h] : Math.min(tSlots[h], cutoff.baselineMinutesInCutoffHour);
    if (work > 0) slots.push({ idx: 24 + h, work });
  }

  if (slots.length === 0) return 0;

  const shifts: Array<Array<{ idx: number; work: number }>> = [];
  let group = [slots[0]];
  for (let k = 1; k < slots.length; k++) {
    if (slots[k].idx - slots[k - 1].idx > SLEEP_GAP_HOURS) {
      shifts.push(group);
      group = [slots[k]];
    } else {
      group.push(slots[k]);
    }
  }
  shifts.push(group);

  // Sum the largest/latest shift that touched yesterday.
  const yesterdayShifts = shifts.filter(g => g[0].idx < 24);
  if (yesterdayShifts.length === 0) return 0;
  const lastYesterdayShift = yesterdayShifts[yesterdayShifts.length - 1];
  return lastYesterdayShift.reduce((sum, s) => sum + s.work, 0);
}

function computeAutomaticShift(
  yesterdayTimeline: unknown,
  todayTimeline: unknown,
  currentHour: number,
  mergeEarlier: boolean,
): Omit<ShiftResult, 'manualNewDayActive' | 'canRevertManualDay'> {
  const ySlots = readDaySlots(yesterdayTimeline);
  const tSlots = readDaySlots(todayTimeline);

  const slots: Array<{ dayOffset: -1 | 0; hour: number; work: number }> = [];
  for (let h = 0; h < 24; h++) slots.push({ dayOffset: -1, hour: h, work: ySlots[h] });
  for (let h = 0; h < 24; h++) slots.push({ dayOffset: 0, hour: h, work: tSlots[h] });

  const clampedHour = Math.min(23, Math.max(0, Math.floor(currentHour)));
  const maxSlot = 24 + clampedHour;
  const activeSlots: Array<{ idx: number; dayOffset: -1 | 0; hour: number; work: number }> = [];
  for (let i = 0; i <= maxSlot; i++) {
    if (slots[i].work > 0) activeSlots.push({ idx: i, ...slots[i] });
  }

  if (activeSlots.length === 0) {
    return {
      currentShiftMinutes: 0,
      earlierShiftMinutes: 0,
      hasEarlierShift: false,
      totalShiftMinutes: 0,
      isBleedOver: false,
      anchorDateOffset: 0,
      includesPreDawn: false,
    };
  }

  const shifts: Array<Array<{ idx: number; dayOffset: -1 | 0; hour: number; work: number }>> = [];
  let currentGroup = [activeSlots[0]];
  for (let k = 1; k < activeSlots.length; k++) {
    const prev = activeSlots[k - 1];
    const curr = activeSlots[k];
    if (curr.idx - prev.idx > SLEEP_GAP_HOURS) {
      shifts.push(currentGroup);
      currentGroup = [curr];
    } else {
      currentGroup.push(curr);
    }
  }
  shifts.push(currentGroup);

  const shiftSummaries = shifts.map(group => {
    const totalMin = group.reduce((sum, s) => sum + s.work, 0);
    const first = group[0];
    const last = group[group.length - 1];
    return {
      minutes: totalMin,
      startSlot: first.idx,
      endSlot: last.idx,
      startedYesterday: first.idx < 24,
      endedToday: last.idx >= 24,
      includesPreDawn: group.some(s => s.idx >= 24 && s.idx < 24 + NIGHT_FALLBACK_CUTOFF_HOUR),
    };
  });

  const latest = shiftSummaries[shiftSummaries.length - 1];
  const gapSinceLatest = maxSlot - latest.endSlot;

  // Case A: Latest shift belonged solely to yesterday (no work past 00:00 yet).
  // If we're still within 5h of last night's work AND before 05:00, keep night-owl
  // anchored to yesterday so finishing Diary/Water/Bounty at 00:30 credits yesterday.
  if (!latest.endedToday) {
    if (gapSinceLatest <= SLEEP_GAP_HOURS && clampedHour < NIGHT_FALLBACK_CUTOFF_HOUR) {
      return {
        currentShiftMinutes: latest.minutes,
        earlierShiftMinutes: 0,
        hasEarlierShift: false,
        totalShiftMinutes: latest.minutes,
        isBleedOver: true,
        anchorDateOffset: -1,
        includesPreDawn: false,
      };
    }
    return {
      currentShiftMinutes: 0,
      earlierShiftMinutes: 0,
      hasEarlierShift: false,
      totalShiftMinutes: 0,
      isBleedOver: false,
      anchorDateOffset: 0,
      includesPreDawn: false,
    };
  }

  // Case B: Bleed-over shift from yesterday into today (e.g. worked 22:00 -> 03:00).
  // Only remains active while the user hasn't slept > 5h since the last active hour.
  if (latest.startedYesterday && latest.endedToday) {
    if (gapSinceLatest > SLEEP_GAP_HOURS) {
      return {
        currentShiftMinutes: 0,
        earlierShiftMinutes: 0,
        hasEarlierShift: false,
        totalShiftMinutes: 0,
        isBleedOver: false,
        anchorDateOffset: 0,
        includesPreDawn: false,
      };
    }
    return {
      currentShiftMinutes: latest.minutes,
      earlierShiftMinutes: 0,
      hasEarlierShift: false,
      totalShiftMinutes: latest.minutes,
      isBleedOver: true,
      anchorDateOffset: -1,
      includesPreDawn: latest.includesPreDawn,
    };
  }

  // Case C: Today's own shift (started >= 00:00 today). Check for earlier daytime shift.
  let earlierShiftMinutes = 0;
  let hasEarlierShift = false;
  if (shiftSummaries.length > 1) {
    const prev = shiftSummaries[shiftSummaries.length - 2];
    if (prev.startSlot >= 24) {
      hasEarlierShift = true;
      earlierShiftMinutes = prev.minutes;
    }
  }

  const totalShiftMinutes = mergeEarlier && hasEarlierShift ? latest.minutes + earlierShiftMinutes : latest.minutes;

  return {
    currentShiftMinutes: latest.minutes,
    earlierShiftMinutes,
    hasEarlierShift,
    totalShiftMinutes,
    isBleedOver: false,
    anchorDateOffset: 0,
    includesPreDawn: latest.includesPreDawn,
  };
}

// ponytail: 5h consecutive idle gap demarcates sleep vs waking shifts; user can manual-merge daytime study gaps
// or manually click "Start new day" when sleeping < 5 hours.
export function computeShiftWorkMinutes(
  yesterdayTimeline: unknown,
  todayTimeline: unknown,
  currentHour = new Date().getHours(),
  mergeEarlier = false,
  manualDayStart: ManualDayStart | null = null,
): ShiftResult {
  const clampedHour = Math.min(23, Math.max(0, Math.floor(currentHour)));
  const autoResult = computeAutomaticShift(yesterdayTimeline, todayTimeline, clampedHour, mergeEarlier);

  if (!manualDayStart) {
    return {
      ...autoResult,
      manualNewDayActive: false,
      canRevertManualDay: false,
    };
  }

  const cutoffHour = Math.min(23, Math.max(0, Math.floor(manualDayStart.cutoffHour)));
  const baseline = Math.max(0, Number(manualDayStart.baselineMinutesInCutoffHour) || 0);
  const tSlots = readDaySlots(todayTimeline);

  const activeSlots: Array<{ idx: number; work: number }> = [];
  for (let h = cutoffHour; h <= clampedHour; h++) {
    const raw = tSlots[h];
    const work = h === cutoffHour ? Math.max(0, raw - baseline) : raw;
    if (work > 0) activeSlots.push({ idx: h, work });
  }

  const canRevertManualDay = autoResult.isBleedOver || autoResult.includesPreDawn;

  if (activeSlots.length === 0) {
    return {
      currentShiftMinutes: 0,
      earlierShiftMinutes: 0,
      hasEarlierShift: false,
      totalShiftMinutes: 0,
      isBleedOver: false,
      anchorDateOffset: 0,
      manualNewDayActive: true,
      canRevertManualDay,
      includesPreDawn: false,
    };
  }

  const shifts: Array<Array<{ idx: number; work: number }>> = [];
  let currentGroup = [activeSlots[0]];
  for (let k = 1; k < activeSlots.length; k++) {
    if (activeSlots[k].idx - activeSlots[k - 1].idx > SLEEP_GAP_HOURS) {
      shifts.push(currentGroup);
      currentGroup = [activeSlots[k]];
    } else {
      currentGroup.push(activeSlots[k]);
    }
  }
  shifts.push(currentGroup);

  const shiftSummaries = shifts.map(group => ({
    minutes: group.reduce((sum, s) => sum + s.work, 0),
    startSlot: group[0].idx,
    endSlot: group[group.length - 1].idx,
  }));
  const latest = shiftSummaries[shiftSummaries.length - 1];
  let earlierShiftMinutes = 0;
  let hasEarlierShift = false;
  if (shiftSummaries.length > 1) {
    hasEarlierShift = true;
    earlierShiftMinutes = shiftSummaries[shiftSummaries.length - 2].minutes;
  }

  const totalShiftMinutes = mergeEarlier && hasEarlierShift ? latest.minutes + earlierShiftMinutes : latest.minutes;

  return {
    currentShiftMinutes: latest.minutes,
    earlierShiftMinutes,
    hasEarlierShift,
    totalShiftMinutes,
    isBleedOver: false,
    anchorDateOffset: 0,
    manualNewDayActive: true,
    canRevertManualDay,
    includesPreDawn: false,
  };
}
