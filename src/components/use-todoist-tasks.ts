'use client';

import { useEffect, useRef, useState } from 'react';
import type { Lang } from '@/lib/i18n';

export type DuckiesTask = {
  id: string;
  label: string;
  done: boolean;
  priority?: 'LOW' | 'MEDIUM' | 'HIGH';
  due_date?: string | null;
  due_time?: string | null;
  start_time?: string | null;
  end_time?: string | null;
};

// Feeds Duckies with real Todoist tasks (list_kind='task').
// An add from Duckies lands in Inbox (undated task). Toggling updates the same DB row the desktop Todoist views show.
export function useTodoistTasks(lang: Lang) {
  const [tasks, setTasks] = useState<DuckiesTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    let pending: AbortController | undefined;
    const refresh = async () => {
      if (pending || inFlight.current) return;
      const controller = pending = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch('/api/todos?kind=task', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw new Error();
        const rows: DuckiesTask[] = await response.json();
        if (active && !controller.signal.aborted && !inFlight.current) {
          setTasks(rows);
          setError('');
        }
      } catch {
        if (active) {
          setTasks([]);
          setError(lang === 'id' ? 'Tugas gagal dimuat. Mencoba lagi otomatis.' : 'Unable to load tasks. Retrying automatically.');
        }
      } finally {
        window.clearTimeout(timeout);
        pending = undefined;
        if (active) setLoading(false);
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { active = false; pending?.abort(); window.clearInterval(timer); };
  }, [lang]);

  async function save(method: string, id?: string, body?: unknown) {
    if (inFlight.current || loading) return false;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(id ? `/api/todos/${id}` : '/api/todos', {
        method, headers: { 'Content-Type': 'application/json' },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) throw new Error();
      const saved: DuckiesTask = await response.json();
      setTasks(current => method === 'DELETE' ? current.filter(item => item.id !== id)
        : id ? current.map(item => item.id === id ? saved : item) : [saved, ...current]);
      return true;
    } catch {
      setError(lang === 'id' ? 'Perubahan belum tersimpan. Coba lagi.' : 'Changes were not saved. Please retry.');
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return {
    tasks, loading, busy, error,
    // due_date/due_time are only sent when set: the API rejects them before migration 012 is applied.
    onAdd: (label: string, extra: { priority?: DuckiesTask['priority']; due_date?: string; due_time?: string; start_time?: string; end_time?: string } = {}) =>
      save('POST', undefined, { label, list_kind: 'task', priority: extra.priority || 'MEDIUM', ...(extra.due_date ? { due_date: extra.due_date } : {}), ...(extra.due_date && extra.due_time ? { due_time: extra.due_time } : {}), ...(extra.start_time ? { start_time: extra.start_time } : {}), ...(extra.end_time ? { end_time: extra.end_time } : {}) }),
    onUpdate: (id: string, patch: { label?: string; priority?: DuckiesTask['priority']; due_date?: string | null; due_time?: string | null; start_time?: string | null; end_time?: string | null }) => save('PUT', id, patch),
    onToggle: (id: string, done: boolean) => save('PUT', id, { done }),
    onDelete: (id: string) => save('DELETE', id),
  };
}
