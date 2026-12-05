import { app, BrowserWindow, Menu, Notification, nativeTheme, shell, type MenuItemConstructorOptions } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { countsById, notificationText, summarize, type ProjectCounts } from './attention.js';
import { choosePort, DEFAULT_PORT, HostProcess, probeHost } from './host-process.js';
import { resolveEnvironment } from './shell-env.js';
import { errorPage, loadingPage } from './pages.js';

const PRODUCT = 'Review Workspace';
app.setName(PRODUCT);
if (process.platform === 'win32') app.setAppUserModelId('dev.reviewworkspace.app');

let window: BrowserWindow | undefined;
let host: HostProcess | undefined;
let hostUrl: string | undefined;
/** Whether the host was started by this app (and so is stopped with it), or was already running. */
let ownsHost = false;
let quitting = false;
let restarts = 0;
let attentionTimer: NodeJS.Timeout | undefined;
let lastCounts: Map<string, number> | undefined;

/** Where the host keeps its data: the same folder as the command-line host, so both see one workspace. */
function hostDataDirectory(): string {
  if (process.env.REVIEW_WORKSPACE_DESKTOP_DATA_DIR) return process.env.REVIEW_WORKSPACE_DESKTOP_DATA_DIR;
  const home = os.homedir();
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'), 'review-workspace');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'review-workspace');
  return path.join(process.env.XDG_DATA_HOME ?? path.join(home, '.local', 'share'), 'review-workspace');
}

/** The bundled host: in the packaged app's resources, or staged next to the build in development. */
function hostEntry(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'host', 'cli.js') : path.join(app.getAppPath(), 'dist-host', 'cli.js');
}

function iconPath(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(app.getAppPath(), 'build', 'icon.png');
}

// --- window -----------------------------------------------------------------

interface WindowState { x?: number; y?: number; width: number; height: number; maximized?: boolean }
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');

function readWindowState(): WindowState {
  try {
    const state = JSON.parse(readFileSync(stateFile(), 'utf8')) as WindowState;
    if (state.width >= 600 && state.height >= 400) return state;
  } catch { /* first run */ }
  return { width: 1440, height: 920 };
}

function saveWindowState(target: BrowserWindow): void {
  try {
    const bounds = target.getNormalBounds();
    writeFileSync(stateFile(), JSON.stringify({ ...bounds, maximized: target.isMaximized() }));
  } catch { /* best effort */ }
}

function isHostUrl(url: string): boolean {
  if (!hostUrl) return false;
  try { return new URL(url).origin === new URL(hostUrl).origin; } catch { return false; }
}

function createWindow(): BrowserWindow {
  const state = readWindowState();
  const created = new BrowserWindow({
    ...state,
    minWidth: 960,
    minHeight: 600,
    title: PRODUCT,
    show: false,
    icon: iconPath(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#12110f' : '#f6f4ef',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  if (state.maximized) created.maximize();
  created.once('ready-to-show', () => created.show());
  // Links to anything but the host open in the person's browser; the app never browses the web.
  created.webContents.setWindowOpenHandler(({ url }) => {
    if (isHostUrl(url)) void created.loadURL(url);
    else if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  created.webContents.on('will-navigate', (event, url) => {
    if (isHostUrl(url) || url.startsWith('data:')) return;
    event.preventDefault();
    if (/^https?:/.test(url)) void shell.openExternal(url);
  });
  created.on('close', () => saveWindowState(created));
  created.on('closed', () => { if (window === created) window = undefined; });
  void created.loadURL(loadingPage(nativeTheme.shouldUseDarkColors));
  return created;
}

function showWindow(): BrowserWindow {
  if (!window || window.isDestroyed()) {
    window = createWindow();
    if (hostUrl) void window.loadURL(hostUrl);
  }
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
  return window;
}

function showError(title: string, detail: string): void {
  const target = window && !window.isDestroyed() ? window : (window = createWindow());
  void target.loadURL(errorPage(title, detail, host?.recentOutput() ?? '', host?.logFile, nativeTheme.shouldUseDarkColors));
  target.show();
}

// --- host -------------------------------------------------------------------

async function startHost(): Promise<void> {
  const preferred = Number(process.env.REVIEW_WORKSPACE_DESKTOP_PORT) || DEFAULT_PORT;
  // A host already running (from a terminal, say) is used as it is, not duplicated.
  const existing = await probeHost(preferred);
  if (existing) {
    hostUrl = existing.url;
    ownsHost = false;
    return;
  }
  const { env, source } = await resolveEnvironment();
  const port = await choosePort(preferred);
  host = new HostProcess({
    execPath: process.execPath,
    cli: hostEntry(),
    port,
    env,
    logDirectory: app.getPath('logs'),
    dataDirectory: hostDataDirectory(),
  });
  hostUrl = await host.start();
  ownsHost = true;
  console.log(`Host ready at ${hostUrl} (environment from ${source})`);
  host.onExit = (code) => {
    if (quitting) return;
    stopAttention();
    if (restarts < 2) {
      restarts += 1;
      void restartHost();
    } else {
      showError('The workspace stopped', `The host exited (code ${code}) and did not stay up after restarting. Its log is below.`);
    }
  };
}

async function restartHost(): Promise<void> {
  stopAttention();
  if (ownsHost) await host?.stop();
  host = undefined;
  hostUrl = undefined;
  if (window && !window.isDestroyed()) void window.loadURL(loadingPage(nativeTheme.shouldUseDarkColors));
  try {
    await startHost();
    if (window && !window.isDestroyed() && hostUrl) await window.loadURL(hostUrl);
    startAttention();
  } catch (error) {
    showError('The workspace could not start', error instanceof Error ? error.message : String(error));
  }
}

// --- attention: dock badge and notifications --------------------------------

async function pollAttention(): Promise<void> {
  if (!hostUrl) return;
  try {
    const response = await fetch(`${hostUrl}/api/v1/projects`, { signal: AbortSignal.timeout(4_000) });
    if (!response.ok) return;
    const projects = await response.json() as ProjectCounts[];
    const summary = summarize(projects, lastCounts);
    lastCounts = countsById(projects);
    app.setBadgeCount(summary.needsYou);
    const text = notificationText(summary.rose);
    if (text && Notification.isSupported() && !window?.isFocused()) {
      const notice = new Notification({ title: text.title, body: text.body, silent: false });
      notice.on('click', () => showWindow());
      notice.show();
    }
  } catch { /* the host may be restarting */ }
}

function startAttention(): void {
  stopAttention();
  lastCounts = undefined;
  void pollAttention();
  attentionTimer = setInterval(() => void pollAttention(), 8_000);
}

function stopAttention(): void {
  if (attentionTimer) clearInterval(attentionTimer);
  attentionTimer = undefined;
}

// --- menu -------------------------------------------------------------------

function buildMenu(): void {
  const mac = process.platform === 'darwin';
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open in Browser', accelerator: 'CmdOrCtrl+Shift+B', click: () => { if (hostUrl) void shell.openExternal(hostUrl); } },
        { type: 'separator' },
        { label: 'Open Data Folder', click: () => void shell.openPath(hostDataDirectory()) },
        { label: 'Restart Workspace', click: () => { restarts = 0; void restartHost(); } },
        { type: 'separator' },
        mac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Open Workspace Log', click: () => { if (host) void shell.openPath(host.logFile); else void shell.openPath(app.getPath('logs')); } },
        { label: 'Review Workspace on GitHub', click: () => void shell.openExternal('https://github.com/Mvkd108/review-workspace') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --- lifecycle --------------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.on('activate', () => showWindow());
  app.on('window-all-closed', () => {
    // On macOS the app (and its agents) keep running with no window, like any Mac app.
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('before-quit', (event) => {
    if (quitting) return;
    quitting = true;
    stopAttention();
    if (!ownsHost || !host?.running) return;
    // Agents and the host get to stop cleanly before the app exits.
    event.preventDefault();
    void host.stop().finally(() => app.quit());
  });

  void app.whenReady().then(async () => {
    buildMenu();
    window = createWindow();
    try {
      await startHost();
      if (window && !window.isDestroyed() && hostUrl) await window.loadURL(hostUrl);
      startAttention();
    } catch (error) {
      showError('The workspace could not start', error instanceof Error ? error.message : String(error));
    }
  });
}
