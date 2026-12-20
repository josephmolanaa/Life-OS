import assert from 'node:assert/strict';
import {
  cleanLogNotesFromWindow,
  extractLessonIdFromWindow,
  formatMinutesCompact,
  isAiPhaseSlug,
  phaseSkillSlug,
} from '../src/lib/ai-curriculum.ts';
import fs from 'node:fs';

// Helper unit checks
assert.equal(phaseSkillSlug('00-setup-and-tooling'), 'ai_phase_00');
assert.equal(phaseSkillSlug('19-capstone-projects'), 'ai_phase_19');
assert.equal(isAiPhaseSlug('ai_phase_05'), true);
assert.equal(isAiPhaseSlug('api_development'), false);
assert.equal(
  extractLessonIdFromWindow('01. Dev Environment — setup venv [lesson:00-setup-and-tooling/01-dev-environment] [ai_phase_00]'),
  '00-setup-and-tooling/01-dev-environment',
);
assert.equal(
  cleanLogNotesFromWindow('01. Dev Environment — setup venv [lesson:00-setup-and-tooling/01-dev-environment] [ai_phase_00]'),
  '01. Dev Environment — setup venv',
);
assert.equal(formatMinutesCompact(45), '45m');
assert.equal(formatMinutesCompact(90), '1h 30m');

// Verify bundled snapshot integrity
const snapshot = JSON.parse(fs.readFileSync(new URL('../src/data/ai-engineering-curriculum.json', import.meta.url), 'utf8'));
assert.equal(snapshot.phaseCount, 20);
assert.equal(snapshot.lessonCount, 542);
assert.equal(snapshot.phases[0].skillSlug, 'ai_phase_00');
assert.equal(snapshot.phases[0].lessons[0].id, '00-setup-and-tooling/01-dev-environment');
assert.equal(snapshot.phases[19].skillSlug, 'ai_phase_19');

console.log('AI Curriculum checks OK (20 phases, 542 lessons)');
