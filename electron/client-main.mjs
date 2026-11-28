import { app, BrowserWindow, Menu, ipcMain, session, shell } from "electron";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createClientStore, parseServerInput } from "./client-store.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONNECT_HTML = path.join(__dirname, "client-connect.html");
const CONNECT_URL = pathToFileURL(CONNECT_HTML).href;
const PROTOCOL = "openmausbot";
const PROBE_TIMEOUT_MS = 8_000;

let store;
let mainWindow = null;
let activeOrigin = null;
let pendingDeepLink = findDeepLink(process.argv);

function findDeepLink(argv) {
  return Array.isArray(argv) ? argv.find(arg => typeof arg === "string" && arg.toLowerCase().startsWith(`${PROTOCOL}://`)) ?? null : null;
}

function isConnectPage(urlString) {
  try {
    const parsed = new URL(urlString);
    return parsed.protocol === "file:" && parsed.pathname === new URL(CONNECT_URL).pathname;
  } catch {
    return false;
  }
}

function senderIsConnectPage(event) {
  if (!mainWindow || mainWindow.isDestroyed() || event?.sender !== mainWindow.webContents) return false;
  if (event?.senderFrame !== mainWindow.webContents.mainFrame) return false;
  return isConnectPage(event.senderFrame.url);
}

function senderIsMainWindow(event) {
  if (!mainWindow || mainWindow.isDestroyed() || event?.sender !== mainWindow.webContents) return false;
  return event?.senderFrame === mainWindow.webContents.mainFrame;
}

function externalHttpUrl(raw) {
  if (typeof raw !== "string") return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

async function probeServer(rawInput) {
  const { origin } = parseServerInput(rawInput);
  let name = null;
  let version = null;
  const check = async (pathName) => {
    const res = await session.defaultSession.fetch(`${origin}${pathName}`, {
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    try { return await res.json(); } catch { return null; }
  };

  let health;
  try {
    health = await check("/api/health");
  } catch (error) {
    const detail = error?.message ?? "connection failed";
    const hint = detail.includes("ERR_ADDRESS_UNREACHABLE") && process.platform === "darwin"
      ? " — allow OpenMausBot in System Settings -> Privacy & Security -> Local Network"
      : "";
    throw new Error(`Could not reach ${origin}: ${detail}${hint}`);
  }
  if (!health) {
    const env = await check("/.well-known/openmausbot/environment").catch(() => null);
    if (!env) throw new Error(`${origin} did not respond as an OpenMausBot server.`);
    if (typeof env.name === "string" && env.name.trim()) name = env.name.trim();
    if (typeof env.version === "string" && env.version.trim()) version = env.version.trim();
  } else {
    if (typeof health.name === "string" && health.name.trim()) name = health.name.trim();
    if (typeof health.version === "string" && health.version.trim()) version = health.version.trim();
    const env = await check("/.well-known/openmausbot/environment").catch(() => null);
    if (env && typeof env.name === "string" && env.name.trim()) name = env.name.trim();
  }
  return { origin, name, version };
}

function showConnectPage(errorMessage = null) {
  activeOrigin = null;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const target = errorMessage ? `${CONNECT_URL}?error=${encodeURIComponent(errorMessage)}` : CONNECT_URL;
  void mainWindow.loadURL(target);
}

function loadServerTarget(targetUrl, origin, serverName = null) {
  activeOrigin = origin;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (serverName) mainWindow.setTitle(`OpenMausBot — ${serverName}`);
  refreshMenu();
  void mainWindow.loadURL(targetUrl);
}

async function handleDeepLink(rawLink) {
  try {
    const { origin, pairUrl } = parseServerInput(rawLink);
    const saved = store.upsertServer({ origin });
    loadServerTarget(pairUrl ?? origin, origin, saved.name);
  } catch (error) {
    showConnectPage(error?.message ?? "Invalid pairing link.");
  }
}

function refreshMenu() {
  const { servers, activeId } = store.state();
  const serverItems = servers.map(server => ({
    label: `${server.name} (${new URL(server.origin).host})`,
    type: "radio",
    checked: server.id === activeId && activeOrigin === server.origin,
    click: () => {
      const selected = store.selectServer(server.id);
      if (selected) loadServerTarget(selected.origin, selected.origin, selected.name);
    },
  }));

  const template = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
    { role: "editMenu" },
    { role: "viewMenu" },
    {
      label: "Servers",
      submenu: [
        ...(serverItems.length ? [...serverItems, { type: "separator" }] : []),
        {
          label: "Connect to Server…",
          accelerator: "CmdOrCtrl+Shift+S",
          click: () => showConnectPage(),
        },
      ],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const savedBounds = store.bounds();
  mainWindow = new BrowserWindow({
    width: savedBounds?.width ?? 1200,
    height: savedBounds?.height ?? 820,
    ...(savedBounds?.x !== undefined && savedBounds?.y !== undefined ? { x: savedBounds.x, y: savedBounds.y } : {}),
    minWidth: 480,
    minHeight: 400,
    title: "OpenMausBot",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "client-preload.cjs"),
      additionalArguments: [`--omb-app-version=${app.getVersion()}`],
    },
  });

  const saveBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized() || mainWindow.isMaximized()) return;
    store.setBounds(mainWindow.getBounds());
  };
  mainWindow.on("resize", saveBounds);
  mainWindow.on("move", saveBounds);
  mainWindow.on("close", saveBounds);

  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    if (isConnectPage(targetUrl)) return;
    try {
      if (activeOrigin && new URL(targetUrl).origin === activeOrigin) return;
    } catch {
    }
    event.preventDefault();
    const ext = externalHttpUrl(targetUrl);
    if (ext) void shell.openExternal(ext);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const ext = externalHttpUrl(url);
    if (ext) void shell.openExternal(ext);
    return { action: "deny" };
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || isConnectPage(validatedURL)) return;
    showConnectPage(`Could not load ${validatedURL}: ${errorDescription}`);
  });

  if (pendingDeepLink) {
    const link = pendingDeepLink;
    pendingDeepLink = null;
    void handleDeepLink(link);
    return;
  }

  const active = store.activeServer();
  if (active) loadServerTarget(active.origin, active.origin, active.name);
  else showConnectPage();
}

function registerIpc() {
  ipcMain.handle("omb-client:list", (event) => {
    if (!senderIsConnectPage(event)) throw new Error("Unauthorized caller.");
    return store.state();
  });

  ipcMain.handle("omb-client:probe", async (event, input) => {
    if (!senderIsConnectPage(event)) throw new Error("Unauthorized caller.");
    return probeServer(input);
  });

  ipcMain.handle("omb-client:connect", async (event, payload) => {
    if (!senderIsConnectPage(event)) throw new Error("Unauthorized caller.");
    const { origin, pairUrl } = parseServerInput(payload?.input);
    const saved = store.upsertServer({ origin, name: payload?.name });
    loadServerTarget(pairUrl ?? origin, origin, saved.name);
    return saved;
  });

  ipcMain.handle("omb-client:select", (event, id) => {
    if (!senderIsConnectPage(event)) throw new Error("Unauthorized caller.");
    const selected = store.selectServer(id);
    if (selected) loadServerTarget(selected.origin, selected.origin, selected.name);
    return selected;
  });

  ipcMain.handle("omb-client:remove", (event, id) => {
    if (!senderIsConnectPage(event)) throw new Error("Unauthorized caller.");
    const next = store.removeServer(id);
    refreshMenu();
    return next;
  });

  ipcMain.handle("omb-client:open-external", (event, rawUrl) => {
    if (!senderIsMainWindow(event)) throw new Error("Unauthorized caller.");
    const ext = externalHttpUrl(rawUrl);
    if (!ext) throw new Error("Only http:// and https:// links can be opened.");
    return shell.openExternal(ext);
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAsDefaultProtocolClient(PROTOCOL);

  app.on("second-instance", (_event, argv) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    const link = findDeepLink(argv);
    if (link) void handleDeepLink(link);
  });

  app.on("open-url", (event, url) => {
    event.preventDefault();
    if (app.isReady() && mainWindow) void handleDeepLink(url);
    else pendingDeepLink = url;
  });

  app.whenReady().then(() => {
    store = createClientStore({ file: path.join(app.getPath("userData"), "client-servers.json") });
    session.defaultSession.setPermissionRequestHandler((_contents, permission, callback, details) => {
      try {
        const origin = new URL(details.requestingUrl).origin;
        const allowed = activeOrigin && origin === activeOrigin && (permission === "media" || permission === "notifications");
        callback(Boolean(allowed));
      } catch {
        callback(false);
      }
    });
    session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
      try {
        const origin = new URL(requestingOrigin).origin;
        return Boolean(activeOrigin && origin === activeOrigin && (permission === "media" || permission === "notifications"));
      } catch {
        return false;
      }
    });

    registerIpc();
    refreshMenu();
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
