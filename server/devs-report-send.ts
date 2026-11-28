import { createHash, createHmac } from "node:crypto";

import { type DevsReportPayload } from "./devs-report.ts";

export const BUG_REPORT_PATH = "/api/bug-reports";
export const PRODUCTION_CLOUD_ORIGIN = "https://cloud.openmausbot.com";
export const STAGING_CLOUD_ORIGIN = "https://omb-cloud-staging.fly.dev";

export type SendOutcome =
  | { ok: true; id: string }
  | { ok: false; retry: true; why: "offline" | "server" | "limited"; retryAfterMs?: number }
  | { ok: false; retry: false; why: "refused"; detail: string };

export function bugReportEndpoint(env: NodeJS.ProcessEnv, cloudOrigin?: string | null): string {
  const explicit = env.OMB_BUG_REPORT_URL?.trim();
  if (explicit) {
    try {
      const url = new URL(explicit);
      const loopback = url.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
      if ((url.protocol === "https:" || loopback) && !url.username && !url.password) return url.href;
    } catch { /* not an address: the default below */ }
  }
  const origin = cloudOrigin ?? (env.OMB_CLOUD_STAGING === "1" ? STAGING_CLOUD_ORIGIN : PRODUCTION_CLOUD_ORIGIN);
  return `${origin.replace(/\/+$/, "")}${BUG_REPORT_PATH}`;
}

export const devsReportSender = (endpoint: string, fetcher: typeof fetch = fetch) => (payload: DevsReportPayload) => sendDevsReport(endpoint, payload, fetcher);

export async function sendDevsReport(_endpoint: string, _payload: DevsReportPayload, _fetcher: typeof fetch = fetch): Promise<SendOutcome> {
  return { ok: false, retry: false, why: "refused", detail: "Cloud reporting is disabled." };
}

export const BUG_REPORT_STATUS_PATH = "/api/bug-reports/status";
export const BUG_REPORT_STATUS_MAX_IDS = 50;
export interface ReportStatusQuestion { installId: string; ids: string[] }
export interface ReportStatusAnswer { reports: Array<{ id: string; status: "received" | "fixed" | "unknown"; fixedIn: string | null }>; notify: boolean }
export interface ReportStatusHome { machineId: string; bootstrapSecret: string }

export function bugReportsHomeSignature(secret: string, machineId: string, timestamp: string, nonce: string, body: string): string {
  const bodyHash = createHash("sha256").update(body).digest("base64url");
  return createHmac("sha256", secret).update(`omb-bug-reports-v1\n${machineId}\n${timestamp}\n${nonce}\n${bodyHash}`).digest("base64url");
}

export const bugReportStatusEndpoint = (reportEndpoint: string): string => new URL(BUG_REPORT_STATUS_PATH, reportEndpoint).href;

export async function askReportStatus(_endpoint: string, _question: ReportStatusQuestion, _home: ReportStatusHome | null, _fetcher: typeof fetch = fetch,
  _now = Date.now): Promise<ReportStatusAnswer | null> {
  return null;
}

export const devsStatusAsker = (reportEndpoint: string, home: ReportStatusHome | null, fetcher: typeof fetch = fetch) =>
  (question: ReportStatusQuestion) => askReportStatus(bugReportStatusEndpoint(reportEndpoint), question, home, fetcher);
