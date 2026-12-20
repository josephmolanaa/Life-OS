'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Briefcase,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  ExternalLink,
  FolderGit2,
  History,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { CareerSkill, SkillHoursSummary } from '@/lib/career-types';
import {
  formatMinutesCompact,
  isAiPhaseSlug,
  type AiCurriculumPayload,
  type CurriculumLesson,
  type CurriculumPhase,
  type LessonLogSummary,
} from '@/lib/ai-curriculum';
import type { Lang } from '@/lib/i18n';

export type SkillWithHours = CareerSkill & Partial<SkillHoursSummary>;

type LessonReaderState = {
  lesson: CurriculumLesson;
  phaseTitle: string;
  loading: boolean;
  markdown: string;
  fullPath: string;
  codeFiles: string[];
  available: boolean;
  error: string;
} | null;

type CareerAiCurriculumProps = {
  lang: Lang;
  curriculum: AiCurriculumPayload | null;
  skills: SkillWithHours[];
  lessonLogs: Record<string, LessonLogSummary>;
  syncing: boolean;
  activeFocusLessonId?: string | null;
  onSyncRepo: () => Promise<void>;
  onLogPhase: (phase: CurriculumPhase) => void;
  onLogLesson: (phase: CurriculumPhase, lesson: CurriculumLesson) => void;
  onLogLegacySkill: (skillSlug: string, skillName: string) => void;
  onStartLessonFocus: (phase: CurriculumPhase, lesson: CurriculumLesson) => void;
  onDeleteLog: (logId: string) => Promise<void>;
};

export function CareerAiCurriculum({
  lang,
  curriculum,
  skills,
  lessonLogs,
  syncing,
  activeFocusLessonId,
  onSyncRepo,
  onLogPhase,
  onLogLesson,
  onLogLegacySkill,
  onStartLessonFocus,
  onDeleteLog,
}: CareerAiCurriculumProps) {
  const id = lang === 'id';
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'studied' | 'remaining'>('all');
  const [expandedPhases, setExpandedPhases] = useState<Record<string, boolean>>({ '00-setup-and-tooling': true });
  const [openHistoryLessonId, setOpenHistoryLessonId] = useState<string | null>(null);
  const [deletingLogId, setDeletingLogId] = useState<string | null>(null);
  const [reader, setReader] = useState<LessonReaderState>(null);

  useEffect(() => {
    if (!reader) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setReader(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reader]);

  const skillBySlug = useMemo(() => {
    const map = new Map<string, SkillWithHours>();
    for (const s of skills) map.set(s.slug, s);
    return map;
  }, [skills]);

  const legacyAiSkills = useMemo(
    () => skills.filter(s => s.branch === 'ai_engineer' && !isAiPhaseSlug(s.slug)),
    [skills],
  );

  const hasSyncedPhases = useMemo(
    () => skills.some(s => s.branch === 'ai_engineer' && isAiPhaseSlug(s.slug)),
    [skills],
  );

  const stats = useMemo(() => {
    if (!curriculum) return { studiedLessons: 0, totalLessons: 0, totalLoggedHours: 0, totalTargetHours: 0 };
    let studiedLessons = 0;
    let totalLoggedHours = 0;
    let totalTargetHours = 0;

    for (const phase of curriculum.phases) {
      const skill = skillBySlug.get(phase.skillSlug);
      totalLoggedHours += skill?.loggedHours ?? 0;
      totalTargetHours += skill?.target_hours ?? phase.targetHours;
      for (const lesson of phase.lessons) {
        if ((lessonLogs[lesson.id]?.logCount ?? 0) > 0) studiedLessons += 1;
      }
    }
    for (const legacy of legacyAiSkills) {
      totalLoggedHours += legacy.loggedHours ?? 0;
    }

    return {
      studiedLessons,
      totalLessons: curriculum.lessonCount,
      totalLoggedHours,
      totalTargetHours,
    };
  }, [curriculum, skillBySlug, lessonLogs, legacyAiSkills]);

  const query = search.trim().toLowerCase();

  const filteredPhases = useMemo(() => {
    if (!curriculum) return [];
    return curriculum.phases
      .map(phase => {
        const phaseMatches = query.length > 0 && (
          phase.title.toLowerCase().includes(query) ||
          phase.skillName.toLowerCase().includes(query) ||
          phase.dir.toLowerCase().includes(query)
        );
        const lessons = phase.lessons.filter(lesson => {
          const isStudied = (lessonLogs[lesson.id]?.logCount ?? 0) > 0;
          if (filter === 'studied' && !isStudied) return false;
          if (filter === 'remaining' && isStudied) return false;
          if (!query || phaseMatches) return true;
          return (
            lesson.title.toLowerCase().includes(query) ||
            lesson.lessonDir.toLowerCase().includes(query) ||
            lesson.type.toLowerCase().includes(query) ||
            lesson.languages.some(l => l.toLowerCase().includes(query))
          );
        });
        return { phase, lessons };
      })
      .filter(entry => entry.lessons.length > 0);
  }, [curriculum, query, filter, lessonLogs]);

  const togglePhase = (phaseDir: string) => {
    setExpandedPhases(prev => ({ ...prev, [phaseDir]: !prev[phaseDir] }));
  };

  const openLessonReader = async (phase: CurriculumPhase, lesson: CurriculumLesson) => {
    setReader({
      lesson,
      phaseTitle: phase.skillName,
      loading: true,
      markdown: '',
      fullPath: '',
      codeFiles: [],
      available: false,
      error: '',
    });
    try {
      const res = await fetch(`/api/career/curriculum?lessonId=${encodeURIComponent(lesson.id)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load lesson');
      setReader({
        lesson,
        phaseTitle: phase.skillName,
        loading: false,
        markdown: data.markdown || '',
        fullPath: data.fullPath || '',
        codeFiles: Array.isArray(data.codeFiles) ? data.codeFiles : [],
        available: Boolean(data.available),
        error: '',
      });
    } catch (err) {
      setReader(prev => prev ? {
        ...prev,
        loading: false,
        error: err instanceof Error ? err.message : (id ? 'Gagal memuat isi materi' : 'Failed to load lesson content'),
      } : null);
    }
  };

  const handleDeleteLog = async (logId: string) => {
    setDeletingLogId(logId);
    try {
      await onDeleteLog(logId);
    } finally {
      setDeletingLogId(null);
    }
  };

  if (!curriculum) {
    return (
      <section className="card careerAiSection">
        <div className="careerAiHead">
          <div className="careerAiLead">
            <span className="careerBranchIcon ai"><Briefcase size={18} /></span>
            <div>
              <h2>AI Engineer</h2>
              <p className="muted noMargin">{id ? 'Memuat kurikulum AI Engineering from Scratch…' : 'Loading AI Engineering from Scratch curriculum…'}</p>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const remainingLessons = Math.max(0, stats.totalLessons - stats.studiedLessons);

  return (
    <section className="card careerAiSection" aria-label="AI Engineer Curriculum">
      <div className="careerAiHead">
        <div className="careerAiLead">
          <span className="careerBranchIcon ai"><Briefcase size={18} /></span>
          <div style={{ minWidth: 0 }}>
            <div className="careerAiTitleRow">
              <h2>AI Engineer</h2>
              <span className="careerCurriculumBadge">AI Engineering from Scratch</span>
              <span className={`careerRepoPill ${curriculum.repoAvailable ? 'live' : ''}`} title={curriculum.repoPath}>
                <FolderGit2 size={12} aria-hidden="true" />
                {curriculum.repoAvailable
                  ? (id ? 'Repo Lokal Terhubung' : 'Local Repo Connected')
                  : (id ? 'Snapshot Kurikulum' : 'Curriculum Snapshot')}
              </span>
            </div>
            <p className="muted noMargin careerAiSub">
              {curriculum.phaseCount} {id ? 'fase' : 'phases'} · {curriculum.lessonCount} {id ? 'materi' : 'lessons'} ·{' '}
              <span className="mono">{stats.studiedLessons}/{stats.totalLessons}</span> {id ? 'dipelajari' : 'studied'} ·{' '}
              <span className="mono">{stats.totalLoggedHours.toFixed(1)}h</span> / {stats.totalTargetHours}h
              {curriculum.repoAvailable && <span className="careerRepoPathHint"> · {curriculum.repoPath}</span>}
            </p>
          </div>
        </div>
        <div className="careerAiHeadActions">
          <button
            type="button"
            className="btn ghost careerSyncBtn"
            onClick={() => void onSyncRepo()}
            disabled={syncing}
            title={id ? 'Sinkronkan ulang materi dari repositori lokal' : 'Resync phases and lessons from local repository'}
          >
            <RefreshCw size={13} className={syncing ? 'spin' : undefined} aria-hidden="true" />
            <span>{syncing ? (id ? 'Menyinkronkan…' : 'Syncing…') : (hasSyncedPhases ? (id ? 'Sync Repo' : 'Sync Repo') : (id ? 'Sinkronkan 20 Fase' : 'Sync 20 Phases'))}</span>
          </button>
        </div>
      </div>

      {/* Toolbar: Search + Status filter */}
      <div className="careerAiToolbar">
        <label className="careerSearchWrap">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={id ? 'Cari materi, fase, atau bahasa (mis. RAG, Transformer, MCP)…' : 'Search lessons, phases, or languages (e.g. RAG, Transformer, MCP)…'}
            aria-label={id ? 'Cari materi AI Engineering' : 'Search AI Engineering lessons'}
          />
          {search && (
            <button type="button" className="careerSearchClear" onClick={() => setSearch('')} aria-label={id ? 'Bersihkan pencarian' : 'Clear search'}>
              <X size={13} />
            </button>
          )}
        </label>
        <div className="segmentedControl mini" role="tablist" aria-label={id ? 'Filter status materi' : 'Filter lessons by study status'}>
          <button type="button" role="tab" aria-selected={filter === 'all'} className={`segmentedBtn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
            {id ? `Semua (${stats.totalLessons})` : `All (${stats.totalLessons})`}
          </button>
          <button type="button" role="tab" aria-selected={filter === 'studied'} className={`segmentedBtn ${filter === 'studied' ? 'active' : ''}`} onClick={() => setFilter('studied')}>
            {id ? `Dipelajari (${stats.studiedLessons})` : `Studied (${stats.studiedLessons})`}
          </button>
          <button type="button" role="tab" aria-selected={filter === 'remaining'} className={`segmentedBtn ${filter === 'remaining' ? 'active' : ''}`} onClick={() => setFilter('remaining')}>
            {id ? `Belum (${remainingLessons})` : `Remaining (${remainingLessons})`}
          </button>
        </div>
      </div>

      {/* 20 Phases Accordion List */}
      <div className="careerPhaseList">
        {filteredPhases.length === 0 && (
          <div className="careerEmptyFilter">
            <p className="muted noMargin">
              {filter === 'studied' && stats.studiedLessons === 0
                ? (id ? 'Belum ada materi yang dicatat log-nya. Buka salah satu fase di bawah lalu klik "+ Log" atau "Focus" pada materi yang sedang dipelajari.' : 'No lessons logged yet. Expand a phase and click "+ Log" or "Focus" on any lesson you study.')
                : (id ? 'Tidak ada materi yang cocok dengan pencarian.' : 'No lessons match your search or filter.')}
            </p>
            {(search || filter !== 'all') && (
              <button type="button" className="btn ghost" onClick={() => { setSearch(''); setFilter('all'); }}>
                {id ? 'Reset filter' : 'Reset filters'}
              </button>
            )}
          </div>
        )}

        {filteredPhases.map(({ phase, lessons }) => {
          const skill = skillBySlug.get(phase.skillSlug);
          const logged = skill?.loggedHours ?? 0;
          const target = skill?.target_hours ?? phase.targetHours;
          const today = skill?.todayHours ?? 0;
          const pct = skill?.progressPct ?? (target > 0 ? Math.min(100, Math.round((logged / target) * 100)) : 0);
          const studiedInPhase = phase.lessons.filter(l => (lessonLogs[l.id]?.logCount ?? 0) > 0).length;
          const isOpen = query.length > 0 || filter === 'studied' || Boolean(expandedPhases[phase.dir]);

          return (
            <div key={phase.dir} className={`careerPhaseCard ${isOpen ? 'open' : ''}`}>
              <div className="careerPhaseHeader">
                <button
                  type="button"
                  className="careerPhaseToggle"
                  aria-expanded={isOpen}
                  onClick={() => togglePhase(phase.dir)}
                >
                  <span className="careerPhaseChevron">
                    {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </span>
                  <span className="careerPhaseNum mono">{String(phase.index).padStart(2, '0')}</span>
                  <div className="careerPhaseMeta">
                    <div className="careerPhaseTitleLine">
                      <strong>{phase.title}</strong>
                      <span className={`careerLessonCountPill ${studiedInPhase > 0 ? 'hasLogs' : ''}`}>
                        {studiedInPhase}/{phase.lessonCount} {id ? 'materi' : 'lessons'}
                      </span>
                      {today > 0 && (
                        <span className="careerTodayBadge">+{today.toFixed(1)}h {id ? 'hari ini' : 'today'}</span>
                      )}
                    </div>
                    <div className="careerPhaseBarRow">
                      <div className="careerPhaseTrack">
                        <div className="careerPhaseFill" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="muted mono careerPhaseHours">{logged.toFixed(1)}h / {target}h</span>
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  className="btn ghost careerPhaseLogBtn"
                  onClick={() => onLogPhase(phase)}
                  title={id ? `Catat log jam belajar ke ${phase.skillName}` : `Log study hours to ${phase.skillName}`}
                >
                  <Plus size={12} aria-hidden="true" />
                  <span>Log</span>
                </button>
              </div>

              {isOpen && (
                <div className="careerLessonList">
                  {lessons.map(lesson => {
                    const logInfo = lessonLogs[lesson.id];
                    const hasLogs = (logInfo?.logCount ?? 0) > 0;
                    const isFocusingThis = activeFocusLessonId === lesson.id;
                    const historyOpen = openHistoryLessonId === lesson.id;

                    return (
                      <div key={lesson.id} className={`careerLessonItem ${hasLogs ? 'studied' : ''} ${isFocusingThis ? 'focusing' : ''}`}>
                        <div className="careerLessonMain">
                          <span className={`careerLessonStatus ${hasLogs ? 'done' : ''}`} aria-hidden="true">
                            {hasLogs ? <Check size={12} /> : <span className="mono">{lesson.number}</span>}
                          </span>

                          <div className="careerLessonInfo">
                            <button
                              type="button"
                              className="careerLessonTitleBtn"
                              onClick={() => void openLessonReader(phase, lesson)}
                              title={id ? 'Buka isi materi dari repositori lokal' : 'Read lesson from local repository'}
                            >
                              <span className="careerLessonTitle">{lesson.title}</span>
                            </button>
                            <div className="careerLessonTags">
                              {lesson.type && <span className="careerTag">{lesson.type}</span>}
                              <span className="careerTag mono"><Clock size={10} aria-hidden="true" />~{lesson.estimatedMinutes}m</span>
                              {lesson.hasCode && <span className="careerTag"><Code2 size={10} aria-hidden="true" />Code</span>}
                              {lesson.languages.slice(0, 2).map(langName => (
                                <span key={langName} className="careerTag mutedTag">{langName}</span>
                              ))}
                              {hasLogs && (
                                <button
                                  type="button"
                                  className="careerLoggedPill"
                                  onClick={() => setOpenHistoryLessonId(historyOpen ? null : lesson.id)}
                                  title={id ? 'Lihat riwayat log belajar materi ini' : 'View study log history for this lesson'}
                                >
                                  <History size={10} aria-hidden="true" />
                                  <span className="mono">{formatMinutesCompact(logInfo.totalMinutes)}</span>
                                  <span>· {logInfo.logCount} {logInfo.logCount === 1 ? 'log' : 'logs'}</span>
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="careerLessonActions">
                            <button
                              type="button"
                              className="btn ghost careerLessonBtn"
                              onClick={() => void openLessonReader(phase, lesson)}
                              title={id ? 'Baca materi lokal' : 'Read local lesson'}
                            >
                              <BookOpen size={12} aria-hidden="true" />
                              <span>{id ? 'Materi' : 'Read'}</span>
                            </button>
                            <button
                              type="button"
                              className={`btn ghost careerLessonBtn ${isFocusingThis ? 'focusActive' : ''}`}
                              onClick={() => onStartLessonFocus(phase, lesson)}
                              title={id ? `Mulai timer fokus untuk ${lesson.title}` : `Start focus timer for ${lesson.title}`}
                            >
                              <Play size={11} aria-hidden="true" />
                              <span>{isFocusingThis ? (id ? 'Aktif' : 'Active') : 'Focus'}</span>
                            </button>
                            <button
                              type="button"
                              className="btn careerLessonLogBtn"
                              onClick={() => onLogLesson(phase, lesson)}
                              title={id ? `Tambah log belajar untuk ${lesson.title}` : `Add study log for ${lesson.title}`}
                            >
                              <Plus size={12} aria-hidden="true" />
                              <span>Log</span>
                            </button>
                          </div>
                        </div>

                        {historyOpen && logInfo && logInfo.entries.length > 0 && (
                          <div className="careerLessonHistory">
                            {logInfo.entries.map(entry => {
                              const dateLabel = new Date(entry.timestamp).toLocaleDateString(id ? 'id-ID' : 'en-US', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              });
                              return (
                                <div key={entry.id} className="careerLessonHistoryRow">
                                  <span className="mono careerHistoryDur">{formatMinutesCompact(entry.minutes)}</span>
                                  <span className="careerHistoryNote">{entry.notes || lesson.title}</span>
                                  <span className="muted careerHistoryDate">
                                    {dateLabel} · {entry.source === 'focus_session' ? 'Focus' : 'Manual'}
                                  </span>
                                  <button
                                    type="button"
                                    className="careerHistoryDelete"
                                    disabled={deletingLogId === entry.id}
                                    onClick={() => void handleDeleteLog(entry.id)}
                                    title={id ? 'Hapus log ini' : 'Delete this log'}
                                    aria-label={id ? 'Hapus log ini' : 'Delete this log'}
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Preserve any legacy AI Engineer skills with history (e.g. API Development 1.0h) */}
      {legacyAiSkills.length > 0 && (
        <div className="careerLegacyBlock">
          <div className="careerLegacyHead">
            <span className="muted">{id ? 'Skill AI Tambahan / Sebelumnya' : 'Additional / Previous AI Skills'}</span>
          </div>
          <div className="careerLegacyGrid">
            {legacyAiSkills.map(skill => {
              const logged = skill.loggedHours ?? 0;
              const pct = skill.progressPct ?? 0;
              return (
                <div key={skill.id} className="careerLegacyItem">
                  <div className="careerLegacyTop">
                    <strong>{skill.name}</strong>
                    <div className="careerLegacyRight">
                      <span className="muted mono">{logged.toFixed(1)}h / {skill.target_hours}h</span>
                      <button
                        type="button"
                        className="btn ghost careerPhaseLogBtn"
                        onClick={() => onLogLegacySkill(skill.slug, skill.name)}
                      >
                        <Plus size={11} /> Log
                      </button>
                    </div>
                  </div>
                  <div className="careerPhaseTrack">
                    <div className="careerPhaseFill" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Local Lesson Reader Modal (portaled to body so fixed centering ignores ancestor transforms) */}
      {reader && typeof document !== 'undefined' && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={reader.lesson.title}
          className="careerModalBackdrop"
          onClick={() => setReader(null)}
        >
          <div className="card careerReaderModal" onClick={e => e.stopPropagation()}>
            <div className="careerReaderHead">
              <div style={{ minWidth: 0 }}>
                <span className="muted careerReaderEyebrow">{reader.phaseTitle} · #{reader.lesson.number}</span>
                <h3>{reader.lesson.title}</h3>
                {reader.fullPath && (
                  <small className="muted mono careerReaderPath">{reader.fullPath}</small>
                )}
              </div>
              <button type="button" className="btn ghost careerReaderClose" onClick={() => setReader(null)} aria-label={id ? 'Tutup' : 'Close'}>
                <X size={16} />
              </button>
            </div>

            {reader.codeFiles.length > 0 && (
              <div className="careerReaderCodeBar">
                <Code2 size={13} aria-hidden="true" />
                <span>{id ? 'File kode:' : 'Code files:'}</span>
                {reader.codeFiles.map(file => <code key={file}>{file}</code>)}
              </div>
            )}

            <div className="careerReaderBody">
              {reader.loading && <p className="muted">{id ? 'Membaca file materi lokal…' : 'Reading local lesson file…'}</p>}
              {!reader.loading && reader.error && <p style={{ color: '#ef4444' }}>{reader.error}</p>}
              {!reader.loading && !reader.error && !reader.available && (
                <p className="muted">
                  {id
                    ? 'File lokal tidak ditemukan di perangkat ini. Anda tetap bisa membuka versi web melalui tombol di bawah.'
                    : 'Local repository file not found on this device. You can open the online lesson below.'}
                </p>
              )}
              {!reader.loading && reader.available && (
                <pre className="careerReaderMarkdown">{reader.markdown}</pre>
              )}
            </div>

            <div className="careerReaderFooter">
              <a
                href={reader.lesson.webUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn ghost"
                style={{ gap: '6px' }}
              >
                <ExternalLink size={13} aria-hidden="true" />
                <span>{id ? 'Buka di Web' : 'Open Web Lesson'}</span>
              </a>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="btn ghost"
                  style={{ gap: '6px' }}
                  onClick={() => {
                    const targetPhase = curriculum.phases.find(p => p.skillSlug === reader.lesson.phaseSlug);
                    if (targetPhase) onStartLessonFocus(targetPhase, reader.lesson);
                    setReader(null);
                  }}
                >
                  <Play size={13} aria-hidden="true" />
                  <span>{id ? 'Mulai Focus' : 'Start Focus'}</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ gap: '6px' }}
                  onClick={() => {
                    const targetPhase = curriculum.phases.find(p => p.skillSlug === reader.lesson.phaseSlug);
                    if (targetPhase) onLogLesson(targetPhase, reader.lesson);
                    setReader(null);
                  }}
                >
                  <Plus size={13} aria-hidden="true" />
                  <span>{id ? 'Tambah Log Belajar' : 'Log Study'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </section>
  );
}
