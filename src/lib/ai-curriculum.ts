export type CurriculumLesson = {
  id: string;
  phaseSlug: string;
  phaseDir: string;
  lessonDir: string;
  number: string;
  title: string;
  type: string;
  languages: string[];
  estimatedMinutes: number;
  hasCode: boolean;
  hasQuiz: boolean;
  webUrl: string;
  relativePath: string;
};

export type CurriculumPhase = {
  index: number;
  skillSlug: string;
  dir: string;
  title: string;
  skillName: string;
  targetHours: number;
  estimatedMinutes: number;
  lessonCount: number;
  lessons: CurriculumLesson[];
};

export type AiCurriculumPayload = {
  source: 'local_repo' | 'bundled_snapshot';
  repoPath: string;
  repoAvailable: boolean;
  phaseCount: number;
  lessonCount: number;
  totalEstimatedHours: number;
  generatedAt: string;
  phases: CurriculumPhase[];
};

export type CareerLogEntry = {
  id: string;
  skillSlug: string;
  lessonId: string | null;
  minutes: number;
  notes: string;
  source: string;
  timestamp: string;
};

export type LessonLogSummary = {
  lessonId: string;
  totalMinutes: number;
  logCount: number;
  lastLoggedAt: string | null;
  entries: CareerLogEntry[];
};

export const AI_PHASE_SLUG_PREFIX = 'ai_phase_';

export function isAiPhaseSlug(slug: string): boolean {
  return /^ai_phase_\d{2}$/.test(slug);
}

export function phaseSkillSlug(phaseDir: string): string {
  const m = phaseDir.match(/^(\d{2})-/);
  const num = m ? m[1] : '00';
  return `${AI_PHASE_SLUG_PREFIX}${num}`;
}

export function extractLessonIdFromWindow(windowTitle: string): string | null {
  const m = windowTitle.match(/\[lesson:([a-z0-9-]+\/[a-z0-9-]+)\]/i);
  return m ? m[1] : null;
}

export function cleanLogNotesFromWindow(windowTitle: string): string {
  return windowTitle
    .replace(/\s*\[lesson:[^\]]+\]/gi, '')
    .replace(/\s*\[[a-z0-9_-]+\]\s*$/gi, '')
    .replace(/^Skill Log:\s*/i, '')
    .trim();
}

export function formatMinutesCompact(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  if (rounded < 60) return `${rounded}m`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}
