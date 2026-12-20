import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { loadAiCurriculum, readLocalLessonContent } from '@/lib/ai-curriculum-server';

const LEGACY_GENERIC_AI_SLUGS = [
  'python',
  'machine_learning',
  'deep_learning',
  'nlp',
  'mlops',
  'api_development',
  'database',
  'git_version_control',
  'cloud_basics',
];

export async function GET(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const url = new URL(request.url);
    const lessonId = url.searchParams.get('lessonId');
    const refresh = url.searchParams.get('refresh') === '1';

    if (lessonId) {
      const curriculum = loadAiCurriculum(false);
      const lesson = curriculum.phases.flatMap(p => p.lessons).find(l => l.id === lessonId);
      if (!lesson) return NextResponse.json({ error: 'Lesson not found' }, { status: 404 });
      const doc = readLocalLessonContent(lessonId);
      return NextResponse.json({
        lesson,
        ...doc,
        repoPath: curriculum.repoPath,
      });
    }

    const curriculum = loadAiCurriculum(refresh);
    return NextResponse.json(curriculum, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load AI curriculum';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// Sync all 20 AI Engineering from Scratch phases into career_skills (branch: 'ai_engineer').
// Untouched 0-hour generic legacy AI placeholder skills are cleaned up, while any legacy
// skill that already has logged hours or events is preserved untouched.
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await request.json().catch(() => ({}));
    const refresh = Boolean((body as { refresh?: boolean })?.refresh);
    const curriculum = loadAiCurriculum(refresh);

    const rows = curriculum.phases.map(phase => ({
      user_id: user.id,
      name: phase.skillName,
      slug: phase.skillSlug,
      branch: 'ai_engineer' as const,
      target_hours: phase.targetHours,
      status: 'want_to_learn' as const,
    }));

    const { data: syncedSkills, error: upsertError } = await supabase
      .from('career_skills')
      .upsert(rows, { onConflict: 'user_id,slug' })
      .select();

    if (upsertError) throw upsertError;

    // Clean up untouched generic AI skills that have 0 logged_hours and 0 activity_events_cache rows.
    const { data: existingLegacy } = await supabase
      .from('career_skills')
      .select('id, slug, logged_hours')
      .eq('user_id', user.id)
      .eq('branch', 'ai_engineer')
      .in('slug', LEGACY_GENERIC_AI_SLUGS);

    let cleanedLegacy = 0;
    if (existingLegacy && existingLegacy.length > 0) {
      const { data: loggedEvents } = await supabase
        .from('activity_events_cache')
        .select('app')
        .eq('user_id', user.id)
        .in('app', existingLegacy.map(s => s.slug));

      const slugsWithLogs = new Set((loggedEvents || []).map(e => e.app));
      const removableIds = existingLegacy
        .filter(s => Number(s.logged_hours || 0) === 0 && !slugsWithLogs.has(s.slug))
        .map(s => s.id);

      if (removableIds.length > 0) {
        const { error: delError } = await supabase
          .from('career_skills')
          .delete()
          .eq('user_id', user.id)
          .in('id', removableIds);
        if (!delError) cleanedLegacy = removableIds.length;
      }
    }

    return NextResponse.json({
      syncedPhases: syncedSkills?.length ?? rows.length,
      cleanedLegacy,
      curriculum,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to sync AI curriculum';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
