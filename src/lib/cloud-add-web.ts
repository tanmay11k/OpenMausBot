import { CLOUD_PLAN_URL, withSource } from "@/lib/app-links";
import type { CloudSource } from "@/lib/cloud-plan";
import { WHATS_NEW_SOURCES } from "@/lib/whats-new";

export type CloudAddRequest = { source: CloudSource; signIn?: true };

export function cloudAccountBridge(): NonNullable<Window["ogb"]>["cloudAccount"] | undefined {
  return undefined;
}

export interface CloudWebHop { url: string; via: "web" | "cloud_page"; plan?: "pro" | "team" }

export function cloudWebHop(request: CloudAddRequest, place: { cloudHome: boolean; teamCloudPage?: string }): CloudWebHop {
  if (place.cloudHome || request.signIn) {
    return { url: withSource((place.cloudHome && place.teamCloudPage) || CLOUD_PLAN_URL, request.source), via: "cloud_page" };
  }
  const plan = request.source === WHATS_NEW_SOURCES.team ? "team" : "pro";
  const buy = new URL("/pro/buy", CLOUD_PLAN_URL);
  if (plan === "team") buy.searchParams.set("plan", plan);
  return { url: withSource(buy.href, request.source), via: "web", plan };
}

export function openCloudOnWeb(_request: CloudAddRequest, _place: { cloudHome: boolean; teamCloudPage?: string }): void {}
