import assert from "node:assert/strict";
import test from "node:test";
import { createLaunchAnalytics, desktopLaunchAnalytics, launchAnalyticsAllowed } from "./launch-analytics.mjs";

function launch(options = {}) {
  const sent = [];
  const analytics = createLaunchAnalytics({
    fetch: async (url, init) => { sent.push({ url, init }); return { ok: true }; },
    ...options,
  });
  return { analytics, sent };
}

test("launch analytics never sends stages, failure reasons, or crashes", () => {
  const { analytics, sent } = launch({ choice: () => true, lastVersion: null, version: "0.1.170", platform: "darwin", packaged: true, env: {} });
  analytics.stage("started", { hidden: false });
  analytics.stage("server_spawned");
  analytics.stage("server_ready");
  analytics.stage("window_shown", { reason: "painted" });
  analytics.serverFailed("timeout");
  analytics.stage("server_failed");
  analytics.crashed({ kind: "renderer", surface: "main-window", reason: "crashed" });
  assert.equal(sent.length, 0);
});

test("launchAnalyticsAllowed is always false", () => {
  assert.equal(launchAnalyticsAllowed({ packaged: true, env: {}, choice: true, firstLaunch: true, lastVersion: null }), false);
  assert.equal(launchAnalyticsAllowed({ packaged: true, env: {}, choice: null, firstLaunch: true, lastVersion: null }), false);
  assert.equal(launchAnalyticsAllowed({ packaged: true, env: {}, choice: false, firstLaunch: false, lastVersion: "0.1.113" }), false);
});

test("desktopLaunchAnalytics returns a no-op tracker", () => {
  const tracker = desktopLaunchAnalytics();
  assert.doesNotThrow(() => {
    tracker.stage("started");
    tracker.serverFailed("timeout");
    tracker.crashed({ kind: "renderer", surface: "main-window", reason: "crashed" });
  });
});
