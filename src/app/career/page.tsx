"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Shell } from '@/components/finance/layout';
import type { CareerSkill, SkillHoursSummary, CareerBranch } from '@/lib/career-types';
import {
  isAiPhaseSlug,
  type AiCurriculumPayload,
  type CurriculumLesson,
  type CurriculumPhase,
  type LessonLogSummary,
} from '@/lib/ai-curriculum';
import { CareerAiCurriculum, type SkillWithHours } from '@/components/career-ai-curriculum';
import {
  Briefcase,
  TrendingUp,
  Users,
  Zap,
  Target,
  Clock,
  BookOpen,
  RefreshCw,
  Play,
  Square,
  Plus,
  X,
  Timer,
  Check,
} from 'lucide-react';
import { ContentSkeleton } from '@/components/app-loading';
import { getLang, type Lang } from '@/lib/i18n';
import { localDate } from '@/lib/todoist';

const SECONDARY_BRANCH_META: Record<Exclude<CareerBranch, 'ai_engineer'>, { label: string; color: string; bg: string; icon: typeof Briefcase }> = {
  economics: { label: 'Economics', color: '#10b981', bg: 'rgba(16, 185, 129, 0.1)', icon: TrendingUp },
  soft_skills: { label: 'Soft Skills', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.1)', icon: Users },
};

const SECONDARY_BRANCHES: Array<Exclude<CareerBranch, 'ai_engineer'>> = ['economics', 'soft_skills'];

type ActiveFocusSession = {
  skillSlug: string;
  skillName: string;
  lessonId?: string;
  lessonTitle?: string;
  startTime: number;
};

type QuickLogModalState = {
  skillSlug: string;
  skillName: string;
  lessonId?: string;
  lessonTitle?: string;
  suggestedMinutes?: number;
} | null;

const FOCUS_STORAGE_KEY = 'lifeos-career-focus-session';

function formatStopwatch(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function CareerPage() {
  const [lang, setLang] = useState<Lang>('en');
  const id = lang === 'id';
  const [skills, setSkills] = useState<SkillWithHours[]>([]);
  const [summary, setSummary] = useState<SkillHoursSummary[]>([]);
  const [lessonLogs, setLessonLogs] = useState<Record<string, LessonLogSummary>>({});
  const [curriculum, setCurriculum] = useState<AiCurriculumPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [syncingCurriculum, setSyncingCurriculum] = useState(false);
  const [error, setError] = useState('');
  const autoSyncedRef = useRef(false);

  // Focus Session State
  const [focusSession, setFocusSession] = useState<ActiveFocusSession | null>(null);
  const [focusElapsed, setFocusElapsed] = useState(0);
  const [selectedFocusSlug, setSelectedFocusSlug] = useState('ai_phase_00');
  const [savingFocus, setSavingFocus] = useState(false);

  // Quick Log Modal State
  const [quickLogTarget, setQuickLogTarget] = useState<QuickLogModalState>(null);
  const [logPresetMinutes, setLogPresetMinutes] = useState(60);
  const [customMinutesInput, setCustomMinutesInput] = useState('');
  const [logNotes, setLogNotes] = useState('');
  const [logDate, setLogDate] = useState(localDate());
  const [submittingLog, setSubmittingLog] = useState(false);
  const [logFeedback, setLogFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!quickLogTarget) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setQuickLogTarget(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quickLogTarget]);

  const showToast = useCallback((msg: string) => {
    setLogFeedback(msg);
    setTimeout(() => setLogFeedback(current => (current === msg ? null : current)), 4200);
  }, []);

  const loadAll = useCallback(async (refreshCurriculum = false) => {
    try {
      const [skillsRes, currRes] = await Promise.all([
        fetch('/api/career/skills', { cache: 'no-store' }),
        fetch(`/api/career/curriculum${refreshCurriculum ? '?refresh=1' : ''}`, { cache: 'no-store' }),
      ]);
      if (!skillsRes.ok) throw new Error('Could not load career skills');
      const skillsData: CareerSkill[] = await skillsRes.json();
      if (!Array.isArray(skillsData)) throw new Error('Invalid career response');

      let currPayload: AiCurriculumPayload | null = null;
      if (currRes.ok) {
        currPayload = (await currRes.json()) as AiCurriculumPayload;
        setCurriculum(currPayload);
      }

      // Auto-sync the 20 AI Engineering phases once if user already has career skills
      // but hasn't synced the AI Engineering from Scratch phases yet.
      const hasAiPhases = skillsData.some(s => s.branch === 'ai_engineer' && isAiPhaseSlug(s.slug));
      let effectiveSkills = skillsData;
      if (!hasAiPhases && skillsData.length > 0 && currPayload && !autoSyncedRef.current) {
        autoSyncedRef.current = true;
        const syncRes = await fetch('/api/career/curriculum', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh: false }),
        });
        if (syncRes.ok) {
          const refreshedSkillsRes = await fetch('/api/career/skills', { cache: 'no-store' });
          if (refreshedSkillsRes.ok) {
            effectiveSkills = await refreshedSkillsRes.json();
          }
        }
      }

      let hoursSummary: SkillHoursSummary[] = [];
      let nextLessonLogs: Record<string, LessonLogSummary> = {};
      if (effectiveSkills.length > 0) {
        const hoursRes = await fetch('/api/career/hours', { cache: 'no-store' });
        if (!hoursRes.ok) throw new Error('Could not load career hours');
        const hoursData: {
          summary?: SkillHoursSummary[];
          lessonLogs?: Record<string, LessonLogSummary>;
        } = await hoursRes.json();
        hoursSummary = hoursData.summary || [];
        nextLessonLogs = hoursData.lessonLogs || {};
      }

      const merged = effectiveSkills.map(skill => ({
        ...skill,
        ...hoursSummary.find(item => item.skillSlug === skill.slug),
      }));
      setSkills(merged);
      setSummary(hoursSummary);
      setLessonLogs(nextLessonLogs);
      if (merged.length > 0) {
        setSelectedFocusSlug(prev => (merged.some(s => s.slug === prev) ? prev : merged[0].slug));
      }
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : (id ? 'Gagal memuat data karier' : 'Failed to load career data'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    getLang().then(setLang);
    void loadAll();
  }, [loadAll]);

  // Restore active focus session from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(FOCUS_STORAGE_KEY);
      if (saved) {
        const parsed: ActiveFocusSession = JSON.parse(saved);
        if (parsed.skillSlug && parsed.startTime) {
          setFocusSession(parsed);
          setFocusElapsed(Math.max(0, Math.floor((Date.now() - parsed.startTime) / 1000)));
        }
      }
    } catch {}
  }, []);

  // Timer loop for active focus session
  useEffect(() => {
    if (!focusSession) return;
    const interval = setInterval(() => {
      setFocusElapsed(Math.max(0, Math.floor((Date.now() - focusSession.startTime) / 1000)));
    }, 1000);
    return () => clearInterval(interval);
  }, [focusSession]);

  const startFocusSession = () => {
    const targetSkill = skills.find(s => s.slug === selectedFocusSlug) || skills[0];
    if (!targetSkill) return;
    const session: ActiveFocusSession = {
      skillSlug: targetSkill.slug,
      skillName: targetSkill.name,
      startTime: Date.now(),
    };
    setFocusSession(session);
    setFocusElapsed(0);
    localStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify(session));
  };

  const startLessonFocusSession = (phase: CurriculumPhase, lesson: CurriculumLesson) => {
    const session: ActiveFocusSession = {
      skillSlug: phase.skillSlug,
      skillName: phase.skillName,
      lessonId: lesson.id,
      lessonTitle: lesson.title,
      startTime: Date.now(),
    };
    setFocusSession(session);
    setFocusElapsed(0);
    setSelectedFocusSlug(phase.skillSlug);
    localStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify(session));
    showToast(id ? `Sesi fokus dimulai: ${lesson.title}` : `Focus session started: ${lesson.title}`);
  };

  const stopAndSaveFocusSession = async () => {
    if (!focusSession) return;
    setSavingFocus(true);
    const durationMinutes = Math.max(1, Math.round(focusElapsed / 60));
    try {
      const res = await fetch('/api/career/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillSlug: focusSession.skillSlug,
          lessonId: focusSession.lessonId,
          lessonTitle: focusSession.lessonTitle,
          durationMinutes,
          source: 'focus',
          notes: focusSession.lessonTitle
            ? `Focus session (${durationMinutes}m)`
            : `Focus session (${durationMinutes}m)`,
        }),
      });
      if (!res.ok) throw new Error(id ? 'Gagal simpan sesi fokus' : 'Failed to save focus session');
      const label = focusSession.lessonTitle || focusSession.skillName;
      localStorage.removeItem(FOCUS_STORAGE_KEY);
      setFocusSession(null);
      setFocusElapsed(0);
      showToast(id ? `+${(durationMinutes / 60).toFixed(1)}j dicatat ke ${label}` : `+${(durationMinutes / 60).toFixed(1)}h logged to ${label}`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : (id ? 'Gagal simpan sesi fokus' : 'Failed to save focus session'));
    } finally {
      setSavingFocus(false);
    }
  };

  const cancelFocusSession = () => {
    localStorage.removeItem(FOCUS_STORAGE_KEY);
    setFocusSession(null);
    setFocusElapsed(0);
  };

  const openQuickLog = (target: NonNullable<QuickLogModalState>) => {
    setQuickLogTarget(target);
    const defaultMins = target.suggestedMinutes && target.suggestedMinutes >= 15 && target.suggestedMinutes <= 240
      ? target.suggestedMinutes
      : 60;
    setLogPresetMinutes(defaultMins);
    setCustomMinutesInput('');
    setLogNotes('');
    setLogDate(localDate());
  };

  const submitQuickLog = async () => {
    if (!quickLogTarget) return;
    const minutes = customMinutesInput ? Number(customMinutesInput) : logPresetMinutes;
    if (!minutes || minutes <= 0) return;

    setSubmittingLog(true);
    try {
      const res = await fetch('/api/career/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillSlug: quickLogTarget.skillSlug,
          lessonId: quickLogTarget.lessonId,
          lessonTitle: quickLogTarget.lessonTitle,
          durationMinutes: minutes,
          source: 'manual',
          notes: logNotes.trim(),
          date: logDate,
        }),
      });
      if (!res.ok) throw new Error(id ? 'Gagal mencatat jam belajar' : 'Failed to log study hours');
      const label = quickLogTarget.lessonTitle || quickLogTarget.skillName;
      setQuickLogTarget(null);
      showToast(
        id
          ? `+${minutes < 60 ? `${minutes}m` : `${(minutes / 60).toFixed(1)}j`} log tersimpan ke ${label}`
          : `+${minutes < 60 ? `${minutes}m` : `${(minutes / 60).toFixed(1)}h`} logged to ${label}`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : (id ? 'Gagal simpan jam belajar' : 'Failed to save study hours'));
    } finally {
      setSubmittingLog(false);
    }
  };

  const deleteLogEntry = async (logId: string) => {
    const res = await fetch(`/api/career/log?id=${encodeURIComponent(logId)}`, { method: 'DELETE' });
    if (!res.ok) {
      setError(id ? 'Gagal menghapus log belajar' : 'Failed to delete study log');
      return;
    }
    showToast(id ? 'Log belajar dihapus.' : 'Study log removed.');
    await loadAll();
  };

  const syncAiCurriculum = async () => {
    setSyncingCurriculum(true);
    setError('');
    try {
      const res = await fetch('/api/career/curriculum', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: true }),
      });
      if (!res.ok) throw new Error(id ? 'Sinkronisasi repositori gagal' : 'Repository sync failed');
      const data = await res.json();
      await loadAll(true);
      showToast(
        id
          ? `Sinkron: ${data.syncedPhases} fase (${data.curriculum?.lessonCount ?? 542} materi) terhubung.`
          : `Synced ${data.syncedPhases} phases (${data.curriculum?.lessonCount ?? 542} lessons) from AI Engineering repo.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : (id ? 'Gagal menyinkronkan kurikulum AI' : 'Failed to sync AI curriculum'));
    } finally {
      setSyncingCurriculum(false);
    }
  };

  const seedSkills = async () => {
    setSeeding(true);
    setError('');
    try {
      const res = await fetch('/api/career/skills', { method: 'POST' });
      if (!res.ok) throw new Error(id ? 'Seed gagal' : 'Seed failed');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : (id ? 'Gagal mengisi skill default' : 'Failed to seed default skills'));
    } finally {
      setSeeding(false);
    }
  };

  const skillsBySecondaryBranch = SECONDARY_BRANCHES.reduce<Record<Exclude<CareerBranch, 'ai_engineer'>, SkillWithHours[]>>((acc, branch) => {
    acc[branch] = skills.filter((s) => s.branch === branch);
    return acc;
  }, { economics: [], soft_skills: [] });

  const totalTodayHours = summary.reduce((sum, s) => sum + (s.todayHours || 0), 0);
  const totalWeekHours = summary.reduce((sum, s) => sum + (s.thisWeekHours || 0), 0);
  const totalLoggedHours = summary.reduce((sum, s) => sum + (s.loggedHours || 0), 0);
  const totalTargetHours = skills.reduce((sum, s) => sum + s.target_hours, 0);
  const overallProgress = totalTargetHours > 0 ? Math.round((totalLoggedHours / totalTargetHours) * 100) : 0;

  const quickPresets = quickLogTarget?.suggestedMinutes && ![30, 60, 120].includes(quickLogTarget.suggestedMinutes)
    ? [quickLogTarget.suggestedMinutes, 30, 60, 120].sort((a, b) => a - b)
    : [30, 60, 120];

  return (
    <Shell title={id ? 'Karier' : 'Career'} quickFab={false}>
      <div style={{ display: 'grid', gap: '24px' }}>
        <header className="card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <p className="muted" style={{ letterSpacing: '.32em', fontSize: '11px', textTransform: 'uppercase', margin: 0 }}>
                {id ? 'Karier' : 'Career'}
              </p>
              <h1 className="big" style={{ margin: '8px 0 6px', fontSize: '28px' }}>
                AI Engineer + Investor
              </h1>
              <p className="muted" style={{ margin: 0 }}>
                {id ? 'Pantau progres kurikulum AI Engineering from Scratch, Ekonomi, dan Soft Skills.' : 'Track progress across AI Engineering from Scratch, Economics, and Soft Skills.'}
              </p>
            </div>
            <button className="btn ghost" type="button" onClick={() => { setLoading(true); void loadAll(true); }} disabled={loading} style={{ gap: '6px' }}>
              <RefreshCw size={14} /> {id ? 'Muat Ulang' : 'Refresh'}
            </button>
          </div>
        </header>

        {logFeedback && (
          <div className="card" role="status" style={{ padding: '12px 18px', borderColor: '#10b981', background: 'rgba(16, 185, 129, 0.08)', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Check size={16} color="#10b981" />
            <span style={{ fontSize: '13px', fontWeight: 600, color: '#10b981' }}>{logFeedback}</span>
          </div>
        )}

        {error && (
          <div className="card" role="alert" style={{ padding: '16px', borderColor: '#ef4444' }}>
            <p style={{ margin: 0, color: '#ef4444' }}>{error}</p>
          </div>
        )}

        {!loading && skills.length === 0 && (
          <div className="card" style={{ padding: '32px', display: 'grid', gap: '12px', textAlign: 'center' }}>
            <h2 style={{ margin: 0, fontSize: '18px' }}>{id ? 'Belum ada skill terdaftar' : 'No skills registered yet'}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {id ? 'Isi kurikulum AI Engineering (20 fase) dan skill karier bawaan untuk mulai mencatat progres.' : 'Seed the 20-phase AI Engineering curriculum and default career skills to start tracking.'}
            </p>
            <button className="btn" type="button" onClick={seedSkills} disabled={seeding} style={{ justifySelf: 'center' }}>
              {seeding ? (id ? 'Mengisi...' : 'Seeding...') : (id ? 'Isi Kurikulum & Skill Default' : 'Seed Curriculum & Skills')}
            </button>
          </div>
        )}

        {!loading && skills.length > 0 && (
          <>
            {/* Metric KPI Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '16px' }}>
              <div className="card" style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ fontSize: '24px', background: 'rgba(59, 130, 246, 0.1)', padding: '10px', borderRadius: '10px' }}>
                  <Zap size={20} color="#3b82f6" />
                </div>
                <div>
                  <p className="muted" style={{ margin: 0, fontSize: '10px', textTransform: 'uppercase' }}>{id ? 'Hari Ini' : 'Today'}</p>
                  <h3 style={{ margin: '4px 0 0', fontSize: '18px', fontWeight: 700 }}>{totalTodayHours.toFixed(1)}h</h3>
                </div>
              </div>

              <div className="card" style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ fontSize: '24px', background: 'rgba(16, 185, 129, 0.1)', padding: '10px', borderRadius: '10px' }}>
                  <Clock size={20} color="#10b981" />
                </div>
                <div>
                  <p className="muted" style={{ margin: 0, fontSize: '10px', textTransform: 'uppercase' }}>{id ? 'Minggu Ini' : 'This Week'}</p>
                  <h3 style={{ margin: '4px 0 0', fontSize: '18px', fontWeight: 700 }}>{totalWeekHours.toFixed(1)}h</h3>
                </div>
              </div>

              <div className="card" style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ fontSize: '24px', background: 'rgba(245, 158, 11, 0.1)', padding: '10px', borderRadius: '10px' }}>
                  <BookOpen size={20} color="#f59e0b" />
                </div>
                <div>
                  <p className="muted" style={{ margin: 0, fontSize: '10px', textTransform: 'uppercase' }}>{id ? 'Total Tercatat' : 'Total Logged'}</p>
                  <h3 style={{ margin: '4px 0 0', fontSize: '18px', fontWeight: 700 }}>{totalLoggedHours.toFixed(1)}h</h3>
                </div>
              </div>

              <div className="card" style={{ padding: '16px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ fontSize: '24px', background: 'rgba(139, 92, 246, 0.1)', padding: '10px', borderRadius: '10px' }}>
                  <Target size={20} color="#8b5cf6" />
                </div>
                <div>
                  <p className="muted" style={{ margin: 0, fontSize: '10px', textTransform: 'uppercase' }}>{id ? 'Progres' : 'Progress'}</p>
                  <h3 style={{ margin: '4px 0 0', fontSize: '18px', fontWeight: 700 }}>{overallProgress}%</h3>
                </div>
              </div>
            </div>

            {/* Active Focus Session Widget */}
            <section
              className="card"
              style={{
                padding: '20px',
                borderLeft: focusSession ? '4px solid #10b981' : '1px solid var(--border)',
                background: focusSession ? 'rgba(16, 185, 129, 0.03)' : 'var(--surface)',
                display: 'grid',
                gap: '14px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{ background: focusSession ? 'rgba(16, 185, 129, 0.15)' : 'var(--surface2)', padding: '8px', borderRadius: '8px', color: focusSession ? '#10b981' : 'var(--text2)' }}>
                    <Timer size={18} />
                  </div>
                  <div>
                    <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
                      {focusSession
                        ? (id ? 'Sesi Fokus Sedang Berjalan' : 'Active Focus Session Running')
                        : (id ? 'Sesi Fokus Belajar (Active Tracker)' : 'Study Focus Session (Active Tracker)')}
                    </h2>
                    <p className="muted" style={{ margin: '2px 0 0', fontSize: '12px' }}>
                      {focusSession
                        ? (focusSession.lessonTitle
                          ? (id ? `Sedang belajar materi: ${focusSession.lessonTitle} (${focusSession.skillName})` : `Studying lesson: ${focusSession.lessonTitle} (${focusSession.skillName})`)
                          : (id ? `Waktu belajar otomatis dialokasikan ke ${focusSession.skillName}` : `Study time is automatically logged to ${focusSession.skillName}`))
                        : (id ? 'Pilih fase/skill di bawah, atau klik tombol "Focus" langsung di materi AI Engineering mana pun.' : 'Choose a phase/skill below, or click "Focus" directly on any AI Engineering lesson.')}
                    </p>
                  </div>
                </div>

                {focusSession && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: '#10b981', boxShadow: '0 0 8px #10b981' }} />
                    <span style={{ fontSize: '20px', fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', letterSpacing: '0.05em' }}>
                      {formatStopwatch(focusElapsed)}
                    </span>
                  </div>
                )}
              </div>

              {!focusSession ? (
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginTop: '4px' }}>
                  <div style={{ minWidth: '240px', flex: '1 1 240px' }}>
                    <select
                      className="category-select"
                      value={selectedFocusSlug}
                      onChange={(e) => setSelectedFocusSlug(e.target.value)}
                      style={{ width: '100%', fontSize: '13px' }}
                      aria-label={id ? 'Pilih skill atau fase untuk sesi fokus' : 'Select skill or phase for focus session'}
                    >
                      {skills.map((s) => (
                        <option key={s.slug} value={s.slug}>
                          {s.name} ({s.branch === 'ai_engineer' ? 'AI Engineer' : s.branch === 'economics' ? 'Economics' : 'Soft Skills'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    onClick={startFocusSession}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 18px', fontSize: '13px', fontWeight: 600 }}
                  >
                    <Play size={14} fill="currentColor" /> {id ? 'Mulai Sesi Fokus' : 'Start Focus Session'}
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginTop: '4px' }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={stopAndSaveFocusSession}
                    disabled={savingFocus}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 18px', fontSize: '13px', fontWeight: 600, background: '#10b981', borderColor: '#10b981' }}
                  >
                    <Square size={13} fill="currentColor" /> {savingFocus ? (id ? 'Menyimpan...' : 'Saving...') : (id ? 'Selesai & Simpan Log' : 'Finish & Save Log')}
                  </button>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={cancelFocusSession}
                    disabled={savingFocus}
                    style={{ fontSize: '13px', gap: '4px' }}
                  >
                    <X size={14} /> {id ? 'Batalkan' : 'Cancel'}
                  </button>
                </div>
              )}
            </section>

            {/* Primary Pillar: AI Engineer — AI Engineering from Scratch (20 Phases · 542 Lessons) */}
            <CareerAiCurriculum
              lang={lang}
              curriculum={curriculum}
              skills={skills}
              lessonLogs={lessonLogs}
              syncing={syncingCurriculum}
              activeFocusLessonId={focusSession?.lessonId}
              onSyncRepo={syncAiCurriculum}
              onLogPhase={(phase) => openQuickLog({
                skillSlug: phase.skillSlug,
                skillName: phase.skillName,
              })}
              onLogLesson={(phase, lesson) => openQuickLog({
                skillSlug: phase.skillSlug,
                skillName: phase.skillName,
                lessonId: lesson.id,
                lessonTitle: `${lesson.number}. ${lesson.title}`,
                suggestedMinutes: lesson.estimatedMinutes,
              })}
              onLogLegacySkill={(slug, name) => openQuickLog({ skillSlug: slug, skillName: name })}
              onStartLessonFocus={startLessonFocusSession}
              onDeleteLog={deleteLogEntry}
            />

            {/* Secondary Branches: Economics & Soft Skills (2 Balanced Columns) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: '16px', alignItems: 'start' }}>
              {SECONDARY_BRANCHES.map((branch) => {
                const meta = SECONDARY_BRANCH_META[branch];
                const Icon = meta.icon;
                const branchSkills = skillsBySecondaryBranch[branch];
                if (branchSkills.length === 0) return null;

                return (
                  <section key={branch} className="card" style={{ padding: '20px', height: '100%' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                      <div style={{ background: meta.bg, padding: '8px', borderRadius: '8px', color: meta.color }}>
                        <Icon size={18} />
                      </div>
                      <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>{meta.label}</h2>
                      <span className="muted" style={{ fontSize: '12px' }}>({branchSkills.length} {id ? 'keahlian' : 'skills'})</span>
                    </div>

                    <div style={{ display: 'grid', gap: '14px' }}>
                      {branchSkills.map((skill) => {
                        const pct = skill.progressPct ?? 0;
                        const logged = skill.loggedHours ?? 0;
                        const today = skill.todayHours ?? 0;
                        const week = skill.thisWeekHours ?? 0;
                        return (
                          <div key={skill.id} style={{ display: 'grid', gap: '6px', padding: '8px 0', borderBottom: '1px solid var(--border2, #262522)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', flexWrap: 'wrap', gap: '6px' }}>
                              <span style={{ fontWeight: 600 }}>{skill.name}</span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span className="muted" style={{ fontSize: '11px' }}>
                                  {logged.toFixed(1)}h / {skill.target_hours}h
                                  {today > 0 && (
                                    <span style={{ color: '#10b981', marginLeft: '6px', fontWeight: 600 }}>
                                      +{today.toFixed(1)}h {id ? 'hari ini' : 'today'}
                                    </span>
                                  )}
                                </span>
                                <button
                                  type="button"
                                  className="btn ghost"
                                  onClick={() => openQuickLog({ skillSlug: skill.slug, skillName: skill.name })}
                                  style={{ fontSize: '11px', padding: '2px 8px', height: 'auto', minHeight: '22px', border: '1px solid var(--border2, #262522)', borderRadius: '4px' }}
                                  title={id ? `Catat jam belajar manual untuk ${skill.name}` : `Log manual study hours for ${skill.name}`}
                                >
                                  <Plus size={11} style={{ marginRight: '2px' }} /> Log
                                </button>
                              </div>
                            </div>
                            <div style={{ background: 'var(--border2, #262522)', height: '8px', borderRadius: '4px', overflow: 'hidden' }}>
                              <div
                                style={{
                                  width: `${pct}%`,
                                  height: '100%',
                                  background: meta.color,
                                  transition: 'width 0.3s ease',
                                  borderRadius: '4px',
                                }}
                              />
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px' }} className="muted">
                              <span>{pct}% {id ? 'selesai' : 'complete'}</span>
                              <span>{id ? 'Minggu ini:' : 'This week:'} {week.toFixed(1)}h</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>

            <div className="card" style={{ padding: '16px', display: 'flex', gap: '12px', alignItems: 'center' }}>
              <div style={{ fontSize: '20px' }}>⚡</div>
              <div style={{ fontSize: '12px' }}>
                <strong>{id ? 'Pelacakan Data Aktif:' : 'Active Data Tracking:'}</strong>{' '}
                {id
                  ? <>Jam dihitung gabungan dari <strong>Log Materi AI</strong> + <strong>Focus Session</strong> + <strong>Manual Log</strong> + <strong>ActivityWatch</strong> + <strong>Habits</strong>.</>
                  : <>Hours combine <strong>AI Lesson Logs</strong> + <strong>Focus Sessions</strong> + <strong>Manual Logs</strong> + <strong>ActivityWatch</strong> + <strong>Habits</strong>.</>}
              </div>
            </div>
          </>
        )}

        {loading && (
          <ContentSkeleton variant="career" />
        )}
      </div>

      {/* Quick Log Manual Modal (portaled to body so fixed centering ignores ancestor transforms) */}
      {quickLogTarget && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          className="careerModalBackdrop"
          onClick={() => setQuickLogTarget(null)}
        >
          <div
            className="card"
            style={{
              width: 'min(94vw, 460px)',
              padding: '24px',
              borderRadius: '16px',
              border: '1px solid var(--border)',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.3)',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid var(--border2)', paddingBottom: '12px', gap: '12px' }}>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600 }}>
                  {quickLogTarget.lessonTitle
                    ? (id ? 'Catat Log Materi' : 'Log Lesson Study')
                    : (id ? 'Catat Jam Belajar' : 'Log Study Hours')}
                </h3>
                <p className="muted" style={{ margin: '4px 0 0', fontSize: '12px' }}>
                  {quickLogTarget.lessonTitle ? `${quickLogTarget.skillName} → ${quickLogTarget.lessonTitle}` : quickLogTarget.skillName}
                </p>
              </div>
              <button
                type="button"
                className="btn ghost"
                style={{ padding: '4px', height: 'auto', minHeight: 'unset', border: 'none' }}
                onClick={() => setQuickLogTarget(null)}
                aria-label={id ? 'Tutup' : 'Close'}
              >
                <X size={16} />
              </button>
            </div>

            {/* Quick Durations */}
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '8px' }}>
                {id ? 'Pilih Durasi' : 'Select Duration'}
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${quickPresets.length}, 1fr)`, gap: '8px' }}>
                {quickPresets.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    className={!customMinutesInput && logPresetMinutes === mins ? 'btn' : 'btn ghost'}
                    style={{ fontSize: '12px', padding: '8px 0', border: '1px solid var(--border2)' }}
                    onClick={() => {
                      setLogPresetMinutes(mins);
                      setCustomMinutesInput('');
                    }}
                  >
                    +{mins >= 60 && mins % 60 === 0 ? `${mins / 60}h` : `${mins}m`}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Minutes */}
            <div>
              <label htmlFor="customMinsInput" style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>
                {id ? 'Atau Kustom (Menit)' : 'Or Custom (Minutes)'}
              </label>
              <input
                id="customMinsInput"
                type="number"
                min="1"
                max="1440"
                placeholder={id ? 'Misal: 45 atau 90' : 'e.g. 45 or 90'}
                value={customMinutesInput}
                onChange={(e) => setCustomMinutesInput(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', fontSize: '13px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '6px', color: 'inherit' }}
              />
            </div>

            {/* Notes */}
            <div>
              <label htmlFor="logNotesInput" style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>
                {id ? 'Catatan Belajar (Opsional)' : 'Study Notes (Optional)'}
              </label>
              <input
                id="logNotesInput"
                type="text"
                placeholder={id ? 'Misal: Selesai praktik code, pahami gradient descent, lulus quiz' : 'e.g. Completed code lab, gradient descent notes, passed quiz'}
                value={logNotes}
                onChange={(e) => setLogNotes(e.target.value)}
                maxLength={180}
                style={{ width: '100%', padding: '8px 12px', fontSize: '13px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '6px', color: 'inherit' }}
              />
            </div>

            {/* Date */}
            <div>
              <label htmlFor="logDateInput" style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '6px' }}>
                {id ? 'Tanggal' : 'Date'}
              </label>
              <input
                id="logDateInput"
                type="date"
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', fontSize: '13px', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '6px', color: 'inherit' }}
              />
            </div>

            {/* Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
              <button
                type="button"
                className="btn ghost"
                onClick={() => setQuickLogTarget(null)}
                disabled={submittingLog}
              >
                {id ? 'Batal' : 'Cancel'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={submitQuickLog}
                disabled={submittingLog}
                style={{ minWidth: '100px' }}
              >
                {submittingLog ? (id ? 'Menyimpan...' : 'Saving...') : (id ? 'Simpan Log' : 'Save Log')}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </Shell>
  );
}
