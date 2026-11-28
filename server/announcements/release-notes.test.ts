import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { compareVersions } from "../../shared/announcements.ts";
import { type ReleaseFeed } from "../../shared/release-notes.ts";
import { BUNDLED_RELEASES, ReleaseNotesStore, RELEASES_MAX_BYTES } from "./release-notes.ts";

const NOW = Date.parse("2026-12-01T10:00:00Z");
const scratch: string[] = [];
afterEach(() => { for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const dataDir = () => { const dir = mkdtempSync(join(tmpdir(), "omb-release-notes-")); scratch.push(dir); return dir; };
const release = (version: string, items: string[] = ["**Faster.** Much."]) => ({ version, date: "2026-11-30T00:00:00Z", sections: [{ title: "Fixes", items }] });
const feed = (updatedAt: string, releases: unknown[]) => ({ version: 1, updatedAt, releases }) as ReleaseFeed;
const answer = (body: unknown, init: ResponseInit = { status: 200 }) => new Response(typeof body === "string" ? body : JSON.stringify(body), init);

function subject(options: { fetch?: typeof fetch; dir?: string; env?: NodeJS.ProcessEnv } = {}) {
  const log = vi.fn();
  const store = new ReleaseNotesStore({ dataDir: options.dir ?? dataDir(), bundled: feed("2026-11-01T00:00:00Z", [release("0.1.1")]), now: () => NOW, log, env: options.env ?? {}, fetch: options.fetch });
  return { store, log };
}

it("bundles the repository's file: newest first, at most twenty, and well under the size an install reads", () => {
  expect(BUNDLED_RELEASES.releases.length).toBeGreaterThan(0);
  expect(BUNDLED_RELEASES.releases.length).toBeLessThanOrEqual(20);
  const versions = BUNDLED_RELEASES.releases.map((entry) => entry.version);
  expect([...versions].sort((a, b) => compareVersions(b, a) ?? 0)).toEqual(versions);
  expect(Buffer.byteLength(JSON.stringify(BUNDLED_RELEASES))).toBeLessThan(RELEASES_MAX_BYTES);
});

describe("the release notes store", () => {
  it("never downloads remote release notes and returns empty when disabled", async () => {
    const fetchMock = vi.fn();
    const { store } = subject({ fetch: fetchMock as unknown as typeof fetch });
    await store.ready();
    await store.refresh({ force: true });
    expect(store.releases()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
