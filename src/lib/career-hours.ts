import type { SupabaseClient } from '@supabase/supabase-js';
import type { CareerSkill, SkillHoursSummary } from './career-types';
import {
  cleanLogNotesFromWindow,
  extractLessonIdFromWindow,
  type CareerLogEntry,
  type LessonLogSummary,
} from './ai-curriculum';

const SKILL_APP_MAPPING: Record<string, string[]> = {
  'vscode': ['python', 'ai_phase_00'],
  'visual studio code': ['python', 'ai_phase_00'],
  'pytorch': ['deep_learning', 'ai_phase_03'],
  'tensorflow': ['deep_learning', 'ai_phase_03'],
  'jupyter': ['machine_learning', 'ai_phase_02'],
  'cursor': ['ai_phase_14', 'ai_phase_11'],
  'github': ['git_version_control', 'ai_phase_00'],
  'fastapi': ['api_development', 'ai_phase_17'],
  'uvicorn': ['api_development', 'ai_phase_17'],
  'pydantic': ['api_development', 'ai_phase_13'],
  'starlette': ['api_development', 'ai_phase_17'],
  'swagger': ['api_development', 'ai_phase_17'],
  'postman': ['api_development', 'ai_phase_17'],
  'insomnia': ['api_development', 'ai_phase_17'],
  'rest api': ['api_development', 'ai_phase_17'],
  'openapi': ['api_development', 'ai_phase_13'],
  'api development': ['api_development', 'ai_phase_17'],
  'docker': ['mlops', 'ai_phase_00', 'ai_phase_17'],
  'kubernetes': ['mlops', 'ai_phase_17'],
  'huggingface': ['nlp', 'ai_phase_05'],
  'langchain': ['ai_phase_14', 'ai_phase_11'],
  'llamaindex': ['ai_phase_11'],
  'ollama': ['ai_phase_11'],
  'anthropic': ['ai_phase_14', 'ai_phase_11'],
  'openai': ['ai_phase_11'],
  'postgresql': ['database', 'ai_phase_17'],
  'postgres': ['database', 'ai_phase_17'],
  'mysql': ['database', 'ai_phase_17'],
  'sqlite': ['database', 'ai_phase_00'],
  'mongodb': ['database', 'ai_phase_17'],
  'redis': ['database', 'ai_phase_17'],
  'aws': ['cloud_basics', 'ai_phase_17'],
  'gcp': ['cloud_basics', 'ai_phase_17'],
  'azure': ['cloud_basics', 'ai_phase_17'],
  'notion': ['documentation'],
  'tradingview': ['technical_analysis'],
  'bloomberg': ['fundamental_analysis'],
  'coinmarketcap': ['crypto_specific'],
  'coingecko': ['crypto_specific'],
  'excel': ['portfolio_management'],
  'google sheets': ['portfolio_management'],
  'obsidian': ['documentation'],
  'slack': ['communication'],
  'discord': ['communication'],
  'zoom': ['communication'],
};

const SKILL_TODO_MAPPING: Record<string, string[]> = {
  'belajar ai': ['ai_phase_02', 'machine_learning'],
  'belajar python': ['ai_phase_00', 'python'],
  'fastapi': ['api_development', 'ai_phase_17'],
  'api development': ['api_development', 'ai_phase_17'],
  'backend api': ['api_development', 'ai_phase_17'],
  'endpoint': ['api_development', 'ai_phase_17'],
  'rest api': ['api_development', 'ai_phase_17'],
  'pytorch': ['ai_phase_03', 'deep_learning'],
  'tensorflow': ['ai_phase_03', 'deep_learning'],
  'github streak': ['ai_phase_00', 'git_version_control'],
  'push github': ['ai_phase_00', 'git_version_control'],
  'baca buku': ['self_directed_learning'],
  'journal': ['documentation'],
  'reflection': ['documentation'],
};

function normalizeAppName(app: string): string {
  return app.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeWindowTitle(title: string): string {
  return title.toLowerCase();
}

function pickCandidateSlug(candidates: string[], validSlugs?: Set<string>): string | null {
  if (!validSlugs || validSlugs.size === 0) return candidates[0] ?? null;
  for (const slug of candidates) {
    if (validSlugs.has(slug)) return slug;
  }
  return null;
}

function getSkillSlugFromApp(app: string, window: string, validSlugs?: Set<string>): string | null {
  const normApp = normalizeAppName(app);
  const normWindow = normalizeWindowTitle(window);

  if (validSlugs) {
    if (validSlugs.has(app)) return app;
    if (validSlugs.has(normApp)) return normApp;
    for (const slug of validSlugs) {
      if (normWindow.includes(`[${slug}]`) || normWindow.includes(`skill:${slug}`)) return slug;
    }
  }

  for (const [key, candidates] of Object.entries(SKILL_APP_MAPPING)) {
    if (normApp.includes(normalizeAppName(key))) {
      const picked = pickCandidateSlug(candidates, validSlugs);
      if (picked) return picked;
    }
  }
  for (const [key, candidates] of Object.entries(SKILL_APP_MAPPING)) {
    if (normWindow.includes(key.toLowerCase())) {
      const picked = pickCandidateSlug(candidates, validSlugs);
      if (picked) return picked;
    }
  }

  return null;
}

function getSkillSlugFromTodo(label: string, validSlugs?: Set<string>): string | null {
  const normLabel = label.toLowerCase();

  if (validSlugs) {
    for (const slug of validSlugs) {
      if (normLabel.includes(`[${slug}]`) || normLabel.includes(`[skill:${slug}]`)) return slug;
    }
  }

  for (const [key, candidates] of Object.entries(SKILL_TODO_MAPPING)) {
    if (normLabel.includes(key.toLowerCase())) {
      const picked = pickCandidateSlug(candidates, validSlugs);
      if (picked) return picked;
    }
  }
  return null;
}

export async function getCareerHoursAndLogs(
  supabase: SupabaseClient,
  userId: string,
  skills: CareerSkill[],
): Promise<{
  summary: SkillHoursSummary[];
  lessonLogs: Record<string, LessonLogSummary>;
  recentLogs: CareerLogEntry[];
}> {
  const result: SkillHoursSummary[] = [];
  const validSlugs = new Set(skills.map(s => s.slug));

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const [recentRes, olderManualRes] = await Promise.all([
    supabase
      .from('activity_events_cache')
      .select('id, app, window, duration_seconds, event_timestamp, source')
      .eq('user_id', userId)
      .gte('event_timestamp', thirtyDaysAgo)
      .order('event_timestamp', { ascending: false }),
    supabase
      .from('activity_events_cache')
      .select('id, app, window, duration_seconds, event_timestamp, source')
      .eq('user_id', userId)
      .in('source', ['focus_session', 'manual_log'])
      .lt('event_timestamp', thirtyDaysAgo)
      .order('event_timestamp', { ascending: false }),
  ]);

  const cacheData = [
    ...(recentRes.data || []),
    ...(olderManualRes.data || []),
  ];

  const skillMinutes: Record<string, { total: number; today: number; thisWeek: number }> = {};
  const lessonLogs: Record<string, LessonLogSummary> = {};
  const recentLogs: CareerLogEntry[] = [];

  if (cacheData.length > 0) {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const weekStart = new Date(todayStart.getTime() - 7 * 24 * 60 * 60 * 1000);

    for (const event of cacheData) {
      const slug = getSkillSlugFromApp(event.app, event.window, validSlugs);
      const minutes = Math.round(event.duration_seconds / 60);
      const eventDate = new Date(event.event_timestamp);

      if (slug) {
        if (!skillMinutes[slug]) {
          skillMinutes[slug] = { total: 0, today: 0, thisWeek: 0 };
        }
        skillMinutes[slug].total += minutes;
        if (eventDate >= todayStart) skillMinutes[slug].today += minutes;
        if (eventDate >= weekStart) skillMinutes[slug].thisWeek += minutes;
      }

      if (event.source === 'manual_log' || event.source === 'focus_session') {
        const lessonId = extractLessonIdFromWindow(event.window || '');
        const entry: CareerLogEntry = {
          id: String(event.id),
          skillSlug: slug || event.app,
          lessonId,
          minutes,
          notes: cleanLogNotesFromWindow(event.window || ''),
          source: event.source,
          timestamp: event.event_timestamp,
        };
        if (recentLogs.length < 30) recentLogs.push(entry);

        if (lessonId) {
          if (!lessonLogs[lessonId]) {
            lessonLogs[lessonId] = {
              lessonId,
              totalMinutes: 0,
              logCount: 0,
              lastLoggedAt: null,
              entries: [],
            };
          }
          const bucket = lessonLogs[lessonId];
          bucket.totalMinutes += minutes;
          bucket.logCount += 1;
          if (!bucket.lastLoggedAt || event.event_timestamp > bucket.lastLoggedAt) {
            bucket.lastLoggedAt = event.event_timestamp;
          }
          bucket.entries.push(entry);
        }
      }
    }
  }

  const { data: todos, error: todosError } = await supabase
    .from('todos')
    .select('label, done, updated_at')
    .eq('user_id', userId)
    .gte('updated_at', thirtyDaysAgo);

  if (todos && !todosError) {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const weekStart = new Date(todayStart.getTime() - 7 * 24 * 60 * 60 * 1000);

    for (const todo of todos) {
      const slug = getSkillSlugFromTodo(todo.label, validSlugs);
      if (!slug) continue;

      const minutes = todo.done ? 60 : 0;
      const todoDate = new Date(todo.updated_at);

      if (!skillMinutes[slug]) {
        skillMinutes[slug] = { total: 0, today: 0, thisWeek: 0 };
      }

      skillMinutes[slug].total += minutes;

      if (todoDate >= todayStart) skillMinutes[slug].today += minutes;
      if (todoDate >= weekStart) skillMinutes[slug].thisWeek += minutes;
    }
  }

  for (const skill of skills) {
    const minutes = skillMinutes[skill.slug] || { total: 0, today: 0, thisWeek: 0 };
    const loggedHours = skill.logged_hours + (minutes.total / 60);
    const progressPct = Math.min(100, Math.round((loggedHours / skill.target_hours) * 100));

    result.push({
      skillSlug: skill.slug,
      skillName: skill.name,
      branch: skill.branch,
      targetHours: skill.target_hours,
      loggedHours: Math.round(loggedHours * 100) / 100,
      todayHours: Math.round(minutes.today / 60 * 100) / 100,
      thisWeekHours: Math.round(minutes.thisWeek / 60 * 100) / 100,
      progressPct,
    });
  }

  return { summary: result, lessonLogs, recentLogs };
}

export async function getSkillHoursSummary(
  supabase: SupabaseClient,
  userId: string,
  skills: CareerSkill[],
): Promise<SkillHoursSummary[]> {
  const { summary } = await getCareerHoursAndLogs(supabase, userId, skills);
  return summary;
}
