'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Crosshair, Droplets, NotebookPen, Target, Check, X, GitMerge, RotateCcw, Sunrise, Moon } from 'lucide-react';
import {
  huntScore,
  workPoints,
  WORK_HOURS,
  NIGHT_FALLBACK_CUTOFF_HOUR,
  computeShiftWorkMinutes,
  computeManualDayCutoff,
  computeYesterdayFinalWorkMinutes,
  type ManualDayStart,
  type ShiftResult,
} from '@/lib/hunt-score';
import {
  bountyKey,
  mergeShiftKey,
  readManualDayStart,
  writeManualDayStart,
  writeActiveHuntDate,
  getActiveHuntDate,
  readWaterForDate,
  writePillarsSnapshot,
  HUNT_STORAGE_EVENT,
} from '@/lib/hunt-storage';
import { localDate, addDays } from '@/lib/todoist';
import { fetchActivityDataClient } from '@/lib/activitywatch-client';
import type { Lang } from '@/lib/i18n';

type Bounty = { label: string; done: boolean };
type ActivityBridge = { status: () => Promise<{ allowed: boolean }>; data: (date: string, range: string) => Promise<{ timelineData?: unknown }> };

function readBounty(date: string): Bounty | null {
  if (typeof window === 'undefined') return null;
  try {
    const parsed = JSON.parse(localStorage.getItem(bountyKey(date)) || 'null');
    if (parsed && typeof parsed.label === 'string' && typeof parsed.done === 'boolean') return parsed;
    return null;
  } catch {
    return null;
  }
}

function readMergeEarlier(date: string): boolean {
  if (typeof window === 'undefined') return false;
  try { return localStorage.getItem(mergeShiftKey(date)) === 'true'; } catch { return false; }
}

async function loadTimeline(date: string): Promise<unknown[] | null> {
  try {
    const data = await fetchActivityDataClient(date, '1d');
    return Array.isArray(data?.timelineData) ? (data.timelineData as unknown[]) : null;
  } catch {
    return null;
  }
}

async function postHuntScore(date: string, total: number, mode: 'max' | 'exact' = 'max'): Promise<number | null> {
  try {
    const res = await fetch('/api/hunt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        total,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        date,
        mode,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { total?: number };
    return typeof data.total === 'number' ? data.total : total;
  } catch {
    return null;
  }
}

export function useHunt() {
  const [calendarDate, setCalendarDate] = useState(localDate);
  const [manualDayStart, setManualDayStart] = useState<ManualDayStart | null>(() =>
    typeof window === 'undefined' ? null : readManualDayStart(localDate()),
  );
  const [workMinutes, setWorkMinutes] = useState<number | null>(null);
  const [awUnavailable, setAwUnavailable] = useState(false);
  const [shiftInfo, setShiftInfo] = useState<ShiftResult | null>(null);
  const [diaryDates, setDiaryDates] = useState<Set<string>>(() => new Set());
  const [resolvedDate, setResolvedDate] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [syncedScores, setSyncedScores] = useState<Record<string, number>>({});

  const timelinesRef = useRef<{ calendarDate: string; yData: unknown[] | null; tData: unknown[] | null }>({
    calendarDate: '',
    yData: null,
    tData: null,
  });

  // Resolve the active logical hunt date: stays on yesterday while an overnight
  // shift (< 5h sleep gap) is active, or during 00:00-04:59 fallback if AW is offline,
  // unless the user manually started a new day.
  const isOvernightSession = !manualDayStart && (
    shiftInfo?.anchorDateOffset === -1 ||
    (awUnavailable && new Date().getHours() < NIGHT_FALLBACK_CUTOFF_HOUR)
  );
  const huntDate = ready
    ? (isOvernightSession ? addDays(calendarDate, -1) : calendarDate)
    : (typeof window === 'undefined' ? calendarDate : getActiveHuntDate());

  const [mergeEarlier, setMergeEarlier] = useState(() => readMergeEarlier(huntDate));
  const [water, setWater] = useState(() => (typeof window === 'undefined' ? { ml: 0, goal: 2000 } : readWaterForDate(huntDate)));
  const [bounty, setBounty] = useState<Bounty | null>(() => readBounty(huntDate));

  // Keep per-huntDate localStorage fields in sync when huntDate changes.
  useEffect(() => {
    setWater(readWaterForDate(huntDate));
    setBounty(readBounty(huntDate));
    setMergeEarlier(readMergeEarlier(huntDate));
  }, [huntDate]);

  // Keep calendarDate live across midnight and when window regains focus.
  useEffect(() => {
    const checkDateTick = () => {
      const next = localDate();
      setCalendarDate(prev => (prev === next ? prev : next));
    };
    const timer = setInterval(checkDateTick, 15000);
    window.addEventListener('focus', checkDateTick);
    document.addEventListener('visibilitychange', checkDateTick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', checkDateTick);
      document.removeEventListener('visibilitychange', checkDateTick);
    };
  }, []);

  // Re-read manualDayStart when calendarDate changes.
  useEffect(() => {
    setManualDayStart(readManualDayStart(calendarDate));
  }, [calendarDate]);

  // Listen to storage events from Duckies / other tabs.
  useEffect(() => {
    const syncLocal = () => {
      setWater(readWaterForDate(huntDate));
      setBounty(readBounty(huntDate));
      setMergeEarlier(readMergeEarlier(huntDate));
      setManualDayStart(readManualDayStart(calendarDate));
    };
    window.addEventListener('storage', syncLocal);
    window.addEventListener(HUNT_STORAGE_EVENT, syncLocal);
    const interval = setInterval(syncLocal, 15000);
    return () => {
      window.removeEventListener('storage', syncLocal);
      window.removeEventListener(HUNT_STORAGE_EVENT, syncLocal);
      clearInterval(interval);
    };
  }, [huntDate, calendarDate]);

  const applyTimelines = useCallback((
    yData: unknown[] | null,
    tData: unknown[] | null,
    nextMerge: boolean,
    nextManual: ManualDayStart | null,
  ) => {
    if (tData === null && yData === null) {
      setAwUnavailable(true);
      setShiftInfo(null);
      setWorkMinutes(null);
      return;
    }
    setAwUnavailable(false);
    const res = computeShiftWorkMinutes(yData, tData, new Date().getHours(), nextMerge, nextManual);
    setShiftInfo(res);
    setWorkMinutes(res.totalShiftMinutes);
  }, []);

  // Fetch ActivityWatch timelines & Diary entries for calendarDate.
  useEffect(() => {
    let active = true;
    const work = async () => {
      try {
        const yesterday = addDays(calendarDate, -1);
        const hasBridge = Boolean((window as unknown as { lifeOsActivity?: ActivityBridge }).lifeOsActivity);
        // Load sequentially only in Electron IPC to avoid concurrent activityEpoch mismatch; parallel in browser
        const [yData, tData] = hasBridge
          ? [await loadTimeline(yesterday), await loadTimeline(calendarDate)]
          : await Promise.all([loadTimeline(yesterday), loadTimeline(calendarDate)]);
        if (!active) return;
        timelinesRef.current = { calendarDate, yData, tData };
        applyTimelines(yData, tData, mergeEarlier, manualDayStart);
      } catch {
        if (active) {
          setAwUnavailable(true);
          setShiftInfo(null);
          setWorkMinutes(null);
        }
      }
    };
    const loadDiary = async () => {
      try {
        const r = await fetch('/api/diary', { cache: 'no-store' });
        if (!r.ok) return;
        const data = await r.json();
        if (!active) return;
        const dates = new Set<string>();
        for (const entry of (data?.entries || []) as Array<{ date?: string; text?: string }>) {
          if (entry?.date && typeof entry.text === 'string' && entry.text.trim()) dates.add(entry.date);
        }
        setDiaryDates(dates);
      } catch {
        // Keep previously loaded diary dates on transient error.
      }
    };

    const workTimer = setInterval(work, 60000);
    const hasActivityBridge = Boolean((window as unknown as { lifeOsActivity?: ActivityBridge }).lifeOsActivity);
    const timeout = setTimeout(() => { if (active) setReady(true); }, hasActivityBridge ? 8000 : 3000);
    Promise.all([work(), loadDiary()]).finally(() => {
      clearTimeout(timeout);
      if (active) {
        setResolvedDate(calendarDate);
        setReady(true);
      }
    });
    return () => {
      active = false;
      clearTimeout(timeout);
      clearInterval(workTimer);
    };
  }, [calendarDate, mergeEarlier, manualDayStart, applyTimelines]);

  // Broadcast resolved active huntDate so Duckies & Diary stay in sync.
  useEffect(() => {
    if (!ready || resolvedDate !== calendarDate) return;
    writeActiveHuntDate(calendarDate, huntDate);
  }, [ready, resolvedDate, calendarDate, huntDate]);

  const diary = diaryDates.has(huntDate);
  const score = huntScore({
    workMinutes: workMinutes ?? 0,
    waterMl: water.ml,
    waterGoal: water.goal,
    diary,
    bountyDone: Boolean(bounty?.done),
  });

  // Safe monotonic sync (`mode: 'max'`): never overwrites a higher saved score downward.
  useEffect(() => {
    if (!ready || resolvedDate !== calendarDate) return;
    writePillarsSnapshot(huntDate, {
      work: score.work,
      water: score.water,
      diary: score.diary,
      bounty: score.bounty,
    });
    // Avoid noisy 0 writes for yesterday's date.
    if (huntDate !== calendarDate && score.total === 0) return;

    let cancelled = false;
    void postHuntScore(huntDate, score.total, 'max').then(savedTotal => {
      if (!cancelled && savedTotal !== null) {
        setSyncedScores(prev => (prev[huntDate] === savedTotal ? prev : { ...prev, [huntDate]: savedTotal }));
      }
    });
    return () => { cancelled = true; };
  }, [ready, resolvedDate, calendarDate, huntDate, score.total, score.work, score.water, score.diary, score.bounty]);

  const toggleMergeEarlier = () => {
    setMergeEarlier(prev => {
      const next = !prev;
      if (next) localStorage.setItem(mergeShiftKey(huntDate), 'true');
      else localStorage.removeItem(mergeShiftKey(huntDate));
      return next;
    });
  };

  const saveBounty = (next: Bounty | null) => {
    const wasDone = Boolean(bounty?.done);
    const nowDone = Boolean(next?.done);
    setBounty(next);
    if (next) localStorage.setItem(bountyKey(huntDate), JSON.stringify(next));
    else localStorage.removeItem(bountyKey(huntDate));

    const nextScore = huntScore({
      workMinutes: workMinutes ?? 0,
      waterMl: water.ml,
      waterGoal: water.goal,
      diary,
      bountyDone: nowDone,
    });
    writePillarsSnapshot(huntDate, {
      work: nextScore.work,
      water: nextScore.water,
      diary: nextScore.diary,
      bounty: nextScore.bounty,
    });
    // Explicit undo claim lowers the active date's score intentionally; claiming uses safe 'max'.
    const mode: 'max' | 'exact' = wasDone && !nowDone ? 'exact' : 'max';
    void postHuntScore(huntDate, nextScore.total, mode).then(savedTotal => {
      if (savedTotal !== null) {
        setSyncedScores(prev => ({ ...prev, [huntDate]: savedTotal }));
      }
    });
  };

  // Manual "Start new day" for < 5h sleep: locks yesterday's final score first,
  // then splits today's shift and switches Hunt + Duckies Water to calendarDate.
  const startNewDay = () => {
    const now = new Date();
    const cached = timelinesRef.current.calendarDate === calendarDate ? timelinesRef.current : { yData: null, tData: null };
    const cutoff = computeManualDayCutoff(cached.tData, now.getHours());

    if (isOvernightSession) {
      const yesterday = addDays(calendarDate, -1);
      const yWorkMin = (cached.yData !== null || cached.tData !== null)
        ? computeYesterdayFinalWorkMinutes(cached.yData, cached.tData, cutoff)
        : (workMinutes ?? 0);
      const yWater = readWaterForDate(yesterday);
      const yBounty = readBounty(yesterday);
      const yDiary = diaryDates.has(yesterday);
      const yScore = huntScore({
        workMinutes: yWorkMin,
        waterMl: yWater.ml,
        waterGoal: yWater.goal,
        diary: yDiary,
        bountyDone: Boolean(yBounty?.done),
      });
      writePillarsSnapshot(yesterday, {
        work: yScore.work,
        water: yScore.water,
        diary: yScore.diary,
        bounty: yScore.bounty,
      });
      if (yScore.total > 0) {
        void postHuntScore(yesterday, yScore.total, 'max').then(savedTotal => {
          if (savedTotal !== null) {
            setSyncedScores(prev => ({ ...prev, [yesterday]: savedTotal }));
          }
        });
      }
    }

    const nextManual: ManualDayStart = {
      calendarDate,
      cutoffHour: cutoff.cutoffHour,
      baselineMinutesInCutoffHour: cutoff.baselineMinutesInCutoffHour,
      startedAt: now.toISOString(),
    };
    writeManualDayStart(calendarDate, nextManual);
    setManualDayStart(nextManual);
    if (cached.yData !== null || cached.tData !== null) {
      applyTimelines(cached.yData, cached.tData, readMergeEarlier(calendarDate), nextManual);
    }
  };

  const undoStartNewDay = () => {
    const cached = timelinesRef.current.calendarDate === calendarDate ? timelinesRef.current : { yData: null, tData: null };
    writeManualDayStart(calendarDate, null);
    setManualDayStart(null);
    if (cached.yData !== null || cached.tData !== null) {
      applyTimelines(cached.yData, cached.tData, mergeEarlier, null);
    }
  };

  return {
    ready,
    calendarDate,
    huntDate,
    isOvernightSession,
    manualDayStart,
    workMinutes,
    shiftInfo,
    mergeEarlier,
    toggleMergeEarlier,
    startNewDay,
    undoStartNewDay,
    water,
    diary,
    bounty,
    score,
    syncedScores,
    saveBounty,
  };
}

const hours = (minutes: number, id: boolean) => `${Math.floor(minutes / 60)}${id ? 'j' : 'h'} ${String(minutes % 60).padStart(2, '0')}m`;

function formatShortDate(date: string, id: boolean): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(id ? 'id-ID' : 'en-US', { day: 'numeric', month: 'short' });
}

function formatStartedTime(iso: string, id: boolean): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString(id ? 'id-ID' : 'en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function HuntCard({ hunt, lang }: { hunt: ReturnType<typeof useHunt>; lang: Lang }) {
  const id = lang === 'id';
  const [draft, setDraft] = useState('');
  const {
    huntDate,
    isOvernightSession,
    manualDayStart,
    workMinutes,
    shiftInfo,
    mergeEarlier,
    toggleMergeEarlier,
    startNewDay,
    undoStartNewDay,
    water,
    diary,
    bounty,
    score,
  } = hunt;

  const shortHuntDate = formatShortDate(huntDate, id);
  const tier = score.total >= 5 ? 'Apex Predator' : score.total >= 3 ? (id ? 'Perburuan sukses' : 'Successful hunt') : score.total >= 1 ? (id ? 'Sedang berburu' : 'Hunting') : (id ? 'Istirahat di sarang' : 'Resting in the cave');
  const nextWork = workMinutes === null ? null : workPoints(workMinutes) >= 2 ? null : (workPoints(workMinutes) ? WORK_HOURS[1] : WORK_HOURS[0]) * 60;
  const startedClock = manualDayStart ? formatStartedTime(manualDayStart.startedAt, id) : '';

  const rows = [
    {
      key: 'work',
      icon: <Crosshair size={16} />,
      label: id ? 'Perburuan Fokus' : 'Deep Hunt',
      points: score.work,
      max: 2,
      detail: workMinutes === null ? (
        id ? 'ActivityWatch belum diizinkan / offline' : 'ActivityWatch not allowed / offline'
      ) : (
        <span style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
          <span>
            {hours(workMinutes, id)} {id ? 'kerja' : 'work'}
            {isOvernightSession ? ` · ${id ? `lembur ${shortHuntDate}` : `overnight ${shortHuntDate}`}` : ''}
            {nextWork ? ` · ${id ? 'target' : 'next'} ${nextWork / 60}${id ? 'j' : 'h'}` : ` · ${id ? 'mode buas' : 'beast mode'}`}
          </span>
          {shiftInfo?.hasEarlierShift && (
            <button
              type="button"
              className="btn ghost huntInlineBtn"
              onClick={toggleMergeEarlier}
              title={id ? 'Gabung shift pagi yang terputus jeda kuliah/offline' : 'Merge earlier shift separated by daytime idle'}
            >
              <GitMerge size={10} />
              {mergeEarlier
                ? (id ? 'Pisahkan shift' : 'Split shift')
                : (id ? `+ Lanjut shift pagi (${Math.floor(shiftInfo.earlierShiftMinutes / 60)}j ${shiftInfo.earlierShiftMinutes % 60}m)` : `+ Merge earlier (${Math.floor(shiftInfo.earlierShiftMinutes / 60)}h)`)}
            </button>
          )}
          {!isOvernightSession && !manualDayStart && shiftInfo?.includesPreDawn && (
            <button
              type="button"
              className="btn ghost huntInlineBtn"
              onClick={startNewDay}
              title={id ? 'Tidur < 5 jam setelah begadang? Mulai hitungan baru dari bangun tidur.' : 'Slept under 5h after staying up late? Start a fresh count from wake-up.'}
            >
              <Sunrise size={10} />
              {id ? 'Mulai hitungan baru' : 'Start fresh count'}
            </button>
          )}
        </span>
      ),
    },
    { key: 'water', icon: <Droplets size={16} />, label: id ? 'Hidrasi' : 'Hydration', points: score.water, max: 1, detail: `${water.ml} / ${water.goal} ml · Duckies${isOvernightSession ? ` (${shortHuntDate})` : ''}` },
    {
      key: 'diary',
      icon: <NotebookPen size={16} />,
      label: id ? 'Catatan Kapten' : "Captain's Log",
      points: score.diary,
      max: 1,
      detail: diary
        ? (isOvernightSession ? (id ? `Diary ${shortHuntDate} tercatat` : `${shortHuntDate} diary recorded`) : (id ? 'Diary hari ini tercatat' : 'Diary recorded today'))
        : (isOvernightSession ? (id ? `Tulis diary ${shortHuntDate}` : `Write ${shortHuntDate} diary`) : (id ? 'Tulis diary hari ini' : 'Write today’s diary')),
      href: isOvernightSession ? `/diary?date=${huntDate}` : '/diary',
    },
  ];

  return <section className="card dailyQuestCard huntCard" aria-label={id ? 'Perburuan harian' : 'Daily hunt'}>
    <div className="huntHead">
      <div>
        <div className="huntTitleRow">
          <h2>{isOvernightSession ? (id ? 'Perburuan aktif' : 'Active hunt') : (id ? 'Perburuan hari ini' : 'Today’s hunt')}</h2>
          <span className={`huntDatePill ${isOvernightSession ? 'overnight' : ''}`}>
            {isOvernightSession ? `${shortHuntDate} · ${id ? 'Lembur' : 'Overnight'}` : shortHuntDate}
          </span>
        </div>
        <p className="muted">{tier}</p>
      </div>
      <strong className="huntTotal" aria-label={`${score.total} / 5`}>+{score.total}<small>/5</small></strong>
    </div>

    {isOvernightSession && (
      <div className="huntSessionBar" role="region" aria-label={id ? 'Kontrol sesi begadang' : 'Overnight session controls'}>
        <div className="huntSessionCopy">
          <span className="huntSessionTitle">
            <Moon size={13} aria-hidden="true" />
            {id ? `Masih dalam sesi ${shortHuntDate}` : `Continuing ${shortHuntDate} session`}
          </span>
          <small className="muted">
            {id ? 'Tidur < 5 jam? Kunci skor kemarin dan mulai hari baru.' : 'Slept under 5h? Lock yesterday and start today’s count.'}
          </small>
        </div>
        <button type="button" className="btn huntStartDayBtn" onClick={startNewDay}>
          <Sunrise size={14} aria-hidden="true" />
          {id ? 'Mulai hari baru' : 'Start new day'}
        </button>
      </div>
    )}

    {!isOvernightSession && manualDayStart && (
      <div className="huntSessionBar started" role="status">
        <div className="huntSessionCopy">
          <span className="huntSessionTitle">
            <Sunrise size={13} aria-hidden="true" />
            {startedClock
              ? (id ? `Hari baru dimulai manual (${startedClock})` : `New day started manually (${startedClock})`)
              : (id ? 'Hari baru dimulai manual' : 'New day started manually')}
          </span>
        </div>
        <button type="button" className="btn ghost huntUndoDayBtn" onClick={undoStartNewDay}>
          <RotateCcw size={12} aria-hidden="true" />
          {id ? 'Batalkan' : 'Undo'}
        </button>
      </div>
    )}

    <div className="huntRows">
      {rows.map(row => <div key={row.key} className="dailyQuestItem" data-done={row.points > 0 || undefined}>
        <span className="huntIcon">{row.icon}</span>
        <div className="dailyQuestContent huntText">
          <span className="huntLabel">{row.href && !row.points ? <a href={row.href}>{row.label}</a> : row.label}</span>
          <span className="muted huntDetail">{row.detail}</span>
        </div>
        <span className="huntPoints">{row.points ? `+${row.points}` : '0'}<small>/{row.max}</small></span>
      </div>)}
      <div className="dailyQuestItem huntBountyRow" data-done={bounty?.done || undefined}>
        <span className="huntIcon"><Target size={16} /></span>
        <div className="dailyQuestContent huntText huntBounty">
          <span className="huntLabel">{id ? 'Target Harian' : 'Daily Bounty'}</span>
          {bounty ? <span className="muted huntDetail" data-done={bounty.done || undefined}>{bounty.label}</span>
            : <form className="huntBountyForm" onSubmit={event => { event.preventDefault(); if (draft.trim()) { hunt.saveBounty({ label: draft.trim(), done: false }); setDraft(''); } }}>
              <input className="input" maxLength={120} placeholder={id ? 'Mangsa utama hari ini…' : 'Main prey today…'} aria-label={id ? 'Target harian' : 'Daily bounty'} value={draft} onChange={event => setDraft(event.target.value)} />
              <button type="submit" className="btn" disabled={!draft.trim()}>{id ? 'Pasang' : 'Set'}</button>
            </form>}
        </div>
        {bounty && (
          <div className="huntActions">
            <button
              type="button"
              className={`btn huntClaimBtn ${bounty.done ? 'done' : ''}`}
              aria-label={bounty.done ? (id ? 'Batalkan klaim' : 'Undo claim') : (id ? 'Klaim target' : 'Claim bounty')}
              onClick={() => hunt.saveBounty({ ...bounty, done: !bounty.done })}
            >
              {bounty.done ? '+1' : <><Check size={14} aria-hidden="true" /><span>{id ? 'Klaim' : 'Claim'}</span></>}
            </button>
            {!bounty.done && (
              <button
                type="button"
                className="btn ghost huntRemoveBtn"
                aria-label={id ? 'Hapus target' : 'Remove bounty'}
                title={id ? 'Hapus target' : 'Remove bounty'}
                onClick={() => hunt.saveBounty(null)}
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  </section>;
}
