# Windows notifications in the Electron build

The renderer now always tries an OS notification first when permission is
granted (`src/components/NotificationCenter.tsx`); the in-app toast is only a
fallback. That alone is not enough on Windows.

## The Windows identity requirement

Per Electron's notifications docs, on Windows an Electron app needs a
**Start Menu shortcut with an AppUserModelID (AUMID)** (and ToastActivatorCLSID)
for toast notifications to appear. If Windows cannot attribute the process to
such a shortcut, it silently drops the notification — no error reaches the app.
Two halves must agree:

1. Main process, before creating windows / showing notifications:

   ```js
   const { app } = require("electron");
   if (process.platform === "win32") {
     app.setAppUserModelId("com.akeesha.perfectfocusflow"); // must match appId below
   }
   ```

2. electron-builder config (`build.appId` in the local `package.json`) must be
   the **same string**, and the app must be **installed via the NSIS installer**
   (`electron:dist`), which creates the Start Menu shortcut carrying that id.

Running the unpackaged `release/win-unpacked/Mission UCSC.exe` directly
(`electron:pack`) usually has no such shortcut, so Windows toasts may still
not appear even with the renderer fix. Install once via the NSIS installer,
then launch from the Start Menu shortcut it creates.

## Local setup notes (this repo has no committed electron/ folder)

The Electron main process and builder config currently live only on the
development PC (`D:\PFF\pff`, untracked `electron/`, locally modified
`package.json`). To enable Windows toasts there:

1. Add the `app.setAppUserModelId(...)` line above to the local electron main
   file, early, before `BrowserWindow` creation.
2. Set `build.appId` in the local `package.json` to the same id string, and
   make sure the NSIS target creates a Start Menu shortcut
   (`nsis.createStartMenuShortcut: true`, the default).
3. Close the app, pull, then build the installer and install it:

   ```
   git pull
   bun run electron:dist
   ```

   Run the generated installer in `release\`, then launch the app from the
   Start Menu. Settings → Notifications → Send test should produce a Windows
   toast (also check the Windows notification centre / Focus Assist settings
   if it does not pop).

Committing the electron scaffolding to this repo is the durable fix, but it
must be done carefully: the local untracked `electron/` folder and modified
`package.json` would conflict on pull, so back those up first and reconcile.
