import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";

const PAIR_CODE = /^[A-Za-z0-9]{4}(?:-[A-Za-z0-9]{4}){2}$/;

function cleanCode(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (PAIR_CODE.test(trimmed)) return trimmed.toUpperCase();
  const compact = trimmed.replace(/[^A-Za-z0-9]/g, "");
  if (compact.length === 12) {
    return `${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8, 12)}`.toUpperCase();
  }
  return null;
}

function codeFromHashOrSearch(url) {
  const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
  const hashParams = new URLSearchParams(hash);
  return cleanCode(hashParams.get("code")) ?? cleanCode(url.searchParams.get("code"));
}

export function parseServerInput(rawInput) {
  if (typeof rawInput !== "string") throw new Error("Enter a server URL or pairing link.");
  const trimmed = rawInput.trim();
  if (!trimmed) throw new Error("Enter a server URL or pairing link.");

  let candidate = trimmed;
  let explicitCode = null;
  if (/^openmausbot:\/\//i.test(trimmed)) {
    let deep;
    try {
      deep = new URL(trimmed);
    } catch {
      throw new Error("Invalid OpenMausBot pairing link.");
    }
    const address = deep.searchParams.get("address");
    if (!address) throw new Error("Pairing link does not contain a server address.");
    candidate = address.trim();
    explicitCode = cleanCode(deep.searchParams.get("code"));
  }

  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error("Enter a valid http:// or https:// server URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http:// and https:// server addresses are supported.");
  }
  if (url.username || url.password) {
    throw new Error("Server URLs must not contain embedded credentials.");
  }

  const origin = url.origin;
  const code = explicitCode ?? codeFromHashOrSearch(url);
  const pairUrl = code ? `${origin}/pair#code=${encodeURIComponent(code)}` : null;
  return { origin, pairUrl };
}

function normalizeEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  if (typeof entry.id !== "string" || !entry.id) return null;
  if (typeof entry.origin !== "string" || !entry.origin) return null;
  let origin;
  try {
    const parsed = new URL(entry.origin);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    origin = parsed.origin;
  } catch {
    return null;
  }
  const name = typeof entry.name === "string" && entry.name.trim() ? entry.name.trim().slice(0, 60) : new URL(origin).host;
  const addedAt = Number.isSafeInteger(entry.addedAt) && entry.addedAt > 0 ? entry.addedAt : 0;
  return { id: entry.id, name, origin, addedAt };
}

function normalizeBounds(bounds) {
  if (!bounds || typeof bounds !== "object") return null;
  const { x, y, width, height } = bounds;
  if (![width, height].every(n => Number.isSafeInteger(n)) || width < 320 || height < 240) return null;
  if ((x !== undefined && !Number.isSafeInteger(x)) || (y !== undefined && !Number.isSafeInteger(y))) return null;
  return {
    ...(x !== undefined && y !== undefined ? { x, y } : {}),
    width,
    height,
  };
}

export function createClientStore({ file }) {
  let data = { activeId: null, servers: [], bounds: null };

  const load = () => {
    try {
      if (!existsSync(file)) return;
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      if (!parsed || typeof parsed !== "object") return;
      const servers = Array.isArray(parsed.servers) ? parsed.servers.map(normalizeEntry).filter(Boolean) : [];
      const activeId = typeof parsed.activeId === "string" && servers.some(s => s.id === parsed.activeId)
        ? parsed.activeId
        : (servers[0]?.id ?? null);
      const bounds = normalizeBounds(parsed.bounds);
      data = { activeId, servers, bounds };
    } catch {
    }
  };

  const save = () => {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(tmp, file);
  };

  load();

  const state = () => ({
    activeId: data.activeId,
    servers: data.servers.map(s => ({ ...s })),
    bounds: data.bounds ? { ...data.bounds } : null,
  });

  const activeServer = () => data.servers.find(s => s.id === data.activeId) ?? null;

  const upsertServer = ({ origin, name }) => {
    const normalized = new URL(origin).origin;
    const cleanName = typeof name === "string" && name.trim() ? name.trim().slice(0, 60) : new URL(normalized).host;
    const existing = data.servers.find(s => s.origin === normalized);
    let saved;
    if (existing) {
      if (typeof name === "string" && name.trim()) existing.name = cleanName;
      saved = existing;
    } else {
      saved = { id: randomUUID(), name: cleanName, origin: normalized, addedAt: Date.now() };
      data.servers.push(saved);
    }
    data.activeId = saved.id;
    save();
    return { ...saved };
  };

  const selectServer = (id) => {
    const found = data.servers.find(s => s.id === id);
    if (!found) return null;
    data.activeId = found.id;
    save();
    return { ...found };
  };

  const removeServer = (id) => {
    data.servers = data.servers.filter(s => s.id !== id);
    if (data.activeId === id) data.activeId = data.servers[0]?.id ?? null;
    save();
    return state();
  };

  const bounds = () => (data.bounds ? { ...data.bounds } : null);

  const setBounds = (next) => {
    const clean = normalizeBounds(next);
    if (!clean) return;
    data.bounds = clean;
    save();
  };

  return { state, activeServer, upsertServer, selectServer, removeServer, bounds, setBounds };
}
