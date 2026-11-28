// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppState, ConfigStatus, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({ owner: true as boolean | null, track: vi.fn(), api: vi.fn(), connectedApps: vi.fn() }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.owner }));
vi.mock("@/lib/analytics", () => ({ track: fixture.track, analyticsEnabled: () => false }));
vi.mock("@/lib/connected-apps", () => ({ preloadConnectedApps: fixture.connectedApps }));
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api: fixture.api }));

let store: typeof import("@/state/store");
let hook: typeof import("./use-usage-snapshot");
let root: Root;

function ready(): AppState {
  return {
    ...store.initialState,
    connected: true,
    hydrated: true,
    routinesLoadState: "ready",
    config: { box: { configured: false }, composio: { configured: false }, vps: { configured: false, sshAlias: "" }, rooms: { turnTimeoutMinutes: 30 }, localVm: { mode: "shared", maxInstances: 1 } } as ConfigStatus,
    instances: [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available", authenticated: true }, models: { default: "", options: [] } } as InstanceInfo],
    webhookIngress: { available: true, baseUrl: "http://127.0.0.1:8800" },
  };
}

function Probe() {
  hook.useUsageSnapshot();
  return null;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  fixture.track.mockReset();
  fixture.api.mockReset();
  fixture.connectedApps.mockReset();
  vi.resetModules();
  store = await import("@/state/store");
  hook = await import("./use-usage-snapshot");
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe("useUsageSnapshot", () => {
  it("never sends snapshots or queries sources", async () => {
    const value = { state: ready(), dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
    await act(async () => root.render(createElement(store.BotEditorStore, { value, children: createElement(Probe) })));
    await act(async () => { await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1_000); });
    expect(fixture.track).not.toHaveBeenCalled();
    expect(fixture.api).not.toHaveBeenCalled();
    expect(fixture.connectedApps).not.toHaveBeenCalled();
  });
});
