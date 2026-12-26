// The studio's autosave to a signed-in person's account, in the browser. The studio keeps saving
// the work in this browser as it always has (packages/studio, store.ts); this adds the account,
// through the seam the studio leaves for it (StudioProps.saving). It is plain TypeScript with
// what it needs from the browser handed in, so that it can be tested without one
// (test/drafts.test.ts); app/studio/MountedStudio.tsx gives it the real things.
//
// - Two seconds after the last change, the page goes to the account (actions.ts), with the draft
//   revision it was made from. Only a page on a ready-made scene goes: a scene of the person's
//   own is in this browser alone, and its page would open on no other device.
// - The indicator says where the work is: "Saving…", "Saved" once the server has said so for
//   the work that is open, and otherwise that it is in this browser and why (messages.ts). With
//   no answer from the server it says "Offline, retrying", and tries again after 2, 4, 8, 16, 30
//   and then every 60 seconds, and at once when the browser says it is online again.
// - Beside the studio's saved work this browser keeps a record (RECORD_KEY): which page of the
//   account that work was made from, at which revision, and whether it holds changes the
//   account has not been heard to take. It is written in the same moment as the studio's own
//   save, so the two describe the same work. When the studio opens again, the record says
//   whether the work here is the account's page with changes not yet sent (a reload inside the
//   two seconds, or with no connection): then it opens and goes at once. Or whether it is a
//   version the account took, with nothing typed since, when the account has moved on from
//   another device: then the account's opens, and nothing is set aside or said, since nothing
//   of the person's is only here. Work the record does not vouch for is never dropped quietly:
//   the account's page opens, that work is set aside, and the person is asked which of the two
//   to keep (Question), and whichever they choose, the other is kept aside.
// - The first save of work that was here as the person signed in, with no page in the account
//   yet, makes the page, and says whose account it went into.
// - Two tabs: the last write wins. A tab learns that another tab or device has saved since it
//   last did, and says so: at once from another tab of this browser (BroadcastChannel), when it
//   is looked at again (one question to the server, at most every 15 seconds), and from the
//   answer to its own next save, which replaces the other version and says that it did.
// - The page's address (docs/adr/0008-handles.md) is the account's, and each answer from the
//   server says what it is now; the studio shows it and its draft carries it. Choosing or
//   changing it (claim) moves the account's draft on a revision, which this tab takes as its
//   own: no save crosses the claim, and the other tabs of this browser are told that the change
//   was the address's alone, so that none of them takes it for another tab's version.
// - What is published of the page (docs/adr/0011-page-revisions.md) comes with the route and with
//   every answer, as the address does, and the tab compares the work open with it at each change,
//   asking nothing: whether it differs is what the strip and the address row's hint say. Taking
//   the page down or pointing it back changes no draft, so it moves nothing of the autosave, and
//   a tab that only hears of it writes nothing in this browser. "Revert to last published" opens
//   the published page in place of the work, which the studio sets aside, and the autosave sends it.
//
// docs/adr/0007-server-autosave.md

import { canonicalJson as canonical, validatePage, type LinkContent, type PageDocument, type SceneDocument } from "@scena/scene";
import { BUILT_IN_SCENES, currentOf } from "@scena/scenes";
import type { SaveWords, StudioControl, StudioWork } from "@scena/studio";
import type { ClaimAnswer } from "../address/answer.ts";
import type { Published, PublishingAnswer } from "../publishing/answer.ts";
import { REVERTED_ASIDE, type Reverted } from "../publishing/messages.ts";
import type { AccountPage, DraftToSave, RevisionAnswer, SaveAnswer } from "./answer.ts";
import { NOTICES, RECORD_KEY, WORDS, refusedNotice, refusedWords } from "./messages.ts";

/** How long after the last change the page goes to the account. */
export const SAVE_AFTER_MS = 2000;
/** The waits between tries when a save got no answer, or the server could not save it; the last repeats. */
export const RETRY_MS = [2000, 4000, 8000, 16_000, 30_000, 60_000] as const;
/** The least time between two questions to the server when the tab is looked at again. */
export const LOOK_EVERY_MS = 15_000;
export { RECORD_KEY };
/** The channel the tabs of this browser tell each other of their saves on. */
export const CHANNEL = "scena-web/account-draft";

/** What this browser records beside the studio's own saved work. */
export interface InStep {
  /** The account's page the work here was made from. */
  pageId: string;
  /** The draft revision of that page the work here was made from. */
  base: number;
  /** The page as the studio last saved it in this browser, as canonical JSON. */
  local: string;
  /** The page on its way to the account, made from `base`, until its answer comes; canonical JSON. */
  sent: string | null;
  /**
   * Whether `local` holds changes the account has not been heard to take: it is not the version
   * at `base`, or a try for it got no answer. False only when the tab that wrote this knew
   * `local` to be the account's version at `base`. That the account once had the same text says
   * nothing: a title typed back to what it was is a change, and not yet sent.
   */
  unsent: boolean;
  /** The page's address at `base`, as this browser last heard; absent in a record from before addresses were kept. */
  address?: string | null;
}

/** What one tab tells the others of this browser after a save, or a change of address. */
export interface Heard {
  pageId: string;
  revision: number;
  /** The page's address at that revision; absent from a tab of an older build. */
  address?: string | null;
  /** The revision is a change of address alone (a claim), from the one before it. */
  moved?: boolean;
}

/**
 * What a save that threw says of the server: it gave no answer at all (the connection), it
 * answered with an error, or it does not know this studio's save any more, because the app
 * was deployed again while this tab was open, and only loading the page again mends that.
 */
export type Failure = "no-answer" | "error" | "outdated";

/** What the autosave needs from the browser and the server. */
export interface Browser {
  save(draft: DraftToSave): Promise<SaveAnswer>;
  /** What a `save` that threw means; the browser and the framework know, this class does not. */
  failed(error: unknown): Failure;
  revision(): Promise<RevisionAnswer>;
  /** Gives the account's page the address, or moves it (address/actions.ts, claimAddress). */
  claim(address: string): Promise<ClaimAnswer>;
  /** Publishes the account's page from the draft revision this tab has of it (publishing/actions.ts, publishPage). */
  publish(revision: number): Promise<PublishingAnswer>;
  /** Takes the account's page down (publishing/actions.ts, unpublishPage). */
  unpublish(): Promise<PublishingAnswer>;
  /** Points the account's page back at the revision before `from`, the one the person saw live (publishing/actions.ts). */
  publishBefore(from: string): Promise<PublishingAnswer>;
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(timer: unknown): void;
  now(): number;
  /** Asks the page to read again who is signed in (the router's refresh). */
  signedOut(): void;
  /** When the work in this browser last changed since the account last had it (activation/visitor.ts), or null. */
  changedHere(): number | null;
  /**
   * The account has the work open here, as this tab knows from its own save's answer or its own
   * opening: nothing of it is only in this browser (activation/visitor.ts, accountHas).
   */
  accountHas(): void;
}

/** A version of the page, as the question of which to keep shows it (messages.ts, versionLine). */
export interface Version {
  name: string;
  /** The links that are on, on a drawing or not placed, as the studio's lists of them count them. */
  links: number;
  /** When it was saved to the account, or last changed in this browser; null when that is not known. */
  at: number | null;
}

/** The question of which version to keep: the account's page, open now, and the work that was here, set aside for it. */
export interface Question {
  account: Version;
  here: Version;
}

/** What the person answered: the account's page, the work that was here, or neither yet (as the account's). */
export type Keep = "account" | "here" | "later";

const versionOf = (page: PageDocument, at: number | null): Version => ({
  name: page.profile.displayName,
  links: [...Object.values(page.links), ...(page.notPlaced ?? [])].filter((l) => l.enabled).length,
  at,
});

export { canonical };

/** A page's canonical JSON with `address` as its handle, as the account writes the address into every draft it keeps. */
const withAddress = (json: string, address: string): string => canonical({ ...(JSON.parse(json) as object), handle: address });

/**
 * The person's work in a page, to compare: its canonical JSON without the handle, the badge and
 * the version of its scene. The handle is the account's address, which the account writes into
 * every draft it keeps and the studio takes in when it is given it (docs/adr/0008-handles.md), or,
 * before there is one, text nobody types in a studio that has an account. The badge is what the
 * page was published with, the account's plan's and its choice's together (publishing/rules.ts,
 * asPublished), which the studio has no control for. The version is the one of its ready-made
 * scene the page was last saved on, which moves when the studio opens it on a newer one: no change
 * of the person's (docs/adr/0025-scene-versions.md). Nor is what a page keeps of the scenes it was
 * on before, for going back to them: where each link was, and the palette it had (origin and wanted;
 * docs/adr/0028-switching-scene.md). Two pages that differ by these alone are the
 * same work, whichever address and version each was saved or recorded with, and whether it is the
 * published page or not. The choice itself, "Made with Scena" switched off on Pro (`hideBadge`,
 * the studio's row), is the person's work: a change, saved as any other, and unpublished until the
 * next Publish (docs/adr/0022-webhooks.md).
 */
const workOf = (page: PageDocument | string): string => {
  const p = (typeof page === "string" ? JSON.parse(page) : page) as PageDocument;
  const bare = ({ origin: _, ...link }: LinkContent) => link;
  return canonical({
    ...p, handle: null, badge: null, scene: { ...p.scene, version: null }, theme: { ...p.theme, wanted: null },
    links: Object.fromEntries(Object.entries(p.links).map(([id, l]) => [id, bare(l)])), notPlaced: p.notPlaced?.map(bare),
  });
};

/**
 * The published page as the work that a Publish would leave it as, to compare (workOf): on Pro, its
 * choice of the line is the one it was rendered with (its badge), since a Publish on Pro renders the
 * work's own choice, so that a page whose line was put back when Pro ended, and whose owner is on Pro
 * again, has an unpublished change ("the line goes again with the next Publish", sheet AE); on Free,
 * the choice it keeps, the badge being the plan's whatever it is. docs/adr/0022-webhooks.md
 */
const asWork = (page: PageDocument, pro: boolean): PageDocument => {
  if (!pro) return page;
  const { hideBadge: _, ...rest } = page;
  return page.badge === false ? { ...rest, hideBadge: true } : rest;
};

/**
 * Whether two states of what is published are the same: a revision is never changed, so its id
 * says its document; a page not live is the same while it is taken down for the same reason, or not.
 */
const samePublished = (a: Published | null, b: Published | null): boolean =>
  a === b || (!!a && !!b && (a.status === "published"
    ? b.status === "published" && a.revision === b.revision && a.before?.revision === b.before?.revision
    : a.status === b.status && canonical(a.down ?? null) === canonical(b.down ?? null)));

/**
 * Whether the record speaks of a newer version of the account's page than the one handed in: a
 * draft's revision only goes up, so that page is an old copy (Opening, "newer").
 */
const newerThan = (account: AccountPage | null, record: InStep | null): record is InStep =>
  !!account && !!record && record.pageId === account.pageId && record.base > account.revision;

const shipped = new Map(BUILT_IN_SCENES.map((b) => [b.scene.id, b.scene]));
const asShipped = new WeakMap<SceneDocument, boolean>();
/**
 * Whether the scene is one of the ready-made scenes as it ships now. A copy of one made into a
 * scene of the person's own ("Open Pia's finished desk") keeps the id and is not: on another
 * device the page would open on the ready-made scene, not on the copy; nor is a copy the person
 * changed. Work saved on an earlier version, untouched, was moved onto this one as the studio
 * opened it (packages/studio, store.ts, readSaved; docs/adr/0025-scene-versions.md). Worked out
 * once for each scene object, which the studio replaces whenever the scene changes.
 */
export function onReadyMadeScene(scene: SceneDocument): boolean {
  let known = asShipped.get(scene);
  if (known === undefined) {
    known = currentOf(scene)?.version === scene.version;
    asShipped.set(scene, known);
  }
  return known;
}

/**
 * A page of the account's, the draft or the one published, as the studio opens it here: pinned to
 * the version of its ready-made scene this build ships, as the studio pins work it opens on that
 * version (docs/adr/0025-scene-versions.md). The version alone is no change of the person's
 * (workOf), and nothing is sent for it: the account's draft takes it with the next save of the work.
 * It goes by the scene's id alone and pins whatever version the page has, an earlier major
 * included, as the server's lookup does (checkDraft, publishing/rules.ts sceneOf): only the studio's
 * loading holds a major back (currentOf). So a major's move of its pages (ADR 0025, Decision 1) has
 * to be in place, here and on the server, before the major ships.
 */
const pinned =(page: PageDocument): PageDocument => {
  const ready = shipped.get(page.scene.id);
  return ready ? { ...page, scene: { id: ready.id, version: ready.version } } : page;
};

export type Opening =
  /** The account has no page yet: the work here opens, and its first save makes the page. */
  | "browser"
  /** The work here is the account's page with changes not yet sent: it opens, and goes at once. */
  | "ahead"
  /** The work here is the account's page as it is. */
  | "same"
  /**
   * The work here is a version the account took, with nothing typed since, and the account has
   * another now (saved from another device or tab): the account's page opens in its place,
   * quietly, with nothing set aside, since nothing of the person's is only here.
   */
  | "moved-on"
  /**
   * The page handed in is older than a version this browser knows the account took. A draft's
   * revision only goes up, so that page is an old copy: the browser's Back and Forward bring
   * the studio's route back as the server sent it earlier, without asking again. The work here
   * stays, at the revision the record has, and the server is asked what the account has now.
   */
  | "newer"
  /**
   * Anything else: the account's page opens, the work here is set aside and kept, and the person
   * is asked which of the two to keep (AccountAutosave.open, Question).
   */
  | "account";

/**
 * Which work opens for a signed-in person. Nothing is lost without the person being told: the
 * work here is sent over the account's page only when the record says it was made from that
 * page as it is now; the account's page opens over the work here quietly only when the record
 * says this very work was the account's version with nothing unsent, and otherwise only with
 * that work set aside first, and a question of which to keep. Work the record does not describe
 * (typed while signed out, or saved here by another tab after the record was written) is in that
 * last case, whatever its text: the record alone can say nothing was typed since, and on a
 * shared computer it may be someone else's. docs/adr/0010-try-before-sign-up.md
 */
export function whichOpens(account: AccountPage | null, here: PageDocument, record: InStep | null): Opening {
  if (!account) return "browser";
  const mine = workOf(here), theirs = workOf(account.page);
  const described = !!record && record.pageId === account.pageId && workOf(record.local) === mine;
  // The account cannot have gone back: the page handed in is an old copy of it, not news. First,
  // since an old copy can be the same work with only its address older (a claim moves the
  // revision and nothing else).
  if (described && record.base > account.revision) return "newer";
  if (mine === theirs) return "same";
  if (!described) return "account";
  if (record.base === account.revision) return "ahead";
  // the last save reached the account, and its answer did not reach this browser
  if (record.sent !== null && record.base + 1 === account.revision && workOf(record.sent) === theirs) return "ahead";
  // made from a version the account has moved on from: quiet only when nothing here is unsent
  return record.unsent ? "account" : "moved-on";
}

export function readRecord(storage: Browser["storage"]): InStep | null {
  try {
    const r = JSON.parse(storage?.getItem(RECORD_KEY) ?? "null");
    if (!(r && typeof r.pageId === "string" && Number.isSafeInteger(r.base) && typeof r.local === "string" && (r.sent === null || typeof r.sent === "string"))) return null;
    // a record that does not say reads as work not sent: the careful side; one that does not say
    // what the address was says nothing of it
    const address = typeof r.address === "string" || r.address === null ? { address: r.address as string | null } : {};
    return { pageId: r.pageId, base: r.base, local: r.local, sent: r.sent, unsent: r.unsent !== false, ...address };
  } catch {
    return null;
  }
}

export class AccountAutosave {
  private words: SaveWords | null = null;
  private readonly listeners = new Set<() => void>();
  private studio: StudioControl | null = null;
  /** The account's page and the revision this tab last had of it; nulls before there is one. */
  private pageId: string | null;
  private base: number | null;
  /** The page at `base`, as far as this tab knows: canonical JSON. */
  private acked: string | null;
  /**
   * The page as the studio last saved it here, canonical JSON, and whether it is on a ready-made
   * scene: taken to be until the studio has opened and said (open), so that the address row is
   * the account's from the first frame in the usual case, a person signing in from a scene.
   */
  private local: string | null = null;
  private readyMade = true;
  private lastChange = 0;
  private timer: unknown = null;
  /** The page on its way to the account, canonical JSON, until its answer comes. */
  private onItsWay: string | null = null;
  /** The newest revision another tab or the server has told of, which may be newer than this tab's. */
  private newest = 0;
  private tries = 0;
  /** The browser said it was online again while a try was on its way (online). */
  private backOnline = false;
  /** The state of the tries that has been said aloud ("offline", "retrying"), until a save gets an answer. */
  private warned: "offline" | "retrying" | null = null;
  /** An earlier try got no answer, so the account may have that version already. */
  private unsure = false;
  /** The page the server refused, so that it is not sent again unchanged. */
  private refused: string | null = null;
  private behind = false;
  /** Saving to the account has stopped: signed out, or the account's page could not be opened. */
  private stopped = false;
  /**
   * The server does not know this studio's save any more (Failure, "outdated"). Nothing more is
   * sent from this tab; the record goes on beside the studio's saves, so that the work goes to
   * the account once the page is loaded again.
   */
  private outdated = false;
  /** Whether the studio is on screen; nothing is sent while it is not (MountedStudio.tsx). */
  private attached = false;
  private lastLook = Number.NEGATIVE_INFINITY;
  private tell: ((heard: Heard) => void) | null = null;
  /** The account's page's address as this tab knows it, null while it has none. */
  private address: string | null;
  /** A claim of an address is on its way: no save goes meanwhile (claim). */
  private claiming = false;
  /** A save was due while the claim was on its way, and goes once it has its answer. */
  private heldBack = false;
  /** The save on its way, until its answer has been taken in. */
  private sending: Promise<void> | null = null;
  /** Which version to keep, while that is asked (open, keep). */
  private question: Question | null = null;
  /**
   * The work that opened is the one that was here as the person signed in, and the account has
   * no page yet: its first save makes the page, and says whose account it went into, once.
   */
  private making = false;
  /** What is published of the account's page, as this tab last heard; null while there is no page. */
  private published: Published | null;
  /** The published page's work (workOf), worked out once for each published revision; null while none is live. */
  private publishedWork: string | null = null;
  /** The work open in the studio (workOf), as of its last change, for the comparison. */
  private openWork: string | null = null;
  /** Whether the work open differs from what is published: the strip, and the address row's hint. */
  private differs = false;

  private readonly account: AccountPage | null;
  private readonly browser: Browser;
  /** The signed-in person's address, which the first save of the work here names (making). */
  private readonly email: string;

  /** Whether the account was on Pro as the studio opened: what is published is compared by the line's choice as a Publish would render it (asWork). */
  private readonly pro: boolean;

  constructor(account: AccountPage | null, browser: Browser, email: string, pro = false) {
    this.account = account;
    this.browser = browser;
    this.email = email;
    this.pro = pro;
    this.pageId = account?.pageId ?? null;
    this.base = account?.revision ?? null;
    // as the studio opens it here: on a newer version of its scene, the same page (pinned)
    this.acked = account ? canonical(pinned(account.page)) : null;
    // Before the studio shows anything: the address of the newest version this browser knows.
    // The route handed in may be an old copy (Opening, "newer"), whose address the page may no
    // longer have; the record says what it has. A record from before addresses says nothing.
    const record = readRecord(browser.storage);
    this.address = newerThan(account, record) && record.address !== undefined ? record.address : account?.address ?? null;
    this.published = account?.published ?? null;
    this.publishedWork = this.published?.status === "published" ? workOf(asWork(this.published.page, pro)) : null;
  }

  // ── what the studio's indicator and the address row read ──────────────────────────────
  getWords = (): SaveWords | null => this.words;
  /** The account's page's address, as this tab knows it. */
  getAddress = (): string | null => this.address;
  /** Whether the work open is one the account keeps: a page on a ready-made scene, as it ships. */
  getKept = (): boolean => this.readyMade;
  /** Which version to keep, while that is asked (MountedStudio.tsx draws it: KeepDialog.tsx). */
  getQuestion = (): Question | null => this.question;
  /** What is published of the account's page, as this tab last heard. */
  getPublished = (): Published | null => this.published;
  /** Whether the work open differs from the page live at its address, compared without the address (workOf). */
  getDiffers = (): boolean => this.differs;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  private notify(): void {
    for (const l of this.listeners) l();
  }
  private show(words: SaveWords): void {
    if (this.words === words) return;
    this.words = words;
    this.notify();
  }
  private keeps(readyMade: boolean): void {
    if (this.readyMade === readyMade) return;
    this.readyMade = readyMade;
    this.notify();
    this.compare();
  }
  /**
   * Whether the work open differs from what is live: compared without the handle, which is the
   * account's address and no change of the person's (workOf), so that work typed back to what is
   * published is the same again. Only for work the account keeps: a page on drawings of one's own
   * is not the account's page, and neither is the work of a tab that has stopped saving to the
   * account (signed out, or the account's page held out because a copy is already kept aside).
   * A tab that cannot save there any more until reloaded (`outdated`) still holds the account's
   * page, and is compared. Notifies only when the answer changes, not at each change.
   */
  private compare(): void {
    const differs = !this.stopped && this.publishedWork !== null && this.readyMade && this.openWork !== null && this.openWork !== this.publishedWork;
    if (differs === this.differs) return;
    this.differs = differs;
    this.notify();
  }
  /**
   * What is published now, from the route or an answer of the server. Nothing is written in this
   * browser for it, and nothing of the autosave moves: no draft changed. A revision is never
   * changed, so one heard again is the same, and its work is not worked out again.
   */
  private hear(published: Published | null): void {
    const was = this.published;
    if (samePublished(was, published)) return;
    this.published = published;
    if (published?.status !== "published") this.publishedWork = null;
    else if (was?.status !== "published" || was.revision !== published.revision) this.publishedWork = workOf(asWork(published.page, this.pro));
    this.notify();
    this.compare();
  }
  /** The account has the work that is open: no try is waiting any more, and none has been said. */
  private settled(): void {
    this.tries = 0;
    this.warned = null;
    this.settle();
    this.owned();
  }
  /**
   * Tells this browser when the account has the work open here (Browser.accountHas): the version
   * this tab knows the account took, with nothing on its way and no try unanswered. Only from what
   * this tab did, its opening and its own saves' answers, never from news of another tab or device.
   */
  private owned(): void {
    if (!this.stopped && this.local !== null && this.local === this.acked && this.onItsWay === null && !this.unsure) this.browser.accountHas();
  }
  /** The words for where things stand now, once nothing is on its way. */
  private settle(): void {
    if (this.stopped || this.outdated) return;
    if (this.behind) this.show(WORDS.behind);
    else if (!this.readyMade) this.show(WORDS["own-scene"]);
    else if (this.local !== null && this.local === this.refused) return; // the refusal's words stay
    else this.show(this.local === this.acked ? WORDS.saved : WORDS.saving);
  }

  // ── the studio's seam (StudioSaving) ──────────────────────────────────────────────────
  /**
   * The studio is on screen: decide which work opens (whichOpens), once. When it asks which
   * version to keep (getQuestion), MountedStudio.tsx opens nothing else over that question, and the
   * address picker only once it is answered.
   */
  open = (studio: StudioControl): void => {
    if (this.studio) return; // React calls an effect twice in development
    this.studio = studio;
    // the work here, and when it last changed: read before anything opens, since the studio saves
    // what opens at once, and that save may find the account has it (owned)
    const here = studio.work(), changedHere = this.browser.changedHere();
    const record = readRecord(this.browser.storage);
    const opening = whichOpens(this.account, here.page, record);
    // The page handed in is an old copy (Opening, "newer"): the record, not that page, says
    // where the account was when this browser last heard from it.
    const oldCopy = newerThan(this.account, record);
    if (opening === "newer") {
      this.base = record!.base;
      this.acked = record!.unsent ? null : this.addressed(canonical(here.page));
      // with changes not sent, a try of this browser's may have reached the account since:
      // nothing is said of what the next save replaces, rather than something that may be untrue
      this.unsure = record!.unsent;
    }
    // No page was handed in, and the record says the work here went to one: an old copy from
    // before the page was made, or another person's account. The work goes either way, and its
    // save says nothing of replacing a version, which would be this browser's own.
    if (!this.account && record && workOf(record.local) === workOf(here.page)) this.unsure = true;
    if (opening === "account" || opening === "moved-on") {
      const page = this.account!.page, ready = shipped.get(page.scene.id);
      // checked here, so that a refusal from the studio can only mean a copy already kept aside
      const opens = !!ready && validatePage(page, ready).length === 0;
      // "moved-on": the account took the work here, and nothing was typed since, so none of it is only here
      const done = opens ? studio.replace({ scene: structuredClone(ready), page: structuredClone(pinned(page)) }, opening === "account" ? NOTICES["set-aside"] : null) : "refused";
      if (done === "refused") {
        const held = opens ? "held-aside" : "held-unopenable";
        this.stopped = true;
        this.cancel();
        this.show(WORDS[held]);
        // said as well, in the warning tone: on a narrow window the indicator is an icon alone
        studio.say(NOTICES[held], "error");
        return;
      }
      // The work here was set aside, and the person is asked which version to keep. Until they
      // answer, the account's page is open, as "Decide later" leaves it, and the work here is
      // kept aside: a tab closed meanwhile loses nothing, and nothing here differs from the
      // account, so nothing is sent over it.
      if (done === "set-aside") this.question = { account: versionOf(page, this.account!.savedAt), here: versionOf(here.page, changedHere) };
    }
    // what is open now: the account's page, or the work here
    const open = studio.work();
    this.local = this.addressed(canonical(open.page));
    // the same work as the account's, whatever handle each has: the account has this
    if (opening === "same") this.acked = this.local;
    this.openWork = workOf(open.page);
    this.keeps(onReadyMadeScene(open.scene));
    this.compare();
    this.record();
    // the work that was here as the person signed in makes the account's page; an old copy from
    // before the page was made (unsure) went there already
    this.making = opening === "browser" && !this.unsure && this.readyMade;
    if (opening === "browser" || opening === "ahead" || (opening === "newer" && this.local !== this.acked)) this.schedule(0);
    this.settle();
    // the account's page opened here, or the work here is the account's: none of it is only here
    // (after the question took the time the work here last changed)
    this.owned();
    // an old copy says nothing of what the account has now: the server is asked at once
    if (oldCopy) void this.looked();
  };

  /**
   * The person answered which version to keep. The account's page is open, and the work that was
   * here is set aside: kept as it is, unless they chose that work, which then opens in its place,
   * with the account's page set aside for it (StudioControl.swap), and goes to the account at once
   * as the studio saves it (saved). Anything after the first answer is the same question closing.
   */
  keep = (choice: Keep): void => {
    if (!this.question) return;
    this.question = null;
    this.notify();
    if (choice !== "here" || !this.studio) return;
    if (this.studio.swap(NOTICES.kept) === "refused") this.studio.say(NOTICES["not-kept"], "error");
  };

  /** The documents changed: the indicator says so at once, and the two seconds start again. */
  changed = (work: StudioWork): void => {
    this.lastChange = this.browser.now();
    // compared at each change, here in the tab: whether it differs from what is published asks nothing
    this.openWork = workOf(work.page);
    if (this.stopped || this.outdated) { this.compare(); return; }
    this.keeps(onReadyMadeScene(work.scene));
    this.compare();
    // a page on a scene of one's own is not sent, so no try waits for it either
    if (!this.readyMade) { this.cancel(); this.tries = 0; this.show(WORDS["own-scene"]); return; }
    // while the tries go on, the indicator keeps saying so, and does not flip back to "Saving…"
    if (!this.behind && this.tries === 0) this.show(WORDS.saving);
  };

  /** The studio saved the work in this browser: the record goes beside it, and the page to the account two seconds after the last change. */
  saved = (work: StudioWork): void => {
    // the work open: also what the host opened in its place (replace), which is no change
    this.openWork = workOf(work.page);
    if (this.stopped) { this.compare(); return; }
    this.local = this.addressed(canonical(work.page));
    this.keeps(onReadyMadeScene(work.scene));
    this.compare();
    this.record();
    if (this.outdated) return; // recorded, so that it goes once the page is loaded again
    if (!this.readyMade) { this.cancel(); this.tries = 0; this.settle(); return; }
    // the account has this version already, unless a try that got no answer put another there
    if (this.local === this.acked && this.onItsWay === null && !this.unsure) { this.cancel(); this.settled(); return; }
    // waiting to try again: that try takes the latest work, and an edit does not bring it forward
    if (this.tries > 0 && this.timer !== null) return;
    this.schedule(this.lastChange + SAVE_AFTER_MS - this.browser.now());
  };

  // ── what MountedStudio.tsx passes on from the browser ─────────────────────────────────
  /** The studio is on screen, and `tell` reaches the other tabs of this browser. */
  attach(tell: ((heard: Heard) => void) | null): void {
    this.attached = true;
    this.tell = tell;
    if (this.local !== null && this.local !== this.acked && this.readyMade) this.schedule(0);
  }
  /** The studio has gone (another page of the app): nothing more is sent from here. */
  detach(): void {
    this.attached = false;
    this.tell = null;
    this.cancel();
  }
  /** Saving stops for good: the person signed out. */
  stop(): void {
    this.stopped = true;
    this.cancel();
    this.compare();
  }

  /** Another tab of this browser saved the account's page, or changed its address. */
  heard = (heard: Heard): void => {
    if (this.stopped || this.outdated || !this.studio) return;
    if (this.pageId !== null && heard.pageId !== this.pageId) return;
    // A change of address alone, from the revision this tab has: the account's draft is this
    // tab's with the new address in it, so the tab takes the revision and is not behind.
    if (heard.moved && heard.address !== undefined && this.onItsWay === null && this.base === heard.revision - 1) {
      this.base = heard.revision;
      this.learn(heard.address);
      return;
    }
    this.newest = Math.max(this.newest, heard.revision);
    if (heard.address !== undefined && (this.base === null || heard.revision >= this.base)) this.learn(heard.address);
    // while a save of this tab's is on its way, its answer decides (answered)
    if (this.onItsWay === null && (this.base === null || heard.revision > this.base)) this.fallBehind();
  };

  /**
   * The tab is looked at again: asks the server whether the account's page has moved on. Not
   * while a save is on its way or waiting to try again, nor after a try that got no answer:
   * the account may then be a revision on by this tab's own save, which is no news from
   * elsewhere, and the answer to its next save says what there is to say.
   */
  looked = async (): Promise<void> => {
    if (this.busy() || !this.studio || this.behind) return;
    const now = this.browser.now();
    if (now - this.lastLook < LOOK_EVERY_MS) return;
    this.lastLook = now;
    let answer: RevisionAnswer;
    try { answer = await this.browser.revision(); } catch { return; } // asked again next time
    // what is published is no news of this tab's own: it is taken in whatever this tab is doing
    if (answer.ok) this.hear(answer.published);
    if (this.busy()) return;
    if (!answer.ok) { if (answer.reason === "signed-out") this.signedOut(); return; }
    this.news(answer);
  };

  /**
   * Whether this tab's own doings may be what an answer about the account's draft shows: a save
   * or a claim on its way, a try waiting or one that got no answer. Its draft revision is then no
   * news from elsewhere, and the answer to this tab's next save says what there is to say.
   */
  private busy(): boolean {
    return this.stopped || this.outdated || this.claiming || this.onItsWay !== null || this.unsure || this.tries > 0;
  }

  /** The account's draft as an answer says it is now, taken as news from another tab or device. */
  private news(answer: Extract<RevisionAnswer, { ok: true }>): void {
    if (answer.revision === null) return;
    // the address the page has now, whatever else the answer says: the row shows no other
    this.learn(answer.address);
    if (this.pageId !== null && answer.pageId !== this.pageId) this.fallBehind();
    else if (this.base === null || answer.revision > this.base) { this.newest = Math.max(this.newest, answer.revision); this.fallBehind(); }
    else if (answer.revision < this.base) {
      // The account is behind what this browser was told it took: a draft's revision only goes
      // up, so the database was put back to an earlier copy. The work here is not in it: it goes.
      this.base = answer.revision;
      this.acked = null;
      this.unsure = true;
      this.schedule(0);
      this.settle();
    }
  }

  /**
   * The browser says it is online again: a save that is waiting to try again goes now. Said while
   * a try is on its way (one sent while offline, whose failure has not come back yet), it is
   * kept, and the try after that one goes at once instead of after its wait.
   */
  online = (): void => {
    if (this.onItsWay !== null) { this.backOnline = true; return; }
    if (this.tries > 0) this.schedule(0);
  };

  // ── sending ───────────────────────────────────────────────────────────────────────────
  private schedule(ms: number): void {
    if (this.stopped || this.outdated) return;
    this.cancel();
    this.timer = this.browser.setTimer(() => { this.timer = null; void this.send(); }, Math.max(0, ms));
  }
  private cancel(): void {
    if (this.timer !== null) this.browser.clearTimer(this.timer);
    this.timer = null;
  }

  private send(): Promise<void> {
    // a save due while a claim is on its way goes once the claim has its answer (claim)
    if (this.claiming) { this.heldBack = true; return Promise.resolve(); }
    const sending = this.sendNow().finally(() => { if (this.sending === sending) this.sending = null; });
    this.sending = sending;
    return sending;
  }

  private async sendNow(): Promise<void> {
    if (this.stopped || this.outdated || !this.attached || this.onItsWay !== null || this.local === null || !this.readyMade) return;
    const json = this.local;
    if (json === this.refused) return;
    if (json === this.acked && !this.unsure) { this.settled(); return; }
    this.onItsWay = json;
    this.record();
    if (!this.behind && this.tries === 0) this.show(WORDS.saving);
    let answer: SaveAnswer | null, failure: Failure | null = null;
    try {
      answer = await this.browser.save({ page: JSON.parse(json) as PageDocument, base: this.base });
    } catch (e) {
      answer = null; // no answer to go by; what failed says which words are true (Failure)
      failure = this.browser.failed(e);
    }
    this.onItsWay = null;
    if (this.stopped) return;
    if (failure === "outdated") this.outOfDate();
    else this.answered(json, answer, failure);
  }

  /** The server does not know this studio's save any more: trying again from this tab cannot help, loading the page again does. */
  private outOfDate(): void {
    this.outdated = true;
    this.cancel();
    this.record(); // nothing is on its way now; the work here goes when the page is loaded again
    this.show(WORDS.outdated);
    this.studio?.say(NOTICES.outdated, "error");
  }

  private answered(json: string, answer: SaveAnswer | null, failure: Failure | null): void {
    if (answer === null || (!answer.ok && answer.reason === "unavailable")) {
      // either way the save may have been written before it failed
      if (answer === null) this.unsure = true;
      // no answer at all is the connection; an answer that was an error is the server's doing
      const state = answer === null && failure !== "error" ? "offline" : "retrying";
      // said once as the state begins, not at every try or edit: the indicator itself says nothing aloud
      if (this.warned !== state) this.studio?.say(NOTICES[state], "error");
      this.warned = state;
      this.show(WORDS[state]);
      this.schedule(this.backOnline ? 0 : RETRY_MS[Math.min(this.tries, RETRY_MS.length - 1)]!);
      this.backOnline = false;
      this.tries++;
      return;
    }
    this.backOnline = false;
    this.tries = 0;
    this.warned = null;
    if (answer.ok) {
      this.pageId = answer.pageId;
      this.base = answer.revision;
      this.acked = json;
      this.refused = null;
      this.learn(answer.address);
      this.hear(answer.published);
      // another tab told of a newer save while this one was on its way: this one was replaced
      this.behind = false;
      if (this.newest > answer.revision) this.fallBehind();
      // After a try that got no answer, the version this one replaced may be that try's own,
      // which this tab did have: nothing is said, rather than something that may be untrue.
      else if (answer.replaced && !this.unsure) this.studio?.say(NOTICES.replaced);
      // the page is made from the work that was here as the person signed in: whose account it
      // went into, once (a link signs in whoever opens it, docs/adr/0006-sign-in.md)
      else if (this.making) this.studio?.say(NOTICES.made(this.email));
      this.making = false;
      this.unsure = false;
      this.record();
      this.tell?.({ pageId: answer.pageId, revision: answer.revision, address: answer.address });
      // changed while it was on its way: that goes too, two seconds after the change
      if (this.local !== json) this.schedule(this.lastChange + SAVE_AFTER_MS - this.browser.now());
      this.settle();
      this.owned();
      return;
    }
    switch (answer.reason) {
      case "invalid":
        this.refused = json;
        // Changed while it was on its way: the refusal is of a page that is no longer open, and
        // the timer that change set has run out with this save still out. The work that is open
        // goes instead, and is refused in its turn if it has the same fault.
        if (this.local !== json) {
          this.schedule(this.lastChange + SAVE_AFTER_MS - this.browser.now());
          this.settle();
          return;
        }
        this.show(refusedWords(answer.problems));
        this.studio?.say(refusedNotice(answer.problems), "error");
        return;
      case "own-scene":
        // the studio sends no such page; the server's own rule, should one come from elsewhere
        this.keeps(false);
        this.settle();
        return;
      case "signed-out":
        this.signedOut();
    }
  }

  private signedOut(): void {
    if (this.stopped) return;
    this.stop();
    this.show(WORDS["signed-out"]);
    // the studio's warning tone: its alert icon, and longer on screen
    this.studio?.say(NOTICES["signed-out"], "error");
    this.browser.signedOut();
  }

  // ── the page's address ────────────────────────────────────────────────────────────────
  /**
   * Gives the account's page `address`, or moves it there, and carries on from the answer. The
   * claim moves the account's draft on a revision, so it waits for a save on its way, and no
   * save goes until it has its answer: a save that crossed it would read as one that replaced
   * another tab's version, here or in another tab. With no page in the account yet, the work
   * here goes first, and its save makes the page the address is for. The answer is the
   * server's, whatever the picker's check said.
   */
  claim = async (address: string): Promise<ClaimAnswer> => {
    await this.sending;
    if (this.pageId === null) { this.cancel(); await this.send(); }
    this.claiming = true;
    try {
      const answer = await this.browser.claim(address).catch((): ClaimAnswer => ({ ok: false, reason: "unavailable" }));
      if (answer.ok) this.took(answer);
      else if (answer.reason === "signed-out") this.signedOut();
      return answer;
    } finally {
      this.claiming = false;
      if (this.heldBack) { this.heldBack = false; this.schedule(0); }
    }
  };

  /** The page took the address it claimed, and its draft is at `revision`. */
  private took(answer: Extract<ClaimAnswer, { ok: true }>): void {
    // A change of address is one revision on from the one this tab had (nothing else was sent
    // meanwhile): the tab takes it as its own. A claim of the address the page has already moves
    // nothing, so an answer ahead of the tab is then another tab's or device's save. After a try
    // that got no answer, the account may be a revision on by this tab's own save: the claim's
    // revision is taken, and nothing said of it, as for a save's answer then (answered).
    const moved = answer.address !== this.address && this.base !== null && answer.revision === this.base + 1;
    if (moved || this.unsure) this.base = answer.revision;
    else if (this.base === null || answer.revision > this.base) { this.newest = Math.max(this.newest, answer.revision); this.fallBehind(); }
    this.learn(answer.address);
    this.hear(answer.published);
    this.record();
    if (this.pageId !== null) this.tell?.({ pageId: this.pageId, revision: answer.revision, address: answer.address, moved });
  }

  // ── what is published ─────────────────────────────────────────────────────────────────
  /**
   * Publishes the account's page as the person sees it (the top bar's Publish). The account
   * publishes the draft it has, at the revision this tab has of it, so the work open goes first:
   * a save on its way is waited for, and one waiting goes now, as for a claim. When the work has
   * not reached the account after that (no connection, a draft the server refused), nothing is
   * asked: it would publish something else than what is open. Publishing changes no draft, so the
   * answer moves nothing of the autosave; a draft saved elsewhere since this tab last had it is
   * the server's `moved`, and nothing is published.
   */
  publish = async (): Promise<PublishingAnswer> => {
    await this.sending;
    if (!this.stopped && !this.outdated && this.readyMade && (this.local !== this.acked || this.unsure)) { this.cancel(); await this.send(); }
    if (this.stopped) return { ok: false, reason: "signed-out" };
    if (this.local !== this.acked || this.unsure || this.base === null) return { ok: false, reason: this.warned === "offline" ? "offline" : "unsaved" };
    const revision = this.base;
    return this.publishing(() => this.browser.publish(revision));
  };

  /** Takes the account's page down (the More menu's "Unpublish…"). */
  unpublish = (): Promise<PublishingAnswer> => this.publishing(() => this.browser.unpublish());

  /** Points the account's page back at the revision before `from`, the one the person saw live ("Publish the version before…"). */
  publishBefore = (from: string): Promise<PublishingAnswer> => this.publishing(() => this.browser.publishBefore(from));

  /**
   * Asks the server to publish the page, take it down or point it back, and takes in what is
   * published now. None changes the draft, so the answer moves nothing of the autosave: not the
   * revision this tab has, which another device's save may have moved on meanwhile, nor this
   * browser's record. A request that got no answer at all may or may not have gone through
   * (`offline`); the next answer from the server says which.
   */
  private async publishing(ask: () => Promise<PublishingAnswer>): Promise<PublishingAnswer> {
    const answer = await ask().catch((e: unknown): PublishingAnswer => ({ ok: false, reason: this.browser.failed(e) === "no-answer" ? "offline" : "unavailable" }));
    if ("published" in answer) this.hear(answer.published);
    else if (answer.reason === "signed-out") this.signedOut();
    return answer;
  }

  /**
   * "Revert to last published": opens the page live at the address in place of the work open, which
   * the studio sets aside with its own mechanism, kept until discarded (StudioControl.replace), and
   * the autosave sends it as it sends any work. `seen` is the live revision the person was shown.
   * The server is asked first what is live now, after a save on its way: the work goes back only to
   * the revision the person was shown, or to the same work as that by another (the app rendered it
   * again since: publishing/again.ts), never to an older one this tab last heard of, nor over work
   * that is that revision already. Nothing is set aside over a copy already kept (the studio
   * refuses: it keeps one). The work keeps its own badge: the live page's is the plan's, put there
   * as it was published (workOf), and no part of the work, nor of the file Export makes of it. The
   * live page's choice of "Made with Scena" (`hideBadge`) is the work's, and comes back with it.
   */
  revert = async (seen: string): Promise<Reverted> => {
    if (!this.studio) return "unavailable";
    await this.sending;
    const shown = this.published?.status === "published" && this.published.revision === seen ? this.publishedWork : null;
    let answer: RevisionAnswer;
    try { answer = await this.browser.revision(); } catch { return "unavailable"; }
    if (!answer.ok) {
      if (answer.reason === "signed-out") this.signedOut();
      return answer.reason;
    }
    this.hear(answer.published);
    // the draft's revision and address, as when the tab is looked at again
    if (!this.busy()) this.news(answer);
    const live = this.published;
    if (live?.status !== "published") return "not-published";
    if (live.revision !== seen && (shown === null || this.publishedWork !== shown)) return "moved";
    if (this.openWork === this.publishedWork) return "same";
    const ready = shipped.get(live.page.scene.id);
    if (!ready || validatePage(live.page, ready).length) return "unopenable";
    const page = { ...structuredClone(asWork(pinned(live.page), this.pro)), badge: this.studio.work().page.badge };
    return this.studio.replace({ scene: structuredClone(ready), page }, REVERTED_ASIDE) === "refused" ? "refused" : "reverted";
  };

  /**
   * A page's canonical JSON as the account would keep it: with the account's address as its
   * handle, once this tab knows there is one. The studio's draft takes the address in when the
   * row shows it (StudioProps.address), which may be a moment after the work is read here; what
   * this tab keeps of the work is the same either way.
   */
  private addressed(json: string): string {
    return this.address === null ? json : withAddress(json, this.address);
  }

  /**
   * The account's page is at `address`. The account writes its page's address into every draft
   * it keeps, so a version that differs from it by the handle alone is the same to it: what this
   * tab knows the account has takes the address, and so does the work open here, as the studio's
   * draft takes it (StudioProps.address, which is no edit: nothing is sent for it). Nothing is
   * written in this browser: a tab that only heard of the address must not write the record over
   * the one of the tab the person works in. The claim's own tab records it (took).
   */
  private learn(address: string | null): void {
    if (address !== null) {
      if (this.acked !== null) this.acked = withAddress(this.acked, address);
      if (this.local !== null) this.local = withAddress(this.local, address);
    }
    if (address === this.address) return;
    this.address = address;
    this.notify();
  }

  private fallBehind(): void {
    if (this.behind) return;
    this.behind = true;
    this.show(WORDS.behind);
    this.studio?.say(NOTICES.behind, "error");
  }

  /**
   * Writes the record beside the studio's saved work, with the page on its way, if one is, and
   * whether the work holds anything the account has not been heard to take. A tab that has
   * stopped saving writes none: what it types then is work the record does not describe.
   */
  private record(): void {
    if (this.stopped || this.pageId === null || this.base === null || this.local === null) return;
    const record: InStep = { pageId: this.pageId, base: this.base, local: this.local, sent: this.onItsWay, unsent: this.local !== this.acked || this.unsure, address: this.address };
    try { this.browser.storage?.setItem(RECORD_KEY, JSON.stringify(record)); } catch { /* a browser that refuses: the account's page opens next time, with this work set aside */ }
  }
}
