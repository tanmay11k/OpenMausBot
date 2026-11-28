import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cloudTarget } from "./cloud-account.mjs";
import { myCloudOrigin, rememberedCloudHome, savedCloudHomeOrigin } from "./cloud-home.mjs";
import { cloudPageSenderAllowed } from "./cloud-home.mjs";
import { otherOwnClouds, ownCloud } from "./cloud-list.mjs";
import environments from "./environments.cjs";
import localOriginModule from "./local-origin.cjs";

const LOCAL = "http://127.0.0.1:8799";
const CLOUD = "https://home-7f3k2.fly.dev";
const OTHER = "https://bots.example.test";
const OWN = "https://omb-c-a.fly.dev";

const fixture = vi.hoisted(() => ({ autoUpdater: null, handlers: new Map(), home: "" }));

vi.mock("electron", () => ({
  app: { isPackaged: true, getPath: () => fixture.home, getVersion: () => "1.0.0", hide: vi.fn() },
  clipboard: { writeText: vi.fn() },
  ipcMain: { handle: (name, handler) => fixture.handlers.set(name, handler) },
}));
vi.mock("node:module", () => ({
  createRequire: () => () => ({ autoUpdater: fixture.autoUpdater }),
}));

function page(origin) {
  const mainFrame = { url: `${origin}/` };
  const webContents = { mainFrame, send: vi.fn() };
  return { webContents, event: { sender: webContents, senderFrame: mainFrame } };
}

function mainRule() {
  const source = readFileSync(new URL("./main.mjs", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const start = source.indexOf("function myCloud() {"), end = source.indexOf("const savedWorkspace = id =>", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  expect(source.includes("registerUpdaterIpc({ pageAllowed: updaterPageAllowed, serverPage: event => activePageOrigin(event), confirmRestart: "), "main.mjs wires the updater to updaterPageAllowed").toBe(true);
  const signInStart = source.indexOf("function ensureCloudAccount() {"), signInEnd = source.indexOf("\n}\n", signInStart) + 3;
  expect(signInStart).toBeGreaterThanOrEqual(0);
  const window = { isDestroyed: () => false, webContents: null };
  const listeners = new Map();
  const signIn = { options: null, state: { status: "signed-out", message: "restoring" } };
  // The bot link hears every change of the sign-in (bot-link-main.mjs ends a link whose account or Cloud changed).
  const botLink = { look: vi.fn(async () => {}) };
  const context = vm.createContext({
    ipcMain: { handle: () => {}, on: (channel, listener) => listeners.set(channel, listener) },
    senderIsLocal: localOriginModule.isLocalSender, workspaceSenderAllowed: environments.workspaceSenderAllowed, cloudPageSenderAllowed, myCloudOrigin, otherOwnClouds,
    activeEnvironment: environments.activeEnvironment, rendererOrigin: () => LOCAL, desktopRemoteAccess: false,
    mainWindow: window,
    environmentsState: { environments: [], activeId: environments.LOCAL_ID },
    cloudAccount: { homeTarget: () => ({ origin: CLOUD }), state: () => ({ status: "connected", account: { id: "a1" } }), isOwnCloud: () => false },
    rememberedHome: null, savedCloudHomeOrigin, cloudSignInRestored: true,
    // ensureCloudAccount's world: a packaged app, and a sign-in client whose state the test sets.
    app: { isPackaged: true, getPath: () => "/unused", getVersion: () => "1.0.0" }, process: { platform: "darwin", env: {} }, cloudTarget,
    path: { join: (...parts) => parts.join("/") }, os: { hostname: () => "mac" }, shell: {}, safeStorage: {},
    createCloudAccountStore: () => ({}), cloudEncryption: {}, cloudAccountStore: () => ({}), cloudSync: { accountChanged: () => {} }, accounts: { tell: () => {} }, rememberCloudHome: () => {}, rememberedCloudHome, computerSharing: null, updatesConsent: null, botLink,
    sendUpdaterState: () => {}, refreshCloudMenus: () => {}, announceCloudReady: () => {}, installCloudPlanIpc: () => {}, slog: () => {},
    includedX: { onState: async () => {} }, includedPages: { onState: async () => {} }, cloudPower: { changed: () => {}, awaiting: () => false }, cloudLogins: { kick: () => {} },
    createCloudAccountClient: (options) => {
      signIn.options = options;
      return {
        homeTarget: () => (signIn.state.status === "connected" ? { origin: signIn.state.machine.origin } : null),
        state: () => signIn.state,
        isOwnCloud: (origin) => signIn.state.status === "connected" && (signIn.state.clouds ?? []).some(cloud => ownCloud(cloud) && cloud.origin === origin),
      };
    },
  });
  vm.runInContext(`${source.slice(start, end)}\n${source.slice(signInStart, signInEnd)}`, context);
  const show = (shown, activeId = environments.LOCAL_ID) => {
    window.webContents = shown.webContents;
    context.environmentsState = {
      environments: [{ id: "cloud", name: "My Cloud", origin: CLOUD }, { id: "vps", name: "VPS", origin: OTHER },
        { id: "own", name: "Client A", origin: OWN, cloud: { id: "c-a", role: "owner" } }],
      activeId,
    };
  };
  const offered = (event) => {
    const asked = { ...event };
    listeners.get("update:offered")(asked);
    return asked.returnValue;
  };
  const launching = () => {
    context.cloudAccount = null;
    context.cloudSignInRestored = false;
    vm.runInContext("ensureCloudAccount()", context);
  };
  const signedIn = (state) => {
    signIn.state = state;
    context.cloudSignInRestored = true;
    signIn.options.onState(state);
  };
  return { context, window, show, offered, launching, signedIn, botLink, pageAllowed: vm.runInContext("updaterPageAllowed", context), serverPage: (event) => vm.runInContext("activePageOrigin", context)(event) ?? null };
}

async function load(pageAllowed, serverPage = undefined, confirmRestart = undefined) {
  vi.resetModules();
  fixture.handlers.clear();
  const autoUpdater = new EventEmitter();
  autoUpdater.checkForUpdates = vi.fn(async () => {
    autoUpdater.emit("checking-for-update");
    autoUpdater.emit("update-available", { version: "2.0.0" });
    return { isUpdateAvailable: true };
  });
  autoUpdater.downloadUpdate = vi.fn(async () => {
    autoUpdater.emit("download-progress", { percent: 50 });
    autoUpdater.emit("update-downloaded", { version: "2.0.0" });
    return ["/unused-staged-update.zip"];
  });
  autoUpdater.quitAndInstall = vi.fn();
  fixture.autoUpdater = autoUpdater;
  const updater = await import("./updater.mjs");
  updater.registerUpdaterIpc({ pageAllowed, ...(serverPage ? { serverPage, confirmRestart } : {}) });
  return { updater, autoUpdater, handlers: fixture.handlers };
}

const settle = async () => {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
};

beforeEach(() => {
  fixture.home = mkdtempSync(join(tmpdir(), "omb-updater-home-"));
  localOriginModule.setLocalOrigin(LOCAL);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  rmSync(fixture.home, { recursive: true, force: true });
});

function bridgeFor(origin, { clicked = false, rule = null } = {}) {
  let bridge;
  const invoked = [];
  const asked = [];
  const loading = page(origin);
  if (rule) rule.window.webContents = loading.webContents;
  vm.runInNewContext(readFileSync(new URL("./preload.cjs", import.meta.url), "utf8"), {
    process: { platform: "darwin", argv: [`--omb-local-origin=${LOCAL}`] },
    location: { origin }, navigator: { userActivation: { isActive: clicked } },
    TextEncoder, localStorage: { getItem: () => null },
    require: () => ({
      webUtils: {},
      contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } },
      ipcRenderer: {
        on() {}, removeListener() {}, send() {},
        sendSync: (channel) => { asked.push(channel); return rule ? rule.offered(loading.event) : undefined; },
        invoke: (...args) => { invoked.push(args); return Promise.resolve({ status: "idle" }); },
      },
    }),
  });
  return { bridge, invoked, asked };
}

it("My Cloud's page gets the update bridge, and it restarts the app only on the person's click", async () => {
  const local = bridgeFor(LOCAL);
  expect(Object.keys(local.bridge.updater).sort()).toEqual(["check", "install", "onState", "seen"]);
  expect(local.asked, "this computer's page has the whole bridge without asking").toEqual([]);
  await local.bridge.updater.install();
  expect(local.invoked).toEqual([["update:install"]]);

  const rule = mainRule();
  rule.show(page(CLOUD), "cloud");
  const cloud = bridgeFor(CLOUD, { rule });
  expect(Object.keys(cloud.bridge.updater).sort()).toEqual(["check", "install", "onState", "seen"]);
  await expect(cloud.bridge.updater.install()).rejects.toThrow(/Restart to update/);
  await cloud.bridge.updater.check();
  cloud.bridge.updater.onState(() => {});
  expect(cloud.invoked).toEqual([["update:check"], ["update:get-state"]]);
  const clicked = bridgeFor(CLOUD, { clicked: true, rule });
  await clicked.bridge.updater.install();
  expect(clicked.invoked).toEqual([["update:install"]]);
});

it("another server's page never gets the update bridge; My Cloud's does, even while the sign-in restores", () => {
  const rule = mainRule();
  const has = (origin, activeId) => {
    rule.show(page(origin), activeId);
    return "updater" in bridgeFor(origin, { rule }).bridge;
  };
  expect(has(OTHER, "vps")).toBe(false);
  expect(has(CLOUD, "cloud")).toBe(true);
  rule.show(page(CLOUD), "cloud");
  expect(rule.offered({ sender: rule.window.webContents, senderFrame: { url: `${CLOUD}/` } })).toBe(false);

  rule.launching();
  expect(has(CLOUD, "cloud")).toBe(true);
  expect(has(OTHER, "vps")).toBe(false);

  rule.signedIn({ status: "signed-out" });
  expect(has(CLOUD, "cloud")).toBe(false);
  expect(rule.botLink.look, "a change of the sign-in is told to the bot link").toHaveBeenCalledTimes(1);

  rule.signedIn({ status: "connected", account: { id: "a1" }, machine: { origin: CLOUD, status: "ready" } });
  expect(has(CLOUD, "cloud")).toBe(true);
  rule.context.desktopRemoteAccess = { endpoint: "https://companion.example.test" };
  expect(has(CLOUD, "cloud")).toBe(false);
  rule.context.cloudSignInRestored = false;
  expect(has(CLOUD, "cloud")).toBe(false);

  expect("updater" in bridgeFor(CLOUD).bridge).toBe(false);
});

it("another Cloud of the person's own gets the update bridge as My Cloud's page does; a server only signed in with their account does not", () => {
  const rule = mainRule();
  const has = (origin, activeId) => {
    rule.show(page(origin), activeId);
    return "updater" in bridgeFor(origin, { rule }).bridge;
  };
  rule.show(page(CLOUD), "cloud");
  rule.launching();
  const cloud = (over) => ({ id: "c-a", name: "Client A", color: null, role: "owner", tier: "pro", runsOn: "cloud", status: "ready", origin: OWN, teamId: null, primary: false, managed: true, ...over });
  rule.signedIn({ status: "connected", account: { id: "a1" }, machine: { origin: CLOUD, status: "ready" }, clouds: [cloud({ id: "c-home", origin: CLOUD, primary: true }), cloud()] });
  expect(has(OWN, "own")).toBe(true);
  expect(has(OTHER, "vps")).toBe(false);
  rule.signedIn({ status: "connected", account: { id: "a1" }, machine: { origin: CLOUD, status: "ready" }, clouds: [cloud({ id: "c-home", origin: CLOUD, primary: true }), cloud({ runsOn: "server", managed: false })] });
  expect(has(OWN, "own")).toBe(false);
});

it("never checks for or downloads updates in startUpdater or IPC handlers", async () => {
  const rule = mainRule();
  const local = page(LOCAL);
  rule.show(local);
  const { updater, autoUpdater, handlers } = await load(rule.pageAllowed);
  updater.attachUpdaterWindow(rule.window);
  updater.startUpdater();

  await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  await settle();

  expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
  expect(autoUpdater.downloadUpdate).not.toHaveBeenCalled();
  expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled();
  expect(await handlers.get("update:get-state")(local.event)).toEqual({ status: "idle" });
  expect(await handlers.get("update:for-server-page")(local.event)).toBe("unavailable");
  expect(updater.appUpdater().state()).toBeNull();
  expect(updater.unattendedUpdates()).toBe("none");
});

it("My Cloud's page reads the update channels, and another server's page is refused", async () => {
  const rule = mainRule();
  const { handlers } = await load(rule.pageAllowed);
  expect([...handlers.keys()].sort()).toEqual(["update:check", "update:for-server-page", "update:get-state", "update:install", "update:seen"]);

  const cloud = page(CLOUD);
  rule.show(cloud, "cloud");
  const channels = [...handlers.keys()].filter((channel) => channel !== "update:for-server-page");
  for (const channel of channels) expect(() => handlers.get(channel)(cloud.event), channel).not.toThrow();

  const other = page(OTHER);
  rule.show(other, "vps");
  for (const channel of channels) expect(() => handlers.get(channel)(other.event), channel).toThrow(/only available/);

  const local = page(LOCAL);
  rule.show(local);
  for (const channel of channels) expect(() => handlers.get(channel)(local.event), channel).not.toThrow();
});
