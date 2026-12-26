'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, SlidersHorizontal, Pencil, Trash2, CalendarDays, Clock } from 'lucide-react';
import { Shell } from './finance/layout';
import { getLang, type Lang } from '@/lib/i18n';
import { appConfirm } from '@/lib/app-dialog';
import { addDays, dailyTaskBar, dailyTimeline, localDate, monthGrid, shiftMonth, visibleTasks, parseTaskDateInput, weekStart, weeklyTaskBar, type Task, type TaskView } from '@/lib/todoist';

type Layout = 'list' | 'board' | 'calendar';
type TimelineTab = 'daily' | 'weekly' | 'monthly';
import styles from './todoist.module.css';

async function request(url: string, method = 'GET', body?: unknown) {
  const response = await fetch(url, { method, cache: 'no-store', ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}
export default function TodoistWorkspace({ view }: { view: TaskView }) {
  const [lang, setLang] = useState<Lang>('en');
  const id = lang === 'id';
  const text = (en: string, indo: string) => id ? indo : en;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [dates, setDates] = useState(false);
  const [times, setTimes] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [today, setToday] = useState(localDate);
  const [start, setStart] = useState(localDate);
  const [layout, setLayout] = useState<Layout>('list');
  const [month, setMonth] = useState(() => localDate().slice(0, 7) + '-01');
  const [completed, setCompleted] = useState(false);
  const [grouping, setGrouping] = useState('none');
  const [timelineTab, setTimelineTab] = useState<TimelineTab>('daily');
  const [timelineAnchor, setTimelineAnchor] = useState(() => localDate());
  const [timelineNow, setTimelineNow] = useState<number | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [sort, setSort] = useState('default');
  const [priority, setPriority] = useState('all');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<{ id?: string; label: string; priority: Task['priority']; due_date: string; due_time: string; start_time: string; end_time: string } | null>(null);
  const display = useRef<HTMLDetailsElement>(null);
  const names = { inbox: 'Inbox', today: text('Today', 'Hari ini'), upcoming: text('Upcoming', 'Mendatang'), timeline: text('Timeline', 'Timeline') };
  async function load() {
    setLoading(true); setError('');
    try {
      const [rows, capability] = await Promise.all([request('/api/todos?kind=task'), request('/api/todos?capabilities=true')]);
      setTasks(rows); setDates(capability.dueDate); setTimes(capability.dueTime);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load tasks'); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    getLang().then(setLang);
    void load();
    const timer = setInterval(() => setToday(localDate()), 60000);
    const onPointerDown = (event: MouseEvent) => {
      if (display.current?.open && !display.current.contains(event.target as Node)) {
        display.current.open = false;
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      clearInterval(timer);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, []);
  useEffect(() => {
    if (view !== 'timeline' || timelineTab === 'monthly') return;
    const update = () => setTimelineNow(Math.floor(Date.now() / 60_000) * 60_000);
    const interval = setInterval(update, 15_000);
    update();
    window.addEventListener('focus', update);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', update);
    };
  }, [view, timelineTab]);
  const calendarMonth = (view === 'timeline' ? timelineAnchor : month).slice(0, 7);
  const calendarDays = useMemo(() => monthGrid(calendarMonth), [calendarMonth]);
  const calendarEnd = calendarDays[calendarDays.length - 1];
  const rows = useMemo(() => {
    return visibleTasks(tasks, view, today, start, completed, priority, search, sort, layout === 'calendar' && view === 'upcoming' ? calendarEnd : undefined);
  }, [tasks, view, today, start, completed, priority, search, sort, layout, calendarEnd]);

  const dailyRange = useMemo(() => timelineTab === 'daily' && timelineNow !== null ? dailyTimeline(timelineNow) : null, [timelineTab, timelineNow]);
  const dailyBars = useMemo(() => {
    const bars = new Map<string, NonNullable<ReturnType<typeof dailyTaskBar>>>();
    if (dailyRange && timelineNow !== null) {
      for (const task of rows) {
        const bar = dailyTaskBar(task, dailyRange, timelineNow);
        if (bar) bars.set(task.id, bar);
      }
    }
    return bars;
  }, [dailyRange, rows, timelineNow]);
  const timelineNavTitle = useMemo(() => {
    const d = new Date(`${timelineAnchor}T12:00:00`);
    if (timelineTab === 'monthly') {
      return d.toLocaleDateString(id ? 'id-ID' : 'en-US', { month: 'long', year: 'numeric' });
    }
    if (timelineTab === 'weekly') {
      const mon = weekStart(timelineAnchor);
      const sun = addDays(mon, 6);
      const monD = new Date(`${mon}T12:00:00`);
      const sunD = new Date(`${sun}T12:00:00`);
      return `${monD.toLocaleDateString(id ? 'id-ID' : 'en-US', { day: 'numeric', month: 'short' })} – ${sunD.toLocaleDateString(id ? 'id-ID' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    return d.toLocaleDateString(id ? 'id-ID' : 'en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }, [timelineAnchor, timelineTab, id]);

  const { cols, colWidth, monthBlocks, totalCanvasWidth, todayLineLeft } = useMemo(() => {
    if (timelineTab === 'weekly') {
      const width = 100 / 7;
      const monday = weekStart(timelineAnchor);
      const dateList = Array.from({ length: 7 }, (_, i) => addDays(monday, i));

      const blocks: { label: string; count: number }[] = [];
      dateList.forEach(d => {
        const label = new Date(`${d}T12:00:00`).toLocaleDateString(id ? 'id-ID' : 'en-US', { month: 'long', year: 'numeric' });
        const last = blocks[blocks.length - 1];
        if (last && last.label === label) last.count++;
        else blocks.push({ label, count: 1 });
      });

      const columnList = dateList.map(d => {
        const dObj = new Date(`${d}T12:00:00`);
        const label = dObj.toLocaleDateString(id ? 'id-ID' : 'en-US', { weekday: 'short' });
        const dayOfWeek = dObj.getDay();
        return {
          key: d,
          width,
          label,
          isToday: d === today,
          isWeekend: dayOfWeek === 0 || dayOfWeek === 6
        };
      });

      const now = timelineNow === null ? null : new Date(timelineNow);
      const todayIdx = now ? dateList.indexOf(localDate(now)) : -1;
      const tLine = now && todayIdx !== -1 ? (todayIdx + (now.getHours() + now.getMinutes() / 60) / 24) * width : null;

      return {
        cols: columnList,
        colWidth: width,
        monthBlocks: blocks,
        totalCanvasWidth: dateList.length * width,
        todayLineLeft: tLine
      };
    }

    const width = 56;
    const blocks: { label: string; count: number }[] = [];
    const locale = id ? 'id-ID' : 'en-US';
    const dateFormat = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' });
    const columnList = dailyRange?.columns.map(({ time, from, to }) => {
      const date = new Date(from);
      const count = (to - from) / dailyRange.hour;
      const label = dateFormat.format(date);
      const last = blocks[blocks.length - 1];
      if (last?.label === label) last.count += count;
      else blocks.push({ label, count });
      return {
        key: String(time),
        label: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
        width: count * width,
        isToday: false,
        isWeekend: false
      };
    }) ?? [];
    return {
      cols: columnList,
      colWidth: width,
      monthBlocks: blocks,
      totalCanvasWidth: dailyRange ? (dailyRange.end - dailyRange.start) / dailyRange.hour * width : 0,
      todayLineLeft: dailyRange && timelineNow !== null ? (timelineNow - dailyRange.start) / dailyRange.hour * width : null
    };
  }, [timelineTab, timelineAnchor, today, id, dailyRange, timelineNow]);

  const ganttTasks = useMemo(() => {
    if (view !== 'timeline' || timelineTab === 'monthly' || timelineNow === null || !cols.length) return [];
    const now = new Date(timelineNow);
    return rows.flatMap(task => {
      const bar = timelineTab === 'daily' ? dailyBars.get(task.id) : weeklyTaskBar(task, cols[0].key, cols.length, now);
      return bar ? [{ task, left: bar.offset * colWidth, width: bar.duration * colWidth, progress: bar.progress }] : [];
    });
  }, [view, timelineTab, timelineNow, cols, colWidth, rows, dailyBars]);

  useEffect(() => {
    if (view === 'timeline' && timelineTab === 'daily' && canvasRef.current && todayLineLeft !== null) {
      canvasRef.current.scrollLeft = Math.max(0, todayLineLeft - canvasRef.current.clientWidth / 2);
    }
  }, [view, timelineTab, todayLineLeft]);

  const weekly = timelineTab === 'weekly';
  const timelineSize = (size: number) => weekly ? `${size}%` : size;

  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(start, index)), [start]);
  const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(id ? 'id-ID' : 'en-US', { weekday: 'long', day: 'numeric', month: 'short' });
  const priorityLabel = (value: string) => ({ HIGH: text('High', 'Tinggi'), MEDIUM: text('Medium', 'Sedang'), LOW: text('Low', 'Rendah') }[value] || value);
  const groups = useMemo(() => {
    const map = new Map<string, Task[]>();
    if (view === 'upcoming') days.forEach(day => map.set(day, []));
    if (view === 'today') {
      if (rows.some(task => task.due_date! < today)) map.set('overdue', []);
      map.set(today, []);
    }
    for (const task of rows) {
      const key = view === 'upcoming' ? task.due_date! : view === 'today' ? (task.due_date! < today ? 'overdue' : today) : grouping === 'date' ? (task.due_date || 'undated') : grouping === 'priority' ? task.priority : 'all';
      const existing = map.get(key);
      if (existing) {
        existing.push(task);
      } else {
        map.set(key, [task]);
      }
    }
    if (!map.size) map.set('all', []);
    return map;
  }, [rows, view, days, today, grouping]);

  const openAdd = (date = '', time = '') => setDraft({ label: '', priority: 'MEDIUM', due_date: dates ? date : '', due_time: time, start_time: '', end_time: '' });
  const openEdit = (task: Task) => setDraft({
    id: task.id,
    label: task.label,
    priority: task.priority,
    due_date: task.due_date || '',
    due_time: task.due_time ? task.due_time.slice(0, 5) : '',
    start_time: task.start_time || '',
    end_time: task.end_time || '',
  });

  const handleToggle = (task: Task) => {
    const nextDone = !task.done;
    setTasks(current => current.map(row => row.id === task.id ? { ...row, done: nextDone } : row));
    request(`/api/todos/${task.id}`, 'PUT', { done: nextDone }).catch(cause => {
      setTasks(current => current.map(row => row.id === task.id ? { ...row, done: !nextDone } : row));
      setError(cause instanceof Error ? cause.message : 'Unable to save task');
    });
  };

  const handleDelete = (taskId: string) => {
    const previous = tasks;
    setTasks(current => current.filter(row => row.id !== taskId));
    if (draft?.id === taskId) setDraft(null);
    request(`/api/todos/${taskId}`, 'DELETE').catch(cause => {
      setTasks(previous);
      setError(cause instanceof Error ? cause.message : 'Unable to delete task');
    });
  };

  const handleSaveDraft = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft || !draft.label.trim()) return;
    const parsed = dates ? parseTaskDateInput(draft.label, today) : { label: draft.label, dueDate: null, dueTime: null };
    const finalLabel = (parsed.dueDate || (times && parsed.dueTime)) ? (parsed.label || draft.label) : draft.label;
    const finalDate = (parsed.dueDate || draft.due_date) ? (parsed.dueDate || draft.due_date) : null;
    const finalTime = (times && (parsed.dueTime || draft.due_time)) ? (parsed.dueTime || draft.due_time) : null;

    if (draft.id) {
      const taskId = draft.id;
      const existing = tasks.find(t => t.id === taskId);
      const optimistic: Task = {
        ...(existing || { id: taskId, done: false, list_kind: 'task', created_at: new Date().toISOString() }),
        label: finalLabel,
        priority: draft.priority,
        due_date: finalDate,
        due_time: finalTime || draft.start_time || null,
        start_time: draft.start_time || null,
        end_time: draft.end_time || null,
      };
      setTasks(current => current.map(t => t.id === taskId ? optimistic : t));
      setDraft(null);

      request(`/api/todos/${taskId}`, 'PUT', {
        label: finalLabel,
        priority: draft.priority,
        ...(dates ? { due_date: finalDate } : {}),
        ...(times ? { due_time: finalTime || draft.start_time || null } : {}),
        start_time: draft.start_time || null,
        end_time: draft.end_time || null,
      }).then(saved => {
        setTasks(current => current.map(t => t.id === taskId ? saved : t));
      }).catch(cause => {
        setError(cause instanceof Error ? cause.message : 'Unable to save task');
        if (existing) {
          setTasks(current => current.map(t => t.id === taskId ? existing : t));
        }
      });
    } else {
      setBusy(true);
      try {
        const saved = await request('/api/todos', 'POST', {
          label: finalLabel,
          priority: draft.priority,
          list_kind: 'task',
          ...(dates ? { due_date: finalDate } : {}),
          ...(times ? { due_time: finalTime || draft.start_time || null } : {}),
          start_time: draft.start_time || null,
          end_time: draft.end_time || null,
        });
        setTasks(current => [saved, ...current]);
        setDraft(null);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Unable to save task');
      } finally {
        setBusy(false);
      }
    }
  };

  const renderEditor = (currentDraft: NonNullable<typeof draft>) => (
    <form key={currentDraft.id || 'new-task'} className={styles.editor} onSubmit={handleSaveDraft}>
      <label>{text('Task name', 'Nama tugas')}<input autoFocus required maxLength={120} disabled={busy} value={currentDraft.label} onChange={event => {
        const val = event.target.value;
        if (dates) {
          const parsed = parseTaskDateInput(val, today);
          if (parsed.dueDate || parsed.dueTime) {
            setDraft({
              ...currentDraft,
              label: val,
              ...(parsed.dueDate ? { due_date: parsed.dueDate } : {}),
              ...(parsed.dueTime ? { due_time: parsed.dueTime } : {})
            });
            return;
          }
        }
        setDraft({ ...currentDraft, label: val });
      }} /></label>
      <div className={styles.editorFields}>
        <label>{text('Date', 'Tanggal')}<input type="date" min="1000-01-01" max="9999-12-31" disabled={busy || !dates} value={currentDraft.due_date} onChange={event => setDraft({ ...currentDraft, due_date: event.target.value })} /></label>
        <label>{text('Time', 'Waktu')}<input type="time" disabled={busy || !times} value={currentDraft.due_time} onChange={event => setDraft({ ...currentDraft, due_time: event.target.value })} /></label>
        <label>{text('Start', 'Mulai')}<input type="time" disabled={busy} value={currentDraft.start_time} onChange={event => setDraft({ ...currentDraft, start_time: event.target.value })} /></label>
        <label>{text('End', 'Selesai')}<input type="time" disabled={busy} value={currentDraft.end_time} onChange={event => setDraft({ ...currentDraft, end_time: event.target.value })} /></label>
        <label>{text('Priority', 'Prioritas')}<select disabled={busy} value={currentDraft.priority} onChange={event => setDraft({ ...currentDraft, priority: event.target.value as Task['priority'] })}>{(['LOW', 'MEDIUM', 'HIGH'] as const).map(value => <option key={value} value={value}>{priorityLabel(value)}</option>)}</select></label>
      </div>
      <div className={styles.actions}>
        {view === 'timeline' && weekly && currentDraft.id && <button type="button" className="btn danger" style={{ marginInlineEnd: 'auto' }} disabled={busy} onClick={async () => {
          const taskId = currentDraft.id;
          if (!taskId || !await appConfirm(text('Delete this task? This cannot be undone.', 'Hapus tugas ini? Tindakan ini tidak bisa dibatalkan.'))) return;
          setBusy(true);
          setError('');
          try {
            await request(`/api/todos/${taskId}`, 'DELETE');
            setTasks(current => current.filter(task => task.id !== taskId));
            setDraft(current => current?.id === taskId ? null : current);
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : text('Unable to delete task', 'Gagal menghapus tugas'));
          } finally {
            setBusy(false);
          }
        }}>{text('Delete task', 'Hapus tugas')}</button>}
        <button type="button" disabled={busy} onClick={() => setDraft(null)}>{text('Cancel', 'Batal')}</button>
        <button className="btn" disabled={busy || !currentDraft.label.trim()}>{text('Save task', 'Simpan tugas')}</button>
      </div>
    </form>
  );

  const isInlineEditor = view !== 'timeline' && (layout === 'list' || layout === 'board') && !!draft?.id;
  const taskInCurrentView = draft?.id ? rows.some(t => t.id === draft.id) : false;
  const showTopEditor = draft && (!isInlineEditor || !taskInCurrentView);

  const taskTimeLabel = (task: Task) => task.start_time && task.end_time
    ? `${task.start_time.slice(0, 5)}–${task.end_time.slice(0, 5)}`
    : (task.start_time || task.due_time || '').slice(0, 5);

  const renderCalendar = () => (
    <div className={`${styles.calendar} ${view === 'timeline' ? styles.timelineCalendar : ''}`}>
      <div className={styles.calendarWeek}>{text('Mon Tue Wed Thu Fri Sat Sun', 'Sen Sel Rab Kam Jum Sab Min').split(' ').map(day => <strong key={day}>{day}</strong>)}</div>
      <div className={styles.calendarGrid}>
        {calendarDays.map(day => (
          <section key={day} className={`${styles.calendarCell} ${day.slice(0, 7) !== calendarMonth ? styles.outside : ''} ${day === today ? styles.currentDay : ''}`}>
            <time dateTime={day} aria-current={day === today ? 'date' : undefined}>{Number(day.slice(-2))}</time>
            {rows.filter(task => task.due_date === day).map(task => (
              <button key={task.id} type="button" className={`btn ${styles.calendarTask}`} title={`${taskTimeLabel(task)} ${task.label}`.trim()} onClick={() => openEdit(task)}>
                <span className={task.done ? styles.done : ''}>{[taskTimeLabel(task), task.label].filter(Boolean).join(' ')}</span>
              </button>
            ))}
            <button className={styles.add} disabled={busy || !dates} aria-label={`${text('Add task', 'Tambah tugas')} ${day}`} onClick={() => openAdd(day)}><Plus size={14} /></button>
          </section>
        ))}
      </div>
    </div>
  );

  const heading = (key: string) => key === 'all' ? '' : key === 'overdue' ? text('Overdue', 'Terlambat') : key === 'undated' ? text('No date', 'Tanpa tanggal') : ['HIGH', 'MEDIUM', 'LOW'].includes(key) ? priorityLabel(key) : `${dateLabel(key)}${key === today ? text(' · Today', ' · Hari ini') : ''}`;
  return <Shell title="Todoist" quickFab={false}><div className={`${styles.workspace} ${layout !== 'list' || view === 'timeline' ? styles.wide : ''}`}>
    <div className={styles.toolbar}><nav aria-label="Todoist">{(['inbox', 'today', 'upcoming', 'timeline'] as const).map(item => <Link key={item} href={`/todoist/${item}`} aria-current={item === view ? 'page' : undefined}>{names[item]}</Link>)}</nav>
      <div className={styles.toolbarActions}><input className={styles.search} type="search" aria-label={text('Search tasks', 'Cari tugas')} placeholder={text('Search tasks', 'Cari tugas')} value={search} onChange={event => setSearch(event.target.value)} />
      <details ref={display} className={styles.display} onKeyDown={event => { if (event.key === 'Escape') { display.current!.open = false; display.current?.querySelector('summary')?.focus(); } }}><summary aria-label={text('Display', 'Tampilan')} title={text('Display', 'Tampilan')}><SlidersHorizontal size={16} aria-hidden="true" /></summary><div className={styles.panel}>
        {view !== 'timeline' && <fieldset><legend>Layout</legend>{(['list', 'board', 'calendar'] as const).map(value => <button key={value} type="button" aria-pressed={layout === value} onClick={() => setLayout(value)}>{value[0].toUpperCase() + value.slice(1)}</button>)}</fieldset>}
        <label className={styles.toggle}><input type="checkbox" checked={completed} onChange={event => setCompleted(event.target.checked)} />{text('Completed tasks', 'Tugas selesai')}</label>
        <label>{text('Grouping', 'Pengelompokan')}<select value={view === 'inbox' ? grouping : 'date'} disabled={view !== 'inbox'} onChange={event => setGrouping(event.target.value)}><option value="none">{text('None', 'Tidak ada')}</option><option value="date">{text('Date', 'Tanggal')}</option><option value="priority">{text('Priority', 'Prioritas')}</option></select></label>
        {view !== 'inbox' && <small>{text('This view groups tasks by date.', 'Tampilan ini mengelompokkan tugas per tanggal.')}</small>}
        <label>{text('Sorting', 'Urutan')}<select value={sort} onChange={event => setSort(event.target.value)}><option value="default">{text('Default', 'Bawaan')}</option><option value="date">{text('Date', 'Tanggal')}</option><option value="priority">{text('Priority', 'Prioritas')}</option><option value="title">{text('Title', 'Judul')}</option></select></label>
        <label>{text('Priority', 'Prioritas')}<select value={priority} onChange={event => setPriority(event.target.value)}><option value="all">{text('All', 'Semua')}</option>{['HIGH', 'MEDIUM', 'LOW'].map(value => <option key={value} value={value}>{priorityLabel(value)}</option>)}</select></label>
        <button type="button" onClick={() => { setLayout('list'); setMonth(localDate().slice(0, 7) + '-01'); setCompleted(false); setGrouping('none'); setSort('default'); setPriority('all'); }}>{text('Reset all', 'Reset semua')}</button>
      </div></details></div>
    </div>
    <h2 className={styles.title}>{names[view]}</h2>
    {view === 'today' && !loading && <p className="muted">{rows.filter(task => !task.done).length} {text('tasks', 'tugas')}</p>}
    {error && <div role="alert" className={styles.notice}>{error} <button disabled={busy} onClick={() => void load()}>{text('Retry', 'Coba lagi')}</button></div>}
    {!loading && !dates && !error && <p className={styles.notice}>{text('Scheduling requires database migration 012_todos_due_date.sql. Existing tasks remain available in Inbox.', 'Penjadwalan memerlukan migrasi database 012_todos_due_date.sql. Tugas yang ada tetap tersedia di Inbox.')}</p>}
    {!loading && dates && !times && !error && <p className={styles.notice}>{text('Time scheduling requires database migration 013_todos_due_time.sql.', 'Fitur jam memerlukan migrasi database 013_todos_due_time.sql.')}</p>}
    {view === 'upcoming' && layout !== 'calendar' && <><div className={styles.weekHeader}><strong>{new Date(`${start}T12:00:00`).toLocaleDateString(id ? 'id-ID' : 'en-US', { month: 'long', year: 'numeric' })}</strong><div><button aria-label={text('Previous week', 'Minggu sebelumnya')} onClick={() => setStart(addDays(start, -7))}>‹</button><button onClick={() => setStart(today)}>{names.today}</button><button aria-label={text('Next week', 'Minggu berikutnya')} onClick={() => setStart(addDays(start, 7))}>›</button></div></div><div className={styles.week}>{days.map(day => <a key={day} href={`#day-${day}`} aria-current={day === today ? 'date' : undefined}>{new Date(`${day}T12:00:00`).toLocaleDateString(id ? 'id-ID' : 'en-US', { weekday: 'short', day: 'numeric' })}</a>)}</div></>}
    {view !== 'timeline' && layout === 'calendar' && <div className={styles.calendarToolbar}><strong>{new Date(`${month}T12:00:00`).toLocaleDateString(id ? 'id-ID' : 'en-US', { month: 'long', year: 'numeric' })}</strong><div><button aria-label={text('Previous month', 'Bulan sebelumnya')} onClick={() => setMonth(shiftMonth(month, -1))}>‹</button><button onClick={() => setMonth(today.slice(0, 7) + '-01')}>{names.today}</button><button aria-label={text('Next month', 'Bulan berikutnya')} onClick={() => setMonth(shiftMonth(month, 1))}>›</button></div></div>}
    {view !== 'timeline' && layout === 'calendar' && renderCalendar()}

    {view === 'timeline' && <div className={styles.timelineWrapper}>
      <div className={styles.timelineToolbar}>
        <div className={styles.timelineNav}>
          {timelineTab === 'daily' ? <>
            <button type="button" className={styles.timelineNavBtn} onClick={() => {
              setTimelineNow(Math.floor(Date.now() / 60_000) * 60_000);
              if (canvasRef.current && todayLineLeft !== null) {
                canvasRef.current.scrollLeft = Math.max(0, todayLineLeft - canvasRef.current.clientWidth / 2);
              }
            }}>{text('Now', 'Sekarang')}</button>
            <span className={styles.timelineNavTitle}>{text('Past 3h · Next 24h', '3 jam lalu · 24 jam ke depan')}</span>
          </> : <>
            <button type="button" className={styles.timelineNavBtn} aria-label={text('Previous', 'Sebelumnya')} onClick={() => {
              setTimelineAnchor(timelineTab === 'monthly' ? shiftMonth(timelineAnchor, -1) : addDays(timelineAnchor, -7));
            }}>‹</button>
            <button type="button" className={styles.timelineNavBtn} onClick={() => setTimelineAnchor(today)}>{names.today}</button>
            <button type="button" className={styles.timelineNavBtn} aria-label={text('Next', 'Berikutnya')} onClick={() => {
              setTimelineAnchor(timelineTab === 'monthly' ? shiftMonth(timelineAnchor, 1) : addDays(timelineAnchor, 7));
            }}>›</button>
            <span className={styles.timelineNavTitle}>{timelineNavTitle}</span>
          </>}
        </div>
        <div className={styles.timelineControls}>
          <div className={styles.timelineViewSelect}>
            {(['daily', 'weekly', 'monthly'] as const).map(tab => (
              <button key={tab} type="button" className={`${styles.timelineViewBtn} ${timelineTab === tab ? styles.active : ''}`} onClick={() => setTimelineTab(tab)}>
                {tab === 'daily' ? text('Daily', 'Harian') : tab === 'weekly' ? text('Weekly', 'Mingguan') : text('Monthly', 'Bulanan')}
              </button>
            ))}
          </div>
          <button type="button" className={styles.timelineNewBtn} onClick={() => openAdd(timelineTab === 'daily' ? localDate() : timelineAnchor)}>
            <Plus size={14} /> {text('New', 'Baru')}
          </button>
        </div>
      </div>

      {showTopEditor && renderEditor(draft)}
      {timelineTab === 'monthly' ? renderCalendar() : <div className={`${styles.ganttContainer} ${weekly ? styles.ganttWeek : ''}`}>
        <div className={styles.ganttSidebar}>
          <div className={styles.ganttSidebarHeader}>
            <span>{text('Tasks', 'Tugas')}</span>
            <span className={styles.ganttSidebarCount}>{ganttTasks.length}</span>
          </div>
          <div className={styles.ganttSidebarRows}>
            {ganttTasks.map(({ task }) => (
              <button key={task.id} type="button" className={`btn ${styles.ganttSidebarRow}`} title={[task.label, taskTimeLabel(task)].filter(Boolean).join(' · ')} onClick={() => openEdit(task)}>
                <span className={styles.ganttRowBullet} aria-hidden="true">▶</span>
                <span className={`${styles.ganttRowLabel} ${task.done ? styles.done : ''}`}>{task.label}</span>
                {timelineTab === 'weekly' && taskTimeLabel(task) && <span className={styles.ganttBarTime}>{taskTimeLabel(task)}</span>}
              </button>
            ))}
            {!loading && !error && !ganttTasks.length && <p className={styles.timelineEmpty}>{timelineTab === 'daily' ? text('No tasks in this range', 'Tidak ada tugas di rentang ini') : text('No tasks yet', 'Belum ada tugas')}</p>}
          </div>
          <button type="button" className={styles.ganttSidebarAdd} onClick={() => openAdd(timelineTab === 'daily' ? localDate() : timelineAnchor)}>
            <Plus size={14} /> {text('New', 'Baru')}
          </button>
        </div>

        <div className={styles.ganttCanvas} ref={canvasRef}>
          <div className={styles.ganttHeader} style={{ width: timelineSize(totalCanvasWidth) }}>
            <div className={styles.ganttMonthsRow}>
              {monthBlocks.map((b, idx) => (
                <div key={idx} className={styles.ganttMonthBlock} style={{ width: timelineSize(b.count * colWidth) }}>
                  {b.label}
                </div>
              ))}
            </div>
            <div className={styles.ganttColsRow}>
              {cols.map(c => (
                <div key={c.key} className={styles.ganttColHeader} style={{ width: timelineSize(c.width) }} aria-current={c.isToday ? 'date' : undefined}>
                  {c.label}{weekly && <span>{Number(c.key.slice(-2))}</span>}
                </div>
              ))}
            </div>
          </div>

          <div className={styles.ganttGrid} style={{ width: timelineSize(totalCanvasWidth) }}>
            {todayLineLeft !== null && <div className={styles.ganttTodayLine} style={{ left: timelineSize(todayLineLeft) }} />}
            <div className={styles.ganttBackgroundGrid}>
              {cols.map(c => (
                <div key={c.key} className={`${styles.ganttGridCol} ${c.isWeekend ? styles.ganttWeekendCol : ''}`} style={{ width: timelineSize(c.width) }} />
              ))}
            </div>
            <div className={styles.ganttRows}>
              {ganttTasks.map(({ task, left, width, progress }) => (
                <div key={task.id} className={styles.ganttRow}>
                  <div className={`${styles.ganttBar} ${timelineTab === 'weekly' ? styles.ganttWeeklyBar : ''} ${width === 0 ? styles.ganttPoint : ''} ${progress >= 100 ? styles.ganttBarCompleted : ''}`} style={{ left: timelineSize(left), width: timelineSize(width) }} title={[task.label, taskTimeLabel(task)].filter(Boolean).join(' · ')} onClick={() => openEdit(task)}>
                    {progress > 0 && <div className={styles.ganttBarProgress} style={{ width: `${progress}%` }} />}
                    {timelineTab === 'daily' && <>
                      <span className={styles.ganttBarIcon}>▶</span>
                      <span className={`${styles.ganttBarText} ${task.done ? styles.done : ''}`}>{task.label}</span>
                      {taskTimeLabel(task) && <span className={styles.ganttBarTime}>{taskTimeLabel(task)}</span>}
                    </>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>}
    </div>}

    {view !== 'timeline' && showTopEditor && renderEditor(draft)}
    {loading ? <div aria-label={text('Loading tasks', 'Memuat tugas')} role="status" className={styles.skeleton}>{[0, 1, 2].map(key => <div key={key} />)}</div> : layout === 'calendar' ? (view === 'inbox' && rows.some(task => !task.due_date) && <div className={styles.undatedSection}><h3>{text('No date', 'Tanpa tanggal')}</h3><div className={styles.list}>{rows.filter(task => !task.due_date).map(task => <article key={task.id} className={`${styles.task} ${draft?.id === task.id ? styles.selected : ''}`}><input className={styles.check} type="checkbox" checked={task.done} aria-label={`${text('Complete', 'Selesaikan')} ${task.label}`} onChange={() => handleToggle(task)} /><div className={styles.taskBody} onClick={() => openEdit(task)}><span className={task.done ? styles.done : ''}>{task.label}</span><small>{task.due_time && <><Clock size={12} /> {task.due_time.slice(0, 5)} · </>}{task.start_time && task.end_time && <><Clock size={12} /> {task.start_time.slice(0, 5)}–{task.end_time.slice(0, 5)} · </>}{task.start_time && !task.end_time && <><Clock size={12} /> {task.start_time.slice(0, 5)} · </>} {priorityLabel(task.priority)}</small></div><div className={styles.rowActions}><button type="button" aria-label={`${text('Edit', 'Ubah')} ${task.label}`} onClick={() => openEdit(task)}><Pencil size={14} /></button><button type="button" aria-label={`${text('Delete', 'Hapus')} ${task.label}`} onClick={() => handleDelete(task.id)}><Trash2 size={14} /></button></div></article>)}</div></div>) : view === 'timeline' ? null : <div className={layout === 'board' ? styles.board : styles.list}>{Array.from(groups, ([key, items]) => <section id={`day-${key}`} key={key} className={styles.group}>
      {heading(key) && <h3 className={key === 'overdue' ? styles.overdue : ''}>{heading(key)}</h3>}
      {items.map(task => {
        if (isInlineEditor && draft?.id === task.id) {
          return renderEditor(draft);
        }
        return <article key={task.id} className={`${styles.task} ${draft?.id === task.id ? styles.selected : ''}`}>
          <input className={styles.check} type="checkbox" checked={task.done} aria-label={`${text('Complete', 'Selesaikan')} ${task.label}`} onChange={() => handleToggle(task)} />
          <div className={styles.taskBody} onClick={() => openEdit(task)}><span className={task.done ? styles.done : ''}>{task.label}</span><small className={task.due_date && task.due_date < today && !task.done ? styles.overdue : ''}>{task.due_date && <><CalendarDays size={12} /> {dateLabel(task.due_date)} · </>}{task.due_time && <><Clock size={12} /> {task.due_time.slice(0, 5)} · </>}{task.start_time && task.end_time && <><Clock size={12} /> {task.start_time.slice(0, 5)}–{task.end_time.slice(0, 5)} · </>}{task.start_time && !task.end_time && <><Clock size={12} /> {task.start_time.slice(0, 5)} · </>} {priorityLabel(task.priority)}</small></div>
          <div className={styles.rowActions}><button type="button" aria-label={`${text('Edit', 'Ubah')} ${task.label}`} onClick={() => openEdit(task)}><Pencil size={14} /></button><button type="button" aria-label={`${text('Delete', 'Hapus')} ${task.label}`} onClick={() => handleDelete(task.id)}><Trash2 size={14} /></button></div>
        </article>;
      })}
      {!items.length && key === 'all' && <p className={styles.empty}>{text('No tasks in this view.', 'Tidak ada tugas dalam tampilan ini.')}</p>}
      <button className={styles.add} disabled={loading || busy || (view !== 'inbox' && !dates)} onClick={() => openAdd(/^\d{4}-/.test(key) ? key : view === 'today' ? today : '')}><Plus size={16} />{text('Add task', 'Tambah tugas')}</button>
    </section>)}</div>}
  </div></Shell>;
}
