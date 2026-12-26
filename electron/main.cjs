const { app, BrowserWindow, dialog, ipcMain, Menu, Notification, safeStorage, shell, Tray } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

// ponytail: swallow EPIPE globally on stdout/stderr for GUI sessions where stdio pipes close.
for (const stream of [process.stdout, process.stderr]) {
  if (stream && typeof stream.on === 'function') {
    stream.on('error', err => { if (err?.code === 'EPIPE') return; });
  }
}
for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
  if (typeof console?.[method] === 'function') {
    const original = console[method];
    console[method] = (...args) => {
      try { original.apply(console, args); } catch (err) {
        if (err?.code === 'EPIPE') return;
        throw err;
      }
    };
  }
}
if (typeof process.on === 'function') {
  process.on('uncaughtException', err => {
    if (err?.code === 'EPIPE') return;
    console.error('Uncaught exception in main process:', err);
  });
}

const { randomBytes } = require('node:crypto');
const activitySecret = randomBytes(32).toString('hex');
let activityEpoch = 0;

async function activityRequest(event, operation, input) {
  assertLocalWindow(event);
  if (!app.isPackaged) throw new Error('Activity permissions require the packaged desktop app');
  const origin = `http://127.0.0.1:${port}`;
  const cookies = async () => (await event.sender.session.cookies.get({ url: origin })).map(c => `${c.name}=${c.value}`).sort().join('; ');
  const cookie = await cookies();
  const epoch = ++activityEpoch;
  let route = '/api/activitywatch-permission';
  const options = { method: 'GET', redirect: 'error', headers: { Cookie: cookie, 'x-lifeos-activity': activitySecret, 'Content-Type': 'application/json' } };
  if (operation === 'set') {
    if (typeof input !== 'boolean') throw new Error('Invalid permission');
    options.method = 'POST';
    options.body = JSON.stringify({ allowed: input });
  } else if (operation === 'data') {
    if (!input || !['4h', '1d', '1w', '1m'].includes(input.range) || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new Error('Invalid activity range');
    route = `/api/activitywatch-data?${new URLSearchParams({ date: input.date, range: input.range })}`;
  }
  const response = await fetch(origin + route, { ...options, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(response.status === 401 ? 'Sign in required' : 'Activity access unavailable');
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 8 * 1024 * 1024) { await reader.cancel(); throw new Error('Activity response too large'); }
    chunks.push(Buffer.from(value));
  }
  assertLocalWindow(event);
  if (cookie !== await cookies() || epoch !== activityEpoch) throw new Error('Account or permission changed; retry');
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

ipcMain.handle('lifeos:activity-status', event => activityRequest(event, 'status'));
ipcMain.handle('lifeos:activity-set', (event, allowed) => activityRequest(event, 'set', allowed));
ipcMain.handle('lifeos:activity-data', (event, input) => activityRequest(event, 'data', input));

let mainWindow;
let duckiesWindow;
let serverProcess;
let autoUpdater;
let tray;
let quitting = false;
let initialized = false;
let startHidden = process.argv.includes('--hidden');
let duckiesSettings;
const duckiesSettingsPath = () => path.join(app.getPath('userData'), 'duckies-settings.json');
const defaultDuckiesSettings = { enabled: false, notifications: false, sound: false };
function readDuckiesSettings() {
  if (duckiesSettings) return duckiesSettings;
  try {
    const parsed = JSON.parse(fs.readFileSync(duckiesSettingsPath(), 'utf8'));
    duckiesSettings = { ...defaultDuckiesSettings, ...parsed };
  } catch { duckiesSettings = { ...defaultDuckiesSettings }; }
  return duckiesSettings;
}
function writeDuckiesSettings(next) {
  duckiesSettings = { ...defaultDuckiesSettings, ...next };
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(duckiesSettingsPath(), JSON.stringify(duckiesSettings), { mode: 0o600 });
  return duckiesSettings;
}

let windowState;
const windowStatePath = () => path.join(app.getPath('userData'), 'window-state.json');
const defaultWindowState = { width: 1521, height: 800, isMaximized: false };
function readWindowState() {
  if (windowState) return windowState;
  try {
    const parsed = JSON.parse(fs.readFileSync(windowStatePath(), 'utf8'));
    windowState = { ...defaultWindowState, ...parsed };
  } catch { windowState = { ...defaultWindowState }; }
  return windowState;
}
function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const isMaximized = typeof mainWindow.isMaximized === 'function' ? mainWindow.isMaximized() : false;
    let state;
    if (isMaximized) {
      const prev = readWindowState();
      state = { ...prev, isMaximized: true };
    } else {
      const bounds = typeof mainWindow.getBounds === 'function' ? mainWindow.getBounds() : null;
      if (bounds && Number.isInteger(bounds.width) && Number.isInteger(bounds.height)) {
        state = { width: bounds.width, height: bounds.height, x: bounds.x, y: bounds.y, isMaximized: false };
      }
    }
    if (state) {
      windowState = state;
      fs.mkdirSync(app.getPath('userData'), { recursive: true });
      fs.writeFileSync(windowStatePath(), JSON.stringify(windowState), { mode: 0o600 });
    }
  } catch (error) { console.error('Failed to save window state:', error); }
}
function assertDuckiesRenderer(event) {
  if (![mainWindow?.webContents, duckiesWindow?.webContents].includes(event.sender) || event.senderFrame !== event.sender.mainFrame) throw new Error('Untrusted frame');
  const origin = new URL(event.senderFrame.url).origin;
  if (origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) throw new Error('Untrusted window');
}
function assertDuckiesWindow(event) {
  if (event.sender !== duckiesWindow?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Untrusted frame');
  assertDuckiesRenderer(event);
}

function assertSettingsRenderer(event) {
  assertDuckiesRenderer(event);
}

// Apps seen in Windows toasts this session, plus common ones, so Settings can offer them before they ever notify.
const knownNotificationApps = new Set(['Discord', 'WhatsApp', 'Telegram', 'Google Chrome', 'Microsoft Edge', 'Spotify', 'Slack', 'Microsoft Teams', 'Outlook', 'Visual Studio Code', 'Steam']);
const duckiesAllows = app => { const list = readDuckiesSettings().allowedApps; return !Array.isArray(list) || list.includes(app); };
ipcMain.handle('lifeos:duckies-known-apps', event => { assertSettingsRenderer(event); return [...new Set([...knownNotificationApps, ...(readDuckiesSettings().allowedApps || [])])].sort((a, b) => a.localeCompare(b)); });

let suppressedBannerKeys = new Set();
let bannerGeneration = 0;
function setRegistryShowBanner(key, value) {
  if (process.platform !== 'win32') return;
  const cp = require('node:child_process');
  if (typeof cp.execFile !== 'function') return;
  cp.execFile('reg.exe', ['add', key, '/v', 'ShowBanner', '/t', 'REG_DWORD', '/d', String(value), '/f'], err => {
    if (err) console.warn('[Duckies] Failed to set ShowBanner on', key, err.message);
  });
}

function syncWindowsNotificationBanners(settings) {
  const generation = ++bannerGeneration;
  if (process.platform !== 'win32') return;
  const cp = require('node:child_process');
  if (typeof cp.execFile !== 'function') return;
  const basePath = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings';
  const shouldSuppress = Boolean(settings?.enabled && settings?.notifications && settings?.hideWindowsBanners !== false && Array.isArray(settings?.allowedApps) && settings.allowedApps.length > 0);

  cp.execFile('reg.exe', ['query', basePath], (err, stdout) => {
    if (generation !== bannerGeneration || quitting || err || !stdout) return;
    const subkeys = stdout.split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith(basePath + '\\'));
    const targetApps = shouldSuppress ? (settings.allowedApps || []) : [];
    const keysToSuppress = new Set();

    for (const app of targetApps) {
      const clean = app.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!clean) continue;
      for (const key of subkeys) {
        const sub = key.split('\\').pop()?.toLowerCase() || '';
        if (sub.includes(clean)) keysToSuppress.add(key);
      }
      try {
        const { DatabaseSync } = require('node:sqlite');
        const db = new DatabaseSync(path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Notifications', 'wpndatabase.db'), { readOnly: true });
        try {
          const rows = db.prepare(`SELECT PrimaryId FROM NotificationHandler WHERE LOWER(PrimaryId) LIKE '%${clean}%'`).all();
          for (const row of rows) {
            if (row.PrimaryId) keysToSuppress.add(`${basePath}\\${row.PrimaryId}`);
          }
        } finally { db.close(); }
      } catch {}
    }

    for (const key of keysToSuppress) {
      setRegistryShowBanner(key, 0);
      suppressedBannerKeys.add(key);
    }
    for (const key of suppressedBannerKeys) {
      if (!keysToSuppress.has(key)) {
        setRegistryShowBanner(key, 1);
        suppressedBannerKeys.delete(key);
      }
    }
  });
}

function openDuckiesIfEnabled() {
  const current = readDuckiesSettings();
  // Wait for a working Windows listener before hiding system banners.
  if (current.enabled) createDuckiesWindow();
}

ipcMain.handle('lifeos:duckies-settings', event => { assertSettingsRenderer(event); return readDuckiesSettings(); });
ipcMain.handle('lifeos:duckies-set-settings', (event, input) => {
  assertSettingsRenderer(event);
  if (!input || typeof input !== 'object' || typeof input.enabled !== 'boolean' || typeof input.notifications !== 'boolean' || typeof input.sound !== 'boolean') throw new Error('Invalid Duckies settings');
  if (input.hideWindowsBanners !== undefined && typeof input.hideWindowsBanners !== 'boolean') throw new Error('Invalid Duckies settings');
  // allowedApps: optional allow-list of Windows app names; absent = every app may reach the island.
  if (input.allowedApps !== undefined && (!Array.isArray(input.allowedApps) || input.allowedApps.length > 200 || !input.allowedApps.every(name => typeof name === 'string' && name.length > 0 && name.length <= 80))) throw new Error('Invalid Duckies settings');
  const { enabled, notifications, sound, allowedApps, hideWindowsBanners } = input;
  const payload = { enabled, notifications, sound };
  if (allowedApps) payload.allowedApps = [...new Set(allowedApps)];
  if (typeof hideWindowsBanners === 'boolean') payload.hideWindowsBanners = hideWindowsBanners;
  const next = writeDuckiesSettings(payload);
  syncWindowsNotificationBanners(['events','fallback'].includes(notificationMode) ? next : {enabled:false});
  if (next.enabled) { createDuckiesWindow(); updateDuckiesListener(); } else closeDuckiesWindow();
  if (duckiesWindow && !duckiesWindow.isDestroyed()) duckiesWindow.webContents.send('lifeos:duckies-settings-changed', next);
  return next;
});
// ipcMain.on listeners have no caller to reject to: a throw there is an uncaught main-process exception
// (crash dialog). Drop untrusted or malformed fire-and-forget messages instead of throwing.
const safeListener = handler => (...args) => { try { handler(...args); } catch (error) { console.warn('Ignored Duckies IPC:', error.message); } };
ipcMain.on('lifeos:duckies-resize', safeListener((event, bounds) => { assertDuckiesWindow(event); resizeDuckies(bounds?.height, bounds?.width); }));
// The window never resizes (a resized transparent window repaints blank on Windows = blink). Instead the
// renderer reports the pill rect and the OS clips the window to it: outside is invisible and click-through.
const duckiesCanvas = { width: 600, height: 260 };
ipcMain.on('lifeos:duckies-shape', safeListener((event, rect) => {
  assertDuckiesWindow(event);
  const values = [rect?.x, rect?.y, rect?.width, rect?.height];
  if (!values.every(Number.isInteger) || rect.x < 0 || rect.y < 0 || rect.width < 1 || rect.height < 1 || rect.x + rect.width > duckiesCanvas.width || rect.y + rect.height > duckiesCanvas.height) { console.warn('[Duckies] Invalid shape rejected:', JSON.stringify(rect)); return; }
  if (duckiesWindow && !duckiesWindow.isDestroyed()) duckiesWindow.setShape([{ x: rect.x, y: rect.y, width: rect.width, height: rect.height }]);
}));

// Every Life OS desktop notification drops into the island when Duckies is on; the OS toast is the fallback.
function showDesktopNotification(title, body, tone = 'green', onClick) {
  const toast = { title: String(title || 'Life OS').slice(0, 80), body: String(body || '').slice(0, 160), tone: ['green', 'blue', 'amber'].includes(tone) ? tone : 'green' };
  if (duckiesWindow && !duckiesWindow.isDestroyed() && readDuckiesSettings().notifications && duckiesAllows('Life OS')) {
    duckiesWindow.webContents.send('lifeos:duckies-toast', toast);
    return;
  }
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title: toast.title, body: toast.body });
  if (onClick) notification.on('click', onClick);
  notification.show();
}
// Shelf paste: the island window rarely takes OS keyboard focus (it is clipped with setShape), so the
// renderer asks main for the clipboard on click / Ctrl+V. Returns names and sizes only, never file contents.
// This Electron build's clipboard only reads text, so Windows' own clipboard (via PowerShell) supplies
// copied files and images.
ipcMain.handle('lifeos:duckies-clipboard', async event => {
  assertDuckiesWindow(event);
  const script = path.join(app.getPath('userData'), 'read-clipboard.ps1');
  fs.writeFileSync(script, fs.readFileSync(path.join(__dirname, 'read-clipboard.ps1')));
  const output = await new Promise(resolve => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', script], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let text = '';
    const timer = setTimeout(() => child.kill(), 8000);
    child.stdout.on('data', chunk => { text += chunk; });
    child.on('error', () => { clearTimeout(timer); resolve(''); });
    child.on('exit', () => { clearTimeout(timer); resolve(text); });
  });
  let clip;
  try { clip = JSON.parse(output || '{}'); } catch { return {}; }
  const files = (Array.isArray(clip.files) ? clip.files : clip.files ? [clip.files] : []).filter(file => typeof file?.name === 'string' && Number.isFinite(file.size)).map(file => ({ name: file.name.slice(0, 200), size: file.size }));
  if (files.length) return { files };
  if (typeof clip.image?.preview === 'string' && clip.image.preview.startsWith('data:image/png;base64,') && clip.image.preview.length < 400000) return { image: { size: Number(clip.image.size) || 0, preview: clip.image.preview } };
  return typeof clip.text === 'string' && clip.text.trim() ? { text: clip.text.slice(0, 2000) } : {};
});
ipcMain.handle('lifeos:duckies-get-audio-media', event => {
  assertDuckiesWindow(event);
  return getDuckiesState();
});
ipcMain.on('lifeos:duckies-media-control', safeListener((event, action) => {
  assertDuckiesWindow(event);
  if (!duckiesAudioMediaProcess || typeof action !== 'string') return;
  const valid = ['playPause', 'next', 'previous'];
  if (valid.includes(action)) {
    try { duckiesAudioMediaProcess.stdin?.write(`${action}\r\n`); } catch {}
  }
}));
ipcMain.on('lifeos:duckies-media-seek', safeListener((event, seconds) => {
  assertDuckiesWindow(event);
  if (!duckiesAudioMediaProcess || typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return;
  try { duckiesAudioMediaProcess.stdin?.write(`seek ${seconds.toFixed(2)}\r\n`); } catch {}
}));
ipcMain.on('lifeos:duckies-set-volume', safeListener((event, level) => {
  assertDuckiesWindow(event);
  if (!duckiesAudioMediaProcess || typeof level !== 'number' || isNaN(level)) return;
  const scalar = Math.max(0, Math.min(1, level > 1 ? level / 100 : level));
  try { duckiesAudioMediaProcess.stdin?.write(`setVolume ${scalar.toFixed(3)}\r\n`); } catch {}
}));
ipcMain.on('lifeos:notify', safeListener((event, input) => {
  assertDuckiesRenderer(event);
  if (!input || typeof input.title !== 'string') throw new Error('Invalid notification');
  showDesktopNotification(input.title, typeof input.body === 'string' ? input.body : '', input.tone);
}));
const toastActions = new Map();
function registerToastAction(action) {
  if (!action) return undefined;
  const id = randomBytes(16).toString('hex');
  if (toastActions.size >= 32) toastActions.delete(toastActions.keys().next().value);
  toastActions.set(id, { action, expires: Date.now() + 60_000 });
  return id;
}
ipcMain.handle('lifeos:duckies-open-toast', async (event, id) => {
  assertDuckiesWindow(event);
  if (typeof id !== 'string') return false;
  const entry = toastActions.get(id);
  toastActions.delete(id);
  if (!entry || entry.expires < Date.now()) return false;
  try { await entry.action(); return true; } catch { return false; }
});

function discordToastLink(xml) {
  const launch = xml?.match(/<toast\b[^>]*\slaunch\s*=\s*(["'])([^"']+)\1/i)?.[2];
  const channel = launch?.match(/^(?:discord:\/\/-|https:\/\/discord\.com)\/channels\/(@me|\d{16,22})\/(\d{16,22})(?:\/(\d{16,22}))?\/?$/);
  if (!channel) return undefined;
  return `discord://-/channels/${channel.slice(1).filter(Boolean).join('/')}`;
}

function windowsToastAction(item, link) {
  if (link) return () => shell.openExternal(link);
  if (typeof item.appId !== 'string' || !/^[a-z0-9][a-z0-9_.!-]{0,159}$/i.test(item.appId)) return undefined;
  // ponytail: WinRT does not expose foreign-app activation; fall back to the registered app, not a guessed message URL.
  return () => new Promise((resolve, reject) => {
    const child = spawn('explorer.exe', [`shell:AppsFolder\\${item.appId}`], { windowsHide: true, stdio: 'ignore' });
    child.once('spawn', resolve);
    child.once('error', reject);
  });
}

// Mirrors every Windows toast (any app) into the island via the built-in WinRT notification listener.
// The OS still shows its own corner toast: Windows has no public API to suppress other apps' toasts.
// WinRT hides toast XML. Match the exact toast before using any activation data.
function discordToastXml(id, appId) {
  if (!Number.isInteger(id) || typeof appId !== 'string') return undefined;
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Notifications', 'wpndatabase.db'), { readOnly: true });
    try {
      const row = db.prepare("SELECT n.Payload FROM Notification n JOIN NotificationHandler h ON h.RecordId = n.HandlerId WHERE n.Id = ? AND h.PrimaryId = ? AND n.Type = 'toast'").get(id, appId);
      return row?.Payload ? Buffer.from(row.Payload).toString('utf8') : undefined;
    } finally { db.close(); }
  } catch { return undefined; }
}

function discordAvatar(username) {
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Notifications', 'wpndatabase.db'), { readOnly: true });
    try {
      const rows = db.prepare("SELECT n.Payload FROM Notification n JOIN NotificationHandler h ON h.RecordId = n.HandlerId WHERE h.PrimaryId LIKE '%Discord%' AND n.Type = 'toast' AND n.Payload IS NOT NULL ORDER BY n.ArrivalTime DESC LIMIT 20").all();
      const escaped = username.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const xml = rows.map(row => Buffer.from(row.Payload).toString('utf8')).find(text => text.includes(`<text>${escaped}</text>`));
      const src = xml?.match(/<image[^>]*\ssrc="([^"]+)"/)?.[1];
      if (!src) return undefined;
      // Only read PNGs Discord dropped in the user's temp folder; never follow arbitrary paths from a payload.
      const file = path.resolve(src);
      const temp = path.resolve(app.getPath('temp'));
      if (path.dirname(file).toLowerCase() !== temp.toLowerCase() || path.extname(file).toLowerCase() !== '.png') return undefined;
      const data = fs.readFileSync(file);
      return data.length <= 512 * 1024 ? `data:image/png;base64,${data.toString('base64')}` : undefined;
    } finally { db.close(); }
  } catch { return undefined; }
}
function dispatchToast(item) {
  if (item?.type !== 'toast' || !duckiesWindow || duckiesWindow.isDestroyed() || !readDuckiesSettings().notifications) return;
  if (item.app) knownNotificationApps.add(String(item.app).slice(0, 80));
  if (!duckiesAllows(String(item.app || 'Windows'))) return;
  if (item.appId && readDuckiesSettings().hideWindowsBanners !== false) {
    const key = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings\\${item.appId}`;
    if (!suppressedBannerKeys.has(key)) {
      setRegistryShowBanner(key, 0);
      suppressedBannerKeys.add(key);
    }
  }
  const title = String(item.title || item.app || 'Windows').slice(0, 80);
  const discord = /^com\.squirrel\.Discord(?:PTB|Canary)?\.Discord(?:PTB|Canary)?$/i.test(item.appId);
  const link = discord ? discordToastLink(discordToastXml(item.id, item.appId)) : undefined;
  const actionId = registerToastAction(windowsToastAction(item, link));
  if (item.app === 'Discord') {
    // Discord: avatar + username + "N New Messages", like its own toast.
    duckiesWindow.webContents.send('lifeos:duckies-toast', { title, body: String(item.body || '').slice(0, 160), tone: 'discord', image: discordAvatar(title), actionId });
    return;
  }
  const body = [item.app && item.app !== title ? item.app : '', String(item.body || '')].filter(Boolean).join(' · ').slice(0, 160);
  duckiesWindow.webContents.send('lifeos:duckies-toast', { title, body, tone: 'blue', actionId });
}

let duckiesAudioMediaProcess;
let lastAudioMediaState = { volume: null, media: null };
let helperRetry;
let helperFailures = 0;
let mediaAnchorMs = 0;
let notificationMode;
function getDuckiesState() {
  const { volume, media } = lastAudioMediaState;
  if (media?.status !== 'Playing' || !mediaAnchorMs) return lastAudioMediaState;
  const pos = media.position + Math.max(0, Date.now() - mediaAnchorMs) / 1000;
  return { volume, media: { ...media, position: media.duration > 0 ? Math.min(media.duration, pos) : pos } };
}
function reduceArt(base64) {
  if (!base64 || base64.length > 2800000) return '';
  try {
    const img = require('electron').nativeImage.createFromBuffer(Buffer.from(base64, 'base64'));
    if (img.isEmpty()) return '';
    const {width,height}=img.getSize();
    if (!width || !height || width > 4096 || height > 4096) return '';
    const sample = img.resize({ width: 16, height: 16 }).toBitmap();
    for (let i = 0; i < sample.length; i += 4) {
      if (Math.abs(sample[i]-sample[i+1]) > 12 || Math.abs(sample[i+1]-sample[i+2]) > 12) {
        const thumb = Math.max(width,height) > 256 ? img.resize(width >= height ? {width:256} : {height:256}) : img;
        return 'data:image/jpeg;base64,' + thumb.toJPEG(85).toString('base64');
      }
    }
  } catch {}
  return '';
}
function dispatchNative(item) {
  if (!item || !duckiesWindow || duckiesWindow.isDestroyed()) return;
  if (item.type === 'status') {
    if (item.component === 'notifications') {
      if (notificationMode === item.status) return;
      notificationMode = item.status;
      // Never leave native banners hidden when the listener can't receive events.
      if (['denied','unavailable','unspecified'].includes(item.status)) {
        syncWindowsNotificationBanners({ enabled: false });
      } else if (['events','fallback'].includes(item.status)) syncWindowsNotificationBanners(readDuckiesSettings());
    }
    return;
  }
  if (item.type === 'toast') return dispatchToast(item);
  if (item.type === 'volume') {
    lastAudioMediaState.volume = item;
    duckiesWindow.webContents.send('lifeos:duckies-volume', item);
  } else if (item.type === 'media') {
    const previous = lastAudioMediaState.media;
    const thumb = typeof item.cover === 'string' ? reduceArt(item.cover)
      : item.title && previous?.title === item.title && previous?.artist === item.artist ? previous.thumbnail : '';
    delete item.cover;
    item.thumbnail = thumb;
    mediaAnchorMs = Date.now();
    lastAudioMediaState.media = item;
    duckiesWindow.webContents.send('lifeos:duckies-media', item);
  }
}
function updateDuckiesListener() {
  const enabled = readDuckiesSettings().notifications;
  if (!enabled) toastActions.clear();
  if (!enabled) notificationMode = 'off';
  duckiesAudioMediaProcess?.stdin?.write?.(enabled ? 'notifications 1\n' : 'notifications 0\n');
}
function startDuckiesAudioMedia() {
  if (process.platform !== 'win32' || duckiesAudioMediaProcess || quitting || !readDuckiesSettings().enabled) return;
  clearTimeout(helperRetry);
  const args = readDuckiesSettings().notifications ? ['--notifications'] : [];
  const started = Date.now();
  let child;
  function failed() {
    if (child && duckiesAudioMediaProcess !== child) return;
    duckiesAudioMediaProcess = undefined;
    if (quitting || !duckiesWindow || !readDuckiesSettings().enabled) return;
    notificationMode = undefined;
    syncWindowsNotificationBanners({ enabled: false });
    if (Date.now() - started > 60000) helperFailures = 0;
    helperRetry = setTimeout(startDuckiesAudioMedia, Math.min(60000, 1500 * 2 ** Math.min(6,helperFailures++)));
    helperRetry.unref?.();
  }
  try {
    child = spawn(path.join(process.resourcesPath, 'DuckiesHelper.exe'), args,
      { windowsHide: true, stdio: ['pipe','pipe','ignore'] });
  } catch { failed(); return; }
  duckiesAudioMediaProcess = child;
  child.once('error', failed);
  child.once('exit', failed);
  child.stdin?.on?.('error', () => {});
  child.stdout.setEncoding?.('utf8');
  let rest = '';
  child.stdout.on('data', chunk => {
    if (child !== duckiesAudioMediaProcess) return;
    const parts = (rest + chunk).split(/\r?\n/);
    rest = parts.pop();
    if (rest.length > 3200000) { child.kill(); return; }
    for (const part of parts) {
      if (!part) continue;
      try { dispatchNative(JSON.parse(part)); } catch { console.warn('Duckies helper message skipped'); }
    }
  });
}
function stopDuckiesAudioMedia() {
  clearTimeout(helperRetry);
  clearTimeout(duckiesRecoverTimer);
  const child = duckiesAudioMediaProcess;
  duckiesAudioMediaProcess = undefined;
  if (child) {
    if (child.stdin?.end) {
      child.stdin.end('exit\n');
      const guard = setTimeout(() => { if (child.exitCode == null) child.kill(); }, 2500);
      child.once('exit', () => clearTimeout(guard));
      guard.unref?.();
    } else child.kill();
  }
  helperFailures = 0;
  notificationMode = undefined;
  lastAudioMediaState = { volume: null, media: null };
  mediaAnchorMs = 0;
  toastActions.clear();
  if (duckiesWatchdog) { clearInterval(duckiesWatchdog); duckiesWatchdog = undefined; }
}


function closeDuckiesWindow() {
  if (duckiesWindow && !duckiesWindow.isDestroyed()) duckiesWindow.close();
  duckiesWindow = undefined;
  stopDuckiesAudioMedia();
}
function resizeDuckies(height, width) {
  if (!duckiesWindow || duckiesWindow.isDestroyed()) return;
  if (!Number.isInteger(height) || !Number.isInteger(width) || height < 32 || height > 480 || width < 60 || width > 900) throw new Error('Invalid Duckies bounds');
  const { width: screenWidth } = require('electron').screen.getPrimaryDisplay().workAreaSize;
  duckiesWindow.setBounds({ x: Math.round((screenWidth - width) / 2), y: 8, width, height });
}
function createDuckiesWindow() {
  if (!app.isPackaged || !readDuckiesSettings().enabled || (duckiesWindow && !duckiesWindow.isDestroyed())) return;
  const { screen } = require('electron');
  const { width, height } = duckiesCanvas;
  const screenWidth = screen.getPrimaryDisplay().workAreaSize.width;
  const pad = 18;
  // Initial clip matches idle pill: centered 160x36 at y=0 (no padding here; renderer expands on mount)
  const idleWidth = 160;
  const idleHeight = 36;
  const idleX = Math.round((width - idleWidth) / 2);
  // Fixed canvas clipped to the pill with setShape (see lifeos:duckies-shape).
  duckiesWindow = new BrowserWindow({ width, height, x: Math.round((screenWidth - width) / 2), y: 8, frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, resizable: false, movable: false, focusable: true, hasShadow: false, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: true } });
  duckiesWindow.setShape([{ x: idleX, y: 0, width: idleWidth, height: idleHeight }]);
  duckiesWindow.setAlwaysOnTop(true, 'floating');
  duckiesWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  duckiesWindow.on('closed', () => { duckiesWindow = undefined; stopDuckiesAudioMedia(); });
  // Self-heal: a crashed renderer or failed load used to leave the island blank until Life OS restarted.
  const contents = duckiesWindow.webContents;
  contents.on?.('render-process-gone', () => recoverDuckies('renderer gone'));
  contents.on?.('did-fail-load', (_event, code, _desc, _url, isMainFrame) => { if (isMainFrame && code !== -3) recoverDuckies(`load failed ${code}`); });
  contents.on?.('unresponsive', () => recoverDuckies('unresponsive'));
  duckiesWindow.loadURL(`http://127.0.0.1:${port}/duckies`).catch(console.error);
  startDuckiesAudioMedia();
  startDuckiesWatchdog();
}
let duckiesRecoverTimer;
function recoverDuckies(reason) {
  console.warn('[Duckies] recovering:', reason);
  clearTimeout(duckiesRecoverTimer);
  duckiesRecoverTimer = setTimeout(() => {
    if (duckiesWindow && !duckiesWindow.isDestroyed()) { duckiesWindow.removeAllListeners?.('closed'); duckiesWindow.destroy?.(); }
    duckiesWindow = undefined;
    if (!quitting && readDuckiesSettings().enabled) createDuckiesWindow();
  }, 1500);
}
// Re-center after monitor/resolution changes and re-assert topmost after sleep, lock or another app going topmost.
function reassertDuckies() {
  if (quitting || !readDuckiesSettings().enabled) return;
  if (!duckiesWindow || duckiesWindow.isDestroyed()) { createDuckiesWindow(); return; }
  // Move only when off-centre: re-setting bounds on a transparent window repaints it blank (blink).
  const bounds = duckiesWindow.getBounds();
  const screenWidth = require('electron').screen.getPrimaryDisplay().workAreaSize.width;
  const x = Math.round((screenWidth - bounds.width) / 2);
  if (bounds.x !== x || bounds.y !== 8) duckiesWindow.setBounds({ ...bounds, x, y: 8 });
  duckiesWindow.setAlwaysOnTop(true, 'floating');
  if (!duckiesWindow.isVisible?.()) duckiesWindow.showInactive?.();
  duckiesWindow.moveTop?.();
  // Liveness ping: Chromium only reports 'unresponsive' when input is queued, which the island rarely gets.
  const contents = duckiesWindow.webContents;
  if (!contents.executeJavaScript || contents.isLoading?.()) return;
  const timer = setTimeout(() => recoverDuckies('ping timeout'), 8000);
  contents.executeJavaScript('1', true).then(() => clearTimeout(timer), () => {});
}
let duckiesWatchdog, monitorsBound = false;
function startDuckiesWatchdog() {
  if (duckiesWatchdog) return;
  if (!monitorsBound) {
    monitorsBound = true;
    const { screen, powerMonitor } = require('electron');
    for (const event of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on?.(event, () => setTimeout(reassertDuckies, 500));
    for (const event of ['resume', 'unlock-screen']) powerMonitor?.on?.(event, () => setTimeout(reassertDuckies, 1500));
    powerMonitor?.on?.('resume', () => duckiesAudioMediaProcess?.stdin?.write?.('refresh\n'));
  }
  duckiesWatchdog = setInterval(reassertDuckies, 30000);
  duckiesWatchdog.unref?.();
}

const port = Number(process.env.PORT || 63027);
const loginItemOptions = { path: process.execPath, args: ['--hidden'] };

function showWindow() {
  startHidden = false;
  if (!initialized) return;
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow().catch(console.error);
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function configureStartup() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  try {
    const userData = app.getPath('userData');
    const marker = path.join(userData, 'desktop-startup-configured');
    fs.mkdirSync(userData, { recursive: true });
    // The registry holds the choice; this marker prevents resetting a user's opt-out.
    if (fs.existsSync(marker)) return;
    app.setLoginItemSettings({ ...loginItemOptions, openAtLogin: true });
    fs.writeFileSync(marker, '1');
  } catch (error) {
    if (error.code !== 'EEXIST') console.error('Startup configuration failed:', error);
  }
}

function updateTrayMenu() {
  const supportsStartup = process.platform === 'win32' && app.isPackaged;
  const settings = supportsStartup ? app.getLoginItemSettings(loginItemOptions) : null;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Buka Life OS', click: showWindow },
    ...(supportsStartup ? [{
      label: 'Mulai bersama Windows',
      type: 'checkbox',
      checked: settings.openAtLogin && settings.executableWillLaunchAtLogin,
      click: (item) => {
        try {
          app.setLoginItemSettings({ ...loginItemOptions, openAtLogin: item.checked, enabled: item.checked });
        } catch (error) {
          console.error('Startup configuration failed:', error);
          dialog.showErrorBox('Life OS', 'Pengaturan startup gagal disimpan. Coba lagi.');
        }
        updateTrayMenu();
      },
    }] : []),
    { type: 'separator' },
    { label: 'Keluar', click: () => app.quit() },
  ]));
}

async function createTray() {
  try {
    tray = new Tray(await app.getFileIcon(process.execPath));
    tray.setToolTip('Life OS');
    tray.on('click', showWindow);
    tray.on('right-click', updateTrayMenu);
    updateTrayMenu();
  } catch (error) {
    console.error('Tray unavailable:', error);
    tray?.destroy();
    tray = undefined;
    startHidden = false;
  }
}

function stopServer() {
  serverProcess?.kill();
  serverProcess = undefined;
}

function assertLocalSender(event) {
  assertLocalWindow(event);
  if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) throw new Error('Secure storage unavailable');
}

function assertLocalWindow(event) {
  if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error('Untrusted frame');
  const origin = new URL(event.senderFrame.url).origin;
  if (origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) {
    throw new Error('Untrusted window');
  }
}

ipcMain.handle('lifeos:get-version', (event) => {
  assertLocalWindow(event);
  return app.getVersion();
});

let updateState = { status: 'idle' };
let updateCheck;
let updateDownload;
function setUpdateState(state) {
  updateState = state;
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('lifeos:update-state', state);
}
function updateError(error) {
  console.error('Auto-update failed:', error);
  const message = String(error?.message || error);
  const code = /404|latest\.yml|ERR_UPDATER_(CHANNEL_FILE_NOT_FOUND|NO_PUBLISHED_VERSIONS|INVALID_RELEASE_FEED)/i.test(message)
    ? 'release' : /ENOTFOUND|ETIMEDOUT|ECONN|ERR_INTERNET|ERR_NETWORK/i.test(message) ? 'network' : 'update';
  setUpdateState({ status: 'error', code });
}
function checkUpdates(updater) {
  if (['downloading', 'downloaded'].includes(updateState.status)) return Promise.resolve(updateState);
  if (!updateCheck) {
    updateCheck = updater.checkForUpdates().then(result => {
      result?.downloadPromise?.catch(updateError);
      return updateState;
    }).catch(error => {
      updateError(error);
      return updateState;
    }).finally(() => { updateCheck = undefined; });
  }
  return updateCheck;
}
ipcMain.handle('lifeos:update-status', event => {
  assertLocalWindow(event);
  return app.isPackaged ? updateState : { status: 'unsupported' };
});
ipcMain.handle('lifeos:check-for-updates', async event => {
  assertLocalWindow(event);
  const updater = configureAutoUpdater();
  return updater ? checkUpdates(updater) : { status: 'unsupported', version: app.getVersion() };
});
ipcMain.handle('lifeos:download-update', async event => {
  assertLocalWindow(event);
  const updater = configureAutoUpdater();
  if (!updater || updateState.status !== 'available') return updateState;
  if (!updateDownload) {
    setUpdateState({ ...updateState, status: 'downloading', percent: 0 });
    updateDownload = updater.downloadUpdate().catch(updateError).finally(() => { updateDownload = undefined; });
  }
  await updateDownload;
  return updateState;
});
ipcMain.handle('lifeos:install-update', event => {
  assertLocalWindow(event);
  if (updateState.status !== 'downloaded') throw new Error('Update is not ready');
  setImmediate(() => autoUpdater.quitAndInstall(false, true));
});

ipcMain.handle('lifeos:encrypt-ai-key', (event, value) => {
  assertLocalSender(event);
  if (typeof value !== 'string' || value.length > 512) throw new Error('Invalid API key');
  return safeStorage.encryptString(value).toString('base64');
});

ipcMain.handle('lifeos:decrypt-ai-key', (event, value) => {
  assertLocalSender(event);
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Invalid encrypted key');
  return safeStorage.decryptString(Buffer.from(value, 'base64'));
});

function waitForServer() {
  return new Promise((resolve, reject) => {
    serverProcess.once('error', reject);
    const deadline = Date.now() + 30_000;

    function check() {
      const request = http.get(`http://127.0.0.1:${port}`, (response) => {
        response.resume();
        resolve();
      });
      request.setTimeout(1000, () => request.destroy());

      request.on('error', () => {
        if (Date.now() >= deadline) {
          reject(new Error('The bundled Next.js server did not start in time.'));
          return;
        }

        setTimeout(check, 250);
      });
    }

    check();
  });
}

async function startProductionServer() {
  const serverDir = path.join(process.resourcesPath, 'app-server');
  let activityWatchOwner = {};
  try {
    activityWatchOwner = JSON.parse(fs.readFileSync(path.join(serverDir, 'activitywatch-owner.json'), 'utf8'));
  } catch {}
  serverProcess = spawn(process.execPath, [path.join(serverDir, 'server.js')], {
    cwd: serverDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      LIFE_OS_LOCAL_AI: '1',
      LIFE_OS_DESKTOP_ACTIVITY: '1',
      LIFE_OS_ACTIVITY_SECRET: activitySecret,
      LIFE_OS_ACTIVITY_PERMISSIONS: path.join(app.getPath('userData'), 'activitywatch-permissions.json'),
      HOSTNAME: '127.0.0.1',
      NODE_ENV: 'production',
      PORT: String(port),
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://vvwmtfzatvwcedxqmxtk.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ2d210ZnphdHZ3Y2VkeHFteHRrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1Njc2NzAsImV4cCI6MjA5NTE0MzY3MH0.KaBcN-VqOzoEUc5_HxgQ9U-qMhEAhBT0xeBJ9HxJWnM',
      ...(typeof activityWatchOwner.id === 'string' && activityWatchOwner.id.length <= 128 ? { ACTIVITYWATCH_OWNER_ID: activityWatchOwner.id } : {}),
      ...(typeof activityWatchOwner.email === 'string' && activityWatchOwner.email.length <= 320 ? { ACTIVITYWATCH_OWNER_EMAIL: activityWatchOwner.email } : {}),
    },
    stdio: 'ignore',
    windowsHide: true,
  });

  await waitForServer();
}

async function createWindow() {
  const state = readWindowState();
  const windowOptions = {
    width: Number.isInteger(state.width) && state.width >= 300 ? state.width : 1521,
    height: Number.isInteger(state.height) && state.height >= 200 ? state.height : 800,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  };

  if (Number.isInteger(state.x) && Number.isInteger(state.y)) {
    try {
      const { screen } = require('electron');
      const displays = screen?.getAllDisplays?.() || [];
      const isVisible = displays.some(display => {
        const { x, y, width, height } = display.workArea;
        return (
          state.x >= x - 50 &&
          state.y >= y - 50 &&
          state.x < x + width &&
          state.y < y + height
        );
      });
      if (isVisible) {
        windowOptions.x = state.x;
        windowOptions.y = state.y;
      }
    } catch {}
  }

  mainWindow = new BrowserWindow(windowOptions);

  if (state.isMaximized && typeof mainWindow.maximize === 'function') {
    mainWindow.maximize();
  }

  let saveTimer;
  const debouncedSave = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveWindowState, 300);
  };
  mainWindow.on('resize', debouncedSave);
  mainWindow.on('move', debouncedSave);
  mainWindow.on('maximize', saveWindowState);
  mainWindow.on('unmaximize', saveWindowState);

  mainWindow.on('close', (event) => {
    saveWindowState();
    if (!quitting && tray) {
      event.preventDefault();
      startHidden = true;
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => { mainWindow = undefined; });
  mainWindow.on('session-end', () => {
    saveWindowState();
    stopServer();
  });

  if (app.isPackaged) {
    try {
      if (!serverProcess) await startProductionServer();
      await mainWindow.loadURL(`http://127.0.0.1:${port}`);
    } catch (error) {
      console.error(error);
      const html = '<h1>Life OS failed to start</h1><p>Please reinstall the app and try again.</p>';
      await mainWindow.loadURL(`data:text/html,${encodeURIComponent(html)}`);
    }
  } else {
    await mainWindow.loadURL(`http://localhost:${port}`);
    if (!startHidden) mainWindow.webContents.openDevTools();
  }
  if (!startHidden) showWindow();
  openDuckiesIfEnabled();
}

function configureAutoUpdater() {
  if (!app.isPackaged) return;
  if (autoUpdater) return autoUpdater;

  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('error', updateError);
  autoUpdater.on('checking-for-update', () => setUpdateState({ status: 'checking' }));
  autoUpdater.on('update-not-available', () => setUpdateState({ status: 'current', version: app.getVersion() }));
  autoUpdater.on('download-progress', info => setUpdateState({ ...updateState, status: 'downloading', percent: Math.min(100, Math.max(0, info.percent || 0)) }));
  autoUpdater.on('update-available', (info) => {
    const version = info?.version || '';
    setUpdateState({ status: autoUpdater.autoDownload ? 'downloading' : 'available', version, percent: 0 });
    console.log('Update available:', version);
    showDesktopNotification('Life OS Update', version ? `Versi baru v${version} tersedia dan sedang diunduh di latar belakang.` : 'Versi baru tersedia dan sedang diunduh di latar belakang.', 'blue');
  });
  autoUpdater.on('update-downloaded', (info) => {
    const version = info?.version || '';
    setUpdateState({ status: 'downloaded', version, percent: 100 });
    console.log('Update downloaded:', version);
    if (Notification.isSupported()) {
      const notification = new Notification({
        title: 'Life OS Siap Diperbarui',
        body: version ? `Versi v${version} selesai diunduh. Klik di sini untuk me-restart dan memasang pembaruan sekarang.` : 'Pembaruan selesai diunduh. Klik di sini untuk me-restart dan memasang pembaruan sekarang.',
      });
      showDesktopNotification('Life OS Siap Diperbarui', version ? `Versi v${version} selesai diunduh. Klik di sini untuk me-restart dan memasang pembaruan sekarang.` : 'Pembaruan selesai diunduh. Klik di sini untuk me-restart dan memasang pembaruan sekarang.', 'blue', () => autoUpdater.quitAndInstall(false, true));
    }
    // Jika tidak diklik segera, pembaruan tetap terpasang otomatis saat aplikasi ditutup
  });
  void checkUpdates(autoUpdater);
  return autoUpdater;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (!argv.includes('--hidden')) showWindow();
  });
  app.whenReady().then(async () => {
    if (process.platform === 'win32') app.setAppUserModelId('com.lifeos.app');
    Menu.setApplicationMenu(null);
    configureStartup();
    await createTray();
    initialized = true;
    await createWindow();
    configureAutoUpdater();
  }).catch(console.error);
  app.on('activate', showWindow);
}

app.on('window-all-closed', () => {
  if (!tray && process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  quitting = true;
  saveWindowState();
  for (const key of suppressedBannerKeys) {
    try {
      const cp = require('node:child_process');
      if (typeof cp.execFileSync === 'function') {
        cp.execFileSync('reg.exe', ['add', key, '/v', 'ShowBanner', '/t', 'REG_DWORD', '/d', '1', '/f']);
      }
    } catch {}
  }
  suppressedBannerKeys.clear();
  stopDuckiesAudioMedia();
  stopServer();
});
