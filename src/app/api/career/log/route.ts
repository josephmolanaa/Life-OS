import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// Logs career skill / lesson learning hours (from focus sessions or manual inputs) directly
// into activity_events_cache so today, thisWeek, total logged hours, and per-lesson logs immediately reflect.
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const {
      skillSlug,
      durationMinutes,
      source = 'manual',
      notes = '',
      date,
      lessonId,
      lessonTitle,
    } = body ?? {};

    if (typeof skillSlug !== 'string' || !skillSlug.trim()) {
      return NextResponse.json({ error: 'Skill slug is required' }, { status: 400 });
    }

    const minutes = Number(durationMinutes);
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) {
      return NextResponse.json({ error: 'Duration must be between 1 and 1440 minutes' }, { status: 400 });
    }

    const cleanLessonId = typeof lessonId === 'string' && /^\d{2}-[a-z0-9-]+\/\d+-[a-z0-9-]+$/i.test(lessonId.trim())
      ? lessonId.trim()
      : null;
    const cleanLessonTitle = typeof lessonTitle === 'string' ? lessonTitle.trim().slice(0, 120) : '';
    const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 200) : '';

    // Combine selected calendar date with current local time-of-day (ms precision)
    // so logging the same lesson multiple times on the same day never collides with unique constraints.
    const now = new Date();
    let timestamp = now.toISOString();
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
      const [y, m, d] = date.trim().split('-').map(Number);
      const localStamp = new Date(
        y,
        m - 1,
        d,
        now.getHours(),
        now.getMinutes(),
        now.getSeconds(),
        now.getMilliseconds(),
      );
      if (!Number.isNaN(localStamp.getTime())) {
        timestamp = localStamp.toISOString();
      }
    }

    const cleanSlug = skillSlug.trim();
    const logSource = source === 'focus' ? 'focus_session' : 'manual_log';

    let windowTitle: string;
    if (cleanLessonId) {
      const prefix = cleanLessonTitle || cleanLessonId;
      const bodyText = cleanNotes ? `${prefix} — ${cleanNotes}` : prefix;
      windowTitle = `${bodyText} [lesson:${cleanLessonId}] [${cleanSlug}]`;
    } else if (cleanNotes) {
      windowTitle = `${cleanNotes} [${cleanSlug}]`;
    } else {
      windowTitle = `Skill Log: ${cleanSlug}`;
    }

    const { data: inserted, error } = await supabase
      .from('activity_events_cache')
      .insert({
        user_id: user.id,
        app: cleanSlug,
        window: windowTitle,
        category: 'learn',
        duration_seconds: Math.round(minutes * 60),
        event_timestamp: timestamp,
        source: logSource,
      })
      .select('id, event_timestamp')
      .single();

    if (error) throw error;

    return NextResponse.json({
      success: true,
      id: inserted?.id ?? null,
      skillSlug: cleanSlug,
      lessonId: cleanLessonId,
      minutes,
      source: logSource,
      timestamp: inserted?.event_timestamp ?? timestamp,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// Deletes an individual manual or focus career log entry owned by the authenticated user.
export async function DELETE(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const url = new URL(request.url);
    const id = url.searchParams.get('id')?.trim();
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      return NextResponse.json({ error: 'Valid log id is required' }, { status: 400 });
    }

    const { error } = await supabase
      .from('activity_events_cache')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id)
      .in('source', ['manual_log', 'focus_session']);

    if (error) throw error;
    return NextResponse.json({ deleted: true, id });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
