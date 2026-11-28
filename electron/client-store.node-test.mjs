import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createClientStore, parseServerInput } from "./client-store.mjs";

test("parseServerInput accepts http, https, pairing hashes, and openmausbot:// links", () => {
  assert.deepEqual(parseServerInput("https://maus.example.com/"), {
    origin: "https://maus.example.com",
    pairUrl: null,
  });
  assert.deepEqual(parseServerInput("http://192.168.1.20:8080/pair#code=7kq2-m9xd-h4tp"), {
    origin: "http://192.168.1.20:8080",
    pairUrl: "http://192.168.1.20:8080/pair#code=7KQ2-M9XD-H4TP",
  });
  assert.deepEqual(
    parseServerInput("openmausbot://pair?address=http%3A%2F%2F10.0.0.5%3A8080&code=7kq2m9xdh4tp"),
    {
      origin: "http://10.0.0.5:8080",
      pairUrl: "http://10.0.0.5:8080/pair#code=7KQ2-M9XD-H4TP",
    },
  );
});

test("parseServerInput rejects non-http schemes and embedded credentials", () => {
  for (const bad of ["", "javascript:alert(1)", "file:///etc/passwd", "https://user:pass@maus.example.com", "openmausbot://pair"]) {
    assert.throws(() => parseServerInput(bad), bad);
  }
});

test("createClientStore persists servers, deduplicates by origin, switches, removes, and saves bounds", () => {
  const dir = mkdtempSync(join(tmpdir(), "omb-client-store-"));
  try {
    const file = join(dir, "client-servers.json");
    const store = createClientStore({ file });
    assert.equal(store.activeServer(), null);

    const first = store.upsertServer({ origin: "http://127.0.0.1:8080/path", name: "Local Docker" });
    const second = store.upsertServer({ origin: "https://maus.example.com", name: "VPS" });
    assert.equal(store.activeServer()?.id, second.id);
    assert.equal(store.state().servers.length, 2);

    const updated = store.upsertServer({ origin: "http://127.0.0.1:8080", name: "Home Docker" });
    assert.equal(updated.id, first.id);
    assert.equal(updated.name, "Home Docker");
    assert.equal(store.state().servers.length, 2);

    store.selectServer(second.id);
    assert.equal(store.activeServer()?.id, second.id);

    store.setBounds({ x: 100, y: 80, width: 1280, height: 860 });
    assert.deepEqual(store.bounds(), { x: 100, y: 80, width: 1280, height: 860 });

    const reloaded = createClientStore({ file });
    assert.equal(reloaded.activeServer()?.id, second.id);
    assert.deepEqual(reloaded.bounds(), { x: 100, y: 80, width: 1280, height: 860 });

    const afterRemove = reloaded.removeServer(second.id);
    assert.equal(afterRemove.servers.length, 1);
    assert.equal(afterRemove.activeId, first.id);

    const raw = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(raw.activeId, first.id);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
