import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BUNDLED_MODEL_MANIFEST, engineCatalogFrom } from "./bundled.ts";
import {
  ModelManifestStore,
  modelManifestCachePath,
  withCliVersionGate,
} from "./manifest.ts";
import { CLAUDE_MODEL_ID, parseModelManifest, type ModelManifestData } from "./schema.ts";

const NOW = Date.parse("2026-11-10T12:00:00Z");
const scratchDirs: string[] = [];

afterEach(() => {
  for (const dir of scratchDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function dataDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "omb-model-manifest-"));
  scratchDirs.push(dir);
  return dir;
}

function manifest(updatedAt: string, ids = ["synthetic-current"], extra: Partial<ModelManifestData> = {}): ModelManifestData {
  return {
    version: 1,
    updatedAt,
    engines: {
      claude: { default: ids[0]!, models: ids.map((id) => ({ id, name: id, status: "current" as const })) },
    },
    ...extra,
  };
}

const bundled = manifest("2026-11-01T00:00:00Z", ["bundled-model"]);

function store(options: Partial<ConstructorParameters<typeof ModelManifestStore>[0]> & { fetch?: typeof fetch; dir?: string } = {}) {
  const { dir = dataDir(), ...rest } = options;
  const log = vi.fn();
  let time = NOW;
  return {
    dir,
    log,
    advance: (ms: number) => { time += ms; },
    manifest: new ModelManifestStore({ dataDir: dir, bundled, now: () => time, log, env: {}, ...rest }),
  };
}

function writeCache(dir: string, data: unknown, fetchedAtMs = NOW - 1000): void {
  const path = modelManifestCachePath(dir);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify({ fetchedAtMs, manifest: data }));
}

describe("reading the current list", () => {
  it("starts from the bundled copy and never touches the network", () => {
    const fetchMock = vi.fn();
    const { manifest: subject } = store({ fetch: fetchMock });
    expect(subject.current().engines.claude!.models[0]!.id).toBe("bundled-model");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("loads a newer disk cache", () => {
    const dir = dataDir();
    writeCache(dir, manifest("2026-11-05T00:00:00Z", ["cached-model"]));
    expect(store({ dir }).manifest.current().engines.claude!.models[0]!.id).toBe("cached-model");
  });

  it("an older or corrupt disk cache never overrides the bundled copy", () => {
    const dir = dataDir();
    writeCache(dir, manifest("2026-10-01T00:00:00Z", ["old-cached-model"]));
    expect(store({ dir }).manifest.current().engines.claude!.models[0]!.id).toBe("bundled-model");
    writeFileSync(modelManifestCachePath(dir), "{ corrupt");
    expect(store({ dir }).manifest.current().engines.claude!.models[0]!.id).toBe("bundled-model");
  });
});

describe("downloads", () => {
  it("never fetches from the network on refresh, refreshOnDemand, or refreshInBackground", async () => {
    const fetchMock = vi.fn();
    const subject = store({ fetch: fetchMock as unknown as typeof fetch });
    await subject.manifest.refresh({ force: true });
    await subject.manifest.refreshOnDemand();
    subject.manifest.refreshInBackground();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(subject.manifest.current().engines.claude!.models[0]!.id).toBe("bundled-model");
    expect(engineCatalogFrom(subject.manifest.current(), "grok")).toBeNull();
  });
});

describe("the CLI version gate", () => {
  const payload = (): ModelManifestData => manifest("2026-11-09T00:00:00Z", ["base-model", "new-model"]);
  const gated = () => {
    const data = payload();
    data.engines.claude!.models[1]!.minCliVersion = "2.1.321";
    return store({ bundled: data }).manifest;
  };
  const catalog = () => ({ default: "base-model", options: [{ id: "base-model", label: "b" }, { id: "new-model", label: "n" }, { id: "local", label: "l", custom: true as const }] });

  it("marks a model the installed CLI is too old for and leaves the rest", () => {
    const options = withCliVersionGate(catalog(), "claude", [2, 1, 320], gated()).options;
    expect(options.find((option) => option.id === "new-model")?.needsCliUpdate).toBe("2.1.321");
    expect(options.find((option) => option.id === "base-model")?.needsCliUpdate).toBeUndefined();
    expect(options.find((option) => option.id === "local")?.needsCliUpdate).toBeUndefined();
  });

  it("clears the mark once the CLI is new enough, and marks nothing for an unknown version", () => {
    const store = gated();
    const marked = withCliVersionGate(catalog(), "claude", [2, 1, 320], store);
    expect(withCliVersionGate(marked, "claude", [2, 1, 321], store).options.find((option) => option.id === "new-model")?.needsCliUpdate).toBeUndefined();
    expect(withCliVersionGate(marked, "claude", null, store).options.find((option) => option.id === "new-model")?.needsCliUpdate).toBeUndefined();
  });

  it("moves a gated default to the first usable model", () => {
    const data = payload();
    data.engines.claude!.models[1]!.minCliVersion = "9.0.0";
    const subject = store({ bundled: data }).manifest;
    expect(withCliVersionGate({ ...catalog(), default: "new-model" }, "claude", [2, 1, 320], subject).default).toBe("base-model");
  });
});

describe("the picker list", () => {
  it("offers only current models and keeps the default", () => {
    const data = manifest("2026-11-01T00:00:00Z", ["keep-model", "retired-model"]);
    data.engines.claude!.models[1]!.status = "legacy";
    const catalog = engineCatalogFrom(data, "claude")!;
    expect(catalog.options.map((option) => option.id)).toEqual(["keep-model"]);
    expect(catalog.default).toBe("keep-model");
  });

  it("the bundled manifest is valid for every engine and keeps Fable 5.2 behind its CLI floor", () => {
    expect(parseModelManifest(BUNDLED_MODEL_MANIFEST, { strict: true }).ok).toBe(true);
    const fable = BUNDLED_MODEL_MANIFEST.engines.claude.models.find((model) => model.id === "claude-fable-5-2");
    expect(fable?.minCliVersion).toBe("2.1.321");
    expect(fable?.contextWindow).toBe(1_000_000);
  });
});

describe("the schema", () => {
  const fine = (extra: object = {}) => ({ ...manifest("2026-11-09T00:00:00Z"), ...extra });

  it("tolerates a field added on main later, so older installs keep updating", () => {
    const parsed = parseModelManifest({ ...fine(), somethingNew: true });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.manifest).not.toHaveProperty("somethingNew");
  });

  it("is strict when asked, so a typo fails the CI check", () => {
    expect(parseModelManifest({ ...fine(), somethingNew: true }, { strict: true }).ok).toBe(false);
  });

  it("rejects a schema version it does not know", () => {
    expect(parseModelManifest({ ...fine(), version: 2 }).ok).toBe(false);
  });

  it("rejects a default that is not a current listed model", () => {
    const data = manifest("2026-11-09T00:00:00Z", ["only-model"]);
    data.engines.claude!.default = "other-model";
    expect(parseModelManifest(data).ok).toBe(false);
  });
});
