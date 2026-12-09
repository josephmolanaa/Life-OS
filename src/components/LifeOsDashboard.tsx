"use client";

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { parseLocalTodos, todoStorageKey } from '@/lib/local-todos';
import { filterTasks } from '@/lib/task-view';
import { localDate, parseTaskDateInput } from '@/lib/todoist';
import { HuntCard, useHunt } from './hunt-card';
import { ModuleCards } from './life-os-module-cards';
import { DashboardCard, type DashboardCardProps } from './DashboardCard';
import {  Briefcase, HeartPulse, Users, Flame, Trash2, Plus, Pencil } from 'lucide-react';
import { PrivacyAmount } from './finance/privacy-amount';
import { PrivacyToggleButton } from './finance/privacy-toggle-button';
import { getLang, copy, type Lang } from '@/lib/i18n';
import { fetchActivityDataClient } from '@/lib/activitywatch-client';
import { HuntCardSkeleton, TodoRowsSkeleton } from './skeleton';

type LifeOsDashboardProps = {
  financeSummary: {
    totalBalance: number;
    income: number;
    expense: number;
    savingRate: number;
  } | null;
  consistencyHistory?: Record<string, number>;
};

type TodoRow = {
  id: string;
  label: string;
  done: boolean;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH';
  due_date?: string | null;
  due_time?: string | null;
  start_time?: string | null;
  end_time?: string | null;
};

const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

// GitHub-style contribution calendar: 53 week columns × 7 weekday rows, fixed cell size, 5 levels.
function ConsistencyGraph({
  activeDate,
  activeScore,
  huntReady,
  lang,
  history = {},
  syncedScores = {},
}: {
  activeDate: string;
  activeScore: number;
  huntReady: boolean;
  lang: Lang;
  history?: Record<string, number>;
  syncedScores?: Record<string, number>;
}) {
  const id = lang === 'id';
  const locale = id ? 'id-ID' : 'en-US';

  const today = new Date();
  const todayKey = dateKey(today);
  const start = new Date(today);
  start.setDate(today.getDate() - 364 - today.getDay());
  const weeks: { date: string; count: number; future: boolean }[][] = [];
  for (let index = 0; index < 371; index++) {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = dateKey(date);
    if (index % 7 === 0) weeks.push([]);
    const persisted = syncedScores[key] ?? history[key] ?? 0;
    const count = key === activeDate
      ? (key in syncedScores ? syncedScores[key] : (huntReady ? Math.max(persisted, activeScore) : persisted))
      : persisted;
    weeks[weeks.length - 1].push({ date: key, count, future: key > todayKey });
  }
  const total = weeks.flat().reduce((sum, cell) => sum + (cell.future ? 0 : cell.count), 0);
  // Label a column when its week contains the 1st of a month (first column only if its month has room).
  const months: { label: string; column: number }[] = [];
  weeks.forEach((week, column) => {
    const first = week.find(cell => cell.date.endsWith('-01'));
    if (!first && column !== 0) return;
    if (column === 0 && week[0].date.slice(8) > '24') return;
    months.push({ label: new Date(`${(first ?? week[0]).date}T00:00:00`).toLocaleDateString(locale, { month: 'short' }), column });
  });
  const level = (count: number) => Math.min(4, count);
  const dayLabels = id ? ['', 'Sen', '', 'Rab', '', 'Jum', ''] : ['', 'Mon', '', 'Wed', '', 'Fri', ''];
  const unit = id ? 'poin buruan' : 'hunt points';
  const activeDisplayScore = activeDate in syncedScores
    ? syncedScores[activeDate]
    : (huntReady ? Math.max(history[activeDate] ?? 0, activeScore) : (history[activeDate] ?? 0));
  const activeBadgeLabel = activeDate === todayKey
    ? (id ? 'Hari ini' : 'Today')
    : `${id ? 'Sesi' : 'Session'} ${new Date(`${activeDate}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' })}`;

  return <section className="card consistencyCard" aria-label={id ? 'Grafik konsistensi' : 'Consistency graph'}>
    <div className="consistencyHeader">
      <h2>{total} {id ? 'poin buruan dalam setahun terakhir' : 'hunt points in the last year'}</h2>
      <span className="consistencyToday">{activeBadgeLabel} +{activeDisplayScore}/5</span>
    </div>
    <div className="consistencyScroll">
      <div className="consistencyCalendar" role="img" aria-label={`${total} ${unit}`}>
        <div className="consistencyMonths" aria-hidden="true">{months.map(month => <span key={month.column} style={{ gridColumnStart: month.column + 1 }}>{month.label}</span>)}</div>
        <div className="consistencyDayLabels" aria-hidden="true">{dayLabels.map((label, index) => <span key={index}>{label}</span>)}</div>
        <div className="consistencyCells">{weeks.flat().map(cell => <span key={cell.date} data-level={cell.future ? undefined : level(cell.count)} className={cell.future ? 'isFuture' : undefined} title={cell.future ? undefined : `${cell.count} ${unit} · ${new Date(`${cell.date}T00:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}`} />)}</div>
      </div>
    </div>
    <div className="consistencyLegend" aria-hidden="true">{id ? 'Sedikit' : 'Less'}{[0, 1, 2, 3, 4].map(value => <span key={value} data-level={value} />)}{id ? 'Banyak' : 'More'}</div>
  </section>;
}

function DashboardQuestLoading({ lang }: { lang: Lang }) {
  return <div role="status" aria-busy="true" aria-label={lang === 'id' ? 'Memuat perburuan' : 'Loading hunt'} style={{ display: 'grid' }}><HuntCardSkeleton /></div>;
}
export function EditableTodoList({ lang, expanded = false }: { lang: Lang; expanded?: boolean }) {
  const id = lang === 'id';
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'completed'>('active');
  const [scope, setScope] = useState<'today' | 'active'>('today');
  const mutationPending = useRef(false);
  const [todos, setTodos] = useState<TodoRow[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [hasLegacy, setHasLegacy] = useState(false);
  const [newTodo, setNewTodo] = useState('');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('MEDIUM');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingTodo, setDeletingTodo] = useState<TodoRow | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const todayStr = localDate();
  const ranks: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  const activeTodos = todos
    .filter(todo => !todo.done)
    .sort((a, b) => {
      const dateCmp = (a.due_date || '9999-99-99').localeCompare(b.due_date || '9999-99-99');
      if (dateCmp !== 0) return dateCmp;
      return (ranks[a.priority || 'MEDIUM'] ?? 1) - (ranks[b.priority || 'MEDIUM'] ?? 1);
    });
  const todayTodos = activeTodos.filter(todo => Boolean(todo.due_date && todo.due_date <= todayStr));
  const visibleTodos = expanded
    ? filterTasks(todos, filter, search)
    : (scope === 'today' ? todayTodos : activeTodos);
  const hasMore = !expanded && visibleTodos.length > 4;
  const displayedTodos = hasMore ? visibleTodos.slice(0, 4) : visibleTodos;

  const formatTaskBadge = (todo: TodoRow) => {
    if (!todo.due_date) return null;
    if (todo.due_date < todayStr) return { text: id ? 'Terlewat' : 'Overdue', tone: 'overdue' as const };
    if (todo.due_date === todayStr) return { text: todo.due_time ? todo.due_time.slice(0, 5) : (id ? 'Hari ini' : 'Today'), tone: 'today' as const };
    return {
      text: new Date(`${todo.due_date}T12:00:00`).toLocaleDateString(id ? 'id-ID' : 'en-US', { day: 'numeric', month: 'short' }),
      tone: 'upcoming' as const,
    };
  };

  async function request(url: string, options?: RequestInit) {
    const response = await fetch(url, { cache: 'no-store', ...options });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Todo request failed');
    return data;
  }
  useEffect(() => {
    let active = true;
    request('/api/todos?kind=task').then(data => { if (active) setTodos(data); })
      .catch(() => { if (active) setError('Unable to load todos. Refresh to retry.'); })
      .finally(() => { if (active) setLoading(false); });
    createClient().auth.getUser().then(({ data: { user } }) => {
      if (!active || !user) return;
      setUserId(user.id);
      try { setHasLegacy(parseLocalTodos(localStorage.getItem(todoStorageKey(user.id))).length > 0 || parseLocalTodos(localStorage.getItem('editable-todos')).length > 0); } catch { /* Browser backups unavailable. */ }
    });
    return () => { active = false; };
  }, []);

  async function mutate(action: () => Promise<void>) {
    if (mutationPending.current) return;
    mutationPending.current = true;
    setBusy(true);
    setError('');
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to save todo'); }
    finally { mutationPending.current = false; setBusy(false); }
  }
  const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  async function importLegacy(key: string) {
    await mutate(async () => {
      const items = parseLocalTodos(localStorage.getItem(key));
      if (!items.length) throw new Error('No browser todos found to import.');
      for (const item of items) {
        const rows: TodoRow[] = await request('/api/todos?kind=task');
        const existing = rows.find(row => row.label === item.label.trim());
        if (existing && (existing.done !== item.done || (existing.priority || 'MEDIUM') !== (item.priority || 'MEDIUM'))) {
          throw new Error(`Import conflict: ${item.label}. Original browser copy remains available.`);
        }
        if (!existing) await request('/api/todos', json('POST', { label: item.label, done: item.done, priority: item.priority, list_kind: 'task' }));
      }
      setTodos(await request('/api/todos?kind=task'));
      localStorage.setItem(`${key}:imported:${userId}`, 'true');
    });
  }
  return <section className="card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
    <div className="dashboardTasksHead">
      <div>
        <h2 style={{ margin: '0 0 4px', fontSize: '18px', fontWeight: 600 }}>{id ? 'Daftar tugas' : 'Tasks'}</h2>
        <small className="muted">{id ? 'Sinkron langsung dengan Todoist.' : 'Synced directly with Todoist.'}</small>
      </div>
      {!expanded && (
        <div className="segmentedControl mini" role="tablist" aria-label={id ? 'Filter tugas dasbor' : 'Dashboard task scope'}>
          <button
            type="button"
            role="tab"
            aria-selected={scope === 'today'}
            className={`segmentedBtn ${scope === 'today' ? 'active' : ''}`}
            onClick={() => setScope('today')}
          >
            {id ? `Hari ini (${todayTodos.length})` : `Today (${todayTodos.length})`}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scope === 'active'}
            className={`segmentedBtn ${scope === 'active' ? 'active' : ''}`}
            onClick={() => setScope('active')}
          >
            {`Inbox (${activeTodos.length})`}
          </button>
        </div>
      )}
    </div>
    {expanded && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
      <input className="input" type="search" aria-label={id ? 'Cari tugas' : 'Search tasks'} placeholder={id ? 'Cari tugas…' : 'Search tasks…'} value={search} onChange={event => setSearch(event.target.value)} />
      <select className="input" aria-label={id ? 'Status tugas' : 'Task status'} value={filter} onChange={event => setFilter(event.target.value as typeof filter)}>
        <option value="active">{id ? 'Aktif' : 'Active'} ({todos.filter(todo => !todo.done).length})</option>
        <option value="completed">{id ? 'Selesai' : 'Completed'} ({todos.filter(todo => todo.done).length})</option>
        <option value="all">{id ? 'Semua' : 'All'} ({todos.length})</option>
      </select>
    </div>}
    {error && <p role="alert">{error}</p>}
    {userId && hasLegacy && <details style={{ marginBottom: '12px' }}>
      <summary style={{ cursor: 'pointer' }}>{id ? 'Impor tugas dari browser' : 'Import saved browser tasks'}</summary>
      <p className="muted" style={{ margin: '8px 0' }}>{id ? 'Impor ke akun ini. Cadangan browser tetap tersedia.' : 'Import into this account. Browser backup kept.'}</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
        <button className="btn" disabled={busy || loading} onClick={() => importLegacy(todoStorageKey(userId))}>{id ? 'Cadangan akun ini' : 'This account’s saved tasks'}</button>
        <button className="btn" disabled={busy || loading} onClick={() => importLegacy('editable-todos')}>{id ? 'Cadangan browser lama' : 'Older browser tasks'}</button>
      </div>
    </details>}
    {loading ? <div role="status" aria-busy="true" aria-label={id ? 'Memuat tugas' : 'Loading tasks'}><TodoRowsSkeleton /></div> : <div className="list" style={{ display: 'grid', gap: '8px', marginBottom: '20px' }}>
      {displayedTodos.map(todo => {
        const dateBadge = formatTaskBadge(todo);
        return <div key={todo.id} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '12px', borderRadius: '8px', background: 'var(--surface2)' }}>
          <input type="checkbox" checked={todo.done} disabled={busy} aria-label={`Toggle ${todo.label}`} onChange={() => mutate(async () => {
            const saved = await request(`/api/todos/${todo.id}`, json('PUT', { done: !todo.done }));
            setTodos(current => current.map(row => row.id === todo.id ? saved : row));
          })} />
          <span style={{ flex: '1 1 100px', overflowWrap: 'anywhere', textDecoration: todo.done ? 'line-through' : 'none' }}>{todo.label}</span>
          {dateBadge && <span className={`dashboardTaskBadge ${dateBadge.tone}`}>{dateBadge.text}</span>}
          <small className="muted">{id ? ({ LOW: 'Rendah', MEDIUM: 'Sedang', HIGH: 'Tinggi' }[todo.priority || 'MEDIUM']) : todo.priority || 'MEDIUM'}</small>
          <button className="btn" disabled={busy} aria-label={`Edit ${todo.label}`} onClick={() => { setEditingId(todo.id); setNewTodo(todo.label); setPriority(todo.priority || 'MEDIUM'); }}><Pencil size={15}/></button>
          <button className="btn" disabled={busy} aria-label={`Delete ${todo.label}`} onClick={() => setDeletingTodo(todo)}><Trash2 size={15}/></button>
        </div>;
      })}
      {!visibleTodos.length && (
        expanded ? (
          <p className="muted">{id ? 'Tidak ada tugas dalam tampilan ini. Tambahkan tugas atau ubah filter.' : 'No tasks in this view. Add a task or change the filter.'}</p>
        ) : (
          <div className="dashboardTasksEmpty">
            <p className="muted noMargin">
              {scope === 'today'
                ? (id ? 'Tidak ada tugas untuk hari ini.' : 'No tasks due today.')
                : (id ? 'Semua tugas aktif sudah selesai.' : 'All active tasks completed.')}
            </p>
            {scope === 'today' && activeTodos.length > 0 && (
              <button type="button" className="dashboardInboxHintBtn" onClick={() => setScope('active')}>
                {id ? `Lihat ${activeTodos.length} tugas aktif di Inbox →` : `View ${activeTodos.length} active ${activeTodos.length === 1 ? 'task' : 'tasks'} in Inbox →`}
              </button>
            )}
          </div>
        )
      )}
      {!expanded && (
        <div className="dashboardTasksFooter">
          <Link href={scope === 'today' ? '/todoist/today' : '/todoist/inbox'} className="card-link" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', textDecoration: 'none', fontSize: '13px', fontWeight: 600 }}>
            {hasMore
              ? (id ? `Lihat +${visibleTodos.length - 4} lainnya di Todoist →` : `View +${visibleTodos.length - 4} more in Todoist →`)
              : (id ? 'Buka Todoist →' : 'Open Todoist →')}
          </Link>
        </div>
      )}
    </div>}
    <form className="dailyQuestForm dailyQuestFormWithPriority" onSubmit={event => {
      event.preventDefault();
      if (busy || !newTodo.trim()) return;
      void mutate(async () => {
        if (editingId) {
          const saved = await request(`/api/todos/${editingId}`, json('PUT', { label: newTodo.trim(), priority }));
          setTodos(current => current.map(row => row.id === editingId ? saved : row));
        } else {
          const parsed = parseTaskDateInput(newTodo.trim(), todayStr);
          const finalLabel = (parsed.dueDate || parsed.dueTime) ? (parsed.label || newTodo.trim()) : newTodo.trim();
          const finalDueDate = parsed.dueDate ?? (!expanded && scope === 'today' ? todayStr : undefined);
          const payload: Record<string, unknown> = {
            label: finalLabel,
            priority,
            list_kind: 'task',
            ...(finalDueDate ? { due_date: finalDueDate } : {}),
            ...(parsed.dueTime ? { due_time: parsed.dueTime } : {}),
          };
          const saved = await request('/api/todos', json('POST', payload));
          setTodos(current => [saved, ...current]);
        }
        setNewTodo(''); setEditingId(null);
      });
    }}>
      <input className="input" aria-label={id ? (editingId ? 'Ubah tugas' : 'Tugas baru') : (editingId ? 'Edit task' : 'New task')} maxLength={120} required disabled={busy || loading} value={newTodo} onChange={event => setNewTodo(event.target.value)} placeholder={id ? 'Tugas baru...' : 'New task...'} />
      <select className="input" aria-label={id ? 'Prioritas tugas' : 'Task priority'} disabled={busy || loading} value={priority} onChange={event => setPriority(event.target.value as typeof priority)}><option value="LOW">{id ? 'Rendah' : 'Low'}</option><option value="MEDIUM">{id ? 'Sedang' : 'Medium'}</option><option value="HIGH">{id ? 'Tinggi' : 'High'}</option></select>
      <button type="submit" className="btn" disabled={busy || loading || !newTodo.trim()}>{editingId ? (id ? 'Simpan' : 'Save') : <><Plus size={14}/> {id ? 'Tambah' : 'Add'}</>}</button>
    </form>
    {editingId && <button className="btn" disabled={busy} onClick={() => { setEditingId(null); setNewTodo(''); }}>{id ? 'Batal mengubah' : 'Cancel editing'}</button>}
    {deletingTodo && <div style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'grid', placeItems: 'center', padding: '20px', backgroundColor: 'rgba(0, 0, 0, 0.65)', backdropFilter: 'blur(4px)' }} onClick={() => setDeletingTodo(null)}>
      <div className="card" style={{ width: 'min(92vw, 420px)', padding: '24px', borderRadius: '14px', border: '1px solid var(--border)', boxShadow: '0 24px 60px rgba(0,0,0,.35)', display: 'grid', gap: '16px', background: 'var(--surface)' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', borderBottom: '1px solid var(--border2)', paddingBottom: '12px' }}>
          <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'var(--surface2)', border: '1px solid var(--border2)', color: 'var(--red)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <Trash2 size={18} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 600, color: 'var(--text)' }}>{id ? 'Hapus tugas ini?' : 'Delete this task?'}</h3>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: '12px' }}>{id ? 'Tindakan ini tidak dapat dibatalkan.' : 'This action cannot be undone.'}</p>
          </div>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: '13px', overflowWrap: 'anywhere', padding: '10px 12px', background: 'var(--surface2)', borderRadius: '8px', border: '1px solid var(--border2)', color: 'var(--text)' }}>
          &ldquo;{deletingTodo.label}&rdquo;
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => setDeletingTodo(null)}>{id ? 'Batal' : 'Cancel'}</button>
          <button type="button" className="btn danger" disabled={busy} onClick={() => {
            const target = deletingTodo;
            setDeletingTodo(null);
            void mutate(async () => {
              await request(`/api/todos/${target.id}`, { method: 'DELETE' });
              setTodos(current => current.filter(row => row.id !== target.id));
              if (editingId === target.id) { setEditingId(null); setNewTodo(''); }
            });
          }}>{id ? 'Hapus' : 'Delete'}</button>
        </div>
      </div>
    </div>}
  </section>;
}

export function LifeOsDashboard({ financeSummary, consistencyHistory }: LifeOsDashboardProps) {
  const [lang, setLang] = useState<Lang>('en');
  const t = copy[lang];
  const id = lang === 'id';
  const hunt = useHunt();
  const [awStatus, setAwStatus] = useState('...');
  const [awCategories, setAwCategories] = useState<Array<{ category: string; minutes: number }>>([]);
  const [careerHours, setCareerHours] = useState<number | null>();
  const [discipline, setDiscipline] = useState<{ score: number; date: string } | null>();
  const [disciplineError, setDisciplineError] = useState(false);
  const [physiqueSummary, setPhysiqueSummary] = useState<{ current: number; target: number } | null | undefined>(undefined);
  const [socialMinutes, setSocialMinutes] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    getLang().then(setLang);
    fetch('/api/career/hours').then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data.summary)) throw new Error();
      setCareerHours(data.summary.reduce((total: number, skill: { loggedHours?: number }) => total + (skill.loggedHours || 0), 0));
    }).catch(() => setCareerHours(null));
    fetch('/api/discipline').then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error();
      setDiscipline(data.length ? { score: data[0].total_score, date: data[0].date } : null);
    }).catch(() => setDisciplineError(true));
    fetch('/api/physique').then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json();
      const current = Array.isArray(data.weights) && data.weights.length > 0
        ? Number(data.weights[0].weight)
        : Number(data.metrics?.start_weight ?? 0);
      const target = Number(data.metrics?.target_weight ?? 0);
      if (!Number.isFinite(current)) throw new Error();
      setPhysiqueSummary({ current, target: Number.isFinite(target) ? target : 0 });
    }).catch(() => setPhysiqueSummary(null));
  }, []);

  useEffect(() => {
    let active = true;
    const fetchAw = async () => {
      try {
        const now = new Date();
        const dateKey = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
        const data = await fetchActivityDataClient(dateKey, '1d');
        const totals: Record<string, number> = {};
        for (const hour of data.timelineData || []) {
          for (const [key, value] of Object.entries(hour)) {
            if (key !== 'label' && key !== 'dateStr' && typeof value === 'number') totals[key] = (totals[key] || 0) + value;
          }
        }
        const categories = Object.entries(totals).map(([category, minutes]) => ({ category, minutes })).filter(row => row.minutes > 0).sort((a, b) => b.minutes - a.minutes);
        if (active) {
          setAwCategories(categories);
          setSocialMinutes(Math.round(totals.social ?? 0));
          setAwStatus(categories.length ? (id ? 'Aktivitas 24 jam terakhir' : 'Activity in the last 24 hours') : (id ? 'Belum ada aktivitas dalam 24 jam' : 'No activity in the last 24 hours'));
        }
      } catch {
        if (active) {
          setAwStatus(id ? 'Aktivitas tidak tersedia. Buka ActivityWatch untuk mencoba lagi.' : 'Activity unavailable. Open ActivityWatch to retry.');
          setAwCategories([]);
          setSocialMinutes(null);
        }
      }
    };
    void fetchAw();
    const interval = setInterval(fetchAw, 30000);
    return () => { active = false; clearInterval(interval); };
  }, [id]);

  const unavailable = id ? 'Gagal dimuat' : 'Unavailable';
  const loading = id ? 'Memuat...' : 'Loading...';
  const today = new Date();
  const todayKey = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-');
  const physiqueValue = physiqueSummary === undefined
    ? loading
    : physiqueSummary === null
      ? (id ? 'Catatan latihan' : 'Workout log')
      : physiqueSummary.target > 0
        ? `${physiqueSummary.current} kg / ${physiqueSummary.target} kg`
        : `${physiqueSummary.current} kg`;
  const formatSocial = (mins: number) => {
    if (mins >= 60) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h}h ${m}m` : `${h}h`;
    }
    return `${mins}m`;
  };
  const socialValue = socialMinutes === undefined
    ? loading
    : socialMinutes === null
      ? (id ? 'Relasi & aktivitas' : 'People & activity')
      : `${formatSocial(socialMinutes)} ${id ? 'hari ini' : 'today'}`;
  const pillars: DashboardCardProps[] = [
    { title: t.financial, value: financeSummary ? <PrivacyAmount value={`Rp ${financeSummary.totalBalance.toLocaleString('id-ID')}`} /> : unavailable, icon: <Briefcase />, action: <PrivacyToggleButton />, link: '/finance' },
    { title: t.careerAi, value: careerHours === undefined ? loading : careerHours === null ? unavailable : `${Math.round(careerHours)} ${id ? 'jam tercatat' : (Math.round(careerHours) === 1 ? 'hour logged' : 'hours logged')}`, icon: <Briefcase />, link: '/career' },
    { title: id ? 'Fisik' : 'Physique', value: physiqueValue, icon: <HeartPulse />, link: '/physique' },
    { title: id ? 'Sosial' : 'Social', value: socialValue, icon: <Users />, link: '/social' },
    { title: id ? 'Disiplin' : 'Discipline', value: disciplineError ? unavailable : discipline === undefined ? loading : discipline ? `${Math.round(discipline.score)}% (${discipline.date === todayKey ? (id ? 'hari ini' : 'today') : discipline.date})` : (id ? 'Belum dicatat' : 'No entries'), icon: <Flame />, link: '/discipline' },
  ];

  return <div className="lifeDashboard">
    <div className="dashboardPillars">
      {pillars.map(pillar => <DashboardCard key={pillar.title} {...pillar} linkText={id ? 'Buka' : 'Open'} />)}
    </div>
    <ConsistencyGraph
      activeDate={hunt.huntDate}
      activeScore={hunt.score.total}
      huntReady={hunt.ready}
      lang={lang}
      history={consistencyHistory}
      syncedScores={hunt.syncedScores}
    />
    <div className="dashboardSplit">
      {hunt.ready ? <HuntCard hunt={hunt} lang={lang} /> : <DashboardQuestLoading lang={lang} />}
      <EditableTodoList lang={lang} />
    </div>
    <ModuleCards financeSummary={financeSummary} awStatus={awStatus} awCategories={awCategories} lang={lang} />
  </div>;
}
