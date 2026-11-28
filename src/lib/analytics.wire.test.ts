// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";

const sent: Array<{ url: string; body: unknown }> = [];
vi.stubGlobal("fetch", async (input: unknown, init?: { body?: unknown }) => {
  sent.push({ url: String((input as { url?: string })?.url ?? input), body: init?.body });
  return { status: 200, ok: true };
});
Object.defineProperty(navigator, "sendBeacon", {
  configurable: true,
  value: (url: string, body: unknown) => {
    sent.push({ url, body });
    return true;
  },
});

it("sends zero network requests on initAnalytics, track, and setAnalyticsEnabled", async () => {
  const analytics = await import("./analytics");
  await analytics.initAnalytics();
  analytics.setAnalyticsEnabled(true);
  analytics.track("app_snapshot", { bots: 3 });
  expect(analytics.analyticsEnabled()).toBe(false);
  expect(sent).toEqual([]);
  expect(document.querySelectorAll("script")).toHaveLength(0);
});
