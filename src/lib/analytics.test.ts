import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { analyticsEnabled, analyticsSurface, initAnalytics, locationProperty, optAction, setAnalyticsEnabled, track, withoutLocation } from "./analytics";

const store = new Map<string, string>();
const baseStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", baseStorage);
});
afterEach(() => vi.unstubAllGlobals());

describe("analytics disabled", () => {
  it("always reports analyticsEnabled() as false and optAction() as none", () => {
    expect(analyticsEnabled()).toBe(false);
    setAnalyticsEnabled(true);
    expect(analyticsEnabled()).toBe(false);
    expect(optAction(true, false)).toBe("none");
    expect(optAction(true, true)).toBe("none");
    expect(optAction(false, true)).toBe("none");
    expect(optAction(false, false)).toBe("none");
  });

  it("initAnalytics and track are no-ops and do not touch install markers", async () => {
    await initAnalytics();
    track("app_opened", { platform: "browser" });
    expect(store.get("omb-installed")).toBeUndefined();
    expect(store.get("omb-analytics-active-day")).toBeUndefined();
  });

  it("keeps locationProperty and withoutLocation scrubbing functional", () => {
    expect(locationProperty("$current_url")).toBe(true);
    expect(locationProperty("utm_source")).toBe(true);
    expect(locationProperty("bots")).toBe(false);
    const cleaned = withoutLocation({
      event: "app_snapshot",
      properties: { bots: 3, $current_url: "https://example.test", utm_source: "hn" },
    });
    expect(cleaned).toEqual({ event: "app_snapshot", properties: { bots: 3 } });
    expect(withoutLocation(null)).toBeNull();
  });

  it("detects analyticsSurface", () => {
    expect(analyticsSurface()).toBe("server");
    vi.stubGlobal("window", { ogb: { environments: {} } });
    expect(analyticsSurface()).toBe("local");
  });
});
