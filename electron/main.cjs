// Perfect Focus Flow / Mission UCSC Electron main process.
// Committed to the repo 2026-12-24 so releases can be built by GitHub
// Actions and the installed app can update itself (electron-updater).
// Before that this file lived only on Akeesha's PC (D:\PFF\pff\electron).
// .cjs extension is required: package.json has "type": "module", so a
// .js main entry is treated as ESM and require() crashes at startup
// (v1.0.1 bug, 2026-12-24).
const { app, BrowserWindow, Menu, dialog } = require("electron");
if (process.platform === "win32") {
  // Must match build.appId in package.json and the Start Menu shortcut
  // the NSIS installer creates, or Windows silently drops toasts.
  app.setAppUserModelId("com.akeesha.perfectfocusflow");
}
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");

const DEV_URL = "http://localhost:8080";
let mainWindow;
let serverProcess;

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

function serverEntryPath() {
  // .output is asarUnpack-ed (see build config in package.json) because
  // Node's ESM loader cannot import() from inside app.asar. When running
  // unpackaged the plain path is the right one.
  const appPath = app.getAppPath();
  const candidates = [
    path.join(
      appPath.replace(/app\.asar$/, "app.asar.unpacked"),
      ".output",
      "server",
      "index.mjs",
    ),
    path.join(appPath, ".output", "server", "index.mjs"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0];
}

async function startProductionServer() {
  const port = 4317;

  process.env.NODE_ENV = "production";
  process.env.PORT = String(port);
  process.env.HOST = "127.0.0.1";

  await import(require("node:url").pathToFileURL(serverEntryPath()).href);

  await waitForPort(port);
  return `http://127.0.0.1:${port}`;
}

async function createWindow() {
  const isDev = !app.isPackaged;
  const url = isDev ? DEV_URL : await startProductionServer();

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
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.removeMenu();

  await mainWindow.loadURL(url);
}

// Auto-update: packaged builds only. Downloads in the background, asks
// once whether to restart now, and installs on quit if she says later.
// Data lives in localStorage under the app's userData dir, which the
// NSIS update does not touch.
function setupAutoUpdate() {
  if (!app.isPackaged) return;
  let autoUpdater;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch {
    return; // updater not bundled (e.g. local pack without deps) — skip
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("error", (error) => {
    console.error("Auto-update error:", error?.message ?? error);
  });
  autoUpdater.on("update-downloaded", async (info) => {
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
  autoUpdater.checkForUpdates().catch((error) => {
    console.error("Auto-update check failed:", error?.message ?? error);
  });
}

app
  .whenReady()
  .then(async () => {
    await createWindow();
    setupAutoUpdate();
  })
  .catch((error) => {
    console.error("Mission UCSC startup failed:", error);
    app.quit();
  });

app.on("before-quit", () => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
