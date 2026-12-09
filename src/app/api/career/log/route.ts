import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

// Logs career skill learning hours (from focus sessions or manual inputs) directly
// into activity_events_cache so today, thisWeek, and total logged hours immediately reflect.
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { skillSlug, durationMinutes, source = 'manual', notes = '', date } = body ?? {};

    if (typeof skillSlug !== 'string' || !skillSlug.trim()) {
      return NextResponse.json({ error: 'Skill slug is required' }, { status: 400 });
    }

    const minutes = Number(durationMinutes);
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) {
      return NextResponse.json({ error: 'Duration must be between 1 and 1440 minutes' }, { status: 400 });
    }

    let timestamp = new Date().toISOString();
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date)) {
      const parsed = new Date(date);
      if (!Number.isNaN(parsed.getTime())) {
        timestamp = parsed.toISOString();
      }
    }

    const logSource = source === 'focus' ? 'focus_session' : 'manual_log';
    const windowTitle = typeof notes === 'string' && notes.trim()
      ? `${notes.trim()} [${skillSlug.trim()}]`
      : `Skill Log: ${skillSlug.trim()}`;

    const { error } = await supabase.from('activity_events_cache').insert({
      user_id: user.id,
      app: skillSlug.trim(),
      window: windowTitle,
      category: 'learn',
      duration_seconds: Math.round(minutes * 60),
      event_timestamp: timestamp,
      source: logSource,
    });

    if (error) throw error;

    return NextResponse.json({ success: true, skillSlug: skillSlug.trim(), minutes, source: logSource });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
