// Perfect Focus Flow / Mission UCSC Electron main process.
// Committed to the repo 2026-12-24 so releases can be built by GitHub
// Actions and the installed app can update itself (electron-updater).
// Before that this file lived only on Akeesha's PC (D:\PFF\pff\electron).
// .cjs extension is required: package.json has "type": "module", so a
// .js main entry is treated as ESM and require() crashes at startup
// (v1.0.1 bug, 2026-12-24).
//
// Startup rule (v1.0.2 hang, 2026-12-24): the window is created FIRST
// with a loading page, then the internal server starts. The old order
// awaited the server before constructing BrowserWindow, so any server
// failure or stall (fixed port 4317 held by a leftover instance, slow
// import) meant processes running with no window and no error. Every
// startup step is logged to <userData>/startup.log, and a failure shows
// an error page naming that log instead of hanging invisibly.
const { app, BrowserWindow, Menu, dialog } = require("electron");
if (process.platform === "win32") {
  // Must match build.appId in package.json and the Start Menu shortcut
  // the NSIS installer creates, or Windows silently drops toasts.
  app.setAppUserModelId("com.akeesha.perfectfocusflow");
}
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const {
  candidateServerEntries,
  portCandidates,
  serverChildEnv,
} = require("./startup-helpers.cjs");

const DEV_URL = "http://localhost:8080";
let mainWindow;
let serverProcess;

function logFilePath() {
  return path.join(app.getPath("userData"), "startup.log");
}

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  try {
    fs.mkdirSync(path.dirname(logFilePath()), { recursive: true });
    fs.appendFileSync(logFilePath(), line + "\n");
  } catch {
    // Logging must never break startup.
  }
}

function pageDataUrl(title, bodyHtml) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head>
<body style="margin:0;background:#0b1020;color:#e5e7eb;font-family:Segoe UI,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh">
<div style="max-width:560px;padding:32px;text-align:center">${bodyHtml}</div></body></html>`;
  return "data:text/html;charset=utf-8," + encodeURIComponent(html);
}

function loadingPageUrl() {
  return pageDataUrl(
    "Mission UCSC",
    `<h1 style="font-size:28px;margin:0 0 12px">Mission UCSC</h1>
     <p style="color:#9ca3af">Starting…</p>`,
  );
}

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function errorPageUrl(error) {
  return pageDataUrl(
    "Mission UCSC — startup failed",
    `<h1 style="font-size:24px;margin:0 0 12px">Mission UCSC couldn't start</h1>
     <p style="color:#fca5a5;word-break:break-word">${escapeHtml(error?.message ?? error)}</p>
     <p style="color:#9ca3af">Details are in the startup log:<br>
     <code style="word-break:break-all">${escapeHtml(logFilePath())}</code></p>
     <p style="color:#9ca3af">Send that log to Muse and it can be fixed.</p>`,
  );
}

function waitForPort(port, host = "127.0.0.1", timeout = 30000) {
  const started = Date.now();

  return new Promise((resolve, reject) => {
    function check() {
      const socket = net.createConnection({ port, host });

      socket.once("connect", () => {
        socket.destroy();
        resolve();
      });

      socket.once("error", () => {
        socket.destroy();

        if (Date.now() - started > timeout) {
          reject(new Error(`Server did not start on ${host}:${port}`));
        } else {
          setTimeout(check, 300);
        }
      });
    }

    check();
  });
}

function isPortFree(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, host, () => {
      probe.close(() => resolve(true));
    });
  });
}

async function pickFreePort() {
  for (const port of portCandidates()) {
    if (await isPortFree(port)) return port;
    log(`Port ${port} is busy, trying the next one`);
  }
  throw new Error("No free port found for the internal server (4317-4336)");
}

function serverEntryPath() {
  const candidates = candidateServerEntries(app.getAppPath());
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  log(
    `Server entry candidates: ${candidates.join(" | ")} — using ${found ?? candidates[0]}`,
  );
  return found ?? candidates[0];
}

function stopServer() {
  if (serverProcess && !serverProcess.killed) {
    log("Stopping internal server");
    serverProcess.kill();
  }
  serverProcess = undefined;
}

// The internal server runs as a child process (Electron binary as Node,
// ELECTRON_RUN_AS_NODE=1), never imported into the main process: its
// stdout/stderr land in startup.log, an early exit fails startup fast
// with the real error, and quit can kill it. The entry must be a Nitro
// node-server build (release workflow sets NITRO_PRESET=node-server);
// the default cloudflare-module preset exports a fetch handler and
// never listens, which hung v1.0.3 for 30s then errored (2026-12-24).
async function startProductionServer() {
  const port = await pickFreePort();
  const entry = serverEntryPath();
  log(`Starting internal server on port ${port}: ${entry}`);

  serverProcess = spawn(process.execPath, [entry], {
    cwd: path.dirname(path.dirname(entry)),
    env: serverChildEnv(process.env, port),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const forward = (chunk) => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (line.trim()) log(`[server] ${line}`);
    }
  };
  serverProcess.stdout.on("data", forward);
  serverProcess.stderr.on("data", forward);

  const exited = new Promise((_, reject) => {
    serverProcess.once("error", (error) =>
      reject(new Error(`Internal server failed to spawn: ${error.message}`)),
    );
    serverProcess.once("exit", (code, signal) =>
      reject(
        new Error(
          `Internal server exited before listening (code=${code}, signal=${signal})`,
        ),
      ),
    );
  });

  await Promise.race([waitForPort(port), exited]);
  log(`Internal server listening on http://127.0.0.1:${port}`);
  return `http://127.0.0.1:${port}`;
}

async function createWindow() {
  // Remove the application menu completely.
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 650,
    title: "Mission UCSC",
    backgroundColor: "#0b1020",
    autoHideMenuBar: true,
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.removeMenu();
  mainWindow.on("closed", () => {
    mainWindow = undefined;
  });

  // Window first, server second — never the other way round.
  await mainWindow.loadURL(loadingPageUrl());
  log("Window created with loading page");

  const isDev = !app.isPackaged;
  try {
    const url = isDev ? DEV_URL : await startProductionServer();
    log(`Loading app from ${url}`);
    await mainWindow.loadURL(url);
    log("App loaded");
  } catch (error) {
    log(`Startup failed: ${error?.stack ?? error}`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(errorPageUrl(error)).catch(() => {});
    }
    throw error;
  }
}

// Auto-update: packaged builds only. Downloads in the background, asks
// once whether to restart now, and installs on quit if she says later.
// Data lives in localStorage under the app's userData dir, which the
// NSIS update does not touch. Runs after the window loads and can never
// block startup: every failure is caught and logged.
function setupAutoUpdate() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch (error) {
    log(`Auto-updater unavailable: ${error?.message ?? error}`);
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("error", (error) => {
    log(`Auto-update error: ${error?.message ?? error}`);
  });
  autoUpdater.on("update-downloaded", async (info) => {
    log(`Update ${info.version} downloaded`);
    const { response } = await dialog.showMessageBox({
      type: "info",
      title: "Mission UCSC update ready",
      message: `Version ${info.version} has downloaded.`,
      detail: "Restart now to apply it? Your data stays as it is. If you choose Later, it installs when you close the app.",
      buttons: ["Restart now", "Later"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater
    .checkForUpdates()
    .then((result) =>
      log(
        result?.updateInfo
          ? `Update check: latest is ${result.updateInfo.version}`
          : "Update check: no update info",
      ),
    )
    .catch((error) => {
      log(`Auto-update check failed: ${error?.message ?? error}`);
    });
}

// One instance only: a second launch focuses the existing window
// instead of stacking processes that fight over the server port.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    log(
      `Mission UCSC starting (packaged=${app.isPackaged}, version=${app.getVersion()}, userData=${app.getPath("userData")})`,
    );
    try {
      await createWindow();
    } catch {
      // Error page already shown in the window; keep it open so she can
      // read it and find the log. Do not quit silently.
      return;
    }
    setupAutoUpdate();
  });

  app.on("before-quit", stopServer);

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
