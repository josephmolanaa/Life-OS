'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckSquare, Clock, Droplets, Cat, FolderDown, Pause, Play, RotateCcw, Minus, Plus, Bell, BellOff, Volume2, Volume1, VolumeX, X, FileText, Pencil, CalendarDays, Clock3, Flag, Music, SkipBack, SkipForward, ChevronLeft, ChevronRight, ChevronUp, MessageSquare, Zap, Copy, Trash2, Sparkles } from 'lucide-react';
import { useTodoistTasks } from '@/components/use-todoist-tasks';
import { duckiesDisplayKey, formatCountdown, readDuckiesDisplay, type DuckiesDisplay } from '@/lib/duckies-display';
import { getLang, type Lang } from '@/lib/i18n';
import { PixelDuck, duckScenes, type DuckScene } from '@/components/pixel-duck';
import { dueTaskReminders, localDate } from '@/lib/todoist';
import { getActiveHuntDate, readWaterForDate, writeWaterForDate, syncHuntPillar, HUNT_STORAGE_EVENT } from '@/lib/hunt-storage';

type Tab = 'tasks' | 'timer' | 'water' | 'media' | 'pet' | 'shelf';
type VolumeState = { level: number; muted: boolean };
type MediaState = { status: string; title: string; artist: string; album: string; position: number; duration: number; thumbnail?: string; sourceAppId?: string };
type Settings = { enabled: boolean; notifications: boolean; sound: boolean };
type Toast = { id: number; title: string; body: string; tone: 'green' | 'blue' | 'amber' | 'discord'; image?: string; actionId?: string };
type Priority = 'LOW' | 'MEDIUM' | 'HIGH';
type TaskMeta = { priority: Priority; due_date: string; due_time: string; start_time: string; end_time: string };
const emptyMeta: TaskMeta = { priority: 'MEDIUM', due_date: '', due_time: '', start_time: '', end_time: '' };
const nextPriority: Record<Priority, Priority> = { MEDIUM: 'HIGH', HIGH: 'LOW', LOW: 'MEDIUM' };
type ShelfItem = { id: number; name: string; detail: string; url?: string; text?: string };
type LyricLine = { time: number; text: string };

// Marquee: seamless scrolling text for titles that overflow container width.
function Marquee({ text, className = '' }: { text: string; className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [needsScroll, setNeedsScroll] = useState(false);
  const [duration, setDuration] = useState(16);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const textEl = textRef.current;
    if (!container || !textEl) return;

    const measure = () => {
      const textWidth = textEl.scrollWidth;
      const containerWidth = container.clientWidth;
      const overflows = textWidth > containerWidth + 4;
      setNeedsScroll(overflows);
      if (overflows) {
        const dur = Math.max(10, Math.min(28, Math.round((textWidth + 48) / 35)));
        setDuration(dur);
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    return () => ro.disconnect();
  }, [text]);

  return (
    <div
      ref={containerRef}
      className={`islandMarquee ${needsScroll ? 'scrolling' : ''} ${className}`}
    >
      <div
        className={`islandMarqueeTrack ${needsScroll ? 'animateMarquee' : ''}`}
        style={needsScroll ? { animationDuration: `${duration}s` } : undefined}
      >
        <span ref={textRef}>{text}</span>
        {needsScroll && (
          <>
            <span className="islandMarqueeGap" aria-hidden="true" />
            <span aria-hidden="true">{text}</span>
            <span className="islandMarqueeGap" aria-hidden="true" />
          </>
        )}
      </div>
    </div>
  );
}

function parseLrc(lrcText: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const regex = /\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)/;
  for (const raw of lrcText.split(/\r?\n/)) {
    const match = raw.match(regex);
    if (match) {
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const frac = match[3] ? (match[3].length === 2 ? parseInt(match[3], 10) / 100 : parseInt(match[3], 10) / 1000) : 0;
      const text = match[4].trim();
      if (text) lines.push({ time: min * 60 + sec + frac, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

function cleanMediaTitle(raw: string): string {
  let s = raw.trim();
  const m = s.match(/^find\s+['"]?([^'"]+?)['"]?\s+on\s+/i);
  if (m) s = m[1];
  s = s.replace(/\s*\|.*$/, '');
  s = s.replace(/\s*-\s*YouTube$/i, '');
  s = s.replace(/\s*[\(\[](feat\.|ft\.|remaster(ed)?|official|audio|video|lyrics?|bonus|deluxe|version|\d+\/\d+\s*transition).*?[\)\]]/gi, '');
  s = s.replace(/\s*-\s*(feat\.|ft\.|remaster(ed)?|single|deluxe|bonus|version).*$/gi, '');
  return s.trim();
}

const focusPresets = [15, 25, 45, 60];
const waterAmounts = [
  { ml: 200, id: 'Gelas', en: 'Glass' },
  { ml: 250, id: 'Cangkir', en: 'Cup' },
  { ml: 500, id: 'Botol', en: 'Bottle' },
  { ml: 750, id: 'Tumbler', en: 'Tumbler' },
];
const waterGoals = [1500, 2000, 2500, 3000];
const reminderPresets = [0, 30, 60, 90];
const petNames: Record<DuckScene, [string, string]> = {
  idle: ['Santai', 'Chill'],
  focus: ['Koding', 'Coding'],
  success: ['Rayakan', 'Party'],
  debug: ['Debug', 'Debug'],
  error: ['Panik', 'Panic'],
  coffee: ['Ngopi', 'Coffee'],
  music: ['Lo-fi', 'Lo-fi'],
};

const readNumber = (key: string, fallback: number, min: number, max: number) => {
  const value = Number(localStorage.getItem(key));
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
};

const sizeLabel = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

// Two-note glass chime: soft attack, long exponential tail, octave partial, low-pass for warmth.
function chime(tone: Toast['tone']) {
  try {
    const context = new AudioContext();
    const notes = tone === 'green' ? [587.33, 880] : tone === 'blue' ? [523.25, 783.99] : tone === 'discord' ? [587.33, 880] : [659.25, 987.77];
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 3200;
    filter.connect(context.destination);
    notes.forEach((frequency, index) => {
      const start = context.currentTime + 0.02 + index * 0.11;
      [[frequency, 0.16], [frequency * 2, 0.04]].forEach(([hz, level]) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = hz;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(level, start + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.7);
        oscillator.connect(gain).connect(filter);
        oscillator.start(start);
        oscillator.stop(start + 0.72);
      });
    });
    window.setTimeout(() => void context.close(), 1200);
  } catch { /* Audio is optional. */ }
}

export default function DuckiesPage() {
  const [lang, setLang] = useState<Lang>('en');
  const [isWebBrowser, setIsWebBrowser] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [tab, setTab] = useState<Tab>('tasks');
  const [focusMinutes, setFocusMinutes] = useState(25);
  const [seconds, setSeconds] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [water, setWater] = useState(0);
  const [waterDate, setWaterDate] = useState('');
  const waterDateRef = useRef('');
  const [waterGoal, setWaterGoal] = useState(2000);
  const [reminderMinutes, setReminderMinutes] = useState(0);
  const [pet, setPet] = useState<DuckScene>('idle');
  const [shelf, setShelf] = useState<ShelfItem[]>([]);
  const [settings, setSettings] = useState<Settings>({ enabled: true, notifications: false, sound: false });
  const [volume, setVolumeState] = useState<VolumeState>({ level: 50, muted: false });
  const [volumeHud, setVolumeHud] = useState(false);
  const volumeTimer = useRef<number | undefined>(undefined);
  const [media, setMedia] = useState<MediaState | null>(null);
  const [mediaPos, setMediaPos] = useState(0);
  const mediaAnchor = useRef<{ pos: number; time: number; playing: boolean }>({ pos: 0, time: 0, playing: false });
  const lastMediaKey = useRef<string>('');
const [albumArtUrl, setAlbumArtUrl] = useState<string>('');
  const currentThumbnail = albumArtUrl || media?.thumbnail || '';
  const [showLyrics, setShowLyrics] = useState(false);
  const [lyricsLines, setLyricsLines] = useState<LyricLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState<string[]>([]);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsError, setLyricsError] = useState<string | null>(null);
  const activeLyricRef = useRef<HTMLDivElement | null>(null);
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [dnd, setDnd] = useState(false);
  const [addDraft, setAddDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [completing, setCompleting] = useState<string[]>([]);
  const [copiedShelfId, setCopiedShelfId] = useState<number | null>(null);
  const [newMeta, setNewMeta] = useState<TaskMeta>(emptyMeta);
  const [editing, setEditing] = useState<(TaskMeta & { id: string; label: string }) | null>(null);
  const [display, setDisplay] = useState<DuckiesDisplay>(() => readDuckiesDisplay(null));
  const [now, setNow] = useState(() => new Date());
  const toastTimer = useRef<number | undefined>(undefined);
  const todoist = useTodoistTasks(lang);
  const id = lang === 'id';
  const openTasks = useMemo(() => {
    const ranks: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    return todoist.tasks
      .filter(item => !item.done)
      .sort((a, b) => {
        const timeA = a.start_time || a.due_time || '99:99';
        const timeB = b.start_time || b.due_time || '99:99';
        const keyA = `${a.due_date || '9999-99-99'} ${timeA}`;
        const keyB = `${b.due_date || '9999-99-99'} ${timeB}`;
        const cmp = keyA.localeCompare(keyB);
        if (cmp !== 0) return cmp;
        const rankA = ranks[a.priority || 'MEDIUM'] ?? 1;
        const rankB = ranks[b.priority || 'MEDIUM'] ?? 1;
        return rankA - rankB;
      });
  }, [todoist.tasks]);

  useEffect(() => {
    getLang().then(setLang);
    const hasDesktopBridge = Boolean(window.lifeOsDuckies);
    setIsWebBrowser(!hasDesktopBridge);
    window.lifeOsDuckies?.getSettings().then(setSettings).catch(() => {});
    if (hasDesktopBridge) {
      document.documentElement.style.background = 'transparent';
      document.body.style.background = 'transparent';
      document.body.style.overflow = 'hidden';
    }
    try {
      const saved = JSON.parse(localStorage.getItem('lifeos-duckies-state') || '{}');
      if (Number.isInteger(saved.seconds) && saved.seconds >= 0 && saved.seconds <= 86400) setSeconds(saved.seconds);
    } catch { /* Corrupt state falls back to defaults. */ }
    const syncWaterState = () => {
      const activeDate = getActiveHuntDate();
      waterDateRef.current = activeDate;
      setWaterDate(activeDate);
      const latest = readWaterForDate(activeDate);
      setWater(latest.ml);
      setWaterGoal(latest.goal);
    };
    syncWaterState();
    setDnd(localStorage.getItem('lifeos-duckies-dnd') === '1');
    const minutes = readNumber('lifeos-duckies-focus', 25, 1, 180);
    setFocusMinutes(minutes);
    try { if (!Number.isInteger(JSON.parse(localStorage.getItem('lifeos-duckies-state') || '{}').seconds)) setSeconds(minutes * 60); } catch { setSeconds(minutes * 60); }
    setReminderMinutes(readNumber('lifeos-duckies-water-reminder', 0, 0, 240));
    const savedPet = localStorage.getItem('lifeos-duckies-pet');
    if (duckScenes.includes(savedPet as DuckScene)) setPet(savedPet as DuckScene);
    // Desktop clock in the system locale; a string state skips re-renders until the minute changes.
    setDisplay(readDuckiesDisplay(localStorage.getItem(duckiesDisplayKey)));
    const onStorage = (event: StorageEvent) => {
      if (event.key === duckiesDisplayKey) setDisplay(readDuckiesDisplay(event.newValue));
      if (!event.key || event.key.startsWith('lifeos-hunt-') || event.key.startsWith('lifeos-duckies-water')) {
        syncWaterState();
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(HUNT_STORAGE_EVENT, syncWaterState);
    const clockTimer = window.setInterval(() => {
      if (getActiveHuntDate() !== waterDateRef.current) syncWaterState();
    }, 5000);
    const offSettings = window.lifeOsDuckies?.onSettings?.(setSettings);

    // Initial audio & media state from main
    window.lifeOsDuckies?.getAudioMedia?.().then(state => {
      if (state?.volume) setVolumeState(state.volume);
      if (state?.media) {
        setMedia(state.media);
        setMediaPos(state.media.position || 0);
        mediaAnchor.current = {
          pos: state.media.position || 0,
          time: performance.now(),
          playing: state.media.status === 'Playing',
        };
      }
    }).catch(() => {});

    // Listen for volume events (auto-trigger HUD for 1.5s)
    const offVol = window.lifeOsDuckies?.onVolumeChange?.(incoming => {
      setVolumeState({ level: incoming.level, muted: incoming.muted });
      if (!incoming.initial) {
        setVolumeHud(true);
        window.clearTimeout(volumeTimer.current);
        volumeTimer.current = window.setTimeout(() => setVolumeHud(false), 1500);
      }
    });

    // Listen for media changes from Windows GSMTC
    const offMedia = window.lifeOsDuckies?.onMediaChange?.(incoming => {
      setMedia(incoming);
      if (typeof incoming?.position !== 'number') return;
      const now = performance.now();
      const sameTrack = lastMediaKey.current === `${incoming.sourceAppId}|${incoming.title}|${incoming.artist}`;
      lastMediaKey.current = `${incoming.sourceAppId}|${incoming.title}|${incoming.artist}`;
      const isPlaying = incoming.status === 'Playing';

      if (!sameTrack) {
        mediaAnchor.current = { pos: incoming.position, time: now, playing: isPlaying };
        setMediaPos(incoming.position);
        return;
      }

      if (!isPlaying) {
        mediaAnchor.current = { pos: incoming.position, time: now, playing: false };
        setMediaPos(incoming.position);
        return;
      }

      // Track is playing: calculate estimated position on our smooth clock
      const currentEst = mediaAnchor.current.playing
        ? mediaAnchor.current.pos + (now - mediaAnchor.current.time) / 1000
        : mediaAnchor.current.pos;
      const diff = incoming.position - currentEst;

      // User seeked (|diff| > 2.5s) or local clock fell behind (diff > 0.8s): re-anchor immediately
      if (Math.abs(diff) > 2.5 || diff > 0.8) {
        mediaAnchor.current = { pos: incoming.position, time: now, playing: true };
        setMediaPos(incoming.position);
      } else if (diff < -0.3) {
        // GSMTC sent a slightly lagged position (0.3s - 2.5s behind).
        // Ignore to prevent rollback/stutter; keep advancing smoothly.
      } else {
        // Close sync: gently re-anchor without jumping
        mediaAnchor.current = { pos: incoming.position, time: now, playing: true };
      }
    });

    return () => {
      window.clearInterval(clockTimer);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(HUNT_STORAGE_EVENT, syncWaterState);
      offSettings?.();
      offVol?.();
      offMedia?.();
    };
  }, []);

  const showCountdownSeconds = display.mode === 'countdown' && display.units.includes('seconds');
  useEffect(() => {
    setNow(new Date());
    const intervalMs = showCountdownSeconds ? 1000 : 5000;
    const ticker = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(ticker);
  }, [showCountdownSeconds]);

  // Smooth playback clock: advance from the latest anchor
  useEffect(() => {
    if (media?.status !== 'Playing') return;
    const dur = media?.duration || 0;
    const ticker = window.setInterval(() => {
      if (!mediaAnchor.current.playing) return;
      const elapsed = (performance.now() - mediaAnchor.current.time) / 1000;
      const current = mediaAnchor.current.pos + elapsed;
      const clamped = dur > 0 ? Math.min(dur, current) : current;
      setMediaPos(clamped);
    }, 200);
    return () => window.clearInterval(ticker);
  }, [media?.status, media?.duration]);

  // Fetch high-res artwork from iTunes and synced lyrics from LRCLIB
  useEffect(() => {
    if (!media?.title) {
      setLyricsLines([]);
      setPlainLyrics([]);
      setLyricsError(null);
      setAlbumArtUrl('');
      return;
    }
    let cancelled = false;
    const fetchMediaAssets = async () => {
      setLyricsLoading(true);
      setLyricsError(null);
      setAlbumArtUrl('');
      const cleanArtist = media.artist?.trim() || '';
      const rawTitle = media.title.trim();
      const clean1 = cleanMediaTitle(rawTitle);
      const clean2 = rawTitle.replace(/[\(\[].*?[\)\]]/g, '').trim();
      const cleanParts = clean1.split(/[\/\\]/).map(s => s.trim()).filter(Boolean);
      const cleanXParts = (clean1.includes(' x ') || clean1.includes(' X '))
        ? clean1.split(/\s+[xX]\s+/).map(s => s.trim()).filter(Boolean)
        : [];
      const queries = Array.from(new Set([
        clean1,
        ...cleanParts,
        ...cleanXParts,
        clean2,
        rawTitle,
      ])).filter(Boolean);

      // 1. Fetch clean high-resolution artwork from iTunes (600x600, no Spotify watermark)
      (async () => {
        for (const q of queries) {
          try {
            const itunesRes = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(`${q} ${cleanArtist}`.trim())}&entity=song&limit=1`);
            if (itunesRes.ok) {
              const itunesJson = await itunesRes.json();
              const art = itunesJson.results?.[0]?.artworkUrl100;
              if (art) {
                if (!cancelled) setAlbumArtUrl(art.replace('100x100bb.jpg', '600x600bb.jpg'));
                break;
              }
            }
          } catch {}
        }
      })();

      // 2. Fetch Synced Lyrics from LRCLIB (pass duration so the synced track matches exactly)
      try {
        let foundData: { syncedLyrics?: string; plainLyrics?: string } | null = null;
        const targetDur = media.duration && media.duration > 0 ? Math.round(media.duration) : 0;
        for (const q of queries) {
          try {
            const durParam = targetDur > 0 ? `&duration=${targetDur}` : '';
            const getRes = await fetch(`https://lrclib.net/api/get?track_name=${encodeURIComponent(q)}&artist_name=${encodeURIComponent(cleanArtist)}${durParam}`);
            if (getRes.ok) {
              const data = await getRes.json();
              if (data?.syncedLyrics || data?.plainLyrics) {
                foundData = data;
                break;
              }
            }
            const searchRes = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(`${q} ${cleanArtist}`.trim())}`);
            if (searchRes.ok) {
              const list = await searchRes.json();
              if (Array.isArray(list) && list.length > 0) {
                // Pick synced lyrics with closest duration to the playing track
                const synced = list.filter((item: { syncedLyrics?: string }) => !!item.syncedLyrics);
                if (synced.length > 0 && targetDur > 0) {
                  synced.sort((a: { duration?: number }, b: { duration?: number }) => Math.abs((a.duration || 0) - targetDur) - Math.abs((b.duration || 0) - targetDur));
                  foundData = synced[0];
                  break;
                } else if (synced.length > 0) {
                  foundData = synced[0];
                  break;
                } else if (list[0]?.plainLyrics) {
                  foundData = list[0];
                  break;
                }
              }
            }
          } catch {}
        }

        if (cancelled) return;
        if (foundData?.syncedLyrics) {
          setLyricsLines(parseLrc(foundData.syncedLyrics));
          setPlainLyrics([]);
          setLyricsError(null);
        } else if (foundData?.plainLyrics) {
          setLyricsLines([]);
          setPlainLyrics(foundData.plainLyrics.split(/\r?\n/).filter((l: string) => l.trim().length > 0));
          setLyricsError(null);
        } else {
          setLyricsLines([]);
          setPlainLyrics([]);
          setLyricsError(id ? 'Lirik tidak ditemukan' : 'No lyrics available');
        }
      } catch {
        if (!cancelled) {
          setLyricsLines([]);
          setPlainLyrics([]);
          setLyricsError(id ? 'Gagal memuat lirik' : 'Failed to load lyrics');
        }
      } finally {
        if (!cancelled) setLyricsLoading(false);
      }
    };

    void fetchMediaAssets();
    return () => { cancelled = true; };
  }, [media?.title, media?.artist, id]);

  const currentPos = mediaPos || media?.position || 0;
  const activeLyricIndex = useMemo(() => {
    if (!lyricsLines.length) return -1;
    let idx = -1;
    for (let i = 0; i < lyricsLines.length; i++) {
      if (lyricsLines[i].time <= currentPos + 0.25) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyricsLines, currentPos]);

  useEffect(() => {
    const line = activeLyricRef.current, box = lyricsContainerRef.current;
    // Scroll only the lyrics box; scrollIntoView also scrolled main.island, shoving the compact pill off-screen.
    if (showLyrics && line && box) box.scrollTo({ top: line.offsetTop - box.offsetTop - (box.clientHeight - line.offsetHeight) / 2, behavior: 'smooth' });
  }, [activeLyricIndex, showLyrics]);
  const toggleDnd = () => setDnd(value => { localStorage.setItem('lifeos-duckies-dnd', value ? '0' : '1'); return !value; });
  useEffect(() => {
    try {
      const existing = JSON.parse(localStorage.getItem('lifeos-duckies-state') || '{}');
      localStorage.setItem('lifeos-duckies-state', JSON.stringify({ ...existing, seconds }));
    } catch { /* Ignore storage errors. */ }
  }, [seconds]);

  const notify = useCallback((next: Omit<Toast, 'id'>) => {
    if (dnd) return;
    if (settings.sound) chime(next.tone);
    if (!settings.notifications) return;
    window.clearTimeout(toastTimer.current);
    setToast({ ...next, id: Date.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, [dnd, settings.notifications, settings.sound]);
  // Desktop notifications from main (updates, reminders, page `new Notification()`) drop into the island.
  useEffect(() => window.lifeOsDuckies?.onToast?.(incoming => notify({
    title: incoming.title,
    body: incoming.body,
    tone: (['blue', 'amber', 'discord'] as const).find(tone => tone === incoming.tone) ?? 'green',
    image: incoming.image?.startsWith('data:image/png;base64,') ? incoming.image : undefined,
    actionId: typeof incoming.actionId === 'string' ? incoming.actionId : undefined,
  })), [notify]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setSeconds(value => {
      if (value > 1) return value - 1;
      setRunning(false);
      notify({ title: id ? 'Fokus selesai' : 'Focus complete', body: id ? 'Waktunya istirahat 5 menit.' : 'Time for a 5-minute break.', tone: 'green' });
      return 0;
    }), 1000);
    return () => window.clearInterval(timer);
  }, [running, notify, id]);

  // Water reminder: nudges every N minutes until today's goal is met.
  useEffect(() => {
    if (!reminderMinutes || water >= waterGoal) return;
    const timer = window.setInterval(() => notify({ title: id ? 'Waktunya minum' : 'Time to drink', body: `${water} / ${waterGoal} ml`, tone: 'blue' }), reminderMinutes * 60000);
    return () => window.clearInterval(timer);
  }, [reminderMinutes, water, waterGoal, notify, id]);

  // Task reminders: notify 5 minutes before start and 5 minutes before end of each scheduled task.
  const remindedKeys = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!todoist.tasks.length || !settings.notifications || dnd || expanded || volumeHud || toast) return;
    const tick = () => {
      const now = Date.now();
      for (const reminder of dueTaskReminders(todoist.tasks, now)) {
        if (!remindedKeys.current.has(reminder.key)) {
          remindedKeys.current.add(reminder.key);
          const when = new Date(reminder.at);
          const minutesAway = Math.max(1, Math.round((reminder.at - now) / 60000));
          if (reminder.phase === 'start') {
            notify({ title: id ? 'Tugas akan dimulai' : 'Task starting soon', body: `${reminder.label} · ${when.toLocaleTimeString(id ? 'id-ID' : 'en-US', { hour: '2-digit', minute: '2-digit' })} (${minutesAway} ${id ? 'menit' : 'min'})`, tone: 'amber' });
          } else {
            notify({ title: id ? 'Tugas akan selesai' : 'Task ending soon', body: `${reminder.label} · ${minutesAway} ${id ? 'menit lagi' : 'min left'}`, tone: 'green' });
          }
          break;
        }
      }
      remindedKeys.current = new Set([...remindedKeys.current].filter(key => {
        const at = key.split(':').pop();
        return Number(at) > now - 60_000;
      }));
    };
    tick();
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, [todoist.tasks, notify, id, settings.notifications, dnd, expanded, volumeHud, toast]);

  const mode = expanded ? 'expanded' : volumeHud ? 'volume' : toast ? 'toast' : 'compact';
  const focusSeconds = focusMinutes * 60;
  const timerActive = running || seconds < focusSeconds;
  const mediaPlaying = Boolean(media?.status === 'Playing' && media?.title);
  const setFocus = (minutes: number) => {
    const next = Math.min(180, Math.max(1, minutes));
    localStorage.setItem('lifeos-duckies-focus', String(next));
    setFocusMinutes(next);
    if (!running) setSeconds(next * 60);
  };
  const chooseGoal = (goal: number) => {
    localStorage.setItem('lifeos-duckies-water-goal', String(goal));
    setWaterGoal(goal);
    const activeDate = waterDateRef.current || getActiveHuntDate();
    if (water >= goal) void syncHuntPillar(activeDate, { water: 1 }, 'max');
  };
  const chooseReminder = (minutes: number) => { localStorage.setItem('lifeos-duckies-water-reminder', String(minutes)); setReminderMinutes(minutes); };
  const choosePet = (scene: DuckScene) => { localStorage.setItem('lifeos-duckies-pet', scene); setPet(scene); };
  // Shelf: temporary, in-memory only. Files come from drag-drop or Ctrl+V; nothing is opened or uploaded.
  const addToShelf = (files: File[], text = '') => {
    const items: ShelfItem[] = files.map((file, index) => ({ id: Date.now() + index, name: file.name || (id ? 'Gambar ditempel' : 'Pasted image'), detail: sizeLabel(file.size), url: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined }));
    if (!items.length && text.trim()) items.push({ id: Date.now(), name: text.trim().slice(0, 60), detail: `${text.length} ${id ? 'karakter' : 'chars'}`, text: text.trim() });
    if (items.length) setShelf(current => [...items, ...current].slice(0, 12));
  };
  const removeFromShelf = (item: ShelfItem) => { if (item.url?.startsWith('blob:')) URL.revokeObjectURL(item.url); setShelf(current => current.filter(entry => entry.id !== item.id)); };
  // Desktop: read the OS clipboard through main (copied Explorer files, screenshots, text).
  const pasteFromClipboard = async () => {
    const clip = await window.lifeOsDuckies?.readClipboard?.();
    if (!clip || clip.error) {
      console.error('Clipboard read failed:', clip?.error || clip?.output);
      return false;
    }
    const now = Date.now();
    const items: ShelfItem[] = clip.files?.length
      ? clip.files.map((file, index) => ({ id: now + index, name: file.name, detail: sizeLabel(file.size) }))
      : clip.image ? [{ id: now, name: id ? 'Gambar ditempel' : 'Pasted image', detail: sizeLabel(clip.image.size), url: clip.image.preview }]
      : clip.text ? [{ id: now, name: clip.text.trim().slice(0, 60), detail: `${clip.text.length} ${id ? 'karakter' : 'chars'}`, text: clip.text.trim() }] : [];
    if (items.length) setShelf(current => [...items, ...current].slice(0, 12));
    return true;
  };

  // All layers stay mounted and crossfade; only the black pill's size springs. Each layer is
  // measured continuously so the pill always knows the size of what it is about to show.
  const compactRef = useRef<HTMLElement | null>(null);
  const toastRef = useRef<HTMLDivElement | null>(null);
  const lastToast = useRef<Toast | null>(null);
  if (toast) lastToast.current = toast;
  const activeLyricText = activeLyricIndex >= 0 && lyricsLines[activeLyricIndex] ? lyricsLines[activeLyricIndex].text : '';
  const compactDisplayTitle = showLyrics
    ? (activeLyricText || (lyricsLoading ? (id ? 'Memuat lirik...' : 'Loading lyrics...') : (media?.title || (id ? 'Musik' : 'Music'))))
    : (media?.title || (id ? 'Musik' : 'Music'));
  const [compactSize, setCompactSize] = useState<[number, number]>([160, 36]);
  const [toastSize, setToastSize] = useState<[number, number]>([300, 64]);
  const compactKind = timerActive ? 'live' : ((tab === 'media' || showLyrics) && (mediaPlaying || (showLyrics && !!media?.title)) ? 'media' : 'idle');
  const center = display.mode === 'clock' ? now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : formatCountdown(new Date(display.target), now, display.units);
  // Re-bind on compactKind / lyric update: idle and split/live are different nodes, and lyrics dynamic width updates pill shape smoothly.
  useLayoutEffect(() => {
    const watch = (node: HTMLElement | null, set: (size: [number, number]) => void) => {
      if (!node) return undefined;
      const measure = () => { if (node.isConnected && node.offsetWidth) set([Math.ceil(node.offsetWidth), Math.ceil(node.offsetHeight)]); };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(node);
      return observer;
    };
    const observers = [watch(compactRef.current, setCompactSize), watch(toastRef.current, setToastSize)];
    return () => observers.forEach(observer => observer?.disconnect());
  }, [compactKind, compactDisplayTitle, mode]);
  const [width, height] = mode === 'expanded'
    ? [560, 230]
    : mode === 'volume'
    ? [230, 36]
    : mode === 'toast'
    ? toastSize
    : compactSize;
  // The OS window never resizes (that is what blinked); it is clipped to the pill instead. Grow the clip
  // before the spring opens, shrink it after the spring settles, with room for the soft shadow.
  const islandRef = useRef<HTMLElement | null>(null);
  const shape = useRef<[number, number]>([0, 0]);
  const applyShape = useCallback(() => {
    shape.current = [width, height];
    const pad = 4, canvas = 600;
    // .duckiesRoute flex-centers the pill, so the clip is centered too.
    const w = Math.min(canvas, width + pad * 2);
    window.lifeOsDuckies?.setShape?.({ x: Math.max(0, Math.round((canvas - w) / 2)), y: 0, width: w, height: height + pad });
  }, [width, height]);
  // Grow the clip before the spring opens; shrink only after it settles so the close animation isn't cut off.
  useEffect(() => {
    if (width >= shape.current[0] && height >= shape.current[1]) { applyShape(); return; }
    const timer = window.setTimeout(applyShape, 560);
    return () => window.clearTimeout(timer);
  }, [applyShape, width, height]);
  // Hover intent: a short dwell opens, a short grace closes, so passing the cursor across doesn't flicker.
  // Never collapse while typing/adding/editing inside the island.
  const hoverTimer = useRef<number | undefined>(undefined);
  const hoverIn = () => {
    window.clearTimeout(hoverTimer.current);
    if (toast) return;
    hoverTimer.current = window.setTimeout(() => setExpanded(true), 120);
  };
  const hoverOut = () => {
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => {
      if (adding || editing) return;
      const active = document.activeElement;
      if (active && islandRef.current?.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      setExpanded(false);
    }, 240);
  };
  const toggleSound = () => {
    const next = { ...settings, sound: !settings.sound };
    setSettings(next);
    if (window.lifeOsDuckies?.setSettings) {
      void window.lifeOsDuckies.setSettings(next).then(setSettings).catch(() => {});
    }
  };
  const dndLabel = dnd ? (id ? 'Matikan Jangan Ganggu' : 'Turn off Do Not Disturb') : (id ? 'Nyalakan Jangan Ganggu' : 'Turn on Do Not Disturb');
  const soundLabel = settings.sound ? (id ? 'Matikan suara Duckies' : 'Mute Duckies sound') : (id ? 'Nyalakan suara Duckies' : 'Enable Duckies sound');
  const bell = <button type="button" className={`islandBell ${dnd ? 'on' : ''}`} onClick={event => { event.stopPropagation(); toggleDnd(); }} aria-pressed={dnd} aria-label={dndLabel} title={dndLabel}>{dnd ? <BellOff size={13} aria-hidden="true" /> : <Bell size={13} aria-hidden="true" />}</button>;
  const soundBtn = <button type="button" className={`islandBell ${settings.sound ? 'soundOn' : ''}`} onClick={event => { event.stopPropagation(); toggleSound(); }} aria-pressed={settings.sound} aria-label={soundLabel} title={soundLabel}>{settings.sound ? <Volume2 size={13} aria-hidden="true" /> : <VolumeX size={13} aria-hidden="true" />}</button>;

  const format = (value: number) => `${Math.floor(value / 60).toString().padStart(2, '0')}:${(value % 60).toString().padStart(2, '0')}`;
  const progress = 1 - seconds / focusSeconds;

  const addWater = (amount: number) => {
    const activeDate = waterDateRef.current || getActiveHuntDate();
    if (activeDate !== waterDate) setWaterDate(activeDate);
    setWater(value => {
      const next = Math.min(10000, value + amount);
      writeWaterForDate(activeDate, next, seconds);
      if (value < waterGoal && next >= waterGoal) {
        notify({ title: id ? 'Target air tercapai' : 'Water goal reached', body: `${next} / ${waterGoal} ml`, tone: 'blue' });
      }
      if (next >= waterGoal) {
        void syncHuntPillar(activeDate, { water: 1 }, 'max');
      }
      return next;
    });
  };
  const resetWater = () => {
    const activeDate = waterDateRef.current || getActiveHuntDate();
    const wasMet = water >= waterGoal;
    setWater(0);
    writeWaterForDate(activeDate, 0, seconds);
    if (wasMet) void syncHuntPillar(activeDate, { water: 0 }, 'exact');
  };
  const toggleTask = async (taskId: string, checked: boolean) => {
    if (await todoist.onToggle(taskId, checked) && checked) notify({ title: id ? 'Tugas selesai' : 'Task done', body: `${openTasks.length - 1} ${id ? 'tugas tersisa' : 'tasks left'}`, tone: 'amber' });
  };
  // macOS Reminders feel: fill + strike instantly, let the row fade out, then persist the completion.
  const completeTask = (taskId: string) => {
    if (completing.includes(taskId)) return;
    setCompleting(current => [...current, taskId]);
    window.setTimeout(() => { void toggleTask(taskId, true).finally(() => setCompleting(current => current.filter(item => item !== taskId))); }, 650);
  };
  const priorityLabel = (value: Priority) => ({ HIGH: id ? 'Tinggi' : 'High', MEDIUM: id ? 'Sedang' : 'Medium', LOW: id ? 'Rendah' : 'Low' })[value];
  const shortDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString(id ? 'id-ID' : 'en-US', { day: 'numeric', month: 'short' });
  const formatMediaTime = (sec: number) => {
    if (!sec || isNaN(sec) || sec < 0) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };
  const formatRemainingTime = (pos: number, dur: number) => {
    if (!dur || dur <= 0) return '-00:00';
    const rem = Math.max(0, dur - pos);
    return `-${formatMediaTime(rem)}`;
  };
  const handleMediaControl = (action: 'playPause' | 'next' | 'previous') => {
    window.lifeOsDuckies?.mediaControl?.(action);
  };
  const [seeking, setSeeking] = useState(false);
  const handleMediaSeek = (targetSeconds: number) => {
    const dur = media?.duration || 0;
    if (dur <= 0 || !Number.isFinite(targetSeconds)) return;
    const clamped = Math.max(0, Math.min(dur, targetSeconds));
    mediaAnchor.current = {
      pos: clamped,
      time: performance.now(),
      playing: media?.status === 'Playing',
    };
    setMediaPos(clamped);
    window.lifeOsDuckies?.seekMedia?.(clamped);
  };
  const seekFromPointer = (clientX: number, rect: DOMRect) => {
    const dur = media?.duration || 0;
    if (dur <= 0 || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    handleMediaSeek(ratio * dur);
  };
  const mediaPercent = media?.duration && media.duration > 0
    ? Math.min(100, Math.max(0, ((mediaPos || media?.position || 0) / media.duration) * 100))
    : 0;
  const tabs: [Tab, string, typeof CheckSquare][] = [
    ['tasks', 'Todoist', CheckSquare], ['timer', id ? 'Fokus' : 'Focus', Clock], ['water', id ? 'Air' : 'Water', Droplets], ['media', id ? 'Musik' : 'Music', Music], ['pet', 'Pet', Cat], ['shelf', 'Shelf', FolderDown],
  ];

  const islandElement = <main
    ref={islandRef}
    className={`island ${mode}`}
    style={{ width, height }}
    onMouseEnter={hoverIn}
    onMouseLeave={hoverOut}
    onKeyDown={event => {
      if (event.key === 'Escape' && expanded && !adding && !editing) {
        setExpanded(false);
      }
    }}
  >
    {/* Volume OSD HUD (Image 61) */}
    <div className={`islandLayer islandVolume ${mode === 'volume' ? 'on' : ''}`} aria-hidden={mode !== 'volume'}>
      <button
        type="button"
        className="islandVolumeIcon"
        onClick={() => window.lifeOsDuckies?.setVolume?.(volume.muted ? volume.level : 0)}
        aria-label={volume.muted ? 'Unmute' : 'Mute'}
      >
        {volume.muted || volume.level === 0 ? <VolumeX size={16} aria-hidden="true" /> : volume.level < 50 ? <Volume1 size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
      </button>
      <div
        className="islandVolumeTrack"
        role="slider"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={volume.muted ? 0 : volume.level}
        onClick={e => {
          const rect = e.currentTarget.getBoundingClientRect();
          const pct = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
          window.lifeOsDuckies?.setVolume?.(pct);
        }}
      >
        <div className="islandVolumeFill" style={{ width: `${volume.muted ? 0 : volume.level}%` }} />
      </div>
    </div>

    {compactKind === 'idle' && <div ref={node => { compactRef.current = node; }} className={`islandLayer islandCompact idle ${mode === 'compact' ? 'on' : ''}`} aria-hidden={mode !== 'compact'}>
      <button type="button" className="islandExpand" onClick={() => setExpanded(true)} aria-label={id ? 'Buka Duckies' : 'Open Duckies'}><PixelDuck scene={pet} /><span className={`islandTime ${display.mode === 'countdown' ? 'red' : ''}`}>{center}</span></button>
      {bell}
    </div>}
    {compactKind === 'live' && <button ref={node => { compactRef.current = node; }} type="button" className={`islandLayer islandCompact live ${mode === 'compact' ? 'on' : ''}`} aria-hidden={mode !== 'compact'} tabIndex={mode === 'compact' ? 0 : -1} onClick={() => setExpanded(true)} aria-label={id ? 'Buka Duckies' : 'Open Duckies'}>
      <PixelDuck scene={running ? 'focus' : pet} />
      <span className="islandTime green">{format(seconds)}</span>
      <span className={`islandRing ${running ? 'live' : ''}`} style={{ ['--p' as string]: progress }} aria-hidden="true" />
    </button>}
    {compactKind === 'media' && <button ref={node => { compactRef.current = node; }} type="button" className={`islandLayer islandCompact mediaPlay ${showLyrics ? 'lyricsMode' : ''} ${mode === 'compact' ? 'on' : ''}`} aria-hidden={mode !== 'compact'} tabIndex={mode === 'compact' ? 0 : -1} onClick={() => { setTab('media'); setExpanded(true); }} aria-label={id ? 'Buka pemutar musik' : 'Open media player'}>
      <span className="islandCompactMediaThumb">
        {currentThumbnail ? <img src={currentThumbnail} alt="" /> : <PixelDuck scene="music" size={16} />}
      </span>
      <span className="islandCompactMediaTitle">
        <span>{compactDisplayTitle}</span>
      </span>
      <span className="islandWaveform mini playing" aria-hidden="true">
        <span /><span /><span />
      </span>
    </button>}

    <div ref={toastRef} className={`islandLayer islandToast ${lastToast.current?.tone ?? 'green'} ${mode === 'toast' ? 'on' : ''}`} role="status" aria-live="polite">
      <button
        type="button"
        className="islandToastBtn"
        aria-label={lastToast.current?.actionId ? `${lastToast.current?.title}: ${lastToast.current?.body}` : (lastToast.current?.title ?? 'Duckies')}
        disabled={mode !== 'toast' || !toast?.actionId}
        onClick={async () => {
          if (!toast?.actionId) return;
          const opened = await window.lifeOsDuckies?.openToast?.(toast.actionId).catch(() => false);
          if (opened) setToast(current => current?.id === toast.id ? null : current);
          else notify({ title: id ? 'Aplikasi tidak bisa dibuka' : 'Could not open app', body: toast.title, tone: 'amber' });
        }}
      >
        {lastToast.current?.image ? <img className="islandToastAvatar" src={lastToast.current.image} alt="" aria-hidden="true" /> : <span className="islandToastIcon"><PixelDuck scene="success" size={28} /></span>}
        <div><b>{lastToast.current?.title ?? 'Duckies'}</b><small>{lastToast.current?.body ?? ''}</small></div>
      </button>
    </div>

    <section className={`islandLayer islandPanel ${mode === 'expanded' ? 'on' : ''}`} aria-label="Duckies" aria-hidden={mode !== 'expanded'}>
      {tab === 'media' && currentThumbnail && (
        <div
          className="islandMediaBackdrop"
          style={{ backgroundImage: `url(${currentThumbnail})` }}
          aria-hidden="true"
        />
      )}
      <header>
        <strong className="islandBrand"><PixelDuck scene={pet} size={24} />Duckies</strong>
        <nav aria-label={id ? 'Tab Duckies' : 'Duckies tabs'}>
          {tabs.map(([value, label, Icon]) => (
            <button key={value} type="button" title={label} aria-label={label} aria-pressed={tab === value} className={tab === value ? 'active' : ''} onClick={() => setTab(value)}>
              <Icon size={13} aria-hidden="true" />
              {tab === value && <span>{label}</span>}
            </button>
          ))}
        </nav>
        <span className="islandFlags" aria-label={id ? 'Status notifikasi dan suara' : 'Notification and sound status'}>
          {bell}
          {soundBtn}
          <button
            type="button"
            className="islandBell"
            onClick={event => { event.stopPropagation(); setExpanded(false); }}
            aria-label={id ? 'Tutup Duckies' : 'Collapse Duckies'}
            title={id ? 'Tutup Duckies' : 'Collapse Duckies'}
          >
            <ChevronUp size={13} aria-hidden="true" />
          </button>
        </span>
      </header>
      <div className="islandBody">
        {tab === 'tasks' && <div className="macReminders">
          <div className="macRemindersHead">
            <span className="macRemindersDot" aria-hidden="true" />
            <b>{id ? 'Tugas' : 'Inbox'}</b>
            <span className="macRemindersCount">{openTasks.length}</span>
          </div>
          <ul className="macRemindersList">
            {openTasks.slice(0, 5).map(item => <li key={item.id} className={completing.includes(item.id) ? 'completing' : ''}>
              <button type="button" className={`macCheck ${(item.priority || 'MEDIUM').toLowerCase()}`} aria-pressed={completing.includes(item.id)} onClick={() => completeTask(item.id)} aria-label={`${id ? 'Selesaikan' : 'Complete'} ${item.label}`} />
              {editing?.id === item.id ? (
                <form className="macRemindersEditWrap" onSubmit={event => { event.preventDefault(); const label = editing.label.trim(); if (!label || todoist.busy) return; void todoist.onUpdate(item.id, { label, priority: editing.priority, due_date: editing.due_date || null, due_time: editing.due_time || null }).then(saved => { if (saved) setEditing(null); }); }} onKeyDown={event => { if (event.key === 'Escape') setEditing(null); }}>
                  <input autoFocus className="macRemindersEdit" value={editing.label} maxLength={120} onChange={e => setEditing({ ...editing, label: e.target.value })} aria-label={id ? 'Ubah tugas' : 'Edit task'} disabled={todoist.busy} />
                  <div className="macEditBar">
                    <button type="button" className={`macChip flag ${editing.priority.toLowerCase()}`} onClick={() => setEditing({ ...editing, priority: nextPriority[editing.priority] })} aria-label={id ? 'Ganti prioritas' : 'Change priority'}><Flag size={11} aria-hidden="true" />{priorityLabel(editing.priority)}</button>
                    <label className={`macChip ${editing.due_date ? 'set' : ''}`}><CalendarDays size={11} aria-hidden="true" />{editing.due_date ? shortDate(editing.due_date) : (id ? 'Tanggal' : 'Date')}<input type="date" value={editing.due_date} onChange={e => setEditing({ ...editing, due_date: e.target.value, due_time: e.target.value ? editing.due_time : '' })} aria-label={id ? 'Tanggal jatuh tempo' : 'Due date'} /></label>
                    <label className={`macChip ${editing.due_time ? 'set' : ''} ${editing.due_date ? '' : 'off'}`}><Clock3 size={11} aria-hidden="true" />{editing.due_time || (id ? 'Jam' : 'Time')}<input type="time" value={editing.due_time} disabled={!editing.due_date} onChange={e => setEditing({ ...editing, due_time: e.target.value })} aria-label={id ? 'Waktu' : 'Time'} /></label>
                  <label className={`macChip ${editing.start_time ? 'set' : ''} ${editing.due_date ? '' : 'off'}`}><Clock3 size={11} aria-hidden="true" />{editing.start_time || (id ? 'Mulai' : 'Start')}<input type="time" value={editing.start_time} disabled={!editing.due_date} onChange={e => setEditing({ ...editing, start_time: e.target.value })} aria-label={id ? 'Jam mulai' : 'Start time'} /></label>
                  <label className={`macChip ${editing.end_time ? 'set' : ''} ${editing.start_time ? '' : 'off'}`}><Clock3 size={11} aria-hidden="true" />{editing.end_time || (id ? 'Selesai' : 'End')}<input type="time" value={editing.end_time} disabled={!editing.start_time} onChange={e => setEditing({ ...editing, end_time: e.target.value })} aria-label={id ? 'Jam selesai' : 'End time'} /></label>
                    {editing.due_date && <button type="button" className="macChip clear" onClick={() => setEditing({ ...editing, due_date: '', due_time: '', start_time: '', end_time: '' })} aria-label={id ? 'Hapus tanggal' : 'Clear date'}><X size={11} aria-hidden="true" /></button>}
                    <span className="macEditSpacer" />
                    <button type="button" className="macEditCancel" onClick={() => setEditing(null)}>{id ? 'Batal' : 'Cancel'}</button>
                    <button type="submit" className="macRemindersEditDone" disabled={todoist.busy || !editing.label.trim()}>{id ? 'Simpan' : 'Save'}</button>
                  </div>
                </form>
              ) : (
                <>
                  <span className="macRemindersText"><span>{item.label}</span></span>
                  <div className="macRemindersMeta">
                    <span className={`macPriority ${(item.priority || 'MEDIUM').toLowerCase()}`} aria-label={id ? 'Prioritas' : 'Priority'} />
                    {item.due_date && <span>{new Date(`${item.due_date}T12:00:00`).toLocaleDateString(id ? 'id-ID' : 'en-US', { day: 'numeric', month: 'short' })}{(item.start_time || item.due_time) ? ` · ${(item.start_time && item.end_time ? `${item.start_time.slice(0, 5)}–${item.end_time.slice(0, 5)}` : (item.start_time || item.due_time)?.slice(0, 5))}` : ''}</span>}
                  </div>
                  <div className="macRemindersActions">
                    <button type="button" onClick={() => setEditing({ id: item.id, label: item.label, priority: item.priority || 'MEDIUM', due_date: item.due_date || '', due_time: (item.due_time || '').slice(0, 5), start_time: item.start_time || '', end_time: item.end_time || '' })} aria-label={id ? 'Ubah' : 'Edit'}><Pencil size={12} aria-hidden="true" /></button>
                    <button type="button" className="macRemindersDelete" disabled={todoist.busy} onClick={() => void todoist.onDelete(item.id)} aria-label={`${id ? 'Hapus' : 'Delete'} ${item.label}`}><X size={12} aria-hidden="true" /></button>
                  </div>
                </>
              )}
            </li>)}
            {openTasks.length > 5 && <li className="macRemindersMore">+{openTasks.length - 5} {id ? 'lainnya di Life OS' : 'more in Life OS'}</li>}
          </ul>
          {!todoist.loading && !openTasks.length && (
            <div className="macRemindersEmptyState">
              <CheckSquare size={18} aria-hidden="true" />
              <p className="macRemindersEmpty">{id ? 'Semua tugas selesai. Tekan + untuk menambah.' : 'All caught up. Press + to add a task.'}</p>
            </div>
          )}
          {todoist.error && <p role="alert" className="macRemindersEmpty">{todoist.error}</p>}
          {/* Idle: just a round + in the corner. Click opens the quick-entry; Esc or Cancel folds it back. */}
          {!editing && !adding && <button type="button" className="macAddFab" onClick={() => setAdding(true)} aria-label={id ? 'Tambah pengingat' : 'Add reminder'} title={id ? 'Tambah pengingat' : 'Add reminder'}><Plus size={16} aria-hidden="true" /></button>}
          {!editing && adding && <form className="macRemindersAdd" onKeyDown={event => { if (event.key === 'Escape') { setAdding(false); setAddDraft(''); setNewMeta(emptyMeta); } }} onSubmit={event => { event.preventDefault(); const label = addDraft.trim(); if (!label || todoist.busy) return; setAddDraft(''); setNewMeta(emptyMeta); setAdding(false); void todoist.onAdd(label, newMeta); }}>
            <div className="macAddRow">
              <Plus size={14} aria-hidden="true" />
              <input autoFocus type="text" value={addDraft} maxLength={120} placeholder={id ? 'Pengingat baru' : 'New Reminder'} disabled={todoist.busy} onChange={event => setAddDraft(event.target.value)} aria-label={id ? 'Tugas baru untuk Inbox' : 'New Inbox task'} />
            </div>
            <div className="macAddChips">
              <button type="button" className={`macChip flag ${newMeta.priority.toLowerCase()}`} onClick={() => setNewMeta({ ...newMeta, priority: nextPriority[newMeta.priority] })} aria-label={id ? 'Ganti prioritas' : 'Change priority'}><Flag size={11} aria-hidden="true" />{priorityLabel(newMeta.priority)}</button>
              <label className={`macChip ${newMeta.due_date ? 'set' : ''}`}><CalendarDays size={11} aria-hidden="true" />{newMeta.due_date ? shortDate(newMeta.due_date) : (id ? 'Tanggal' : 'Date')}<input type="date" value={newMeta.due_date} onChange={e => setNewMeta({ ...newMeta, due_date: e.target.value, due_time: e.target.value ? newMeta.due_time : '' })} aria-label={id ? 'Tanggal jatuh tempo' : 'Due date'} /></label>
              <label className={`macChip ${newMeta.due_time ? 'set' : ''} ${newMeta.due_date ? '' : 'off'}`}><Clock3 size={11} aria-hidden="true" />{newMeta.due_time || (id ? 'Jam' : 'Time')}<input type="time" value={newMeta.due_time} disabled={!newMeta.due_date} onChange={e => setNewMeta({ ...newMeta, due_time: e.target.value })} aria-label={id ? 'Waktu' : 'Time'} /></label>
              <label className={`macChip ${newMeta.start_time ? 'set' : ''} ${newMeta.due_date ? '' : 'off'}`}><Clock3 size={11} aria-hidden="true" />{newMeta.start_time || (id ? 'Mulai' : 'Start')}<input type="time" value={newMeta.start_time} disabled={!newMeta.due_date} onChange={e => setNewMeta({ ...newMeta, start_time: e.target.value })} aria-label={id ? 'Jam mulai' : 'Start time'} /></label>
              <label className={`macChip ${newMeta.end_time ? 'set' : ''} ${newMeta.start_time ? '' : 'off'}`}><Clock3 size={11} aria-hidden="true" />{newMeta.end_time || (id ? 'Selesai' : 'End')}<input type="time" value={newMeta.end_time} disabled={!newMeta.start_time} onChange={e => setNewMeta({ ...newMeta, end_time: e.target.value })} aria-label={id ? 'Jam selesai' : 'End time'} /></label>
              {(newMeta.due_date || newMeta.priority !== 'MEDIUM' || newMeta.start_time || newMeta.end_time) && <button type="button" className="macChip clear" onClick={() => setNewMeta(emptyMeta)} aria-label={id ? 'Hapus detail' : 'Clear details'}><X size={11} aria-hidden="true" /></button>}
              <span className="macEditSpacer" />
              <button type="button" className="macEditCancel" onClick={() => { setAdding(false); setAddDraft(''); setNewMeta(emptyMeta); }}>{id ? 'Batal' : 'Cancel'}</button>
              <button type="submit" className="macRemindersEditDone macAddSubmit" disabled={todoist.busy || !addDraft.trim()}>{id ? 'Tambah' : 'Add'}</button>
            </div>
          </form>}
        </div>}
        {tab === 'timer' && <div className="islandSplit">
          <div className="islandDial" style={{ ['--p' as string]: progress }}>
            <div className="islandDialInner">
              <strong>{format(seconds)}</strong>
              <span>{running ? (id ? 'Fokus' : 'Focusing') : seconds < focusSeconds ? (id ? 'Jeda' : 'Paused') : (id ? 'Siap' : 'Ready')}</span>
            </div>
          </div>
          <div className="islandControls">
            <div className="islandStepper" aria-label={id ? 'Durasi fokus' : 'Focus length'}>
              <button type="button" onClick={() => setFocus(focusMinutes - 5)} disabled={running || focusMinutes <= 1} aria-label={id ? 'Kurangi 5 menit' : 'Minus 5 minutes'}><Minus size={13} aria-hidden="true" /></button>
              <label><input type="number" min={1} max={180} value={focusMinutes} disabled={running} onChange={event => setFocus(Math.round(Number(event.target.value) || 1))} aria-label={id ? 'Menit' : 'Minutes'} /><span>{id ? 'menit' : 'min'}</span></label>
              <button type="button" onClick={() => setFocus(focusMinutes + 5)} disabled={running || focusMinutes >= 180} aria-label={id ? 'Tambah 5 menit' : 'Plus 5 minutes'}><Plus size={13} aria-hidden="true" /></button>
            </div>
            <div className="islandChips">{focusPresets.map(minutes => <button key={minutes} type="button" className={focusMinutes === minutes ? 'active' : ''} disabled={running} onClick={() => setFocus(minutes)}>{minutes}m</button>)}</div>
            <div className="islandActions">
              <button type="button" className="primary" onClick={() => setRunning(value => !value)}>{running ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}{running ? (id ? 'Jeda' : 'Pause') : (id ? 'Mulai' : 'Start')}</button>
              <button type="button" onClick={() => { setRunning(false); setSeconds(focusSeconds); }}><RotateCcw size={14} aria-hidden="true" />Reset</button>
            </div>
          </div>
        </div>}
        {tab === 'water' && <div className="islandSplit">
          <div className="islandWaterSummary">
            <div className="islandWaterHead">
              <span>{id ? 'Hidrasi' : 'Hydration'}{waterDate && waterDate !== localDate() ? ` · ${shortDate(waterDate)}` : ''}</span>
              <span className="islandWaterPct">{Math.min(100, Math.round((water / waterGoal) * 100))}%</span>
            </div>
            <strong>{water}<small> / {waterGoal} ml</small></strong>
            <div className="islandWater"><i style={{ width: `${Math.min(100, water / waterGoal * 100)}%` }} /></div>
            <button type="button" className="islandLink" onClick={resetWater}><RotateCcw size={12} aria-hidden="true" />Reset</button>
          </div>
          <div className="islandControls">
            <div className="islandChips">{waterAmounts.map(item => <button key={item.ml} type="button" className="blue" onClick={() => addWater(item.ml)} title={id ? item.id : item.en}>+{item.ml}<small>{id ? item.id : item.en}</small></button>)}</div>
            <div className="islandChipRow"><span>{id ? 'Target' : 'Goal'}</span>{waterGoals.map(goal => <button key={goal} type="button" className={waterGoal === goal ? 'active' : ''} onClick={() => chooseGoal(goal)}>{goal / 1000}L</button>)}</div>
            <div className="islandChipRow"><span>{id ? 'Ingatkan' : 'Remind'}</span>{reminderPresets.map(minutes => <button key={minutes} type="button" className={reminderMinutes === minutes ? 'active' : ''} onClick={() => chooseReminder(minutes)}>{minutes ? `${minutes}m` : (id ? 'Mati' : 'Off')}</button>)}</div>
          </div>
        </div>}
        {tab === 'media' && !showLyrics && (
          !media?.title ? (
            <div className="islandMediaIdle">
              <div className="islandMediaIdleArt">
                <PixelDuck scene="music" size={44} />
              </div>
              <div className="islandMediaIdleText">
                <strong>{id ? 'Tidak ada media aktif' : 'No active media'}</strong>
                <span>{id ? 'Putar lagu di Spotify, YouTube, atau pemutar media untuk kontrol instan & lirik.' : 'Play music on Spotify, YouTube, or any media app for live controls & lyrics.'}</span>
              </div>
            </div>
          ) : (
            <div className="islandMediaCard">
              <div className="islandMediaArtWrap">
                {currentThumbnail ? (
                  <img src={currentThumbnail} alt={media?.album || media?.title || 'Album Art'} className="islandMediaArt" />
                ) : (
                  <div className="islandMediaArtPlaceholder">
                    <PixelDuck scene="music" size={48} />
                  </div>
                )}
              </div>
              <div className="islandMediaContent">
                <div className="islandMediaTrackInfo">
                  <strong className="islandMediaTitle" title={media.title}>
                    <Marquee text={media.title} />
                  </strong>
                  <span className="islandMediaArtist" title={media.artist || ''}>
                    {media.artist || (id ? 'Artis tidak diketahui' : 'Unknown artist')}
                  </span>
                </div>
                <div className="islandMediaProgressWrap">
                  <div
                    className={`islandMediaSeekHit ${seeking ? 'seeking' : ''}`}
                    role="slider"
                    tabIndex={0}
                    aria-label={id ? 'Posisi pemutaran' : 'Playback position'}
                    aria-valuemin={0}
                    aria-valuemax={Math.round(media?.duration || 0)}
                    aria-valuenow={Math.round(mediaPos || media?.position || 0)}
                    onPointerDown={e => {
                      if (!media?.duration || media.duration <= 0) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setSeeking(true);
                      seekFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                    }}
                    onPointerMove={e => {
                      if (!seeking) return;
                      seekFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                    }}
                    onPointerUp={e => {
                      if (seeking) {
                        setSeeking(false);
                        try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
                      }
                    }}
                    onPointerCancel={() => setSeeking(false)}
                    onKeyDown={e => {
                      const cur = mediaPos || media?.position || 0;
                      if (e.key === 'ArrowLeft') { e.preventDefault(); handleMediaSeek(cur - 5); }
                      else if (e.key === 'ArrowRight') { e.preventDefault(); handleMediaSeek(cur + 5); }
                    }}
                  >
                    <div className="islandMediaProgressBar">
                      <div className="islandMediaProgressFill" style={{ width: `${mediaPercent}%` }} />
                      {media?.duration && media.duration > 0 ? <span className="islandMediaProgressThumb" style={{ left: `${mediaPercent}%` }} /> : null}
                    </div>
                  </div>
                  <div className="islandMediaTimes">
                    <span>{formatMediaTime(mediaPos || media?.position || 0)}</span>
                    <span>{formatRemainingTime(mediaPos || media?.position || 0, media?.duration || 0)}</span>
                  </div>
                </div>
                <div className="islandMediaControls">
                  <span className="islandMediaStatus">
                    <span className={`islandWaveform mini ${mediaPlaying ? 'playing' : ''}`} aria-hidden="true">
                      <span /><span /><span />
                    </span>
                    <span>{mediaPlaying ? (id ? 'Diputar' : 'Playing') : (id ? 'Jeda' : 'Paused')}</span>
                  </span>
                  <div className="islandMediaButtons">
                    <button
                      type="button"
                      className="islandMediaBtn"
                      onClick={() => handleMediaControl('previous')}
                      aria-label={id ? 'Lagu sebelumnya' : 'Previous track'}
                      title={id ? 'Lagu sebelumnya' : 'Previous track'}
                    >
                      <SkipBack size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="islandMediaBtn playPause"
                      onClick={() => handleMediaControl('playPause')}
                      aria-label={mediaPlaying ? (id ? 'Jeda' : 'Pause') : (id ? 'Putar' : 'Play')}
                      title={mediaPlaying ? (id ? 'Jeda' : 'Pause') : (id ? 'Putar' : 'Play')}
                    >
                      {mediaPlaying ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
                    </button>
                    <button
                      type="button"
                      className="islandMediaBtn"
                      onClick={() => handleMediaControl('next')}
                      aria-label={id ? 'Lagu berikutnya' : 'Next track'}
                      title={id ? 'Lagu berikutnya' : 'Next track'}
                    >
                      <SkipForward size={15} aria-hidden="true" />
                    </button>
                  </div>
                  <button
                    type="button"
                    className={`islandMediaLyricsBtn ${showLyrics ? 'active' : ''}`}
                    onClick={() => setShowLyrics(true)}
                    aria-label={id ? 'Buka lirik' : 'Open lyrics'}
                    title={id ? 'Buka lirik' : 'Open lyrics'}
                  >
                    <MessageSquare size={13} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          )
        )}
        {tab === 'media' && showLyrics && (
          <div className="islandMediaLyricsView">
            <div className="islandLyricsSidebar">
              <div className="islandLyricsSidebarTop">
                <div className="islandLyricsThumbWrap">
                  {currentThumbnail ? (
                    <img src={currentThumbnail} alt="" className="islandMediaArt" />
                  ) : (
                    <div className="islandMediaArtPlaceholder">
                      <PixelDuck scene="music" size={24} />
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="islandLyricsBackBtn"
                  onClick={() => setShowLyrics(false)}
                  aria-label={id ? 'Tutup lirik' : 'Close lyrics'}
                  title={id ? 'Tutup lirik' : 'Close lyrics'}
                >
                  <ChevronLeft size={13} aria-hidden="true" />
                  <span>{id ? 'Tutup' : 'Close'}</span>
                </button>
              </div>
              <div className="islandLyricsMeta">
                <strong className="islandLyricsTitle" title={media?.title}><Marquee text={media?.title || (id ? 'Musik' : 'Music')} /></strong>
                <span className="islandLyricsArtist" title={media?.artist}>{media?.artist || ''}</span>
              </div>
              <div className="islandLyricsProgressWrap">
                <div
                  className={`islandMediaSeekHit mini ${seeking ? 'seeking' : ''}`}
                  role="slider"
                  tabIndex={0}
                  aria-label={id ? 'Posisi pemutaran' : 'Playback position'}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(media?.duration || 0)}
                  aria-valuenow={Math.round(mediaPos || media?.position || 0)}
                  onPointerDown={e => {
                    if (!media?.duration || media.duration <= 0) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setSeeking(true);
                    seekFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                  }}
                  onPointerMove={e => {
                    if (!seeking) return;
                    seekFromPointer(e.clientX, e.currentTarget.getBoundingClientRect());
                  }}
                  onPointerUp={e => {
                    if (seeking) {
                      setSeeking(false);
                      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
                    }
                  }}
                  onPointerCancel={() => setSeeking(false)}
                >
                  <div className="islandMediaProgressBar mini">
                    <div className="islandMediaProgressFill" style={{ width: `${mediaPercent}%` }} />
                  </div>
                </div>
                <div className="islandMediaTimes mini">
                  <span>{formatMediaTime(mediaPos || media?.position || 0)}</span>
                  <span>{formatRemainingTime(mediaPos || media?.position || 0, media?.duration || 0)}</span>
                </div>
              </div>
              <div className="islandLyricsControls">
                <button
                  type="button"
                  className="islandMediaBtn mini"
                  onClick={() => handleMediaControl('previous')}
                  aria-label={id ? 'Lagu sebelumnya' : 'Previous track'}
                >
                  <SkipBack size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="islandMediaBtn mini playPause"
                  onClick={() => handleMediaControl('playPause')}
                  aria-label={mediaPlaying ? (id ? 'Jeda' : 'Pause') : (id ? 'Putar' : 'Play')}
                >
                  {mediaPlaying ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  className="islandMediaBtn mini"
                  onClick={() => handleMediaControl('next')}
                  aria-label={id ? 'Lagu berikutnya' : 'Next track'}
                >
                  <SkipForward size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="islandLyricsScrollArea" ref={lyricsContainerRef}>
              {lyricsLoading && (
                <div className="islandLyricsStatus">
                  <span className="islandWaveform playing mini" aria-hidden="true"><span /><span /><span /></span>
                  <span>{id ? 'Memuat lirik...' : 'Loading lyrics...'}</span>
                </div>
              )}
              {!lyricsLoading && lyricsError && (
                <div className="islandLyricsStatus muted">
                  <span>{lyricsError}</span>
                </div>
              )}
              {!lyricsLoading && !lyricsError && lyricsLines.length > 0 && (
                <div className="islandLyricsList">
                  {lyricsLines.map((line, idx) => {
                    const isActive = idx === activeLyricIndex;
                    return (
                      <div
                        key={`${line.time}-${idx}`}
                        ref={isActive ? activeLyricRef : null}
                        className={`islandLyricLine ${isActive ? 'active' : ''}`}
                      >
                        {line.text}
                      </div>
                    );
                  })}
                </div>
              )}
              {!lyricsLoading && !lyricsError && !lyricsLines.length && plainLyrics.length > 0 && (
                <div className="islandLyricsList plain">
                  {plainLyrics.map((text, idx) => (
                    <div key={idx} className="islandLyricLine plain">
                      {text}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        {tab === 'pet' && <div className="islandPet">
          <div className="islandPetStage">
            <PixelDuck scene={pet} size={76} />
            <span className="islandPetBadge">{petNames[pet][id ? 0 : 1]}</span>
          </div>
          <div className="islandPetPicker">
            <p className="islandMuted">{id ? 'Pilih suasana Duckies — tampil juga di pill.' : 'Pick a Duckies mood — shown on the pill too.'}</p>
            <div role="radiogroup" aria-label={id ? 'Model Duckies' : 'Duckies model'}>{duckScenes.map(scene => <button key={scene} type="button" role="radio" aria-checked={pet === scene} className={pet === scene ? 'active' : ''} onClick={() => choosePet(scene)} title={petNames[scene][id ? 0 : 1]}><PixelDuck scene={scene} size={26} /><span>{petNames[scene][id ? 0 : 1]}</span></button>)}</div>
          </div>
        </div>}
        {tab === 'shelf' && <div className={`islandShelf ${shelf.length ? 'filled' : ''}`} tabIndex={0} role="region" aria-label={id ? 'Shelf: tarik file atau tekan Ctrl+V' : 'Shelf: drop files or press Ctrl+V'} onClick={event => { if (!shelf.length) { event.currentTarget.focus(); void pasteFromClipboard(); } }} onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v' && window.lifeOsDuckies?.readClipboard) { event.preventDefault(); void pasteFromClipboard(); } }} onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; }} onDrop={event => { event.preventDefault(); addToShelf([...event.dataTransfer.files], event.dataTransfer.getData('text/plain')); }} onPaste={event => { event.preventDefault(); addToShelf([...event.clipboardData.files], event.clipboardData.getData('text/plain')); }}>
          {shelf.length ? <>
            <div className="islandShelfBar">
              <span>{shelf.length} {id ? 'item tersimpan' : shelf.length === 1 ? 'item staged' : 'items staged'}</span>
              <div className="islandShelfActions">
                <button type="button" onClick={event => { event.stopPropagation(); void pasteFromClipboard(); }}><Copy size={11} aria-hidden="true" />{id ? 'Tempel' : 'Paste'}</button>
                <button type="button" className="danger" onClick={event => { event.stopPropagation(); shelf.forEach(item => { if (item.url?.startsWith('blob:')) URL.revokeObjectURL(item.url); }); setShelf([]); }}><Trash2 size={11} aria-hidden="true" />{id ? 'Bersihkan' : 'Clear'}</button>
              </div>
            </div>
            <ul>{shelf.map(item => <li key={item.id} draggable={true} onDragStart={event => { event.dataTransfer.setData('text/plain', item.text ?? item.url ?? item.name); event.dataTransfer.effectAllowed = 'copyMove'; }} onDragEnd={event => { if (event.dataTransfer.dropEffect === 'move') removeFromShelf(item); }} onClick={event => { event.stopPropagation(); if (item.text) { void navigator.clipboard?.writeText(item.text).then(() => { setCopiedShelfId(item.id); window.setTimeout(() => setCopiedShelfId(curr => (curr === item.id ? null : curr)), 1200); }).catch(() => {}); } }}>{item.url ? <img src={item.url} alt="" draggable={false} /> : <FileText size={18} aria-hidden="true" />}<span><b>{item.name}</b><small>{copiedShelfId === item.id ? (id ? 'Disalin!' : 'Copied!') : item.detail}</small></span><button type="button" onClick={event => { event.stopPropagation(); removeFromShelf(item); }} aria-label={`${id ? 'Hapus' : 'Remove'} ${item.name}`}><X size={12} aria-hidden="true" /></button></li>)}</ul>
          </>
            : <div className="islandShelfEmpty"><FolderDown size={22} aria-hidden="true" /><strong>{id ? 'Shelf Sementara' : 'Temporary Shelf'}</strong><span>{id ? 'Tarik file ke sini, atau klik / Ctrl+V untuk tempel dari clipboard.' : 'Drop files here, or click / Ctrl+V to paste from clipboard.'}</span></div>}
        </div>}
      </div>
    </section>
  </main>;

  if (!isWebBrowser) return islandElement;

  return (
    <div className="duckiesWebShell">
      <div className="duckiesWebIslandWrap">
        <div className="duckiesWebIslandSlot">{islandElement}</div>
        <span className="duckiesWebHint">
          <Sparkles size={12} aria-hidden="true" />
          {id ? 'Pratinjau Interaktif — arahkan kursor atau klik pill' : 'Interactive Preview — hover or click the pill'}
        </span>
      </div>
      <section className="card duckiesWebCard" aria-labelledby="duckies-web-title">
        <div className="duckiesWebBadge">
          <PixelDuck scene={pet} size={36} />
        </div>
        <h1 id="duckies-web-title" style={{ margin: 0, fontSize: '20px', fontWeight: 700 }}>
          {id ? 'Duckies — Floating Island Desktop' : 'Duckies — Desktop Floating Island'}
        </h1>
        <p className="muted" style={{ margin: 0, fontSize: '13px', lineHeight: 1.6 }}>
          {id
            ? 'Duckies adalah widget floating island khusus aplikasi desktop Life OS (Electron) untuk timer fokus, kontrol media, catatan cepat, dan pengingat minum air. Di browser web, Anda tetap dapat mencoba pratinjau interaktif island di atas.'
            : 'Duckies is Life OS’s floating Dynamic Island widget designed for the Electron desktop app—housing your focus timer, media controls, quick reminders, and hydration tracker. You can test the interactive island preview above right here in the browser.'}
        </p>
        <div className="duckiesWebActions">
          <button
            type="button"
            className="btn"
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded
              ? (id ? 'Tutup Pratinjau Island' : 'Collapse Island Preview')
              : (id ? 'Buka Pratinjau Island' : 'Expand Island Preview')}
          </button>
          <Link href="/" className="btn ghost">
            {id ? 'Kembali ke Dasbor' : 'Back to Dashboard'}
          </Link>
          <Link href="/settings" className="btn ghost">
            {id ? 'Pengaturan Duckies' : 'Duckies Settings'}
          </Link>
        </div>
      </section>
    </div>
  );
}
