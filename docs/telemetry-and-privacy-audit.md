# Telemetry and Privacy Audit

This document inventories all telemetry, analytics, diagnostics, background outbound requests, redaction, and privacy controls in OpenMausBot, along with the changes applied to eliminate all non-essential telemetry and background data transmission.

---

## 1. Usage Analytics & Telemetry (PostHog)

Prior to modification, OpenMausBot used **PostHog** (`https://us.i.posthog.com`, write-only token `phc_m2hP39w8y2gLPvHgDvSXAu6xcZ3agjf4ruL56rGcMZEe`) for optional, anonymous product analytics (enabled by default, opt-out via **Settings → General → Usage analytics**).

- **Client / Renderer Analytics** — [`src/lib/analytics.ts`](../src/lib/analytics.ts)
  - Lazily imported `posthog-js` (`^1.415.6` in `package.json`) when enabled; disabled autocapture, pageviews, surveys, referrer/campaign tracking, URL hashes, and `/flags` polling (`advanced_disable_flags: true`).
  - Stripped `$current_url`, `$host`, `$pathname`, `$referrer`, `utm_*`, click IDs, and `$initial_*`/`$session_entry_*` copies via `withoutLocation()`.
  - Sent lifecycle events (`app_first_open`, `app_opened`, daily `app_active`) and feature events via `track()`.
  - Also contains `emailGateDone` / `setEmailGateDone` (`omb-email-gate` in `localStorage`) used by [`src/components/onboarding/WelcomeGate.tsx`](../src/components/onboarding/WelcomeGate.tsx).
- **Property Allowlist** — [`src/lib/analytics-allowlist.ts`](../src/lib/analytics-allowlist.ts)
  - Restricted event properties to counts, booleans, and fixed allowlisted values (providers, engines, curated apps, roles, plans); unknown strings coerced to `"other"`.
- **Daily Configuration Snapshot (`app_snapshot`)** — [`src/lib/usage-snapshot.ts`](../src/lib/usage-snapshot.ts), [`src/hooks/use-usage-snapshot.ts`](../src/hooks/use-usage-snapshot.ts)
  - Checked hourly when connected as owner/admin and sent at most once per UTC day (`app_snapshot`), querying `/api/auth/sessions`, `/api/computers/usage`, connected apps, paired companion devices, and Cloud plan state.
- **Desktop Main-Process Launch Telemetry (`desktop_launch`)** — [`electron/launch-analytics.mjs`](../electron/launch-analytics.mjs)
  - In packaged desktop builds (outside CI/smoke tests), posted startup stage timings and failure/crash reasons (`started`, `server_spawned`, `server_ready`, `server_failed`, `window_shown`, `page_load_failed`, `page_crashed`) to `https://us.i.posthog.com/i/v0/e/` using an ephemeral per-launch UUID (`$process_person_profile: false`).
- **Opt-Out Persistence & UI**
  - [`electron/desktop-prefs.mjs`](../electron/desktop-prefs.mjs) & [`electron/preload.cjs`](../electron/preload.cjs) — persisted the desktop analytics toggle across dynamic local ports; remote/Cloud pages inside Electron inherited `false` when opted out.
  - [`src/components/AnalyticsRow.tsx`](../src/components/AnalyticsRow.tsx) — Settings UI switch.
- **Documentation & Tests**
  - [`docs/analytics.md`](analytics.md), [`apps/docs/content/docs/security/analytics.mdx`](../apps/docs/content/docs/security/analytics.mdx), [`README.md`](../README.md)
  - [`src/lib/analytics.test.ts`](../src/lib/analytics.test.ts), [`src/lib/analytics.wire.test.ts`](../src/lib/analytics.wire.test.ts), [`src/lib/analytics-allowlist.test.ts`](../src/lib/analytics-allowlist.test.ts), [`src/lib/usage-snapshot.test.ts`](../src/lib/usage-snapshot.test.ts), [`src/hooks/use-usage-snapshot.test.ts`](../src/hooks/use-usage-snapshot.test.ts), [`electron/launch-analytics.node-test.mjs`](../electron/launch-analytics.node-test.mjs), [`scripts/testing/analytics-docs.test.ts`](../scripts/testing/analytics-docs.test.ts).

---

## 2. Diagnostics, Crash Logging & Metrics (Local / Operational)

- **Desktop Crash Logging & Diagnostics Export** — [`electron/diagnostics.mjs`](../electron/diagnostics.mjs), [`src/components/DiagnosticsRow.tsx`](../src/components/DiagnosticsRow.tsx)
  - Hooks `uncaughtExceptionMonitor`, `render-process-gone`, and `child-process-gone`, writing allowlisted metadata (reason, process type, exit code, error name) to an owner-only (`0o600`) local log file — never automatically uploaded.
  - Manual support export (`buildDiagnosticsReport()`) includes only numeric/boolean config summaries and scrubs all log tails and URL query strings with `redactSecretsInLine()`.
- **Server Performance & Storage Diagnostics** — [`server/routes/perf-diagnostics.ts`](../server/routes/perf-diagnostics.ts), [`server/perf/perf-report.ts`](../server/perf/perf-report.ts), [`server/perf/disk-usage.ts`](../server/perf/disk-usage.ts), [`server/perf/turn-timings.ts`](../server/perf/turn-timings.ts)
  - Admin-scoped local `/api/diagnostics/*` endpoints returning checked numeric timings, fixed phase/stall codes, and opaque IDs; privacy invariants tested in [`server/perf/perf-privacy.test.ts`](../server/perf/perf-privacy.test.ts).
- **Relay Operational Metrics** — [`relay/src/metrics.ts`](../relay/src/metrics.ts)
  - In-memory Prometheus-style counters, gauges, UTC daily peaks, and event-loop lag for the phone relay server (no user content).

---

## 3. Background Outbound Network Checks (Non-Telemetry)

- **Announcements & Release Notes** — [`server/announcements/remote-file.ts`](../server/announcements/remote-file.ts), [`docs/announcements.md`](announcements.md)
  - Hourly anonymous `GET` to `raw.githubusercontent.com/milind-soni/OpenMausBot/main/announcements/...` (`announcements.json` and `releases.json`).
- **Model Manifest** — [`server/model-manifest/manifest.ts`](../server/model-manifest/manifest.ts)
  - Periodic `GET` to `raw.githubusercontent.com/milind-soni/OpenMausBot/main/server/model-manifest/model-manifest.json`.
- **Update Checks**
  - Server: [`server/update-check.ts`](../server/update-check.ts) — hourly `GET` to GitHub Releases API (`api.github.com`) or `raw.githubusercontent.com/.../channels/stable.json`.
  - Desktop: [`electron/updater.mjs`](../electron/updater.mjs) + vendored [`electron/vendor/electron-updater.cjs`](../electron/vendor/electron-updater.cjs) — startup (15s) and hourly auto-update checks.
- **Email Updates Consent** — [`electron/updates-consent.mjs`](../electron/updates-consent.mjs), [`src/components/UpdatesConsent.tsx`](../src/components/UpdatesConsent.tsx)
  - Synced mailing-list update opt-in / decline / withdrawal records with MausBot Cloud Admin (`cloudAccount`).

---

## 4. Privacy Controls, Secret Redaction & Isolation (Operational)

- **Secret & Credential Redaction**
  - [`shared/redact.ts`](../shared/redact.ts) — masks API key prefixes, JWTs, PEM private key blocks, Bearer/Basic auth headers, secret key-value assignments, and sensitive CLI flags.
  - [`server/redact.ts`](../server/redact.ts) — recursive object/array secret scrubber for native protocol logs.
  - [`server/message-redaction.ts`](../server/message-redaction.ts) — scrubs secrets from bot-authored messages, tool summaries, routine runs, and cards before persistence.
  - [`evals/golden/redact/redact-thread.ts`](../evals/golden/redact/redact-thread.ts) & [`evals/golden/redact/leak-scan.ts`](../evals/golden/redact/leak-scan.ts) — evaluation transcript redaction and leak scanning.
- **OS & User Consent Gates**
  - [`electron/privacy-settings.mjs`](../electron/privacy-settings.mjs) — macOS Privacy & Security System Settings deep links (Microphone, Screen Recording, Speech Recognition, Accessibility) and microphone access prompts.
  - [`server/your-computer-consent.ts`](../server/your-computer-consent.ts) — per-turn explicit Allow/Deny prompt before a bot controls the user's computer.
  - [`shared/call-consent.ts`](../shared/call-consent.ts) — strict spoken consent parser for voice/Live call permission cards.
- **Mobile & Multi-Tenant Privacy**
  - [`docs/ios-privacy.md`](ios-privacy.md) — iOS companion privacy spec (no ad/analytics SDKs, Keychain/App Group isolation, HPKE-encrypted credential handoff, APNs push token lifecycle).
  - [`server/bot-wire-privacy.e2e.test.ts`](../server/bot-wire-privacy.e2e.test.ts) & [`server/cloud-team-privacy-holes.e2e.test.ts`](../server/cloud-team-privacy-holes.e2e.test.ts) — runtime/E2E privacy boundary tests.

---

## 5. Changes Applied to Eliminate Non-Essential Telemetry & Outbound Requests

The following changes were applied while keeping all core operational features (AI provider calls, user-configured MCP/tools, local server, bundled model manifest, secret redaction, OS privacy permissions, and user consent gates) intact:

1. **Removed PostHog & product analytics**
   - Removed `"posthog-js"` from [`package.json`](../package.json).
   - Replaced [`src/lib/analytics.ts`](../src/lib/analytics.ts) with no-op analytics functions (`analyticsEnabled() -> false`, `initAnalytics()`, `track()`, `setAnalyticsEnabled()`, `optAction() -> "none"`), keeping location-stripping and `omb-email-gate` helpers intact.
   - Disabled the daily usage snapshot hook and sender in [`src/hooks/use-usage-snapshot.ts`](../src/hooks/use-usage-snapshot.ts) and [`src/lib/usage-snapshot.ts`](../src/lib/usage-snapshot.ts).
   - Disabled Electron main-process launch telemetry in [`electron/launch-analytics.mjs`](../electron/launch-analytics.mjs) (`launchAnalyticsAllowed() -> false`, no-op `createLaunchAnalytics()`, removed PostHog endpoint/token and `fetch` calls).
   - Locked desktop analytics preference IPC to `false` and disabled Cloud email updates-consent background sync in [`electron/desktop-prefs.mjs`](../electron/desktop-prefs.mjs).
   - Updated [`src/components/AnalyticsRow.tsx`](../src/components/AnalyticsRow.tsx) to show analytics as permanently disabled without external links.
2. **Disabled unsolicited background GitHub / update checks**
   - Disabled remote JSON fetching in [`server/announcements/remote-file.ts`](../server/announcements/remote-file.ts) (`disabled -> true`, serves bundled/local data only).
   - Disabled remote model manifest fetching in [`server/model-manifest/manifest.ts`](../server/model-manifest/manifest.ts) (`fetchDisabled -> true`, serves `BUNDLED_MODEL_MANIFEST` / local cache only).
   - Disabled server GitHub release/channel polling in [`server/update-check.ts`](../server/update-check.ts) (`createUpdateChecker` returns `base()` with `available: false` without network requests).
   - Disabled Electron auto-updater startup and periodic checks in [`electron/updater.mjs`](../electron/updater.mjs) (`startUpdater()` immediately resets to `idle` and returns).

3. **Removed MausBot Account & MausBot Cloud features**
   - Disabled Cloud web checkout/sign-in bridges in [`src/lib/cloud-add-web.ts`](../src/lib/cloud-add-web.ts) and [`src/lib/whats-new.ts`](../src/lib/whats-new.ts).
   - Disabled Cloud, Team, and mailing-list consent notices in [`src/components/AppNotices.tsx`](../src/components/AppNotices.tsx).
   - Removed the Plan/Billing Settings page and Cloud account/email rows from [`src/components/settings/settings-context.ts`](../src/components/settings/settings-context.ts) and [`src/components/settings/pages/AccountPages.tsx`](../src/components/settings/pages/AccountPages.tsx).
   - Disabled Cloud bug-report submission/polling in [`server/devs-report-send.ts`](../server/devs-report-send.ts).
   - Disabled Cloud offers and startup Cloud account/sync initialization in [`electron/main.mjs`](../electron/main.mjs).

4. **Separated the Thin Desktop Client from the Docker Backend**
   - **Docker backend** ([`compose.yaml`](../compose.yaml), [`Dockerfile`](../Dockerfile)): builds and runs the OpenMausBot backend server + Caddy reverse proxy directly from this repository (`docker compose up -d --build`, then `docker compose exec omb openmausbot pair`).
   - **Thin desktop client** ([`electron/client-main.mjs`](../electron/client-main.mjs), [`electron/client-preload.cjs`](../electron/client-preload.cjs), [`electron/client-connect.html`](../electron/client-connect.html), [`electron/client-store.mjs`](../electron/client-store.mjs), [`package.json`](../package.json), [`electron-builder.yml`](../electron-builder.yml)): runs and packages only the lightweight Electron shell connecting to the user's self-hosted server, without bundling or spawning `dist-server`, `dist-companion`, `cua`, `browser-engine`, `duckdb`, `cloudflared`, `skills`, or `android-platform-tools`.
     - Run locally: `pnpm dev:client`
     - Package client: `pnpm package` (or `pnpm package:mac` / `pnpm package:win` / `pnpm package:linux`)

