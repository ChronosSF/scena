// What stops a publish, found in the draft itself before anything is asked outside (plan §2.4,
// §6.1): every link the page shows has a title and an address to open, and the page passes the
// scene package's validators against its ready-made scene as it is today, which hold every text
// to its limit (LIMITS and the validators' own) and the palette to the scene's. A draft was
// checked when it was saved; a rule that has tightened since is caught here, before it goes out.
// Then the links Google's Web Risk lists (unsafeStops), once it has been asked. And what a page is
// held to whatever its draft says: the badge on Free (asPublished).
//
// Not here: a palette kept for paid plans (item 27). docs/adr/0014-publish-pipeline.md

import { shownLinks } from "@scena/renderer";
import { validatePage, type PageDocument, type SceneDocument } from "@scena/scene";
import { BUILT_IN_SCENES } from "@scena/scenes";
import type { Plan } from "../account/plan.ts";

/**
 * One thing that stops a publish, as the dialog shows it (messages.ts, STOPPED): a link of the
 * page by its slot and the name the person knows it by, with what is wrong; or a rule the page
 * breaks, with the validator's own words, naming a link when it is about one.
 */
export type Stop =
  | { kind: "no-address" | "no-title"; slot: string; name: string }
  | { kind: "unsafe"; slot: string; name: string; url: string }
  | { kind: "rule"; slot: string | null; name: string | null; problem: string };

/**
 * The draft as its account publishes it, at `address`, the page's address as the server has it, on
 * `plan`, the account's as the server reads it (account/plan.ts): with the "Made with Scena" badge
 * (plan §2.5, §10), which links there, on Free whatever its draft says, and on Pro unless the owner
 * switched it off in the studio (the draft's `hideBadge`, sheet AE). The plan is the server's to say
 * and never the browser's, and the badge is no less than Free's where the plan is not given. What is
 * uploaded, the revision written and what the publish compares with the page live are all this
 * (decide.ts). The draft itself keeps what the studio sent: `badge` is no part of the person's work,
 * which the tab compares without it, and the choice, `hideBadge`, is, kept on Free for when the
 * account is on Pro again (drafts/autosave.ts). docs/adr/0014-publish-pipeline.md, Decision 12;
 * docs/adr/0022-webhooks.md, Decision 10
 */
export const asPublished = (draft: PageDocument, address: string, plan: Plan = "free"): PageDocument => ({ ...draft, handle: address, badge: plan === "free" || draft.hideBadge !== true });

/** The ready-made scene a page is on, as this build has it, or null for one it does not have. */
export const sceneOf = (page: PageDocument): SceneDocument | null => BUILT_IN_SCENES.find((b) => b.scene.id === page.scene?.id)?.scene ?? null;

/**
 * The links the page shows, in the order of its plain list: the renderer's own list (shownLinks,
 * which renderParts draws from), with each link's title (a slot with no link yet has its own
 * wording), the name the person knows it by, and the address it opens, "" for none.
 */
export function linksShown(scene: SceneDocument, page: PageDocument): { slot: string; name: string; title: string; href: string }[] {
  return shownLinks(scene, page).map(({ slot, link, href }) => {
    const title = link.title.trim();
    return { slot: slot.id, name: title || slot.label, title, href };
  });
}

// "links[\"shop\"].description: 141 characters…": the slot a validator's message is about
const LINK_PATH = /^links\["([A-Za-z0-9_-]+)"\]/;

/** What stops the page from being published, before anything is asked outside: an empty list when nothing does. */
export function stopsOf(page: PageDocument): Stop[] {
  const scene = sceneOf(page);
  if (!scene) return [{ kind: "rule", slot: null, name: null, problem: "the page is on a scene this server does not have" }];
  const links = linksShown(scene, page);
  const stops: Stop[] = links.flatMap((l): Stop[] => [
    ...(l.title ? [] : [{ kind: "no-title" as const, slot: l.slot, name: l.name }]),
    ...(l.href ? [] : [{ kind: "no-address" as const, slot: l.slot, name: l.name }]),
  ]);
  // the handle is the account's address, checked where it is given (packages/db): any one will do here
  for (const problem of validatePage({ ...page, handle: "page" }, scene)) {
    const slot = LINK_PATH.exec(problem)?.[1] ?? null;
    // an empty title is said once, as the row above
    if (slot && stops.some((s) => s.slot === slot && s.kind === "no-title") && problem.includes("].title:")) continue;
    stops.push({ kind: "rule", slot, name: slot ? links.find((l) => l.slot === slot)?.name ?? scene.slots.find((s) => s.id === slot)?.label ?? slot : null, problem });
  }
  return stops;
}

/** The addresses the page's links open that Web Risk is asked about: the web addresses, each once (an email address is no page). */
export function addressesToCheck(page: PageDocument): string[] {
  const scene = sceneOf(page);
  return scene ? [...new Set(linksShown(scene, page).map((l) => l.href).filter((h) => h !== "" && new URL(h).protocol === "https:"))] : [];
}

/** A row for each link whose address Web Risk lists (`listed`, by address). */
export function unsafeStops(page: PageDocument, listed: ReadonlyMap<string, unknown>): Stop[] {
  const scene = sceneOf(page);
  return scene ? linksShown(scene, page).filter((l) => listed.has(l.href)).map((l) => ({ kind: "unsafe", slot: l.slot, name: l.name, url: l.href })) : [];
}
