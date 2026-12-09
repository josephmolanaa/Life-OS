'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Monitor, Search, Sparkles, X } from 'lucide-react';
import { defaultDuckiesDisplay, duckiesDisplayKey, readDuckiesDisplay, type DuckiesDisplay } from '@/lib/duckies-display';

// allowedApps absent = every app's notifications reach the island; a list = only those apps.
type Settings = { enabled: boolean; notifications: boolean; sound: boolean; allowedApps?: string[]; hideWindowsBanners?: boolean };
const defaults: Settings = { enabled: false, notifications: false, sound: false, hideWindowsBanners: true };
const storageKey = 'lifeos-duckies-settings';

export function DuckiesSettings({ lang }: { lang: 'id' | 'en' }) {
  const id = lang === 'id';
  const [settings, setSettings] = useState<Settings>(defaults);
  const [desktop, setDesktop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [display, setDisplay] = useState<DuckiesDisplay>(defaultDuckiesDisplay);
  const [knownApps, setKnownApps] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const picker = useRef<HTMLDetailsElement>(null);
  const saveDisplay = (patch: Partial<DuckiesDisplay>) => {
    const next = { ...display, ...patch };
    setDisplay(next);
    localStorage.setItem(duckiesDisplayKey, JSON.stringify(next));
  };
  useEffect(() => {
    setDisplay(readDuckiesDisplay(localStorage.getItem(duckiesDisplayKey)));
    const bridge = window.lifeOsDuckies;
    setDesktop(Boolean(bridge));
    if (bridge) {
      bridge.getSettings().then(setSettings).catch(() => setSettings(defaults));
      bridge.getKnownApps?.().then(setKnownApps).catch(() => {});
    } else try { setSettings({ ...defaults, ...JSON.parse(localStorage.getItem(storageKey) || '{}') }); } catch {}
    const close = (event: PointerEvent) => { if (picker.current?.open && !picker.current.contains(event.target as Node)) picker.current.open = false; };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  async function update(patch: Partial<Settings>) {
    const next = { ...settings, ...patch };
    if (!next.allowedApps) delete next.allowedApps;
    setSettings(next); setBusy(true);
    try {
      if (window.lifeOsDuckies) setSettings(await window.lifeOsDuckies.setSettings(next));
      else localStorage.setItem(storageKey, JSON.stringify(next));
    } finally { setBusy(false); }
  }
  const toggle = (key: 'enabled' | 'notifications' | 'sound' | 'hideWindowsBanners', label: string, hint: string) => (
    <label className="settingRow duckiesToggleRow">
      <span className="duckiesToggleText">
        <b>{label}</b>
        <small>{hint}</small>
      </span>
      <span className="toggle">
        <input type="checkbox" checked={Boolean(settings[key])} disabled={busy || !desktop} onChange={event => void update({ [key]: event.target.checked })} />
        <span className="slider" aria-hidden="true"></span>
      </span>
    </label>
  );
  const allowed = settings.allowedApps;
  const apps = [...new Set([...knownApps, ...(allowed || [])])].sort((a, b) => a.localeCompare(b));
  const matches = apps.filter(app => app.toLowerCase().includes(query.trim().toLowerCase()));
  const custom = query.trim();
  const canAdd = custom.length > 0 && custom.length <= 80 && !apps.some(app => app.toLowerCase() === custom.toLowerCase());
  const isOn = (app: string) => !allowed || allowed.includes(app);
  // First pick narrows "all apps" down to an explicit list; emptying the list goes back to "all".
  const flip = (app: string) => {
    const base = allowed ?? apps;
    const next = base.includes(app) ? base.filter(item => item !== app) : [...base, app];
    void update({ allowedApps: next.length ? next : undefined });
  };
  const summary = !allowed ? (id ? 'Semua aplikasi' : 'All apps') : `${allowed.length} ${id ? 'aplikasi dipilih' : 'apps selected'}`;
  const filterDisabled = busy || !desktop || !settings.notifications;

  const statusText = !desktop ? (id ? 'Khusus desktop' : 'Desktop only') : settings.enabled ? (id ? 'Aktif' : 'Active') : (id ? 'Nonaktif' : 'Inactive');

  return <details id="duckies" className="card settingsCard duckiesSettings collapsibleCard" open>
    <summary className="settingsSectionHeader">
      <div className="settingsHeaderLead">
        <span className="settingsIconBadge"><Sparkles size={18} aria-hidden="true" /></span>
        <div>
          <h2>Duckies · Floating widget</h2>
          <p className="muted noMargin">{desktop ? (id ? 'Widget floating island di atas layar desktop.' : 'Floating Dynamic Island overlay above your desktop.') : (id ? 'Tersedia & dikontrol penuh melalui aplikasi desktop Life OS.' : 'Available and controlled from the Life OS Desktop app.')}</p>
        </div>
      </div>
      <span className="collapseToggle">
        <span className={`settingsStatusPill ${desktop && settings.enabled ? 'active' : ''}`}>{statusText}</span>
        <ChevronDown size={18} className="collapseChevron" aria-hidden="true" />
      </span>
    </summary>
    <div className="settingsStack">
      {!desktop && (
        <div className="settingsCallout" role="note">
          <Monitor size={15} aria-hidden="true" />
          <span>{id ? 'Kontrol widget desktop dinonaktifkan di browser web. Buka aplikasi desktop Life OS untuk mengaktifkan Duckies.' : 'Desktop overlay toggles are disabled in web browsers. Open the Life OS Desktop app to enable Duckies.'}</span>
        </div>
      )}
      {toggle('enabled', id ? 'Aktifkan Duckies' : 'Enable Duckies', id ? 'Tampilkan widget floating saat desktop dibuka.' : 'Show the floating widget when desktop starts.')}
      {toggle('notifications', id ? 'Notifikasi Duckies' : 'Duckies notifications', id ? 'Island membesar sebentar saat fokus selesai, tugas beres, atau target air tercapai.' : 'The island expands briefly when focus ends, a task is done, or the water goal is hit.')}
      <div className="duckiesAppFilter">
        <div><b>{id ? 'Notifikasi aplikasi' : 'App notifications'}</b><small>{id ? 'Pilih aplikasi Windows yang notifikasinya muncul di island.' : 'Choose which Windows apps can show notifications in the island.'}</small></div>
        <details ref={picker} className="duckiesPicker" onToggle={event => { if (!event.currentTarget.open) setQuery(''); }}>
          <summary aria-disabled={filterDisabled} onClick={event => { if (filterDisabled) event.preventDefault(); }}>{summary}<ChevronDown size={14} aria-hidden="true" /></summary>
          <div className="duckiesPickerMenu">
            <label className="duckiesPickerSearch"><Search size={14} aria-hidden="true" /><input autoFocus type="search" value={query} placeholder={id ? 'Cari aplikasi…' : 'Search apps…'} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && canAdd) { event.preventDefault(); flip(custom); setQuery(''); } }} aria-label={id ? 'Cari aplikasi' : 'Search apps'} /></label>
            <button type="button" className="duckiesPickerAll" disabled={!allowed} onClick={() => void update({ allowedApps: undefined })}>{id ? 'Izinkan semua aplikasi' : 'Allow all apps'}</button>
            <ul role="listbox" aria-multiselectable="true" aria-label={id ? 'Aplikasi' : 'Apps'}>
              {matches.map(app => <li key={app}><label><input type="checkbox" checked={isOn(app)} onChange={() => flip(app)} />{app}</label></li>)}
              {canAdd && <li><button type="button" className="duckiesPickerAdd" onClick={() => { flip(custom); setQuery(''); }}>{id ? `Tambah "${custom}"` : `Add "${custom}"`}</button></li>}
              {!matches.length && !canAdd && <li className="duckiesPickerEmpty">{id ? 'Tidak ada aplikasi.' : 'No apps found.'}</li>}
            </ul>
          </div>
        </details>
        {allowed && <div className="duckiesChips">{allowed.map(app => <button type="button" key={app} disabled={filterDisabled} onClick={() => flip(app)} aria-label={`${id ? 'Hapus' : 'Remove'} ${app}`}>{app}<X size={12} aria-hidden="true" /></button>)}</div>}
      </div>
      {settings.notifications && desktop && toggle('hideWindowsBanners', id ? 'Sembunyikan pop-up Windows untuk aplikasi di atas' : 'Hide Windows banners for selected apps', id ? 'Matikan banner pop-up di pojok layar Windows agar notifikasi hanya muncul di Duckies.' : 'Suppress native Windows corner banners so notifications appear exclusively in Duckies.')}
      {toggle('sound', id ? 'Suara Duckies' : 'Duckies sound', id ? 'Bunyi chime pendek bersama notifikasi Duckies.' : 'Play a short chime with Duckies alerts.')}
      <div className="settingRow duckiesDisplayRow">
        <div className="duckiesDisplayMeta">
          <b>{id ? 'Tampilan tengah island' : 'Island center display'}</b>
          <small>{id ? 'Yang tampil di tengah saat Duckies dalam mode ringkas.' : 'What shows in the middle while Duckies is compact.'}</small>
          {display.mode === 'countdown' && (
            <label className="duckiesDisplayTarget">
              <span>{id ? 'Hitung mundur ke' : 'Count down to'}</span>
              <input className="input" type="datetime-local" value={display.target} onChange={event => { if (event.target.value) saveDisplay({ target: event.target.value }); }} />
            </label>
          )}
        </div>
        <div className="segmentedControl" role="radiogroup" aria-label={id ? 'Tampilan tengah island' : 'Island center display'}>
          {(['clock', 'countdown'] as const).map(mode => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={display.mode === mode}
              className={`segmentedBtn ${display.mode === mode ? 'active' : ''}`}
              onClick={() => saveDisplay({ mode })}
            >
              {mode === 'clock' ? (id ? 'Jam desktop' : 'Desktop clock') : 'Countdown'}
            </button>
          ))}
        </div>
      </div>
    </div>
  </details>;
}

declare global {
  interface Window {
    lifeOsDuckies?: {
      getSettings: () => Promise<Settings>;
      setSettings: (settings: Settings) => Promise<Settings>;
      getKnownApps?: () => Promise<string[]>;
      resize: (height: number, width: number) => void;
      setShape?: (rect: { x: number; y: number; width: number; height: number }) => void;
      readClipboard?: () => Promise<{ files?: { name: string; size: number }[]; image?: { size: number; preview: string }; text?: string; error?: string; output?: string }>;
      showNotification?: (input: { title: string; body?: string; tone?: string }) => void;
      onToast?: (listener: (toast: { title: string; body: string; tone: string; image?: string }) => void) => () => void;
      onSettings?: (listener: (settings: Settings) => void) => () => void;
      getAudioMedia?: () => Promise<{ volume: { level: number; muted: boolean } | null; media: any | null }>;
      mediaControl?: (action: 'playPause' | 'next' | 'previous') => void;
      seekMedia?: (seconds: number) => void;
      setVolume?: (level: number) => void;
      onVolumeChange?: (listener: (data: { type: 'volume'; level: number; muted: boolean; initial?: boolean }) => void) => () => void;
      onMediaChange?: (listener: (data: any) => void) => () => void;
    };
  }
}
