import type { CloudAccountState } from "../../electron/cloud-account.mjs";
import type { CloudOffer } from "../../electron/cloud-home.mjs";
import { CLOUD_TEAM_TIERS } from "../../electron/cloud-team-plan.mjs";
import { track } from "@/lib/analytics";
import { cloudPlanView, moneyBackShort, offerPlanLabel, trialRunning, trialTerms, usd } from "@/lib/cloud-plan";
import { t } from "@/lib/i18n";
import { WHATS_NEW_NOTICE } from "@/lib/notices";
import type { TeamsAction } from "@/lib/teams-whats-new";

/** The plan slides, which sell a Cloud plan or a team. Someone they don't sell to is told what is new instead: `cloudNews`
 * for a Cloud they have, `teamNews` for a team they are in. `apps` and `publish` tell everyone; `together` carries the notice
 * of "This computer and My Cloud together". */
export type PlanSlide = "pro" | "team";
export type WhatsNewSlide = PlanSlide | "apps" | "publish" | "cloudNews" | "teamNews" | "together";
/** Who the account is to MausBot Cloud: no plan, a plan of its own, in a team, or something else (being bought, needing
 * attention, not checked). Null until the sign-in is restored and checked. */
export type WhatsNewAudience = "none" | "own" | "team" | "other";

/** Each slide's tag on the Cloud's funnel: `src` on its links, and `source` on the checkout the app opens from it. */
export const WHATS_NEW_SOURCES = { pro: "app_whats_new_pro", team: "app_whats_new_team" } as const satisfies Record<PlanSlide, string>;
const CLOUD_SITE = "https://cloud.openmausbot.com", STAGING_SITE = "https://omb-cloud-staging.fly.dev";

/** The Cloud website's Home, which shows the plans to someone without one; `src` on /cloud opens that page. */
export const newCloudUrl = (staging = false) => `${staging ? STAGING_SITE : CLOUD_SITE}/cloud?src=${WHATS_NEW_SOURCES.pro}`;
/** The Team plan's checkout, as the website's Get Team opens it: its free trial while the Admin offers one. */
export const startTeamUrl = (staging = false) => `${staging ? STAGING_SITE : CLOUD_SITE}/pro/buy?plan=team&src=${WHATS_NEW_SOURCES.team}`;

const listedCloud = (account: CloudAccountState, team: boolean) =>
  (account.clouds ?? []).some(cloud => cloud.managed !== false && cloud.status !== "ended" && (cloud.teamId !== null) === team);

export function whatsNewAudience(account: CloudAccountState | null): WhatsNewAudience | null {
  const view = cloudPlanView(account);
  if (view.kind === "unknown" || view.kind === "connecting") return null;
  if (view.kind === "signed-out") return "none";
  if (account?.status !== "connected") return "other";
  if (account.teams?.length || CLOUD_TEAM_TIERS.includes(account.entitlement?.tier ?? "") || listedCloud(account, true)) return "team";
  if (view.kind === "paid") return "own";
  if (view.kind !== "free" || account.checkout || account.adding || trialRunning(account.trial) || listedCloud(account, false)) return "other";
  return "none";
}

/** No plan: the new Cloud, then Team. A plan of one's own: Team. Anyone in a team, or not known: nothing. */
export function whatsNewSlides(audience: WhatsNewAudience | null): PlanSlide[] {
  return audience === "none" ? ["pro", "team"] : audience === "own" ? ["team"] : [];
}

/** The Team slide's main button: invite people to the team this page is, or start one, in the app's own Add a Cloud or on
 * the website. */
export type WhatsNewTeam = { kind: "invite"; url: string } | { kind: "start"; inApp: boolean };

export interface WhatsNewView {
  slides: WhatsNewSlide[];
  /** "other": whoever this page can't tell the Cloud plan of (a Cloud's page, a browser, a sign-in being bought or checked). */
  audience: "none" | "own" | "other";
  signedIn: boolean;
  staging: boolean;
  /** Each slide's plan in the Admin's words: its name, and its price line. */
  plans: Partial<Record<PlanSlide, { name: string; terms: string }>>;
  /** Without it, the Team slide starts a team: in the app for a plan of one's own, else on the website. */
  team?: WhatsNewTeam;
  /** The Apps slide: which section of Published apps lists the apps saved here, and whether this page opens one in its own
   * window and installs it on the computer. */
  apps?: WhatsNewApps;
}

export interface WhatsNewApps { place: "computer" | "cloud"; install: boolean }

export function whatsNewView(_account: CloudAccountState | null, _offer: CloudOffer | null | undefined): WhatsNewView | "loading" | "none" {
  return "none";
}

/**
 * Whether What's new carries the slide of "This computer and My Cloud together": where its corner notice would show (this
 * computer's own page, never a branded build's), while main calls it due (`due`, null until main answers) and it was
 * never drawn on screen before (`drawn`: an earlier launch showed the corner notice, which stays the one it gets). `kept`:
 * this page's carousel already showed the slide, which stays in it however main's answer reads now.
 */
export function togetherSlideDue({ here, due, drawn, kept }: { here: boolean; due: boolean | null; drawn: boolean; kept: boolean }): boolean | null {
  if (kept) return true;
  if (!here || due === false) return false;
  return due === null ? null : !drawn;
}

export function whatsNewCarousel(_input: {
  plans: WhatsNewView | "loading" | "none"; team: TeamsAction | null; teamSold?: boolean; cloud: boolean; apps: WhatsNewApps; staging?: boolean;
  together?: boolean;
}): WhatsNewView | "loading" | "none" {
  return "none";
}

export type WhatsNewAction = "seen" | "next" | "back" | "got_it" | "get_pro" | "see_cloud" | "start_team" | "invite" | "open_apps" | "not_now" | "close";

/** Every step of every slide on `whats_new`. */
export function reportWhatsNew(action: WhatsNewAction, slide: WhatsNewSlide, view: Pick<WhatsNewView, "audience" | "signedIn" | "team">, campaign: string = WHATS_NEW_NOTICE) {
  const audience = view.team?.kind === "invite" ? "team_admin" : view.audience === "own" ? "own_plan" : view.audience === "none" ? "no_plan" : "other";
  track("whats_new", { action, slide, audience, signed_in: view.signedIn, campaign });
}
