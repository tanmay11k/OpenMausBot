# Upstream Porting & Self-Hosted Deployment Guide

This guide documents every customization made on top of upstream OpenMausBot (`e1cc6a290`), how to port those changes cleanly onto a newer upstream release, and how to redeploy the Docker backend (`tanmay@10.0.0.10`) and signed macOS thin client (`/Applications/OpenMausBot.app`).

---

## 1. Git Baseline & Porting Workflow

- **Upstream repo:** `https://github.com/milind-soni/OpenMausBot.git`
- **Fork repo (`origin`):** `https://github.com/tanmay11k/OpenMausBot.git`
- **Upstream base commit:** `e1cc6a290`
- **Custom commit stack (`e1cc6a290..HEAD`):**
  1. `f19206bcb` — Remove telemetry and Cloud features; separate thin desktop client from Docker server
  2. `2d26ba124` — Remove unused imports and locals for strict TypeScript build
  3. `e5a314189` — Fix strict TypeScript/oxlint checks and update lockfile without `posthog-js`
  4. `083be08c3` — Hint at macOS Local Network permission on `ERR_ADDRESS_UNREACHABLE`
  5. `2f5f9aa02` — Include `@earendil-works/pi-coding-agent` in Docker server `ENGINES`
  6. `9e5fcfac3` — Remove `remoteClient` flag from thin client preload so server Settings show

### Option A: Rebase onto Upstream (Recommended for Routine Syncs)

```bash
git remote add upstream https://github.com/milind-soni/OpenMausBot.git 2>/dev/null || true
git fetch upstream

# Create a safety backup branch first
git branch backup/pre-port-$(date +%Y%m%d)

# Rebase our custom stack onto the new upstream/main
git rebase --onto upstream/main e1cc6a290 main
```

When conflicts occur:
- **Telemetry / Cloud / Updater files:** keep our disabled no-op behavior; check if upstream added any *new* telemetry/Cloud calls in unrelated files (see the audit search in Section 3).
- **`pnpm-lock.yaml`:** accept upstream's lockfile (`git checkout --theirs pnpm-lock.yaml`), then run `pnpm remove posthog-js` or `pnpm install --no-frozen-lockfile` so `posthog-js` stays out of `package.json` and `pnpm-lock.yaml`.
- **`compose.yaml` / `Dockerfile` / `electron-builder.yml` / `package.json`:** preserve upstream improvements while keeping the thin-client entrypoints, stripped `extraResources`, and Docker engine defaults.

### Option B: Clean Replay / Manual Re-Port

If upstream refactors too many files cleanly re-applying on top of a fresh branch is easier:

```bash
git checkout -b port/$(date +%Y%m%d) upstream/main
```

Then inspect each commit or subsystem diff against `e1cc6a290..9e5fcfac3`:

```bash
git diff --stat e1cc6a290..9e5fcfac3
```

---

## 2. Inventory of Custom Code Changes

For telemetry details and rationale, also see [telemetry-and-privacy-audit.md](telemetry-and-privacy-audit.md).

### A. Telemetry & Non-Essential Outbound Network Removal

| File | Change |
| :--- | :--- |
| `package.json`, `pnpm-lock.yaml` | Remove `"posthog-js"` dependency. |
| `src/lib/analytics.ts` | Replace PostHog client with no-ops (`analyticsEnabled() -> false`, `optAction() -> "none"`, `initAnalytics()`, `track()`, `setAnalyticsEnabled()`). Preserve non-telemetry helpers (`emailGateDone`, `setEmailGateDone`, location-stripping stubs if referenced). |
| `src/lib/usage-snapshot.ts`, `src/hooks/use-usage-snapshot.ts` | Disable periodic/daily `app_snapshot` collection and sending (`sendDailySnapshot`). |
| `src/components/AnalyticsRow.tsx` | Show analytics as permanently disabled with no opt-in toggle or external PostHog links. |
| `electron/launch-analytics.mjs` | Make `launchAnalyticsAllowed()` return `false` and `createLaunchAnalytics()` a no-op; remove PostHog endpoint/token and `fetch` calls. |
| `electron/desktop-prefs.mjs` | Force desktop analytics preference to `false` and disable Cloud updates-consent IPC sync. |
| `electron/updater.mjs` | Disable startup and periodic Electron auto-update network checks (`startUpdater()` resets to `idle` and returns). |
| `server/announcements/remote-file.ts` | Disable remote GitHub `raw.githubusercontent.com` fetches (`disabled -> true`); serve bundled/local files only. |
| `server/model-manifest/manifest.ts` | Disable remote GitHub model-manifest fetches (`fetchDisabled -> true`); serve `BUNDLED_MODEL_MANIFEST` / local cache only. |
| `server/update-check.ts` | Make `createUpdateChecker` return idle state (`available: false`) without polling GitHub Releases or `channels/stable.json`. |

### B. MausBot Account & MausBot Cloud Removal

| File | Change |
| :--- | :--- |
| `src/components/settings/settings-context.ts` | Force `plan = false` so Plan & Billing settings never appear. |
| `src/components/settings/pages/AccountPages.tsx` | Remove MausBot Cloud account sign-in/email/plan rows and organization sections. |
| `src/components/AppNotices.tsx` | Disable Cloud, Team, and mailing-list consent notices/banners. |
| `src/lib/cloud-add-web.ts` | Disable Cloud checkout / Cloud add web bridges. |
| `src/lib/whats-new.ts` | Disable Cloud-coupled What's New / announcement prompts. |
| `server/devs-report-send.ts` | Disable outbound Cloud bug-report submission/polling without leaving unused TS imports/locals (`TS6133`). |
| `electron/main.mjs` | Disable Cloud offers and startup Cloud account/sync initialization (still present in repo even though thin client uses `electron/client-main.mjs`). |

### C. Thin Desktop Client Separation

| File | Change / Purpose |
| :--- | :--- |
| `package.json` | Set `"main": "electron/client-main.mjs"`; add `"dev:client": "electron ."`; make `"package:prepare"` a no-op; point `"package"` to `"pnpm package:mac"`. |
| `electron-builder.yml` | Bundle only `electron/client-main.mjs`, `electron/client-preload.cjs`, `electron/client-connect.html`, `electron/client-store.mjs`, `package.json`, `LICENSE`, and `NOTICE`. Omit backend/local assets (`dist-server`, `dist-companion`, `cua`, `cloudflared`, `browser-engine`, `duckdb`, `skills`, `android-platform-tools`, speech helper, auto-update `publish` config). Set `notarize: false` and include `NSLocalNetworkUsageDescription` + `_openmausbot._tcp`. |
| `electron/client-main.mjs` | Lightweight Electron shell: manages saved remote server origins, session cookies, `/api/health` + `/api/auth/session` probes, deep links (`openmausbot://`), and hints at **System Settings → Privacy & Security → Local Network** on `ERR_ADDRESS_UNREACHABLE`. Never spawns a local backend server. |
| `electron/client-connect.html` | Connection picker UI for adding/switching/removing remote OpenMausBot servers. |
| `electron/client-store.mjs` | Persistent JSON store for saved server URLs, labels, and active selection (`client-store.node-test.mjs` covers it). |
| `electron/client-preload.cjs` | Exposes `window.ombClient` on `file:` connect page and a minimal `window.ogb` (`platform`, `app.version`, `openExternal`) on HTTP(S) server pages. **CRITICAL:** do **not** set `remoteClient: { active: true }` here — `settings-context.ts` and `settings-index.ts` use `remoteClient.active === true` to enter restricted companion-client mode, which hides **AI**, **Devices**, **Vault**, **Spending**, **Import & export**, **Features**, and Advanced Settings pages. |

### D. Docker Backend & Engines

| File | Change |
| :--- | :--- |
| `Dockerfile` | Uses `pnpm install --no-frozen-lockfile` in the build stage (needed whenever lockfile/package changes occur during porting). Runtime stage already runs OpenMausBot on `OMB_PORT=8799` with `agent-browser`, Chromium/Chrome, DuckDB, and `ENGINES`. |
| `compose.yaml` | Builds directly from `.` (`Dockerfile`) instead of pulling upstream prebuilt GHCR images; sets default build arg `ENGINES: ${ENGINES-@anthropic-ai/claude-code @openai/codex @earendil-works/pi-coding-agent}`. |

### E. Updated Unit Tests (10 Modified + 1 Added)

- Modified to assert disabled/no-op behavior:
  - `src/lib/analytics.test.ts`
  - `src/lib/analytics.wire.test.ts`
  - `src/lib/usage-snapshot.test.ts`
  - `src/hooks/use-usage-snapshot.test.ts`
  - `server/update-check.test.ts`
  - `server/announcements/release-notes.test.ts`
  - `server/model-manifest/manifest.test.ts`
  - `electron/updater.test.mjs`
  - `electron/launch-analytics.node-test.mjs`
  - `electron/desktop-prefs.node-test.mjs`
- Added:
  - `electron/client-store.node-test.mjs`

---

## 3. Pre-Deploy Audit & Local Verification

After porting onto a new upstream commit, verify no new telemetry or Cloud code crept in, and run typecheck/lint/tests before pushing or building:

```bash
# 1. Check for newly introduced telemetry / outbound check references
rg -n "posthog|us\.i\.posthog\.com|app_snapshot|desktop_launch" src/ electron/ server/ package.json

# 2. Check preload syntax and lint across whole repo (0 warnings/errors enforced)
node --check electron/client-preload.cjs
pnpm typecheck
pnpm lint

# 3. Run affected Vitest suites and Electron Node tests
pnpm vitest run \
  src/lib/analytics.test.ts \
  src/lib/analytics.wire.test.ts \
  src/lib/usage-snapshot.test.ts \
  src/hooks/use-usage-snapshot.test.ts \
  server/update-check.test.ts \
  server/announcements/release-notes.test.ts \
  server/model-manifest/manifest.test.ts \
  electron/updater.test.mjs

node --test \
  electron/client-store.node-test.mjs \
  electron/launch-analytics.node-test.mjs \
  electron/desktop-prefs.node-test.mjs
```

> **Note:** Check `electron/client-preload.cjs` before building: make sure `remoteClient` is absent from the `window.ogb` exposure.

---

## 4. Remote Docker Server Deployment (`tanmay@10.0.0.10`)

The remote host runs `~/OpenMausBot` on `x86_64` with two untracked runtime files that must stay intact across upgrades (`compose.override.yaml` and `.env`), plus the shared host directory `/home/tanmay/openmausbot-shared`.

> **Shell note:** `tanmay@10.0.0.10` uses `fish` as its default login shell, so wrap compound POSIX commands, `$(...)` substitutions, or `&&`/`||` chains passed over SSH inside `bash -c '...'` or `ssh tanmay@10.0.0.10 bash <<'EOF'`. Also note that `llama-swap` occupies `*:8080` on `10.0.0.10`, so OpenMausBot runs on port `8081`.

### Expected Server Layout & Untracked Files

1. **Shared host directory** (readable/writable by container UID `1000` / `1001` `maus`):

```bash
mkdir -p /home/tanmay/openmausbot-shared
chmod 0777 /home/tanmay/openmausbot-shared
# Set ACLs for container UIDs:
setfacl -R -m u:1000:rwx,u:1001:rwx -m d:u:1000:rwx,d:u:1001:rwx /home/tanmay/openmausbot-shared 2>/dev/null || true
```

2. **`~/OpenMausBot/.env`** (docker compose substitutes variables from `.env`, overriding defaults in `compose.yaml`):

```env
COMPOSE_PROJECT_NAME=openmausbot
OMB_BIND_ADDRESS=127.0.0.1
OMB_HTTP_PORT=8081
OMB_PUBLIC_URL=http://100.94.110.13:8081
OMB_WEBHOOK_PUBLIC_URL=
OMB_HTTPS_HOST=https-disabled.invalid
OMB_BASE_IMAGE=openmausbot-source:latest
OMB_LOCAL_IMAGE=openmausbot-local:latest
CADDY_IMAGE=caddy:2
ENGINES="@anthropic-ai/claude-code @openai/codex @earendil-works/pi-coding-agent"
OMB_PHONE_RELAY=
OMB_LICENSE_KEY=
```

> **Important:** `ENGINES` in `~/OpenMausBot/.env` overrides `compose.yaml`. Ensure `@earendil-works/pi-coding-agent` remains listed in `.env`, and keep `OMB_HTTP_PORT=8081` so Caddy does not conflict with `llama-swap` on `*:8080`.

3. **`~/OpenMausBot/compose.override.yaml`** (bind mount, telemetry domain sinkhole, LAN + Tailscale Caddy ports):

```yaml
services:
  omb:
    volumes:
      - /home/tanmay/openmausbot-shared:/data/shared
    environment:
      OMB_PUBLIC_URL: "http://10.0.0.10:8081"
      OMB_DISABLE_ANNOUNCEMENTS: "1"
      OMB_DISABLE_MODEL_CATALOG_FETCH: "1"
      OMB_DISABLE_MODEL_MANIFEST_FETCH: "1"
    extra_hosts:
      - "us.i.posthog.com:127.0.0.1"
    security_opt:
      - no-new-privileges:true
    pids_limit: 512
  caddy:
    ports:
      - "10.0.0.10:8081:80"
      - "100.94.110.13:8081:80"
```

### In-Place Upgrade (Preserves `/data` Volume, Pi Config, Antigravity & Pairings)

```bash
ssh tanmay@10.0.0.10 'bash -c "
  cd ~/OpenMausBot &&
  git fetch origin &&
  git reset --hard origin/main &&
  docker compose up -d --build &&
  docker compose ps
"'
```

*(Note: `git reset --hard origin/main` leaves untracked `.env` and `compose.override.yaml` untouched.)*

Verify health from your Mac:

```bash
curl -fsS http://10.0.0.10:8081/api/health
curl -fsS http://100.94.110.13:8081/api/health
```

### Fresh Wipe (Only When Starting Completely Clean)

```bash
ssh tanmay@10.0.0.10 'bash -c "cd ~/OpenMausBot && docker compose down -v && docker compose up -d --build"'
```

If you run `docker compose down -v`, the Docker `/data` volume is recreated empty, so re-run **Section 5** below afterwards.

---

## 5. Post-Wipe Engine Setup (Pi + `llama-swap` & Antigravity) & Pairing

Run these only after a fresh volume (`docker compose down -v`) or if `/data/.pi` / `/data/.openmausbot` needs re-provisioning.

### A. Configure Pi (`@earendil-works/pi-coding-agent`) with All `llama-swap` Models (`http://10.0.0.10:8080/v1`)

Inside the `openmausbot-omb-1` container, query `http://10.0.0.10:8080/v1/models`, write `/data/.pi/agent/models.json` and `/data/.pi/agent/settings.json`, and call OpenMausBot's internal server API (`127.0.0.1:8799`) to refresh Pi's model list:

```bash
ssh tanmay@10.0.0.10 'bash -c "docker exec -i openmausbot-omb-1 node - <<'\''NODE'\''
const fs = require(\"node:fs\");
const path = require(\"node:path\");

(async () => {
  const baseUrl = \"http://10.0.0.10:8080/v1\";
  const res = await fetch(\`\${baseUrl}/models\`);
  if (!res.ok) throw new Error(\`Failed to fetch models: \${res.status}\`);
  const payload = await res.json();
  const ids = (payload.data || []).map((m) => m.id).filter(Boolean);
  if (ids.length === 0) throw new Error(\"No models returned from llama-swap\");

  const defaultModel = ids.includes(\"Qwen3.8 Flash-Next Coder\") ? \"Qwen3.8 Flash-Next Coder\" : ids[0];
  const modelsConfig = {
    providers: {
      \"llama-swap\": {
        baseUrl,
        api: \"openai-completions\",
        apiKey: \"llama-swap\",
        compat: { supportsDeveloperRole: false, supportsReasoningEffort: true },
        models: ids.map((id) => ({
          id,
          name: id,
          reasoning: false,
          input: [\"text\"],
          contextWindow: id.toLowerCase().includes(\"inkling\") ? 600000 : 131072,
          maxTokens: 16384,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        })),
      },
    },
  };

  const agentDir = \"/data/.pi/agent\";
  fs.mkdirSync(agentDir, { recursive: true });
  fs.writeFileSync(path.join(agentDir, \"models.json\"), JSON.stringify(modelsConfig, null, 2));
  fs.writeFileSync(path.join(agentDir, \"settings.json\"), JSON.stringify({
    defaultProvider: \"llama-swap\",
    defaultModel,
  }, null, 2));

  const refresh = await fetch(\"http://127.0.0.1:8799/api/instances/pi/refresh-models\", {
    method: \"POST\",
    headers: { \"content-type\": \"application/json\" },
    body: \"{}\",
  });
  console.log(\"pi/refresh-models:\", refresh.status, await refresh.text());
})();
NODE"'
```

### B. Install Google Antigravity (`antigravity`)

Trigger Antigravity installation on the server (requires signing in with Google in **Settings → AI** afterwards):

```bash
ssh tanmay@10.0.0.10 'bash -c "docker exec openmausbot-omb-1 node -e '\''
fetch(\"http://127.0.0.1:8799/api/instances/antigravity/install\", {
  method: \"POST\",
  headers: { \"content-type\": \"application/json\" },
  body: \"{}\",
}).then(async (r) => console.log(r.status, await r.text()));
'\''"'
```

### C. Mint Pairing Codes

- **Desktop / Full Admin access:**

```bash
ssh tanmay@10.0.0.10 'bash -c "cd ~/OpenMausBot && docker compose exec -T omb openmausbot pair"'
```

- **Mobile (chat and approvals only):**

```bash
ssh tanmay@10.0.0.10 'bash -c "cd ~/OpenMausBot && docker compose exec -T omb openmausbot pair --phone"'
# Or Android deep-link format:
ssh tanmay@10.0.0.10 'bash -c "cd ~/OpenMausBot && docker compose exec -T omb openmausbot pair --phone android"'
```

> Note: QR codes generated by the CLI encode `OMB_PUBLIC_URL` (`http://10.0.0.10:8081` from `compose.override.yaml`). When pairing over Tailscale instead of LAN, use `http://100.94.110.13:8081/pair#code=<CODE>`.

---

## 6. Build, Sign & Reinstall the macOS Thin Client

Run these on your Apple Silicon Mac in `/Users/tanmay-air/Desktop/OpenMausBot`:

```bash
# Quit the running desktop app cleanly
osascript -e 'tell application "OpenMausBot" to quit' 2>/dev/null || true

# Build the signed arm64 app directory bundle
# IMPORTANT: Do NOT set CSC_IDENTITY_AUTO_DISCOVERY=false!
pnpm exec electron-builder --mac dir --arm64 --publish never

# Install to /Applications (preserves saved server list & session cookies in ~/Library/Application Support/OpenMausBot)
rm -rf /Applications/OpenMausBot.app
ditto release/mac-arm64/OpenMausBot.app /Applications/OpenMausBot.app

# Verify bundle signature and Info.plist binding
codesign --verify --deep --strict /Applications/OpenMausBot.app
codesign -dvv /Applications/OpenMausBot.app 2>&1 | grep -E "Authority|Info.plist|Identifier|Signature"
```

If you ever need a completely fresh client wipe on the Mac as well:

```bash
rm -rf ~/Library/Application\ Support/OpenMausBot ~/Library/Caches/com.openmausbot.app* ~/Library/Preferences/com.openmausbot.app.plist
```

---

## 7. Known Pitfalls & Rules Not to Break

1. **Never pass `CSC_IDENTITY_AUTO_DISCOVERY=false` on macOS:** ad-hoc / linker-signed builds leave `Info.plist=not bound`, causing macOS Local Network privacy to block private/Tailscale connections with `net::ERR_ADDRESS_UNREACHABLE`. Always let `electron-builder` sign with your `Apple Development` certificate.
2. **Never set `remoteClient: { active: true }` in `electron/client-preload.cjs`:** doing so switches the Settings UI into restricted companion-client mode and hides **AI**, **Devices**, **Vault**, **Spending**, **Import & export**, **Features**, and Advanced pages.
3. **`.env` overrides `compose.yaml` `ENGINES` and ports:** updating `ENGINES` only in `compose.yaml` won't install Pi on `10.0.0.10` unless `~/OpenMausBot/.env` on the server also includes `@earendil-works/pi-coding-agent` (and keep `OMB_HTTP_PORT=8081` so Caddy does not clash with `llama-swap` on `*:8080`).
4. **Always send `Content-Type: application/json` with `{}` on server `POST` routes:** internal endpoints like `/api/instances/pi/refresh-models` and `/api/instances/antigravity/install` reject bodyless requests with `415 {"error":"content-type must be application/json"}`.
5. **Container port `8799` vs host Caddy port `8081`:** inside `openmausbot-omb-1`, OpenMausBot listens on `127.0.0.1:8799` (`OMB_PORT`), not `8080`. External clients connect through Caddy on host port `8081` (`10.0.0.10:8081` / `100.94.110.13:8081`).
6. **Keep `--no-frozen-lockfile` in `Dockerfile`:** whenever `package.json` is edited (like removing `posthog-js`), Docker builds fail unless dependencies resolve cleanly or `pnpm-lock.yaml` is regenerated alongside `package.json`.
7. **`tanmay@10.0.0.10` uses `fish` as login shell:** wrap remote SSH commands using POSIX `&&`, `||`, `$(...)`, or heredocs in `bash -c '...'` / `ssh tanmay@10.0.0.10 bash`.
