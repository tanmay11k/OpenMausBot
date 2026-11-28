import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConfigStatus, InstanceInfo } from "@/state/store";
import {
  APP, CLOUD_COMPUTER_SOURCE, CLOUD_PLAN, CONNECTORS_MODE, DECIDER, EDITION, ENGINE, KEY_PROVIDER, LOCAL_VM_MODE, PLATFORM,
  TRIAL_CREDIT, VOICE,
} from "./analytics-allowlist";
import {
  buildUsageSnapshot, cloudPlanFromAccount, cloudPlanFromSnapshot, sendDailySnapshot, type SnapshotState, type UsageInput, type UsageSources,
} from "./usage-snapshot";

const HOSTILE = "sk-ant-api03-HOSTILE-0123456789";
const DAY = Date.parse("2026-10-15T09:00:00.000Z");

const storage = new Map<string, string>();
const memoryStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
  removeItem: (key: string) => void storage.delete(key),
};

beforeEach(() => {
  storage.clear();
  vi.stubGlobal("localStorage", memoryStorage);
});
afterEach(() => vi.unstubAllGlobals());

const instance = (instanceId: string, driverKind: string, extra: Record<string, unknown> = {}) => ({
  instanceId, driverKind, displayName: HOSTILE,
  snapshot: { state: "available", authenticated: true, account: { email: `${HOSTILE}@example.com`, organization: HOSTILE }, version: HOSTILE },
  models: { default: HOSTILE, options: [{ id: HOSTILE, label: HOSTILE }] },
  ...extra,
}) as unknown as InstanceInfo;

const hostileBot = (computer?: string, cloudBackend?: string) =>
  ({ id: HOSTILE, threadId: HOSTILE, name: HOSTILE, title: HOSTILE, description: HOSTILE, soul: HOSTILE, cwd: `/Users/${HOSTILE}`, computer, cloudBackend });

function hostileState(): SnapshotState {
  return {
    config: {
      anthropic: { configured: true, everyClaudeBot: false }, openai: { configured: false }, openrouter: { configured: false },
      openaiCompat: { configured: true, url: `https://${HOSTILE}.example.com/v1` }, xai: { configured: false },
      composio: { configured: true, mode: "self-hosted" }, box: { configured: true },
      vps: { configured: true, sshAlias: HOSTILE }, rooms: { turnTimeoutMinutes: 30 }, localVm: { mode: "per-bot", maxInstances: 2 },
      opencodeGo: { configured: true, providerKeys: [HOSTILE] },
      tts: { configured: true, ready: true, voice: HOSTILE, provider: "fish" },
      decider: { provider: "jev", model: HOSTILE, configured: true, enabled: true, jobs: { roomRouting: true } },
      live: { configured: true, keySource: "live", voice: HOSTILE, readTypedReplies: false, idleMinutes: 5 },
      imageGen: { configured: true, provider: "custom", model: HOSTILE, customUrl: `https://${HOSTILE}.example.com`, customModel: HOSTILE, customKeyConfigured: true },
      profile: { name: HOSTILE, email: `${HOSTILE}@example.com`, aboutMe: HOSTILE },
      language: "ja",
      edition: { edition: "enterprise", features: [HOSTILE] },
      managedPolicy: { organizationName: HOSTILE, version: 1, companyModelsOnly: false, allowedEngines: [HOSTILE], mcp: { allowCustom: false, allowlist: [HOSTILE] }, computers: { thisComputer: true, localVm: true, box: true, vps: true }, remoteAccess: true },
      browserProfiles: [{ id: HOSTILE, name: HOSTILE }],
      onboarding: { completedAt: "2026-10-01T00:00:00.000Z", version: 1, reelSeen: true, hintsSeen: [HOSTILE], firstTurnAt: "2026-10-01T00:05:00.000Z" },
    } as unknown as ConfigStatus,
    instances: [
      instance("claude-3f0c2b1e-9d1a-4c55-8a51-0a3a6f1e2b7c", "claudeAgent"),
      instance("claude", "claudeAgent"),
      instance("openai-compat-0a3a6f1e-2b7c-4c55-8a51-3f0c2b1e9d1a", "openai-compat", { url: `https://${HOSTILE}.example.com/v1` }),
      instance(HOSTILE, HOSTILE, { trialCredit: "used_up" }),
      instance("codex", "codex", { snapshot: { state: "unavailable", reason: HOSTILE } }),
    ],
    bots: [
      hostileBot("cloud"), hostileBot("cloud", "box"), hostileBot("cloud", "vps"), hostileBot("vm"), hostileBot("local"), hostileBot("browser"),
      hostileBot("off"), hostileBot(), hostileBot(),
    ] as unknown as SnapshotState["bots"],
    groups: [{ id: HOSTILE, name: HOSTILE, bulletin: HOSTILE, dm: false }, { id: HOSTILE, name: HOSTILE, dm: true }, { id: HOSTILE, name: HOSTILE }] as unknown as SnapshotState["groups"],
    sections: [HOSTILE, "Ops"],
    routines: [
      { name: HOSTILE, prompt: HOSTILE, enabled: true, runOn: "cloud", target: "bot", schedule: { type: "cron", expression: HOSTILE, timeZone: HOSTILE } },
      { name: HOSTILE, prompt: HOSTILE, enabled: false, runOn: "maus", target: "room-goal", schedule: { type: "daily", time: "09:00", weekdays: [1] } },
      { name: HOSTILE, prompt: HOSTILE, enabled: true, runOn: "maus", target: "bot", schedule: { type: "once", at: 1 } },
      { name: HOSTILE, prompt: HOSTILE, enabled: true, runOn: "maus", target: "bot", schedule: { type: "interval", everyMinutes: 60, anchorAt: 0 } },
    ] as unknown as SnapshotState["routines"],
    routinesLoadState: "ready",
    webhooks: [{ id: HOSTILE, name: HOSTILE }] as unknown as SnapshotState["webhooks"],
    webhookIngress: { url: `https://${HOSTILE}.example.com/hooks` } as unknown as SnapshotState["webhookIngress"],
  };
}

function hostileSources(overrides: Partial<UsageSources> = {}): UsageSources & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    request: async <T,>(path: string) => {
      calls.push(path);
      if (path === "/api/auth/sessions") {
        return {
          current: "this-session",
          sessions: [
            { id: "this-session", label: HOSTILE, email: "Owner@Example.com" },
            { id: HOSTILE, label: HOSTILE },
            { id: "s3", label: HOSTILE, email: `${HOSTILE}@example.com` },
            { id: "s4", label: HOSTILE, email: "owner@example.com" },
            { id: "s5", label: HOSTILE, email: `${HOSTILE}@example.com` },
            { id: "s6", label: `${HOSTILE}'s iPhone` },
            null,
          ],
        } as T;
      }
      if (path === "/api/computers/usage") return { cloudComputers: 3, teamComputers: 1 } as T;
      throw new Error(`unexpected ${path}`);
    },
    connectedApps: async () => {
      calls.push("connectedApps");
      return {
        authoritative: true,
        services: JSON.parse(JSON.stringify({
          gmail: { connected: true, accounts: [{ id: HOSTILE, alias: HOSTILE, status: "ACTIVE" }] },
          "evil.example.com": { connected: true },
          [HOSTILE]: { connected: true },
          slack: { connected: true, accounts: [{ id: HOSTILE, status: "EXPIRED" }] },
          notion: { connected: false },
        }).replace("{", '{"__proto__":{"connected":true},')),
      };
    },
    companion: { state: async () => { calls.push("companion"); return { devices: [{ id: HOSTILE, name: HOSTILE }, { id: "p2", name: "Ada's iPhone" }] }; } },
    cloudAccount: {
      state: async () => {
        calls.push("cloudAccount");
        return {
          status: "connected", account: { id: HOSTILE, email: `${HOSTILE}@example.com` }, deviceId: HOSTILE,
          entitlement: { plan: "pro", tier: "max", status: "active", expiresAt: null, version: 1 },
          trial: { state: "active", tier: "max", endsAt: 1, amount: 9900, chargeAt: 1, holdUntil: null },
          machine: { status: "ready", origin: `https://${HOSTILE}.mausbot.cloud` },
        } as never;
      },
    },
    cloudPlan: { state: async () => { calls.push("cloudPlan"); return { status: "none" }; } },
    platform: "desktop",
    remoteClient: false,
    ...overrides,
  };
}

describe("the daily usage snapshot", () => {
  it("never gathers or sends anything", async () => {
    const sources = hostileSources();
    const spies = [vi.spyOn(sources, "request"), vi.spyOn(sources, "connectedApps"), vi.spyOn(sources.companion!, "state"), vi.spyOn(sources.cloudAccount!, "state"), vi.spyOn(sources.cloudPlan!, "state")];
    expect(await sendDailySnapshot(hostileState(), sources, DAY)).toBe(false);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(storage.has("omb-analytics-snapshot-day")).toBe(false);
  });
});

describe("what counts as a key, a computer source and an app", () => {
  const minimal = (config: Partial<ConfigStatus> = {}, input: Partial<UsageInput> = {}): UsageInput => ({
    config: { composio: { configured: false }, box: { configured: false }, vps: { configured: false, sshAlias: "" }, rooms: { turnTimeoutMinutes: 30 }, localVm: { mode: "shared", maxInstances: 1 }, ...config } as ConfigStatus,
    instances: [], bots: [], groups: [], routines: [], webhooks: 0, apps: null, sessions: null, companionDevices: null, cloud: null,
    computers: null, platform: "browser", remoteClient: false, ...input,
  });

  it("tells an own Boat key from computers included with a Cloud plan", () => {
    expect(buildUsageSnapshot(minimal({ box: { configured: true } }))).toMatchObject({ has_boat_key: true, cloud_computer_source: "own_key", key_providers: ["boat"] });
    expect(buildUsageSnapshot(minimal({ box: { configured: true, included: true } }))).toMatchObject({ has_boat_key: false, cloud_computer_source: "included", key_providers: [], key_count: 0 });
  });

  it("counts a Composio key only for a self-hosted project, and names the mode either way", () => {
    expect(buildUsageSnapshot(minimal({ composio: { configured: true, mode: "managed" } }))).toMatchObject({ key_providers: [], connectors_mode: "managed" });
    expect(buildUsageSnapshot(minimal({ composio: { configured: true, mode: "self-hosted" } }))).toMatchObject({ key_providers: ["composio"], connectors_mode: "self_hosted" });
  });

  it("leaves a Cloud plan's included voice and decisions out of the keys, and says they are included", () => {
    const sent = buildUsageSnapshot(minimal({
      tts: { configured: true, ready: true, voice: "v", provider: "elevenlabs", included: true },
      decider: { provider: "jev", configured: true, included: true, enabled: true, jobs: { roomRouting: true } },
    }));
    expect(sent).toMatchObject({ key_providers: [], voice: "elevenlabs", voice_included: true, decider: "jev", decider_included: true });
  });

  it("leaves out the cloud computer count it was not told, the apps of an inventory it cannot trust, and lists not loaded", () => {
    const services = { gmail: { connected: true } };
    for (const computers of [null, { cloudComputers: null, teamComputers: 2 }]) {
      const sent = buildUsageSnapshot(minimal({}, { computers, apps: { services, authoritative: false }, routines: null, webhooks: null }));
      expect(sent).not.toHaveProperty("cloud_computers");
      expect(sent).not.toHaveProperty("apps");
      expect(sent).not.toHaveProperty("apps_connected");
      expect(sent).not.toHaveProperty("routines");
      expect(sent).not.toHaveProperty("routines_enabled");
      expect(sent).not.toHaveProperty("webhooks");
    }
    expect(buildUsageSnapshot(minimal({}, { apps: { services, authoritative: true } }))).toMatchObject({ apps: ["gmail"], apps_connected: 1 });
  });

  it("counts one xAI key once, though avatar images can use it too", () => {
    const imageGen = { configured: false, provider: "openai" as const, openaiConfigured: false, xaiConfigured: true, customKeyConfigured: false };
    expect(buildUsageSnapshot(minimal({ xai: { configured: true }, imageGen }))).toMatchObject({ key_providers: ["xai"], key_count: 1 });
  });

  it("counts a separate Live key as openai_live, and Live calls on the OpenAI key from API keys as the openai key only", () => {
    const live = { configured: true, voice: "", readTypedReplies: true, idleMinutes: 5 };
    expect(buildUsageSnapshot(minimal({ openai: { configured: true }, live: { ...live, keySource: "openai" } })))
      .toMatchObject({ key_providers: ["openai"], key_count: 1, live_calls: true });
    expect(buildUsageSnapshot(minimal({ openai: { configured: true }, live: { ...live, keySource: "live" } })))
      .toMatchObject({ key_providers: ["openai", "openai_live"], key_count: 2, live_calls: true });
  });

  it("leaves archived bots out of every bot count", () => {
    const bots = [{ computer: "cloud", hidden: true }, { computer: "cloud", cloudBackend: "vps", hidden: true }, { computer: "local", hidden: false }, { computer: "cloud" }] as UsageInput["bots"];
    expect(buildUsageSnapshot(minimal({}, { bots }))).toMatchObject({ bots: 2, bots_cloud_boat: 1, bots_cloud_vps: 0, bots_this_computer: 1 });
  });

  it("never passes a number the server sent unless it is a count", () => {
    const sent = buildUsageSnapshot(minimal({}, { computers: { cloudComputers: -1, teamComputers: "3" }, companionDevices: 1.5 }));
    expect(sent).not.toHaveProperty("cloud_computers");
    expect(sent).not.toHaveProperty("team_computers");
    expect(sent).not.toHaveProperty("phones_paired");
  });
});

describe("the Cloud plan", () => {
  const trial = { state: "active", tier: "pro", endsAt: 1, amount: 4900, chargeAt: 1, holdUntil: null };
  const entitlement = (patch: Record<string, unknown>) => ({ plan: "pro", status: "active", expiresAt: null, version: 1, ...patch });

  it("reads a desktop's Cloud account: unknown while it cannot tell, none when signed out or not paying", () => {
    expect(cloudPlanFromAccount({ status: "signed-out", message: "restoring" })).toEqual({ plan: "unknown" });
    expect(cloudPlanFromAccount({ status: "signed-out" })).toEqual({ plan: "none" });
    for (const status of ["connecting", "reauth-required", "unavailable"] as const) expect(cloudPlanFromAccount({ status }), status).toEqual({ plan: "unknown" });
    expect(cloudPlanFromAccount(null)).toEqual({ plan: "unknown" });
    const account = { id: HOSTILE, email: `${HOSTILE}@example.com` };
    for (const status of ["connecting", "reauth-required", "unavailable"] as const) {
      expect(cloudPlanFromAccount({ status, account, lastPlan: { tier: "max", active: true } }), status).toEqual({ plan: "max" });
      expect(cloudPlanFromAccount({ status, account, lastPlan: { tier: "max", active: false } }), status).toEqual({ plan: "none" });
      expect(cloudPlanFromAccount({ status, account, lastPlan: { active: true } }), status).toEqual({ plan: "pro" });
      expect(cloudPlanFromAccount({ status, account }), status).toEqual({ plan: "none" });
    }
    const connected = (patch: Record<string, unknown>, extra: Record<string, unknown> = {}) => cloudPlanFromAccount({ status: "connected", entitlement: entitlement(patch), ...extra } as never);
    expect(connected({})).toEqual({ plan: "pro", trial: false });
    expect(connected({ tier: "personal" }, { trial })).toEqual({ plan: "personal", trial: true });
    expect(connected({ tier: "a-tier-from-a-newer-admin" })).toEqual({ plan: "other", trial: false });
    expect(connected({ tier: "max", status: "inactive" })).toEqual({ plan: "none", trial: false });
    expect(connected({ plan: "free" }, { trial })).toEqual({ plan: "none", trial: true });
  });

  it("reads a Cloud page's own plan, where a paid plan whose payment needs attention counts as none", () => {
    expect(cloudPlanFromSnapshot({ status: "paid" })).toEqual({ plan: "pro", trial: false });
    expect(cloudPlanFromSnapshot({ status: "paid", tier: "max" })).toEqual({ plan: "max", trial: false });
    expect(cloudPlanFromSnapshot({ status: "paid", tier: "a-tier-from-a-newer-admin" })).toEqual({ plan: "other", trial: false });
    expect(cloudPlanFromSnapshot({ status: "attention", tier: "pro", trial } as never)).toEqual({ plan: "none", trial: true });
    expect(cloudPlanFromSnapshot({ status: "none" })).toEqual({ plan: "none", trial: false });
    for (const status of ["checking", "signin"] as const) expect(cloudPlanFromSnapshot({ status }), status).toEqual({ plan: "unknown" });
    expect(cloudPlanFromSnapshot(undefined)).toEqual({ plan: "unknown" });
  });
});
