import { app, clipboard, ipcMain } from "electron";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { packageInstallCommand, stagedInstallFile } from "./package-install-command.mjs";
import { installPackageElevated } from "./elevated-install.mjs";
import { openBlankTerminal } from "./terminal-launch.mjs";
import { launchAfter, updateSeen } from "./update-when-quiet.mjs";

export { quietSignals } from "./update-when-quiet-main.mjs";

let win = null;
let state = { status: "idle" };
let pageAllowed = () => false;
let launch = null;
const stateListeners = new Set();
const QUIET_PLATFORMS = new Set(["darwin", "win32"]);

function quietRecord() {
  const file = join(app.getPath("userData"), "update-when-quiet.json");
  return {
    read: () => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } },
    write: (value) => {
      try {
        writeFileSync(`${file}.tmp`, JSON.stringify(value ?? null), { mode: 0o600 });
        renameSync(`${file}.tmp`, file);
      } catch {
      }
    },
  };
}

function launched() {
  launch ??= app.isPackaged && QUIET_PLATFORMS.has(process.platform)
    ? launchAfter(quietRecord(), { version: app.getVersion() })
    : { hidden: false, updated: null };
  return launch;
}

export function reopenedOutOfSight() {
  const { hidden } = launched();
  if (hidden && process.platform === "darwin") app.hide();
  return hidden;
}

function view() {
  return {
    ...state,
    ...(launch?.updated ? { updated: launch.updated } : {}),
  };
}

export function handOffDownloadedPackage(packageType) {
  return async (files) => {
    const target = stagedInstallFile(files);
    const command = packageInstallCommand(packageType, target);
    clipboard.writeText(command);
    return { command, terminalOpened: await openBlankTerminal() };
  };
}

export function installDownloadedPackage(files, { sha512 } = {}) {
  return installPackageElevated({ file: stagedInstallFile(files), sha512 });
}

function setState(patch) {
  const { messageCode: _stale, messageKey: _key, messageParams: _params, ...kept } = state;
  state = { ...(Object.hasOwn(patch, "message") ? kept : state), ...patch };
  for (const listener of stateListeners) {
    try { listener(view()); } catch {}
  }
  try {
    const contents = win?.webContents;
    if (contents && pageAllowed({ sender: contents, senderFrame: contents.mainFrame })) contents.send("update:state", view());
  } catch {
  }
}

export function sendUpdaterState() {
  setState({});
}

export const SERVER_PAGE_ASK_COOLDOWN_MS = 10_000;

export async function updateForServerPage(_confirmRestart, _server = "", _now = Date.now) {
  return "unavailable";
}

export function registerUpdaterIpc({ pageAllowed: allowed }) {
  pageAllowed = allowed;
  const guarded = (channel, handler) => (event) => {
    if (!pageAllowed(event)) throw new Error(`${channel} is only available in this app's window`);
    return handler();
  };
  ipcMain.handle("update:get-state", guarded("update:get-state", view));
  ipcMain.handle("update:check", guarded("update:check", () => undefined));
  ipcMain.handle("update:install", guarded("update:install", () => undefined));
  ipcMain.handle("update:for-server-page", () => "unavailable");
  ipcMain.handle("update:seen", guarded("update:seen", () => {
    if (!launch?.updated) return;
    updateSeen(quietRecord());
    launch = { ...launch, updated: null };
    setState({});
  }));
}

export function appUpdater() {
  return {
    state: () => null,
    check: () => Promise.resolve(),
    install: () => undefined,
    onState: (listener) => {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
  };
}

export function unattendedUpdates() {
  return "none";
}

export function attachUpdaterWindow(mainWindow) {
  win = mainWindow;
}

export function startUpdater(_signals = null) {
  setState({ status: "idle" });
}
