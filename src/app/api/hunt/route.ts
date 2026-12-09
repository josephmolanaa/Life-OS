import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// Stores a day's Hunter score as the consistency-graph count. Client computes it
// because water (Duckies localStorage) and desktop ActivityWatch never reach the server.
// Default `mode: 'max'` prevents overnight bleed-over, timeouts, or secondary devices
// from accidentally overwriting a higher recorded score downward.
export async function POST(request: Request) {
  let body: { total?: unknown; timeZone?: unknown; date?: unknown; mode?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const { total, timeZone = 'UTC', date: clientDate, mode: rawMode = 'max' } = body ?? {};
  if (typeof total !== 'number' || !Number.isInteger(total) || total < 0 || total > 5) return NextResponse.json({ error: 'Invalid score' }, { status: 400 });
  if (typeof timeZone !== 'string') return NextResponse.json({ error: 'Invalid time zone' }, { status: 400 });
  if (rawMode !== 'max' && rawMode !== 'exact') return NextResponse.json({ error: 'Invalid mode' }, { status: 400 });
  const mode: 'max' | 'exact' = rawMode;

  let date: string;
  if (typeof clientDate === 'string' && isValidCalendarDate(clientDate)) {
    date = clientDate;
  } else if (clientDate !== undefined) {
    return NextResponse.json({ error: 'Invalid date' }, { status: 400 });
  } else {
    try { date = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
    catch { return NextResponse.json({ error: 'Invalid time zone' }, { status: 400 }); }
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { data: existing, error: readError } = await supabase
    .from('contributions')
    .select('count')
    .eq('user_id', user.id)
    .eq('date', date)
    .maybeSingle();

  if (readError) return NextResponse.json({ error: readError.message }, { status: 500 });

  const existingCount = existing ? Number(existing.count) || 0 : null;

  if (mode === 'max') {
    if (existingCount !== null && existingCount >= total) {
      return NextResponse.json({ date, total: existingCount, preserved: true });
    }
    if (existingCount === null && total === 0) {
      return NextResponse.json({ date, total: 0, skipped: true });
    }
  } else if (existingCount === total) {
    return NextResponse.json({ date, total, preserved: true });
  }

  const { error } = await supabase
    .from('contributions')
    .upsert({ user_id: user.id, date, count: total }, { onConflict: 'user_id,date' });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ date, total });
}
