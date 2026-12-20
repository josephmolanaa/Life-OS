import assert from 'node:assert/strict';
import {
  countdownParts,
  defaultCountdownUnits,
  formatCountdown,
  normalizeCountdownUnits,
  readDuckiesDisplay,
} from '../src/lib/duckies-display.ts';

const now = new Date('2026-10-31T22:00:00');

// Default 4 units (years, months, days, hours)
assert.deepEqual(countdownParts(new Date('2030-03-18T00:00:00'), now), {
  years: 3, months: 4, days: 14, hours: 2, minutes: 0, seconds: 0,
});
assert.deepEqual(countdownParts(new Date('2026-11-01T01:30:45'), now), {
  years: 0, months: 0, days: 0, hours: 3, minutes: 0, seconds: 0,
});
assert.equal(formatCountdown(new Date('2020-01-01'), now), '0y 0mo 0d 0h');

// All 6 units including minutes & seconds
assert.equal(
  formatCountdown(new Date('2026-11-01T01:05:09'), now, ['years', 'months', 'days', 'hours', 'minutes', 'seconds']),
  '0y 0mo 0d 3h 05m 09s',
);

// Cascading unselected larger units down into smaller active units
assert.equal(
  formatCountdown(new Date('2030-03-18T00:00:00'), now, ['months', 'days', 'hours']),
  '40mo 14d 2h',
);
assert.equal(
  formatCountdown(new Date('2026-11-02T01:30:45'), now, ['hours', 'minutes', 'seconds']),
  '27h 30m 45s',
);
assert.equal(
  formatCountdown(new Date('2026-11-01T01:30:45'), now, ['minutes', 'seconds']),
  '210m 45s',
);
assert.equal(
  formatCountdown(new Date('2026-11-01T01:30:45'), now, ['seconds']),
  '12645s',
);
// Non-contiguous: years + days (leftover months fold into days)
const yearDays = countdownParts(new Date('2030-03-18T00:00:00'), now, ['years', 'days']);
assert.equal(yearDays.years, 3);
assert.ok(yearDays.days >= 130 && yearDays.days <= 145, `Expected ~137 days, got ${yearDays.days}`);

// Persistence & backward compatibility
assert.deepEqual(readDuckiesDisplay('{"mode":"clock","target":"2031-01-01T08:00"}'), {
  mode: 'clock',
  target: '2031-01-01T08:00',
  units: defaultCountdownUnits,
});
assert.deepEqual(readDuckiesDisplay('{"mode":"countdown","target":"2031-01-01T08:00","units":["seconds","days","bad","days"]}'), {
  mode: 'countdown',
  target: '2031-01-01T08:00',
  units: ['days', 'seconds'],
});
assert.deepEqual(readDuckiesDisplay('{"mode":"bad","target":"nope","units":[]}'), {
  mode: 'countdown',
  target: '2030-03-18T00:00',
  units: defaultCountdownUnits,
});
assert.deepEqual(readDuckiesDisplay('not json'), {
  mode: 'countdown',
  target: '2030-03-18T00:00',
  units: defaultCountdownUnits,
});
assert.deepEqual(normalizeCountdownUnits(['seconds', 'hours']), ['hours', 'seconds']);

console.log('Duckies countdown OK');
