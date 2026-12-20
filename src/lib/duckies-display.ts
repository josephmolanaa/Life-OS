// What the idle island shows in its center: the desktop clock or a countdown to a user-chosen moment.
// Stored in localStorage: the settings page and the Duckies window share the 127.0.0.1 origin, so the
// `storage` event syncs them live without an Electron round trip.
export const countdownUnitOrder = ['years', 'months', 'days', 'hours', 'minutes', 'seconds'] as const;
export type CountdownUnit = (typeof countdownUnitOrder)[number];
export const defaultCountdownUnits: CountdownUnit[] = ['years', 'months', 'days', 'hours'];

export type DuckiesDisplay = {
  mode: 'clock' | 'countdown';
  target: string;
  units: CountdownUnit[];
};

export const duckiesDisplayKey = 'lifeos-duckies-display';
export const defaultDuckiesDisplay: DuckiesDisplay = {
  mode: 'countdown',
  target: '2030-03-18T00:00',
  units: [...defaultCountdownUnits],
};

const validUnits = new Set<string>(countdownUnitOrder);

export function normalizeCountdownUnits(input: unknown): CountdownUnit[] {
  if (!Array.isArray(input)) return [...defaultCountdownUnits];
  const picked = new Set(input.filter((item): item is CountdownUnit => typeof item === 'string' && validUnits.has(item)));
  const ordered = countdownUnitOrder.filter(unit => picked.has(unit));
  return ordered.length ? ordered : [...defaultCountdownUnits];
}

export function readDuckiesDisplay(raw: string | null): DuckiesDisplay {
  try {
    const value = JSON.parse(raw || '{}');
    const mode = value.mode === 'clock' || value.mode === 'countdown' ? value.mode : defaultDuckiesDisplay.mode;
    const target = typeof value.target === 'string' && !Number.isNaN(new Date(value.target).getTime()) ? value.target : defaultDuckiesDisplay.target;
    const units = normalizeCountdownUnits(value.units);
    return { mode, target, units };
  } catch {
    return { ...defaultDuckiesDisplay, units: [...defaultCountdownUnits] };
  }
}

const addMonths = (date: Date, months: number) => {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
};

export type CountdownParts = Record<CountdownUnit, number>;

// Calendar-accurate countdown that cascades unselected larger units into smaller selected units
// (e.g. disabling years folds them into months or days so no remaining time is dropped).
// ponytail: month overflow on the 29th–31st follows Date's rollover.
export function countdownParts(
  target: Date,
  now: Date,
  units: readonly CountdownUnit[] = defaultCountdownUnits,
): CountdownParts {
  const result: CountdownParts = { years: 0, months: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };
  if (target.getTime() <= now.getTime()) return result;

  const active = new Set<CountdownUnit>(normalizeCountdownUnits(units));
  let cursor = new Date(now.getTime());

  if (active.has('years') || active.has('months')) {
    let totalMonths = (target.getFullYear() - now.getFullYear()) * 12 + target.getMonth() - now.getMonth();
    let anchor = addMonths(now, totalMonths);
    if (anchor > target) anchor = addMonths(now, --totalMonths);

    if (active.has('years') && active.has('months')) {
      result.years = Math.floor(totalMonths / 12);
      result.months = totalMonths % 12;
      cursor = anchor;
    } else if (active.has('years')) {
      result.years = Math.floor(totalMonths / 12);
      cursor = addMonths(now, result.years * 12);
    } else {
      result.months = totalMonths;
      cursor = anchor;
    }
  }

  let restMs = Math.max(0, target.getTime() - cursor.getTime());
  const fixedUnits: readonly [Exclude<CountdownUnit, 'years' | 'months'>, number][] = [
    ['days', 86_400_000],
    ['hours', 3_600_000],
    ['minutes', 60_000],
    ['seconds', 1_000],
  ];
  for (const [unit, unitMs] of fixedUnits) {
    if (!active.has(unit)) continue;
    result[unit] = Math.floor(restMs / unitMs);
    restMs %= unitMs;
  }

  return result;
}

const unitSuffix: Record<CountdownUnit, string> = {
  years: 'y',
  months: 'mo',
  days: 'd',
  hours: 'h',
  minutes: 'm',
  seconds: 's',
};

export function formatCountdown(
  target: Date,
  now: Date,
  units: readonly CountdownUnit[] = defaultCountdownUnits,
): string {
  const active = normalizeCountdownUnits(units);
  const parts = countdownParts(target, now, active);
  return active
    .map((unit, index) => {
      const val = parts[unit];
      // Pad sub-unit minutes/seconds to 2 digits so ticking doesn't jitter island pill width.
      const text = (unit === 'minutes' || unit === 'seconds') && index > 0
        ? String(val).padStart(2, '0')
        : String(val);
      return `${text}${unitSuffix[unit]}`;
    })
    .join(' ');
}
