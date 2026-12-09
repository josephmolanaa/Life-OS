const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const m = { exports: {} };
new Function('module', 'exports', ts.transpileModule(fs.readFileSync('src/lib/hunt-score.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(m, m.exports);
const { workPoints, huntScore, workMinutesFrom, computeShiftWorkMinutes } = m.exports;

assert.equal(workPoints(479), 0);
assert.equal(workPoints(480), 1);
assert.equal(workPoints(959), 1);
assert.equal(workPoints(960), 2);
assert.deepEqual(huntScore({ workMinutes: 0, waterMl: 0, waterGoal: 2000, diary: false, bountyDone: false }).total, 0);
assert.deepEqual(huntScore({ workMinutes: 1000, waterMl: 2000, waterGoal: 2000, diary: true, bountyDone: true }), { work: 2, water: 1, diary: 1, bounty: 1, total: 5 });
assert.equal(huntScore({ workMinutes: 500, waterMl: 1999, waterGoal: 2000, diary: false, bountyDone: true }).total, 2);
assert.equal(workMinutesFrom([{ label: '01', work: 30, play: 99 }, { label: '02', work: 45 }, null]), 75);
assert.equal(workMinutesFrom(undefined), 0);

// Shift testing:
// 1. Lembur 09:00 - 02:00
const y1 = Array(24).fill(0).map((_, h) => ({ work: h >= 9 ? 60 : 0 }));
const t1 = Array(24).fill(0).map((_, h) => ({ work: h < 2 ? 60 : 0 }));
const s1 = computeShiftWorkMinutes(y1, t1, 2, false);
assert.equal(s1.totalShiftMinutes, 1020);
assert.equal(s1.isBleedOver, true);
assert.equal(s1.anchorDateOffset, -1);

// 2. Kuliah (04:00-07:00, gap 8h, 15:00-18:00)
const y2 = Array(24).fill(0).map(() => ({ work: 0 }));
const t2 = Array(24).fill(0).map((_, h) => ({ work: (h >= 4 && h < 7) ? 60 : (h >= 15 && h < 18) ? 60 : 0 }));
const s2Unmerged = computeShiftWorkMinutes(y2, t2, 18, false);
assert.equal(s2Unmerged.totalShiftMinutes, 180);
assert.equal(s2Unmerged.hasEarlierShift, true);
assert.equal(s2Unmerged.earlierShiftMinutes, 180);

const s2Merged = computeShiftWorkMinutes(y2, t2, 18, true);
assert.equal(s2Merged.totalShiftMinutes, 360);

console.log('hunt score OK');
