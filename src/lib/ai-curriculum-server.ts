import fs from 'node:fs';
import path from 'node:path';
import type { AiCurriculumPayload, CurriculumLesson, CurriculumPhase } from './ai-curriculum';
import { phaseSkillSlug } from './ai-curriculum';
import bundledSnapshot from '@/data/ai-engineering-curriculum.json';

export const DEFAULT_AI_REPO_PATH = 'D:\\Claude Code\\AI Engineering';

const CACHE_TTL_MS = 30_000;
let cachedLocal: { repoPath: string; expiresAt: number; payload: AiCurriculumPayload } | null = null;

export function resolveAiRepoPath(): string {
  return (process.env.AI_ENGINEERING_REPO_PATH || DEFAULT_AI_REPO_PATH).trim();
}

function titleFromSlug(slug: string): string {
  return slug
    .replace(/^\d+-/, '')
    .split('-')
    .map(word => {
      const upper: Record<string, string> = {
        ai: 'AI', ml: 'ML', nlp: 'NLP', llm: 'LLM', llms: 'LLMs', gpu: 'GPU',
        api: 'API', apis: 'APIs', rag: 'RAG', mcp: 'MCP', sql: 'SQL', cli: 'CLI',
        ui: 'UI', rl: 'RL', rlhf: 'RLHF', dpo: 'DPO', grpo: 'GRPO', lora: 'LoRA',
        cnn: 'CNN', rnn: 'RNN', gan: 'GAN', vae: 'VAE', kv: 'KV', sdk: 'SDK',
        ocr: 'OCR', tts: 'TTS', asr: 'ASR', ci: 'CI', cd: 'CD',
      };
      return upper[word.toLowerCase()] || (word.charAt(0).toUpperCase() + word.slice(1));
    })
    .join(' ');
}

function parseEstimatedMinutes(head: string): number {
  const m = head.match(/\*\*Time:\*\*\s*~?(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*(min|minute|minutes|hour|hours|hr|hrs)/i);
  if (!m) return 45;
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a;
  const avg = (a + b) / 2;
  const isHour = /hour|hr/i.test(m[3]);
  return Math.max(10, Math.round(isHour ? avg * 60 : avg));
}

function parsePhaseTitle(phasePath: string, phaseDir: string): string {
  const readmePath = path.join(phasePath, 'README.md');
  if (fs.existsSync(readmePath)) {
    try {
      const head = fs.readFileSync(readmePath, 'utf8').slice(0, 400);
      const m = head.match(/^#\s+(.+)$/m);
      if (m) {
        return m[1].trim().replace(/^Phase\s+\d+\s*[:·-]\s*/i, '').trim();
      }
    } catch {
      // Fallback to directory name.
    }
  }
  return titleFromSlug(phaseDir);
}

export function scanAiEngineeringRepo(repoPath: string): AiCurriculumPayload | null {
  const phasesRoot = path.join(repoPath, 'phases');
  if (!fs.existsSync(phasesRoot)) return null;

  const phaseDirs = fs
    .readdirSync(phasesRoot, { withFileTypes: true })
    .filter(d => d.isDirectory() && /^\d{2}-/.test(d.name))
    .map(d => d.name)
    .sort();

  if (phaseDirs.length === 0) return null;

  const phases: CurriculumPhase[] = [];
  let totalLessons = 0;
  let totalMinutes = 0;

  for (const phaseDir of phaseDirs) {
    const phasePath = path.join(phasesRoot, phaseDir);
    const index = Number(phaseDir.slice(0, 2));
    const skillSlug = phaseSkillSlug(phaseDir);
    const title = parsePhaseTitle(phasePath, phaseDir);
    const webPhaseSlug = phaseDir.replace(/^\d+-/, '');

    const lessonDirs = fs
      .readdirSync(phasePath, { withFileTypes: true })
      .filter(d => d.isDirectory() && /^\d+-/.test(d.name))
      .map(d => d.name)
      .sort();

    const lessons: CurriculumLesson[] = [];
    let phaseMinutes = 0;

    for (const lessonDir of lessonDirs) {
      const lessonPath = path.join(phasePath, lessonDir);
      const enDocPath = path.join(lessonPath, 'docs', 'en.md');
      let head = '';
      if (fs.existsSync(enDocPath)) {
        try {
          const fd = fs.openSync(enDocPath, 'r');
          const buf = Buffer.alloc(1400);
          const bytes = fs.readSync(fd, buf, 0, buf.length, 0);
          fs.closeSync(fd);
          head = buf.toString('utf8', 0, bytes);
        } catch {
          // Ignore single unreadable lesson file.
        }
      }

      const titleMatch = head.match(/^#\s+(.+)$/m);
      const typeMatch = head.match(/\*\*Type:\*\*\s*([^\r\n]+)/i);
      const langMatch = head.match(/\*\*Languages:\*\*\s*([^\r\n]+)/i);
      const estimatedMinutes = parseEstimatedMinutes(head);
      const numMatch = lessonDir.match(/^(\d+)-/);
      const number = numMatch ? numMatch[1].padStart(2, '0') : '00';
      const webLessonSlug = lessonDir.replace(/^\d+-/, '');

      const codeDir = path.join(lessonPath, 'code');
      const hasCode = fs.existsSync(codeDir) && fs.readdirSync(codeDir).length > 0;
      const hasQuiz = fs.existsSync(path.join(lessonPath, 'quiz.json'));

      lessons.push({
        id: `${phaseDir}/${lessonDir}`,
        phaseSlug: skillSlug,
        phaseDir,
        lessonDir,
        number,
        title: titleMatch ? titleMatch[1].trim() : titleFromSlug(lessonDir),
        type: typeMatch ? typeMatch[1].trim() : '',
        languages: langMatch
          ? langMatch[1]
              .split(',')
              .map(s => s.trim())
              .filter(s => s.length > 0 && !/^[-—–_]+$/.test(s) && !/^(none|n\/a)$/i.test(s))
              .slice(0, 4)
          : [],
        estimatedMinutes,
        hasCode,
        hasQuiz,
        webUrl: `https://aiengineeringfromscratch.com/learn/${webPhaseSlug}/${webLessonSlug}`,
        relativePath: `phases/${phaseDir}/${lessonDir}/docs/en.md`,
      });

      phaseMinutes += estimatedMinutes;
    }

    const targetHours = Math.max(8, Math.round(phaseMinutes / 60));
    phases.push({
      index,
      skillSlug,
      dir: phaseDir,
      title,
      skillName: `Phase ${String(index).padStart(2, '0')} · ${title}`,
      targetHours,
      estimatedMinutes: phaseMinutes,
      lessonCount: lessons.length,
      lessons,
    });

    totalLessons += lessons.length;
    totalMinutes += phaseMinutes;
  }

  return {
    source: 'local_repo',
    repoPath,
    repoAvailable: true,
    phaseCount: phases.length,
    lessonCount: totalLessons,
    totalEstimatedHours: Math.round((totalMinutes / 60) * 10) / 10,
    generatedAt: new Date().toISOString(),
    phases,
  };
}

export function loadAiCurriculum(forceRefresh = false): AiCurriculumPayload {
  const repoPath = resolveAiRepoPath();
  if (!forceRefresh && cachedLocal && cachedLocal.repoPath === repoPath && Date.now() < cachedLocal.expiresAt) {
    return cachedLocal.payload;
  }

  try {
    const live = scanAiEngineeringRepo(repoPath);
    if (live) {
      cachedLocal = { repoPath, expiresAt: Date.now() + CACHE_TTL_MS, payload: live };
      return live;
    }
  } catch {
    // Fall back to bundled snapshot when local disk is inaccessible.
  }

  const fallback = bundledSnapshot as AiCurriculumPayload;
  return {
    ...fallback,
    source: 'bundled_snapshot',
    repoPath,
    repoAvailable: false,
  };
}

export function readLocalLessonContent(lessonId: string): {
  markdown: string;
  fullPath: string;
  codeFiles: string[];
  available: boolean;
} {
  if (!/^\d{2}-[a-z0-9-]+\/\d+-[a-z0-9-]+$/i.test(lessonId)) {
    throw new Error('Invalid lesson ID format');
  }
  const repoPath = resolveAiRepoPath();
  const phasesRoot = path.resolve(repoPath, 'phases');
  const [phaseDir, lessonDir] = lessonId.split('/');
  const lessonDirPath = path.resolve(phasesRoot, phaseDir, lessonDir);
  if (!lessonDirPath.startsWith(phasesRoot + path.sep)) {
    throw new Error('Lesson path outside repository');
  }

  const docPath = path.join(lessonDirPath, 'docs', 'en.md');
  if (!fs.existsSync(docPath)) {
    return { markdown: '', fullPath: docPath, codeFiles: [], available: false };
  }

  const markdown = fs.readFileSync(docPath, 'utf8');
  const codeDir = path.join(lessonDirPath, 'code');
  const codeFiles = fs.existsSync(codeDir)
    ? fs.readdirSync(codeDir).filter(f => !f.startsWith('.')).slice(0, 12)
    : [];

  return {
    markdown,
    fullPath: docPath,
    codeFiles,
    available: true,
  };
}
