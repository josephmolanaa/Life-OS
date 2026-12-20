import fs from 'node:fs';
import path from 'node:path';

const repoPath = process.env.AI_ENGINEERING_REPO_PATH || 'D:\\Claude Code\\AI Engineering';
const phasesRoot = path.join(repoPath, 'phases');
const outFile = path.resolve('src/data/ai-engineering-curriculum.json');

function titleFromSlug(slug) {
  const upper = {
    ai: 'AI', ml: 'ML', nlp: 'NLP', llm: 'LLM', llms: 'LLMs', gpu: 'GPU',
    api: 'API', apis: 'APIs', rag: 'RAG', mcp: 'MCP', sql: 'SQL', cli: 'CLI',
    ui: 'UI', rl: 'RL', rlhf: 'RLHF', dpo: 'DPO', grpo: 'GRPO', lora: 'LoRA',
    cnn: 'CNN', rnn: 'RNN', gan: 'GAN', vae: 'VAE', kv: 'KV', sdk: 'SDK',
    ocr: 'OCR', tts: 'TTS', asr: 'ASR', ci: 'CI', cd: 'CD',
  };
  return slug
    .replace(/^\d+-/, '')
    .split('-')
    .map(w => upper[w.toLowerCase()] || (w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

function parseEstimatedMinutes(head) {
  const m = head.match(/\*\*Time:\*\*\s*~?(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*(min|minute|minutes|hour|hours|hr|hrs)/i);
  if (!m) return 45;
  const a = Number(m[1]);
  const b = m[2] ? Number(m[2]) : a;
  const avg = (a + b) / 2;
  return Math.max(10, Math.round(/hour|hr/i.test(m[3]) ? avg * 60 : avg));
}

function parsePhaseTitle(phasePath, phaseDir) {
  const readmePath = path.join(phasePath, 'README.md');
  if (fs.existsSync(readmePath)) {
    const head = fs.readFileSync(readmePath, 'utf8').slice(0, 400);
    const m = head.match(/^#\s+(.+)$/m);
    if (m) return m[1].trim().replace(/^Phase\s+\d+\s*[:·-]\s*/i, '').trim();
  }
  return titleFromSlug(phaseDir);
}

if (!fs.existsSync(phasesRoot)) {
  console.error('AI Engineering phases directory not found:', phasesRoot);
  process.exit(1);
}

const phaseDirs = fs.readdirSync(phasesRoot, { withFileTypes: true })
  .filter(d => d.isDirectory() && /^\d{2}-/.test(d.name))
  .map(d => d.name)
  .sort();

const phases = [];
let totalLessons = 0;
let totalMinutes = 0;

for (const phaseDir of phaseDirs) {
  const phasePath = path.join(phasesRoot, phaseDir);
  const index = Number(phaseDir.slice(0, 2));
  const skillSlug = `ai_phase_${phaseDir.slice(0, 2)}`;
  const title = parsePhaseTitle(phasePath, phaseDir);
  const webPhaseSlug = phaseDir.replace(/^\d+-/, '');

  const lessonDirs = fs.readdirSync(phasePath, { withFileTypes: true })
    .filter(d => d.isDirectory() && /^\d+-/.test(d.name))
    .map(d => d.name)
    .sort();

  const lessons = [];
  let phaseMinutes = 0;

  for (const lessonDir of lessonDirs) {
    const lessonPath = path.join(phasePath, lessonDir);
    const enDocPath = path.join(lessonPath, 'docs', 'en.md');
    let head = '';
    if (fs.existsSync(enDocPath)) {
      head = fs.readFileSync(enDocPath, 'utf8').slice(0, 1400);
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

  phases.push({
    index,
    skillSlug,
    dir: phaseDir,
    title,
    skillName: `Phase ${String(index).padStart(2, '0')} · ${title}`,
    targetHours: Math.max(8, Math.round(phaseMinutes / 60)),
    estimatedMinutes: phaseMinutes,
    lessonCount: lessons.length,
    lessons,
  });

  totalLessons += lessons.length;
  totalMinutes += phaseMinutes;
}

const payload = {
  source: 'bundled_snapshot',
  repoPath,
  repoAvailable: false,
  phaseCount: phases.length,
  lessonCount: totalLessons,
  totalEstimatedHours: Math.round((totalMinutes / 60) * 10) / 10,
  generatedAt: new Date().toISOString(),
  phases,
};

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(payload, null, 2));
console.log(`Synced ${phases.length} phases and ${totalLessons} lessons (${payload.totalEstimatedHours}h) -> ${outFile}`);
