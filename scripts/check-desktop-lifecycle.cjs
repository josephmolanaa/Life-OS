const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn, spawnSync } = require('node:child_process');

const source = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.cjs'), 'utf8');
const tempDirs = [];
let lastNotification;
function tempDirectory(prefix) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(directory);
  return directory;
}

function launch({ args = [], packaged = true, userData = tempDirectory('lifeos-tray-'), lock = true, trayFailure = false, startupFailure = false, login = { openAtLogin: false, executableWillLaunchAtLogin: true } } = {}) {
  const app = new EventEmitter();
  const windows = [];
  const settingsCalls = [];
  const spawned = [];
  let clipboardReply = '{}';
  const setClipboardReply = value => { clipboardReply = value; };
  const errors = [];
  let quits = 0;
  let loginSettings = { ...login };
  let readyCalls = 0;

  Object.assign(app, {
    isPackaged: packaged,
    isReady: () => true,
    requestSingleInstanceLock: () => lock,
    whenReady: () => { readyCalls++; return Promise.resolve(); },
    getPath: () => userData,
    getVersion: () => '1.0.9',
    setAppUserModelId: () => {},
    setLoginItemSettings: (value) => {
      settingsCalls.push(value);
      if (startupFailure) { startupFailure = false; throw new Error('registry denied'); }
      loginSettings = { openAtLogin: value.openAtLogin, executableWillLaunchAtLogin: value.openAtLogin };
    },
    getLoginItemSettings: (options) => {
      assert.equal(JSON.stringify(options), JSON.stringify({ path: 'Life OS.exe', args: ['--hidden'] }));
      return loginSettings;
    },
    getFileIcon: async () => ({}),
    quit: () => { quits++; app.emit('before-quit'); },
  });

  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.visible = options.show;
      this.destroyed = false;
      this.webContents = {
        openDevTools: () => {},
        mainFrame: { url: 'http://127.0.0.1:63027' },
        send: (channel, state) => messages.push({ channel, state: JSON.parse(JSON.stringify(state)) }),
      };
      windows.push(this);
    }
    async loadURL() {}
    show() { this.visible = true; }
    hide() { this.visible = false; }
    focus() { this.focused = true; }
    restore() { this.minimized = false; }
    isMinimized() { return this.minimized; }
    isDestroyed() { return this.destroyed; }
    close() { this.destroyed = true; this.emit('closed'); }
    setBounds(bounds) { this.bounds = bounds; }
    getBounds() { return this.bounds || { x: this.options.x, y: this.options.y, width: this.options.width, height: this.options.height }; }
    setAlwaysOnTop() {}
    setVisibleOnAllWorkspaces() {}
    setIgnoreMouseEvents(ignore) { this.ignoreMouse = ignore; }
    setShape(rects) { this.shape = rects; }
  }
  class Tray extends EventEmitter {
    constructor() { super(); if (trayFailure) throw new Error('tray unavailable'); Tray.instance = this; }
    setToolTip(value) { this.tooltip = value; }
    setContextMenu(value) { this.contextMenu = value; }
    destroy() {}
  }

  const Menu = { setApplicationMenu() {}, buildFromTemplate: (template) => ({ template }) };
  const handlers = new Map();
  const listeners = new Map();
  const messages = [];
  const ipcMain = {
    handle: (channel, handler) => handlers.set(channel, handler),
    on: (channel, listener) => listeners.set(channel, listener),
  };
  class NotificationMock extends EventEmitter {
    constructor(options) { super(); this.options = options; lastNotification = this; }
    static isSupported() { return true; }
    show() {}
  }
  const openedExternal = [];
  const electron = {
    app, BrowserWindow, Tray, Menu, ipcMain, Notification: NotificationMock, dialog: { showErrorBox() {} }, safeStorage: { isEncryptionAvailable: () => true },
    shell: { openExternal: async url => { openedExternal.push(url); } },
    screen: { getPrimaryDisplay: () => ({ workAreaSize: { width: 1920, height: 1080 } }) },
  };
  const updater = new EventEmitter();
  updater.checkCalls = 0;
  updater.downloadCalls = 0;
  updater.installCalls = [];
  updater.checkForUpdates = () => { updater.checkCalls++; updater.emit('checking-for-update'); return Promise.resolve(); };
  updater.checkForUpdatesAndNotify = updater.checkForUpdates;
  updater.downloadUpdate = () => { updater.downloadCalls++; return Promise.resolve(); };
  updater.quitAndInstall = (...args) => { updater.installCalls.push(args); app.quit(); };
  const modules = {
    'node:crypto': require('node:crypto'),
    electron,
    'electron-updater': { autoUpdater: updater },
    'node:child_process': { spawn: (cmd, args = []) => {
      const child = new EventEmitter(); child.stdout = new EventEmitter(); child.kill = () => { child.killed = true; }; child.cmd = cmd; child.args = args;
      // The clipboard reader answers once and exits, like read-clipboard.ps1 after an Explorer "Copy".
      if (args.some(arg => String(arg).endsWith('read-clipboard.ps1'))) { setImmediate(() => { child.stdout.emit('data', clipboardReply); child.emit('exit', 0); }); return child; }
      if (cmd === 'explorer.exe') setImmediate(() => child.emit('spawn'));
      spawned.push(child);
      return child;
    } },
    'node:fs': fs,
    'node:http': { get: (_url, callback) => { queueMicrotask(() => callback({ resume() {} })); return { setTimeout() {}, on() {} }; } },
    'node:path': path,
    'node:sqlite': { DatabaseSync: class {
      prepare(sql) {
        return {
          get: (...args) => { sqliteQueries.push({ sql, args }); return sqliteRow; },
          all: () => [],
        };
      }
      close() {}
    } },
  };

  vm.runInNewContext(source, {
    require: (name) => modules[name],
    __dirname: path.join(__dirname, '..', 'electron'),
    process: { platform: 'win32', execPath: 'Life OS.exe', resourcesPath: 'resources', argv: ['Life OS.exe', ...args], env: {} },
    console: { error: (...values) => errors.push(values), warn() {}, log() {} },
    Buffer, URL, setTimeout, clearTimeout, setImmediate, Date, setInterval, clearInterval,
  }, { filename: 'electron/main.cjs' });

  let sqliteRow = undefined;
  const sqliteQueries = [];
  return { app, windows, settingsCalls, spawned, setClipboardReply, errors, updater, handlers, listeners, messages, openedExternal, sqliteQueries, setSqliteRow: (row) => { sqliteRow = row; }, get quits() { return quits; }, get readyCalls() { return readyCalls; }, userData, get tray() { return Tray.instance; } };
}


async function settle() { await new Promise((resolve) => setTimeout(resolve, 10)); }
function menuItem(tray, label) { return tray.contextMenu.template.find((item) => item.label === label); }

async function checkUpdater() {
  const desktop = launch();
  await settle();
  const { updater, handlers, messages } = desktop;
  const sender = desktop.windows[0].webContents;
  const event = { sender, senderFrame: sender.mainFrame };
  const invoke = (channel, input = event) => Promise.resolve().then(() => handlers.get(`lifeos:${channel}`)(input));
  const status = () => invoke('update-status');
  const expectState = async expected => {
    assert.deepEqual(JSON.parse(JSON.stringify(await status())), expected);
    assert.deepEqual(messages.at(-1), { channel: 'lifeos:update-state', state: expected });
  };
  assert.equal(updater.checkCalls, 1, 'startup must check once');
  await expectState({ status: 'checking' });
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.equal(updater.allowPrerelease, false);
  assert.equal(await invoke('get-version'), '1.0.9');

  for (const channel of ['get-version', 'update-status', 'check-for-updates', 'download-update', 'install-update']) {
    await assert.rejects(invoke(channel, { sender: {}, senderFrame: sender.mainFrame }), /Untrusted frame/, channel);
    await assert.rejects(invoke(channel, { sender, senderFrame: { url: sender.mainFrame.url } }), /Untrusted frame/, channel);
    sender.mainFrame.url = 'https://evil.example';
    await assert.rejects(invoke(channel), /Untrusted window/, channel);
    sender.mainFrame.url = 'http://127.0.0.1:63028';
    await assert.rejects(invoke(channel), /Untrusted window/, channel);
    sender.mainFrame.url = 'http://127.0.0.1:63027';
  }
  assert.equal(updater.checkCalls, 1, 'untrusted requests must have no updater side effects');
  assert.equal(updater.downloadCalls, 0);
  await assert.rejects(invoke('install-update'), /not ready/);
  assert.equal(updater.installCalls.length, 0);
  updater.emit('update-not-available');
  await expectState({ status: 'current', version: '1.0.9' });
  await invoke('download-update');
  assert.equal(updater.downloadCalls, 0, 'no download without an available update');

  let finishCheck;
  updater.checkForUpdates = () => {
    updater.checkCalls++;
    updater.emit('checking-for-update');
    return new Promise(resolve => { finishCheck = resolve; });
  };
  const check1 = invoke('check-for-updates');
  const check2 = invoke('check-for-updates');
  await settle();
  assert.equal(updater.checkCalls, 2, 'concurrent manual checks must share one request');
  await expectState({ status: 'checking' });
  updater.emit('update-available', { version: '1.1.0' });
  await expectState({ status: 'downloading', version: '1.1.0', percent: 0 });
  await invoke('download-update');
  assert.equal(updater.downloadCalls, 0, 'auto-download must not be duplicated before the first progress event');
  finishCheck();
  await Promise.all([check1, check2]);
  await invoke('check-for-updates');
  assert.equal(updater.checkCalls, 2, 'checking must not interrupt a download');
  for (const [percent, expected] of [[42.5, 42.5], [-10, 0], [150, 100]]) {
    updater.emit('download-progress', { percent, bytesPerSecond: 999 });
    await expectState({ status: 'downloading', version: '1.1.0', percent: expected });
  }
  await assert.rejects(invoke('install-update'), /not ready/);

  updater.autoDownload = false;
  updater.emit('update-available', { version: '1.1.0' });
  await expectState({ status: 'available', version: '1.1.0', percent: 0 });
  let finishDownload;
  updater.downloadUpdate = () => { updater.downloadCalls++; return new Promise(resolve => { finishDownload = resolve; }); };
  const download1 = invoke('download-update');
  const download2 = invoke('download-update');
  await settle();
  assert.equal(updater.downloadCalls, 1, 'concurrent manual downloads must share one request');
  await expectState({ status: 'downloading', version: '1.1.0', percent: 0 });
  updater.emit('update-downloaded', { version: '1.1.0' });
  finishDownload();
  await Promise.all([download1, download2]);
  await expectState({ status: 'downloaded', version: '1.1.0', percent: 100 });
  await invoke('download-update');
  await invoke('check-for-updates');
  assert.equal(updater.downloadCalls, 1, 'downloaded updates must not download again');
  assert.equal(updater.checkCalls, 2);
  await invoke('install-update');
  await settle();
  assert.deepEqual(updater.installCalls, [[false, true]]);
  assert.equal(desktop.spawned[0].killed, true);

  for (const [message, code] of [
    ['404 latest.yml https://private.example/token', 'release'],
    ['ERR_UPDATER_NO_PUBLISHED_VERSIONS', 'release'],
    ['ENOTFOUND private.example', 'network'],
    ['ETIMEDOUT private.example', 'network'],
    ['signature failed C:\\private\\secret', 'update'],
  ]) {
    updater.emit('error', new Error(message));
    await expectState({ status: 'error', code });
  }
  updater.checkForUpdates = () => Promise.reject(new Error('ECONNRESET private detail'));
  assert.equal((await invoke('check-for-updates')).code, 'network');
  updater.checkForUpdates = () => Promise.resolve({ downloadPromise: Promise.reject(new Error('404 latest.yml')) });
  await invoke('check-for-updates');
  await settle();
  await expectState({ status: 'error', code: 'release' });
  updater.emit('update-available', { version: '1.1.0' });
  updater.downloadUpdate = () => Promise.reject(new Error('signature mismatch private detail'));
  await invoke('download-update');
  await expectState({ status: 'error', code: 'update' });
  updater.checkForUpdates = () => { updater.emit('update-not-available'); return Promise.resolve(); };
  await invoke('check-for-updates');
  await expectState({ status: 'current', version: '1.0.9' });
  assert.equal(updater.listenerCount('error'), 1, 'repeated IPC must not register duplicate listeners');
  desktop.windows[0].destroyed = true;
  const count = messages.length;
  updater.emit('checking-for-update');
  assert.equal(messages.length, count, 'destroyed windows must not receive events');

  const dev = launch({ packaged: false });
  await settle();
  const devSender = dev.windows[0].webContents;
  const devEvent = { sender: devSender, senderFrame: devSender.mainFrame };
  for (const channel of ['update-status', 'check-for-updates']) {
    assert.equal((await dev.handlers.get(`lifeos:${channel}`)(devEvent)).status, 'unsupported');
  }
  assert.equal(dev.updater.checkCalls, 0);

  const exposed = {};
  const renderer = new EventEmitter();
  const calls = [];
  renderer.invoke = channel => { calls.push(channel); return Promise.resolve(channel); };
  const sent = [];
  renderer.send = (channel, payload) => sent.push([channel, payload]);
  const mainWorld = [];
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'electron', 'preload.cjs'), 'utf8'), {
    require: () => ({ ipcRenderer: renderer, contextBridge: { exposeInMainWorld: (name, api) => { exposed[name] = api; }, executeInMainWorld: script => mainWorld.push(script) } }),
  });
  // Page-world shim: `new Notification()` becomes an island toast instead of a corner OS toast.
  const page = { Notification: function Native() {}, lifeOsNotify: exposed.lifeOsNotify };
  vm.runInNewContext(`(${mainWorld[0].func})()`, { window: page, EventTarget, Promise });
  assert.equal(page.Notification.permission, 'granted');
  new page.Notification('Life OS', { body: 'Notifications enabled!' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'lifeos:notify');
  assert.deepEqual(JSON.parse(JSON.stringify(sent[0][1])), { title: 'Life OS', body: 'Notifications enabled!' });
  const duckiesApi = exposed.lifeOsDuckies;
  assert.ok(duckiesApi && typeof duckiesApi.getSettings === 'function');
  assert.ok(typeof duckiesApi.setSettings === 'function');
  assert.ok(typeof duckiesApi.resize === 'function');
  assert.ok(typeof duckiesApi.onVolumeChange === 'function');
  assert.ok(typeof duckiesApi.onMediaChange === 'function');
  assert.ok(typeof duckiesApi.mediaControl === 'function');
  assert.ok(typeof duckiesApi.setVolume === 'function');
  assert.ok(typeof duckiesApi.getAudioMedia === 'function');

  const duckiesDesktop = launch();
  await settle();
  const duckiesEvent = { sender: duckiesDesktop.windows[0].webContents, senderFrame: duckiesDesktop.windows[0].webContents.mainFrame };
  const duckiesInvoke = (channel, payload) => duckiesDesktop.handlers.get(`lifeos:${channel}`)(duckiesEvent, payload);
  assert.deepEqual(JSON.parse(JSON.stringify(await duckiesInvoke('duckies-settings'))), { enabled: false, notifications: false, sound: false });
  assert.equal(duckiesDesktop.windows.length, 1);
  const updatedSettings = await duckiesInvoke('duckies-set-settings', { enabled: true, notifications: true, sound: false });
  assert.deepEqual(JSON.parse(JSON.stringify(updatedSettings)), { enabled: true, notifications: true, sound: false });
  assert.equal(duckiesDesktop.windows.length, 2);
  const notch = duckiesDesktop.windows[1];
  const notchEvent = { sender: notch.webContents, senderFrame: notch.webContents.mainFrame };
  duckiesDesktop.listeners.get('lifeos:duckies-resize')(notchEvent, { height: 190, width: 640 });
  assert.deepEqual(JSON.parse(JSON.stringify(notch.bounds)), { x: 640, y: 8, width: 640, height: 190 });
  assert.ok(typeof duckiesApi.onSettings === 'function');
  // Fixed canvas clipped to the pill: the window never resizes, and only the pill area is visible/clickable.
  assert.equal(notch.options.width, 600);
  assert.equal(notch.options.height, 260);
  assert.equal(notch.ignoreMouse, undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(notch.shape)), [{ x: 220, y: 0, width: 160, height: 36 }]);
  duckiesDesktop.listeners.get('lifeos:duckies-shape')(notchEvent, { x: 200, y: 0, width: 200, height: 60 });
  assert.deepEqual(JSON.parse(JSON.stringify(notch.shape)), [{ x: 200, y: 0, width: 200, height: 60 }]);
  assert.doesNotThrow(() => duckiesDesktop.listeners.get('lifeos:duckies-shape')({ sender: {}, senderFrame: {} }, { x: 0, y: 0, width: 10, height: 10 }));
  assert.doesNotThrow(() => duckiesDesktop.listeners.get('lifeos:duckies-shape')(notchEvent, { x: 0, y: 0, width: 900, height: 10 }));
  assert.doesNotThrow(() => duckiesDesktop.listeners.get('lifeos:duckies-shape')(notchEvent, { x: 1.5, y: 0, width: 10, height: 10 }));
  assert.throws(() => duckiesDesktop.handlers.get('lifeos:duckies-set-settings')(duckiesEvent, { enabled: 'yes' }), /Invalid Duckies settings/);
  // Notification allow-list: validated, de-duplicated, offered back through known-apps.
  assert.throws(() => duckiesDesktop.handlers.get('lifeos:duckies-set-settings')(duckiesEvent, { enabled: true, notifications: true, sound: false, allowedApps: [42] }), /Invalid Duckies settings/);
  const filtered = await duckiesInvoke('duckies-set-settings', { enabled: true, notifications: true, sound: false, allowedApps: ['Discord', 'Discord', 'Life OS'] });
  assert.deepEqual(JSON.parse(JSON.stringify(filtered)).allowedApps, ['Discord', 'Life OS']);
  const knownApps = await duckiesInvoke('duckies-known-apps');
  assert.ok(knownApps.includes('Discord') && knownApps.includes('Life OS'));
  await duckiesInvoke('duckies-set-settings', { enabled: true, notifications: true, sound: false });
  assert.throws(() => duckiesDesktop.handlers.get('lifeos:duckies-set-settings')({ sender: {}, senderFrame: {} }, { enabled: false, notifications: false, sound: false }), /Untrusted frame/);
  assert.doesNotThrow(() => duckiesDesktop.listeners.get('lifeos:duckies-resize')(notchEvent, { height: 10, width: 640 }));
  // Shelf paste reads the OS clipboard in main: file name + size only, never contents.
  const readClip = () => duckiesDesktop.handlers.get('lifeos:duckies-clipboard')(notchEvent).then(value => JSON.parse(JSON.stringify(value)));
  duckiesDesktop.setClipboardReply('{"files":{"name":"report.pdf","size":2048}}');
  assert.deepEqual(await readClip(), { files: [{ name: 'report.pdf', size: 2048 }] });
  duckiesDesktop.setClipboardReply('{"image":{"size":305,"preview":"javascript:alert(1)"}}');
  assert.deepEqual(await readClip(), {}, 'non-PNG previews are dropped');
  duckiesDesktop.setClipboardReply('not json');
  assert.deepEqual(await readClip(), {});
  await assert.rejects(() => duckiesDesktop.handlers.get('lifeos:duckies-clipboard')(duckiesEvent), /Untrusted frame/);
  // Desktop notifications drop into the island while Duckies notifications are on.
  const toasts = () => duckiesDesktop.messages.filter(m => m.channel === 'lifeos:duckies-toast').map(m => m.state);
  duckiesDesktop.listeners.get('lifeos:notify')(duckiesEvent, { title: 'Reminder', body: 'Drink water', tone: 'evil' });
  assert.deepEqual(toasts(), [{ title: 'Reminder', body: 'Drink water', tone: 'green' }]);
  // Toast click actions are validated and invoked through main, not the renderer.
  await assert.rejects(() => duckiesDesktop.handlers.get('lifeos:duckies-open-toast')({ sender: {}, senderFrame: {} }, 'x'), /Untrusted frame/);
  assert.equal(await duckiesDesktop.handlers.get('lifeos:duckies-open-toast')(notchEvent, 'missing'), false);
  assert.equal(await duckiesDesktop.handlers.get('lifeos:duckies-open-toast')(notchEvent, null), false);
  // Windows toast listener (spawned[1]) -> Discord link in wpndatabase -> click opens the deep link.
  const toastProcess = duckiesDesktop.spawned[1];
  assert.deepEqual(JSON.parse(JSON.stringify(await duckiesDesktop.handlers.get('lifeos:duckies-get-audio-media')(notchEvent))), { volume: null, media: null });
  assert.equal(path.basename(toastProcess.cmd), 'DuckiesHelper.exe');
  assert.deepEqual(Array.from(toastProcess.args), ['--notifications']);
  const writes = [];
  toastProcess.stdin = { write: s => writes.push(s) };
  toastProcess.stdout.emit('data', '{"type":"vol');
  toastProcess.stdout.emit('data', 'ume","level":36,"initial":true}\r\n{"type":"media","title":"Test","status":"Paused","position":2}\n');
  const state = await duckiesDesktop.handlers.get('lifeos:duckies-get-audio-media')(notchEvent);
  assert.equal(state.volume.level,36);
  assert.equal(state.media.title,'Test');
  await duckiesInvoke('duckies-set-settings', {enabled:true,notifications:false,sound:false});
  assert.equal(writes.at(-1),'notifications 0\n');
  await duckiesInvoke('duckies-set-settings', {enabled:true,notifications:true,sound:false});
  assert.equal(writes.at(-1),'notifications 1\n');
  duckiesDesktop.listeners.get('lifeos:duckies-media-control')(notchEvent,'next');
  assert.equal(writes.at(-1),'next\r\n');
  duckiesDesktop.listeners.get('lifeos:duckies-media-seek')(notchEvent,22);
  assert.equal(writes.at(-1),'seek 22.00\r\n');
  duckiesDesktop.listeners.get('lifeos:duckies-set-volume')(notchEvent,53);
  assert.equal(writes.at(-1),'setVolume 0.530\r\n');

  duckiesDesktop.setSqliteRow({ Payload: Buffer.from('<toast launch="https://discord.com/channels/123456789012345678/234567890123456789/345678901234567890"/>') });
  toastProcess.stdout.emit('data', JSON.stringify({ type: 'toast', id: 7, app: 'Discord', appId: 'com.squirrel.Discord.Discord', title: 'Alice', body: 'hi' }) + '\n');
  await settle();
  const discordToast = toasts().at(-1);
  assert.equal(discordToast.tone, 'discord');
  assert.ok(discordToast.actionId);
  assert.equal(await duckiesDesktop.handlers.get('lifeos:duckies-open-toast')(notchEvent, discordToast.actionId), true);
  assert.deepEqual(duckiesDesktop.openedExternal, ['discord://-/channels/123456789012345678/234567890123456789/345678901234567890']);
  // Same id cannot be replayed.
  assert.equal(await duckiesDesktop.handlers.get('lifeos:duckies-open-toast')(notchEvent, discordToast.actionId), false);
  // Discord toast without an activation link falls back to the registered app, not a guessed URL.
  duckiesDesktop.setSqliteRow({ Payload: Buffer.from('<toast/>') });
  toastProcess.stdout.emit('data', JSON.stringify({ type: 'toast', id: 8, app: 'Discord', appId: 'com.squirrel.Discord.Discord', title: 'Bob', body: 'yo' }) + '\n');
  await settle();
  const fallbackToast = toasts().at(-1);
  assert.equal(await duckiesDesktop.handlers.get('lifeos:duckies-open-toast')(notchEvent, fallbackToast.actionId), true);
  const explorer = duckiesDesktop.spawned.at(-1);
  assert.equal(explorer.cmd, 'explorer.exe');
  assert.equal(explorer.args[0], 'shell:AppsFolder\\com.squirrel.Discord.Discord');
  assert.equal(duckiesDesktop.openedExternal.length, 1);
  // A malicious appId is ignored.
  toastProcess.stdout.emit('data', JSON.stringify({ type: 'toast', id: 9, app: 'Evil', appId: 'foo&calc.exe', title: 'x', body: 'y' }) + '\n');
  await settle();
  assert.equal(toasts().at(-1).actionId, undefined);
  assert.doesNotThrow(() => duckiesDesktop.listeners.get('lifeos:notify')({ sender: {}, senderFrame: {} }, { title: 'x' }));
  assert.doesNotThrow(() => duckiesDesktop.listeners.get('lifeos:notify')(duckiesEvent, { title: 1 }));
  await duckiesInvoke('duckies-set-settings', { enabled: true, notifications: false, sound: false });
  const shown = lastNotification;
  const toastCountBeforeFallback = toasts().length;
  duckiesDesktop.listeners.get('lifeos:notify')(duckiesEvent, { title: 'Fallback', body: '' });
  assert.equal(toasts().length, toastCountBeforeFallback);
  assert.notEqual(lastNotification, shown);
  assert.equal(lastNotification.options.title, 'Fallback');
  // Audio & media IPC handlers

  assert.doesNotThrow(() => duckiesDesktop.listeners.get('lifeos:duckies-media-control')(notchEvent, 'playPause'));
  assert.doesNotThrow(() => duckiesDesktop.listeners.get('lifeos:duckies-set-volume')(notchEvent, 0.5));

  await duckiesInvoke('duckies-set-settings', { enabled: false, notifications: false, sound: false });
  assert.equal(notch.destroyed, true);
  // spawned[0] is the bundled Next server; one combined listener follows.
  assert.equal(duckiesDesktop.spawned.filter(p => p.cmd !== 'explorer.exe').length, 2, 'Only one native Duckies listener starts');
  assert.equal(duckiesDesktop.spawned[1].killed, true, 'Combined listener stopped on close');
  console.log('Desktop Duckies OK: settings persistence, window creation/destroy, bounds validation, sender trust, toast click actions.');

  const api = exposed.lifeOsUpdater;
  for (const method of ['getVersion', 'getStatus', 'checkForUpdates', 'downloadUpdate', 'installUpdate']) await api[method]();
  assert.deepEqual(calls, ['lifeos:get-version', 'lifeos:update-status', 'lifeos:check-for-updates', 'lifeos:download-update', 'lifeos:install-update']);
  const received = [];
  let otherCalls = 0;
  const unsubscribe = api.onStatus((...args) => received.push(args));
  const unsubscribeOther = api.onStatus(() => { otherCalls++; });
  renderer.emit('lifeos:update-state', { secret: 'must not leak IPC event' }, { status: 'checking' });
  assert.deepEqual(received, [[{ status: 'checking' }]]);
  unsubscribe();
  unsubscribe();
  renderer.emit('lifeos:update-state', {}, { status: 'current' });
  assert.equal(received.length, 1);
  assert.equal(otherCalls, 2, 'unsubscribe must preserve other subscribers');
  unsubscribeOther();
  assert.equal(renderer.listenerCount('lifeos:update-state'), 0);
  console.log('Desktop updater OK: sender trust, states, duplicate guards, safe errors, install gating, preload cleanup.');
}

async function checkNative() {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', process.env.LIFEOS_TEST_PROFILE);
  if (process.argv.includes('--second-launch')) {
    require('../electron/main.cjs');
    return;
  }
  const timeout = setTimeout(() => { console.error('Native tray check timed out'); app.exit(1); }, 20000);
  const server = require('node:http').createServer((_request, response) => response.end('Life OS tray check'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.PORT = String(server.address().port);
  require('../electron/main.cjs');
  await app.whenReady();
  let window;
  while (!(window = BrowserWindow.getAllWindows()[0]) || window.webContents.isLoading() || !window.webContents.getURL()) {
    await settle();
  }
  assert.equal(window.isVisible(), false, 'native hidden launch');
  assert.equal(window.webContents.getBackgroundThrottling(), false);
  window.show();
  window.close();
  assert.equal(window.isDestroyed(), false, 'native close must preserve the window');
  assert.equal(window.isVisible(), false, 'native close must hide the window');
  async function secondLaunch(args) {
    const child = spawn(process.execPath, [__filename, '--second-launch', ...args], { env: process.env, stdio: 'ignore', windowsHide: true });
    await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`Second launch exited ${code}`)));
    });
    await settle();
  }
  await secondLaunch([]);
  assert.equal(window.isVisible(), true, 'native second launch must reopen the existing window');
  assert.equal(BrowserWindow.getAllWindows().length, 1);
  window.close();
  await secondLaunch(['--hidden']);
  assert.equal(window.isVisible(), false, 'native background launch must preserve hidden state');
  app.once('will-quit', () => {
    clearTimeout(timeout);
    server.close();
    console.log('Native Electron tray OK: hidden start, close-to-tray, single-instance reopen, background launch, quit.');
  });
  app.quit();
}

if (process.versions.electron) {
  checkNative().catch((error) => { console.error(error); require('electron').app.exit(1); });
} else (async () => {
  const first = launch();
  await settle();
  assert.equal(first.windows.length, 1, first.errors.flat().map((error) => error.stack ?? error).join('\n'));
  assert.equal(first.windows[0].visible, true);
  assert.equal(first.spawned.length, 1);
  assert.equal(first.settingsCalls[0].openAtLogin, true);
  assert.deepEqual(Array.from(first.settingsCalls[0].args), ['--hidden']);
  assert.equal(first.errors.length, 0);
  assert.ok(fs.existsSync(path.join(first.userData, 'desktop-startup-configured')));

  const window = first.windows[0];
  let prevented = false;
  window.emit('close', { preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(window.visible, false);
  assert.equal(first.quits, 0);
  first.tray.emit('click');
  assert.equal(window.visible, true);
  assert.equal(window.focused, true);
  first.tray.emit('right-click');
  menuItem(first.tray, 'Mulai bersama Windows').click({ checked: false });
  assert.equal(first.settingsCalls.at(-1).openAtLogin, false);

  const second = launch({ userData: first.userData, login: { openAtLogin: false, executableWillLaunchAtLogin: true } });
  await settle();
  assert.equal(second.settingsCalls.length, 0, 'disabled startup must not be re-enabled on next launch');
  assert.equal(menuItem(second.tray, 'Mulai bersama Windows').checked, false);
  const blockedByWindows = launch({ userData: first.userData, login: { openAtLogin: true, executableWillLaunchAtLogin: false } });
  await settle();
  assert.equal(menuItem(blockedByWindows.tray, 'Mulai bersama Windows').checked, false, 'Task Manager opt-out should be reflected');
  second.app.emit('second-instance', {}, ['Life OS.exe']);
  assert.equal(second.windows.length, 1);
  assert.equal(second.windows[0].visible, true);
  second.app.emit('second-instance', {}, ['Life OS.exe', '--hidden']);
  assert.equal(second.windows[0].visible, true);
  second.windows[0].emit('close', { preventDefault() {} });
  second.app.emit('second-instance', {}, ['Life OS.exe', '--hidden']);
  assert.equal(second.windows[0].visible, false, 'background second launch must not show a hidden window');
  second.windows[0].minimized = true;
  second.app.emit('second-instance', {}, ['Life OS.exe']);
  assert.equal(second.windows[0].minimized, false);
  assert.equal(second.windows[0].visible, true);
  assert.equal(second.spawned.length, 1);
  menuItem(second.tray, 'Keluar').click();
  assert.equal(second.quits, 1);
  assert.equal(second.spawned[0].killed, true);
  second.windows[0].emit('close', { preventDefault() { assert.fail('Quit must allow the window to close'); } });

  const retryDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifeos-startup-retry-'));
  tempDirs.push(retryDir);
  const failed = launch({ userData: retryDir, startupFailure: true });
  await settle();
  assert.equal(failed.settingsCalls.length, 1);
  assert.equal(fs.existsSync(path.join(retryDir, 'desktop-startup-configured')), false);
  const retried = launch({ userData: retryDir });
  await settle();
  assert.equal(retried.settingsCalls[0].openAtLogin, true);

  const duplicate = launch({ lock: false });
  assert.equal(duplicate.readyCalls, 0);
  assert.equal(duplicate.windows.length, 0);
  assert.equal(duplicate.quits, 1);

  const earlySecond = launch({ packaged: false, args: ['--hidden'] });
  earlySecond.app.emit('second-instance', {}, ['Life OS.exe']);
  await settle();
  assert.equal(earlySecond.windows.length, 1);
  assert.equal(earlySecond.windows[0].visible, true, 'early second launch should show the first window');

  const autoStart = launch({ args: ['--hidden'] });
  await settle();
  assert.equal(autoStart.windows[0].visible, false, 'Windows startup should create a hidden window');
  autoStart.windows[0].emit('session-end');
  assert.equal(autoStart.spawned[0].killed, true, 'Windows shutdown should stop the bundled server');
  first.updater.emit('update-downloaded', { version: '1.0.8' });
  lastNotification?.emit('click');
  assert.equal(first.quits, 1);
  assert.equal(first.spawned[0].killed, true, 'update quit should stop the bundled server');

  const failedTray = launch({ packaged: false, trayFailure: true, args: ['--hidden'] });
  await settle();
  assert.equal(failedTray.windows[0].visible, true, 'tray failure must keep the app accessible');
  failedTray.app.emit('window-all-closed');
  assert.equal(failedTray.quits, 1);

  await checkUpdater();
  console.log('Desktop lifecycle OK: tray hide/reopen, startup opt-out/retry, single instance, quit and tray-failure fallback.');
  if (process.argv.includes('--vm-only')) return;
  const native = spawnSync(require('electron'), [__filename, '--hidden'], {
    env: { ...process.env, LIFEOS_TEST_PROFILE: tempDirectory('lifeos-native-tray-') },
    encoding: 'utf8', windowsHide: true, timeout: 25000,
  });
  assert.equal(native.status, 0, native.error?.message || native.stderr || native.stdout);
  assert.ok(native.stdout.includes('Native Electron tray OK'), native.stdout);
  console.log(native.stdout.trim());
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => {
  for (const directory of tempDirs) fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});
