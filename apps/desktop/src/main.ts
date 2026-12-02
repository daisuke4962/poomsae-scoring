// The desktop shell. It runs the same server the source tree runs, shows the host page in a window,
// puts the results screen full screen on the venue's monitor (the second display), keeps the record
// where an update cannot touch it, and updates itself.
//
// Two things the shell has to get right, because nobody is watching a terminal any more:
// a problem must appear in a window, and the log must survive for the phone call afterwards.
import { app, BrowserWindow, dialog, Menu, screen, shell, type Display } from 'electron';
import { autoUpdater } from 'electron-updater';
import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PORT = Number(process.env.PORT || 8788);
const DATA_DIR = join(app.getPath('userData'), 'data');
const LOG_FILE = join(app.getPath('userData'), 'logs', 'app.log');
// Packaged, the web files sit beside the program, outside the archive, so express can serve them.
const WEB_DIST = app.isPackaged ? join(process.resourcesPath, 'web') : join(__dirname, '..', 'web');
// The online link's program (Cloudflare's cloudflared), beside the web files.
const CLOUDFLARED = app.isPackaged ? join(process.resourcesPath, 'cloudflared.exe') : join(__dirname, '..', 'vendor', 'cloudflared.exe');
const ORIGIN = `http://localhost:${PORT}`;
const HOME = `${ORIGIN}/host/`;
const DISPLAY = `${ORIGIN}/display/`;
// Where the source, the releases and anything anyone wants to change all live.
const PROJECT_URL = 'https://github.com/daisuke4962/poomsae-scoring';

// ---------- log ----------
// A log that fails quietly is worse than none: when someone says it will not start, this file is
// the whole story. So a failed write is remembered, said out loud in the menu, and the log moves
// somewhere it can be written rather than stopping.
let logFile = LOG_FILE;
let logProblem: string | null = null;

try {
  mkdirSync(dirname(LOG_FILE), { recursive: true });
  if (statSync(LOG_FILE).size > 1_000_000) writeFileSync(LOG_FILE, '');
} catch (err) {
  if ((err as NodeJS.ErrnoException).code !== 'ENOENT') logProblem = (err as Error).message;
}

function log(...parts: unknown[]) {
  const line = new Date().toISOString() + '  ' + parts
    .map(p => (p instanceof Error ? p.stack || p.message : typeof p === 'string' ? p : JSON.stringify(p)))
    .join(' ');
  try {
    appendFileSync(logFile, line + '\n');
  } catch (err) {
    const first = !logProblem;
    if (first) logProblem = `${logFile}: ${(err as Error).message}`;
    // Somewhere is better than nowhere. The temp folder is writable when little else is.
    const fallback = join(app.getPath('temp'), 'poomsae-scoring.log');
    if (logFile !== fallback) {
      logFile = fallback;
      // Say in the log why the log moved, or the next reader has to guess.
      const note = first ? new Date().toISOString() + `  log moved here: ${logProblem}\n` : '';
      try { appendFileSync(logFile, note + line + '\n'); } catch { /* then there is truly nowhere */ }
    }
  }
  // There is no console when the app is started from a shortcut, and that must not break logging.
  try { process.stdout.write(line + '\n'); } catch { /* no console attached */ }
}
// The server writes the session to the terminal. In here, the log file is the terminal.
console.log = log;
console.error = log;
console.warn = log;

// ---------- the parts that talk to the person ----------
function both(en: string, ja: string) { return en + '\n' + ja; }

function fatal(err: NodeJS.ErrnoException) {
  log('fatal', err);
  const inUse = err.code === 'EADDRINUSE';
  dialog.showMessageBoxSync({
    type: 'error',
    title: 'Poomsae Scoring',
    message: inUse
      ? both(`Port ${PORT} is already in use.`, `ポート ${PORT} が使われています。`)
      : both('Poomsae Scoring could not start.', 'Poomsae Scoring を開始できませんでした。'),
    detail: inUse
      ? both('Another copy of Poomsae Scoring is probably still running. Close it and start again.',
             'Poomsae Scoring がもう一つ動いているようです。そちらを閉じてから、もう一度始めてください。')
      : both(err.message, 'くわしい内容はログに残っています（メニューの Log）。'),
    buttons: [both('Close', '閉じる')],
  });
  app.exit(1);
}

/** Opens the log, and says so first if it is not where it should be. */
function openLog() {
  if (logProblem) {
    dialog.showMessageBoxSync({
      type: 'warning',
      title: both('Log', 'ログ'),
      message: both('The log could not be written in its usual place.', 'ログを本来の場所に書けませんでした。'),
      detail: both(`What went wrong: ${logProblem}\nWriting to: ${logFile}`,
                   `起きたこと: ${logProblem}\n今の書き込み先: ${logFile}`),
      buttons: [both('Open it', '開く')],
    });
  }
  shell.openPath(logFile);
}

function buildMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Poomsae Scoring',
      submenu: [
        { label: 'Results screen  /  結果画面', click: () => openDisplay() },
        { type: 'separator' },
        { label: 'Check for updates  /  更新を確認', click: () => check(true) },
        { type: 'separator' },
        { label: 'Record folder  /  記録のフォルダ', click: () => { shell.openPath(join(DATA_DIR, 'tournaments')); } },
        { label: 'Log  /  ログ', click: () => { openLog(); } },
        { type: 'separator' },
        { label: 'Reload  /  読み込み直す', accelerator: 'F5', click: () => { hostWindow?.loadURL(HOME); } },
        { label: 'Developer tools', accelerator: 'F12', click: () => { BrowserWindow.getFocusedWindow()?.webContents.toggleDevTools(); } },
        { type: 'separator' },
        { label: `Version ${app.getVersion()}`, enabled: false },
        { label: 'Project page  /  プロジェクトのページ', click: () => { shell.openExternal(PROJECT_URL); } },
        { label: 'Quit  /  終了', role: 'quit' },
      ],
    },
  ]);
}

// ---------- the results screen ----------
// On the venue's monitor when there is one: full screen on the second display, so the host page
// stays on the PC's own screen. Without one it opens as an ordinary window (F11 for full screen).
let hostWindow: BrowserWindow | null = null;
let displayWindow: BrowserWindow | null = null;

/** The display that is not the PC's own screen, if one is connected. */
function venueMonitor(): Display | null {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().find(d => d.id !== primary.id) ?? null;
}

function placeDisplay(win: BrowserWindow) {
  const monitor = venueMonitor();
  if (monitor) {
    if (win.isFullScreen()) win.setFullScreen(false);
    win.setBounds(monitor.bounds);
    win.setFullScreen(true);
    log(`results screen on the second display (${monitor.size.width}x${monitor.size.height})`);
  } else {
    log('results screen in a window (no second display)');
  }
}

function openDisplay() {
  if (displayWindow && !displayWindow.isDestroyed()) {
    placeDisplay(displayWindow);
    displayWindow.show();
    return;
  }
  const win = new BrowserWindow({
    width: 1280, height: 720, title: 'Poomsae Scoring — results', backgroundColor: '#05080d', show: false,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.setMenu(null);
  // F11 toggles full screen, Esc leaves it: the keys anyone tries first.
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.key === 'Escape' && win.isFullScreen()) { win.setFullScreen(false); e.preventDefault(); }
  });
  win.once('ready-to-show', () => { placeDisplay(win); win.show(); hostWindow?.focus(); });
  win.on('closed', () => { displayWindow = null; });
  win.loadURL(DISPLAY);
  displayWindow = win;
}

// ---------- updates ----------
// Nothing is downloaded without being asked. A tournament is exactly the wrong moment to spend the
// network on a download of this size, so "later" has to be a real answer.
let manual = false;

function updates() {
  autoUpdater.autoDownload = false;
  // No error channel here: the handler below logs those once, in one line.
  autoUpdater.logger = { info: log, warn: log, error: () => {}, debug: () => {} };

  autoUpdater.on('update-available', info => {
    log('update available', info.version);
    const answer = dialog.showMessageBoxSync({
      type: 'info',
      title: both('Update', '更新'),
      message: both(`Version ${info.version} is available. You have ${app.getVersion()}.`,
                    `新しい版 ${info.version} があります（今お使いのものは ${app.getVersion()}）。`),
      detail: both('Downloading takes a few minutes and uses the network. During a tournament, choose Later; it will ask again next time.',
                   'ダウンロードには数分かかり、通信を使います。大会の最中なら「あとで」を選んでください。次に始めたときにまた尋ねます。'),
      buttons: [both('Download', '受け取る'), both('Later', 'あとで')],
      defaultId: 0,
      cancelId: 1,
    });
    if (answer === 0) autoUpdater.downloadUpdate().catch(err => log('download failed', err));
  });

  autoUpdater.on('update-downloaded', info => {
    log('update downloaded', info.version);
    const answer = dialog.showMessageBoxSync({
      type: 'info',
      title: both('Update', '更新'),
      message: both(`Version ${info.version} is ready.`, `新しい版 ${info.version} の準備ができました。`),
      detail: both('Restarting takes a few seconds. Everything recorded so far is saved, and the tournament carries on after the restart.',
                   '再起動には数秒かかります。ここまでの記録は保存されていて、再起動のあとも大会の続きから始まります。'),
      buttons: [both('Restart now', '再起動して更新'), both('Later', 'あとで')],
      defaultId: 0,
      cancelId: 1,
    });
    // quitAndInstall wants the dialog out of the way before it closes the window.
    if (answer === 0) setImmediate(() => autoUpdater.quitAndInstall());
  });

  autoUpdater.on('update-not-available', () => {
    log('no update');
    if (manual) dialog.showMessageBoxSync({
      type: 'info',
      title: both('Update', '更新'),
      message: both(`Version ${app.getVersion()} is the newest.`, `今お使いの ${app.getVersion()} が最新です。`),
      buttons: [both('Close', '閉じる')],
    });
  });

  autoUpdater.on('error', err => {
    // The message is the useful part; the stack is the updater's own and says nothing about us.
    log('update check failed:', err.message.split('\n')[0]);
    // No internet is the normal case at a venue, so this stays in the log unless it was asked for.
    if (manual) dialog.showMessageBoxSync({
      type: 'warning',
      title: both('Update', '更新'),
      message: both('Could not check for updates.', '更新を確認できませんでした。'),
      detail: both('This PC may have no internet connection right now. The app works either way.',
                   'このパソコンが今インターネットにつながっていないのかもしれません。アプリはそのまま使えます。'),
      buttons: [both('Close', '閉じる')],
    });
  });
}

function check(byHand: boolean) {
  manual = byHand;
  if (!app.isPackaged) {
    log('update check skipped (not the installed app)');
    if (byHand) dialog.showMessageBoxSync({
      type: 'info',
      title: both('Update', '更新'),
      message: both('Updates only apply to the installed app.', '更新はインストールした版でだけ動きます。'),
      buttons: [both('Close', '閉じる')],
    });
    return;
  }
  autoUpdater.checkForUpdates().catch(err => log('update check failed', err));
}

// ---------- startup ----------
/** The window must not load before the server answers, or it lands on a browser error page. */
async function waitForServer(ms = 20000) {
  const until = Date.now() + ms;
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/api/health`);
      if (res.ok) return true;
    } catch { /* not up yet */ }
    if (Date.now() > until) return false;
    await new Promise(r => setTimeout(r, 200));
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1320, height: 900, minWidth: 900, minHeight: 620,
    title: 'Poomsae Scoring', backgroundColor: '#0b0f16', show: false,
    // Left to itself the menu bar stays hidden until Alt is pressed, and nobody finds it that way.
    autoHideMenuBar: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  win.setMenuBarVisibility(true);
  win.once('ready-to-show', () => win.show());
  win.loadURL(HOME);
  win.webContents.setWindowOpenHandler(({ url }) => {
    // The host page's "results screen" link: the app's own results window, on the venue's monitor.
    if (url.startsWith(DISPLAY)) { openDisplay(); return { action: 'deny' }; }
    // A link to anywhere else belongs in the person's own browser, not in this window.
    shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log('page failed to load', code, desc, url);
    if (url.startsWith(HOME)) setTimeout(() => win.loadURL(HOME), 500);
  });
  // The results screen only makes sense beside the host page.
  win.on('closed', () => { hostWindow = null; if (displayWindow && !displayWindow.isDestroyed()) displayWindow.close(); });
  hostWindow = win;
  return win;
}

async function main() {
  log(`Poomsae Scoring ${app.getVersion()} starting  (packaged: ${app.isPackaged})`);
  log(`data: ${DATA_DIR}`);
  log(`log:  ${logFile}`);

  // The server reads these instead of working the paths out from where its own file sits.
  process.env.PS_DATA_DIR = DATA_DIR;
  process.env.PS_WEB_DIST = WEB_DIST;
  process.env.PS_APP_VERSION = app.getVersion();
  process.env.PS_CLOUDFLARED = CLOUDFLARED;
  // It hands a startup failure back here, rather than ending the process without a word.
  (globalThis as { __psFatal?: (e: Error) => void }).__psFatal = fatal;

  await app.whenReady();
  Menu.setApplicationMenu(buildMenu());
  updates();

  try {
    // Bundled separately, so everything above is already in place when it starts listening.
    require('./server.cjs');
  } catch (err) {
    fatal(err as NodeJS.ErrnoException);
    return;
  }

  if (!(await waitForServer())) log('server did not answer in time; showing the window anyway');
  createWindow();
  log(`displays: ${screen.getAllDisplays().length}`);
  // With the venue's monitor already connected, the results screen goes straight onto it.
  if (venueMonitor()) openDisplay();
  // A monitor connected later: the results screen moves onto it if it is open.
  screen.on('display-added', () => { if (displayWindow && !displayWindow.isDestroyed()) placeDisplay(displayWindow); });

  // Late enough that the window is up, so the first thing seen is the app and not a dialog.
  setTimeout(() => check(false), 8000);
}

// ---------- one at a time ----------
// A second launch would fight the first one for the port. Show the window already open instead.
if (!app.requestSingleInstanceLock()) {
  // Worth a line: otherwise a copy that starts and vanishes leaves nothing to look at.
  log('already running; handing over to the window that is open');
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = hostWindow;
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on('window-all-closed', () => app.quit());
  // The online link is a separate program: it must not outlive the app.
  app.on('will-quit', () => { (globalThis as { __psShutdown?: () => void }).__psShutdown?.(); });
  main();
}
