export type OptAction = "init" | "opt-in" | "opt-out" | "none";

export function analyticsEnabled(): boolean {
  return false;
}

export function optAction(_enabled: boolean, _running: boolean): OptAction {
  return "none";
}

export function setAnalyticsEnabled(_enabled: boolean): void {}

export function initAnalytics(): Promise<void> {
  return Promise.resolve();
}

const LOCATION = new Set([
  "current_url", "url", "host", "pathname", "prev_pageview_pathname", "referrer", "referring_domain", "search_engine",
  "ph_keyword", "gad_source", "mc_cid", "gclid", "gclsrc", "dclid", "gbraid", "wbraid", "fbclid", "msclkid", "twclid",
  "li_fat_id", "igshid", "ttclid", "rdt_cid", "epik", "qclid", "sccid", "irclid", "_kx",
]);

export function locationProperty(key: string): boolean {
  const base = key.replace(/^\$/, "").replace(/^(?:initial_|session_entry_)/, "");
  return base.startsWith("utm_") || LOCATION.has(base);
}

function dropLocation(record: unknown) {
  if (!record || typeof record !== "object") return;
  for (const key of Object.keys(record)) if (locationProperty(key)) delete (record as Record<string, unknown>)[key];
}

export function withoutLocation<T extends Record<string, unknown> | null>(event: T): T {
  if (!event) return event;
  const props = event.properties && typeof event.properties === "object" ? event.properties as Record<string, unknown> : undefined;
  for (const part of [props, event.$set, event.$set_once, props?.$set, props?.$set_once]) dropLocation(part);
  return event;
}

export function analyticsSurface(): "local" | "server" {
  return globalThis.window?.ogb?.environments ? "local" : "server";
}

export function track(_event: string, _props?: Record<string, unknown>): void {}

const GATE_KEY = "omb-email-gate";
export function emailGateDone(): boolean {
  try {
    return Boolean(localStorage.getItem(GATE_KEY));
  } catch {
    return false;
  }
}
export function setEmailGateDone(status: "submitted" | "skipped") {
  try {
    localStorage.setItem(GATE_KEY, status);
  } catch {}
}
