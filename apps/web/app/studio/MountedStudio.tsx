"use client";
// The studio from @scena/studio, the same component the single-file build mounts
// (apps/studio/src/main.tsx). The web app fills the places the studio leaves for it when sign-in
// is set up on this server: the account slot in the top bar; for a signed-in person, the saving
// of their draft to their account (StudioProps.saving, drafts/autosave.ts), with the question of
// which version to keep when the account and this browser differ (KeepDialog.tsx); the page's
// address (StudioProps.address), which the inspector shows in place of its "Page address" field,
// with the picker that chooses it (AddressDialog.tsx, docs/adr/0008-handles.md); and the
// activation steps of this browser (activation/visitor.ts). A visitor who is not signed in gets
// the studio as the single-file build has it, but for that row, which says that signing in gives
// the page an address, and a strip under the top bar once they have changed something, which says
// the work is in this browser only (StudioProps.notice): the work is saved in this browser, and
// nothing of it is sent anywhere. docs/adr/0010-try-before-sign-up.md
//
// For a signed-in person whose page the account keeps, Publish in the top bar (StudioProps.publish,
// PublishButton.tsx), with "Your page is live" and "This page cannot be published yet"
// (PublishDialog.tsx; docs/adr/0014-publish-pipeline.md); with no address yet it opens the address
// picker first, and goes on from there. Once the page is published, what follows from that
// (docs/adr/0011-page-revisions.md): the strip that says the work has moved on from what is
// published, with the way back to it; the More menu's "View published page", "Publish the version
// before…" and "Unpublish…" (StudioProps.menu); the address row's hint; and their confirmations
// (PublishingDialog.tsx). No dialog opens over another: the question of which version to keep
// first, then the address picker, and a confirmation or a publish's dialog only while neither is open.
// A page taken down for abuse has a strip of its own, which says when and why, and the row's hint
// says when; Publish is off while the admin holds it (docs/adr/0016-abuse-controls.md). Where the
// top bar has no room for the way to the stats page, or on the narrowest phones for the way to the
// account page (AccountSlot.tsx, IN_MORE), More has it, as "Stats" and "Your account"
// (docs/adr/0019-stats-page.md, Decision 11). And, for the same person, the last row of the inspector's "Words",
// "Made with Scena" (StudioProps.badge, sheet AE): a switch on Pro, held on with the way to /pro on
// Free, the plan as the server read it when the studio opened (docs/adr/0022-webhooks.md).
// On drawings of one's own, which no page can be published on yet, the list of people waiting to
// publish them (sheet AG, item 23b): offered in the strip to a signed-in person not on it, once each
// opening, "Tell me when it can" joining it and "Leave the list" leaving it; and, to a visitor who has
// changed something there, in the sign-in strip's place, with the way to sign in
// (docs/adr/0024-gate-numbers.md, Decision 2). From the landing page's "Start with a scene", the scene
// picker, over the studio's empty start alone (docs/adr/0027-landing-page.md, Decision 9).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { unstable_isUnrecognizedActionError as isUnknownAction, useRouter } from "next/navigation";
import { Bell, Check, CloudOff, ExternalLink, EyeOff, History, PenLine, TriangleAlert } from "lucide-react";
import { suggestHandle } from "@scena/scene";
import { Button, Studio, exposeForChecks, hasWork, openPickerAtStart, type StudioAddress, type StudioBadge, type StudioControl, type StudioMenuItem, type StudioNotice, type StudioSaving, type StudioWork } from "@scena/studio";
import { browserStorage, visitorHere } from "../../activation/here.ts";
import type { Visitor } from "../../activation/visitor.ts";
import { checkAddress, claimAddress } from "../../address/actions.ts";
import { ROW, at, claimed, publicUrl } from "../../address/messages.ts";
import { AddressPicker, notePutOff, putOff } from "../../address/picker.ts";
import type { AccountPage } from "../../drafts/answer.ts";
import { accountDraftRevision, saveDraftToAccount } from "../../drafts/actions.ts";
import { BADGE } from "../../billing/messages.ts";
import { AccountAutosave, CHANNEL, onReadyMadeScene, type Heard, type Keep } from "../../drafts/autosave.ts";
import { BAR } from "../../drafts/messages.ts";
import { joinTheList, leaveTheList } from "../../gate/actions.ts";
import { LIST } from "../../gate/messages.ts";
import { START_WORD } from "../../landing/start.ts";
import { publishPage, publishVersionBefore, unpublishPage } from "../../publishing/actions.ts";
import type { Published } from "../../publishing/answer.ts";
import { DOWN, HINT, MENU, STRIP, revertSaid, said, type Face } from "../../publishing/messages.ts";
import { AccountSlot, IN_MORE, SIGN_IN, type SignedIn } from "./AccountSlot.tsx";
import { AddressDialog, type Taken } from "./AddressDialog.tsx";
import { KeepDialog } from "./KeepDialog.tsx";
import { PublishButton } from "./PublishButton.tsx";
import { PublishDialog, type PublishShown } from "./PublishDialog.tsx";
import { PublishingDialog, type Confirming } from "./PublishingDialog.tsx";
import styles from "./publish.module.css";

export interface MountedStudioProps {
  /** Whether this server has sign-in at all; without it the slot stays empty, and the address is the draft's own. */
  signIn: boolean;
  signedIn: SignedIn | null;
  /** The signed-in person's page, as the server read it for this page: null when they have none yet. */
  saved: AccountPage | null;
}

/**
 * Where this app serves the curated typefaces (app/fonts/[file]/route.ts), as an address: the
 * studio's Preview and scene cards are sandboxed frames, with no origin of their own to take a
 * path from (docs/adr/0012-self-hosted-typefaces.md).
 */
const fontsHere = () => `${location.origin}/fonts/`;

/** The browser's timers, for the autosave and the picker. */
const timers = {
  setTimer: (fn: () => void, ms: number): unknown => window.setTimeout(fn, ms),
  clearTimer: (timer: unknown): void => window.clearTimeout(timer as number),
};

/**
 * What this document has heard of what is published, by account, and the accounts the studio has
 * opened for in it. The home page opens the studio without a new document, and the browser's Back
 * and Forward then bring the studio's route back as the server first sent it (ADR 0007, Decision
 * 6), with what was published then. Nothing that publishes moves the draft's revision, so no
 * revision can tell that copy is old: the studio opens again with what this document heard last,
 * and asks the server at once what the account has now. Memory of this document, not storage: a
 * tab that only hears of a publish writes nothing in this browser.
 */
const thisDocument = { opened: new Set<string>(), published: new Map<string, Published>(), listed: new Map<string, boolean>() };

/** The page the route hands in, with what this document heard last is published of it. */
const asLastHeard = (saved: AccountPage | null, email: string): AccountPage | null => {
  const heard = saved && thisDocument.published.get(email);
  return saved && heard ? { ...saved, published: heard } : saved;
};

/** What another tab says, read as data: a message that is not one is not heard. */
function heardFrom(data: unknown): Heard | null {
  const d = (data ?? {}) as Partial<Heard>;
  if (typeof d.pageId !== "string" || !Number.isSafeInteger(d.revision)) return null;
  // a tab of an older build says nothing of the address
  const address = typeof d.address === "string" || d.address === null ? { address: d.address } : {};
  return { pageId: d.pageId, revision: d.revision!, ...address, moved: d.moved === true };
}

/**
 * This browser's activation steps, on a server with sign-in, signed in or not: the studio's first
 * opening here, the first change, and the first sign-in; and the strip for a visitor. Its id is
 * made once for all the tabs of the browser, under a lock of the browser's where it has one.
 */
function useVisitor(signIn: boolean, signedIn: boolean): Visitor | null {
  const [visitor] = useState(() => (signIn ? visitorHere() : null));
  useEffect(() => { void visitor?.opened(signedIn); }, [visitor, signedIn]);
  return visitor;
}

/**
 * The autosave to the account, for a person signed in when the studio opened. It lives as long
 * as the studio does: someone who signs out stays here, and saving to the account stops. It
 * also keeps the page's address as the server last said it, and makes the claims of one. A
 * visitor who is not signed in has the studio's own words, and this browser hears of each change.
 */
function useAccountSaving(signedIn: SignedIn | null, saved: AccountPage | null, studio: { current: StudioControl | null }, visitor: Visitor | null) {
  const router = useRouter();
  const [keeper] = useState(() => (signedIn ? new AccountAutosave(asLastHeard(saved, signedIn.email), {
    save: (draft) => saveDraftToAccount(draft),
    // A save that threw. An action the server does not know is a tab from before the app was
    // deployed again; a fetch that fails altogether is a TypeError in every browser; anything
    // else is an answer that was an error (a 500, a body the server would not take).
    failed: (error) => (isUnknownAction(error) ? "outdated" : error instanceof TypeError || !navigator.onLine ? "no-answer" : "error"),
    revision: () => accountDraftRevision(),
    claim: (address) => claimAddress({ address }),
    publish: (revision) => publishPage({ revision }),
    unpublish: () => unpublishPage(),
    publishBefore: (from) => publishVersionBefore({ from }),
    storage: browserStorage(),
    ...timers,
    now: () => Date.now(),
    signedOut: () => router.refresh(),
    changedHere: () => visitor?.changedHere() ?? null,
    accountHas: () => visitor?.accountHas(),
  }, signedIn.email, signedIn.pro) : null));
  const words = useSyncExternalStore(keeper?.subscribe ?? noSubscribe, keeper?.getWords ?? noWords, noWords);

  // what the browser says: another tab saved, the tab is looked at again, the connection is back
  useEffect(() => {
    if (!keeper) return;
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(CHANNEL) : null;
    const hear = (e: MessageEvent<unknown>) => { const heard = heardFrom(e.data); if (heard) keeper.heard(heard); };
    const look = () => { if (document.visibilityState === "visible") void keeper.looked(); };
    channel?.addEventListener("message", hear);
    document.addEventListener("visibilitychange", look);
    addEventListener("focus", look);
    addEventListener("online", keeper.online);
    keeper.attach(channel ? (heard) => channel.postMessage(heard) : null);
    return () => {
      keeper.detach();
      channel?.close();
      document.removeEventListener("visibilitychange", look);
      removeEventListener("focus", look);
      removeEventListener("online", keeper.online);
    };
  }, [keeper]);

  // signed out while the studio is open (the slot's Sign out, or a session that ended)
  useEffect(() => { if (keeper && !signedIn) keeper.stop(); }, [keeper, signedIn]);

  // The work open, as the studio last said (item 23b): whether it is on drawings of one's own (no
  // ready-made scene), for a visitor's strip, null until the studio has opened and said; and whether
  // it holds something of the person's own (the studio's own rule, hasWork: a drawing, a background
  // or a lettered name of theirs, words they typed), for a signed-in person's offer of the list.
  // Read as it opens, at each change, and at each save in this browser, which also follows work the
  // host opened in place of what was open (the account's page, the work set aside).
  const [ownHere, setOwnHere] = useState<boolean | null>(null);
  const [workHere, setWorkHere] = useState(false);
  const seeing = (work: StudioWork) => { setOwnHere(!onReadyMadeScene(work.scene)); setWorkHere(hasWork(work.scene, work.page)); };
  const saving: StudioSaving | undefined = keeper && signedIn
    ? {
      words, onChange: (work) => { visitor?.changed(); keeper.changed(work); seeing(work); }, onSaved: (work) => { keeper.saved(work); seeing(work); },
      onOpen: (control) => { studio.current = control; keeper.open(control); seeing(control.work()); },
    }
    : visitor ? { words: null, onChange: (work) => { visitor.changed(); seeing(work); }, onOpen: (control) => seeing(control.work()) } : undefined;
  return { keeper, saving, ownHere, workHere };
}

const noSubscribe = () => () => {};
const noWords = () => null;
const noAddress = () => null;
const noKept = () => false;
const noQuestion = () => null;
const noPublished = () => null;

/**
 * "Your page is live" for the page at `address`, from what is published as the tab last heard it:
 * the page's own domain while the server last said it is live there too (item 22, sheet AF), which
 * the dialog hands over; and the revision live, by the one whose picture it has, with its page as
 * published, which "How it looks in a message" shows (item 24, sheet AH), never the work open here.
 */
const liveShown = (address: string, published: Published | null): PublishShown => (published?.status === "published"
  ? { kind: "live", address, domain: published.domain ?? null, sent: { revision: published.card ?? published.revision, page: published.page } }
  : { kind: "live", address, domain: null, sent: null });

/** What the address row says under an address of the account's: whether the page is published, and when, and whether the work has moved on since; or when it was taken down. */
function publishedHint(published: Published | null, differs: boolean): string {
  if (published?.status !== "published") return published?.down ? HINT.down(published.down.at, Date.now()) : published?.status === "unpublished" ? HINT.unpublished : HINT.draft;
  return (differs ? HINT.changed : HINT.published)(published.at, Date.now());
}

/**
 * The inspector's "Page address" row (StudioProps.address): left out on a server with no sign-in,
 * where the studio keeps its field. Signed out, a way to sign in. On drawings of the person's
 * own, which the account does not keep (ADR 0007, Decision 5), none: an address is the account's
 * page's, and the page open here is not that page. Otherwise the address, or none yet, and the
 * picker; under an address, whether the page is published, and while it is, the address is a
 * link that opens the live page in a new tab.
 */
function addressRow(signIn: boolean, keeper: AccountAutosave | null, address: string | null, kept: boolean, published: Published | null, hint: string, pick: () => void): StudioAddress | undefined {
  if (!signIn) return undefined;
  if (!keeper) return { handle: null, none: ROW.signedOut, hint: ROW.noneHint, action: <Link className="btn" href={SIGN_IN} prefetch={false} data-ui="address-sign-in">{ROW.signIn}</Link> };
  if (!kept) return { handle: null, none: ROW.own, hint: ROW.ownHint, action: null };
  return {
    handle: address, href: address && published?.status === "published" ? publicUrl(address) : undefined, none: ROW.none, hint: address ? hint : ROW.noneHint,
    action: <Button onClick={pick} data-ui="address-pick">{address ? ROW.change : ROW.choose}</Button>,
  };
}

/**
 * The strip for a signed-in person whose page is published, while the work open differs from the
 * page live at its address (docs/adr/0011-page-revisions.md), the address a link to that page, in
 * a new tab. It has no X: it says how things are, and goes when the work is what is published
 * again. Its one control asks to go back to that page;
 * below 900 px, and on laptop windows too narrow for the whole sentence beside its long words, it
 * says "Revert" (publish.module.css).
 */
function unpublishedBar(published: Published | null, differs: boolean, address: string | null, revert: () => void): StudioNotice | undefined {
  if (!differs || published?.status !== "published" || !address) return undefined;
  return {
    icon: PenLine, lead: STRIP.lead, text: STRIP.text(address, published.at, Date.now()), link: { words: at(address), href: publicUrl(address) }, short: STRIP.short,
    action: (
      <Button onClick={revert} className={styles.revert} data-ui="bar-revert">
        <History className="hide-narrow" aria-hidden="true" strokeWidth={1.75} />
        <span className="hide-narrow">{STRIP.action}</span><span className="show-narrow">{STRIP.actionShort}</span>
      </Button>
    ),
  };
}

/**
 * The strip for a signed-in person whose page was taken down for abuse (sheet S,
 * docs/adr/0016-abuse-controls.md), on the account's page: when, and why, with the warning icon in
 * the warning colour. It has no X and no control, and no few words for a phone: it says all of it at
 * every width, wrapped, since it is the reason Publish is off or what to change before publishing.
 * It goes when the page is published again (the check's) or allowed again (the admin's), as the
 * server's next answer says.
 */
function takenDownBar(published: Published | null, kept: boolean): StudioNotice | undefined {
  if (!kept || published?.status === "published" || !published?.down) return undefined;
  return { icon: TriangleAlert, tone: "warn", lead: DOWN.lead(published.down, Date.now()), text: DOWN.text(published.down), action: null };
}

/** How many of the account slot's links the top bar has no room for in this window: the first of IN_MORE (AccountSlot.tsx), which gives way in that order. */
const outOfBar = () => IN_MORE.filter((l) => matchMedia(l.below).matches).length;
const onBarRoom = (onChange: () => void) => {
  const widths = IN_MORE.map((l) => matchMedia(l.below));
  for (const w of widths) w.addEventListener("change", onChange);
  return () => { for (const w of widths) w.removeEventListener("change", onChange); };
};
const noneOut = () => 0;

/**
 * The More menu's items: for a signed-in person, the slot's links the top bar has no room for
 * (`out` of them: sheet AB's "Stats", sheet AL's "Your account"), which the router follows inside
 * this document as it does in the bar; and while the page is published, the live page, opened in a
 * new tab at its public address, the version before, when there is one, and Unpublish.
 */
function moreMenu(out: number, follow: (href: string) => void, published: Published | null, address: string | null, ask: (c: Confirming) => void): StudioMenuItem[] | undefined {
  const items = [...IN_MORE.slice(0, out).map(({ icon, label, href, ui }) => ({ icon, label, ui, onSelect: () => follow(href) })), ...(publishedMenu(published, address, ask) ?? [])];
  return items.length ? items : undefined;
}

function publishedMenu(published: Published | null, address: string | null, ask: (c: Confirming) => void): StudioMenuItem[] | undefined {
  if (published?.status !== "published" || !address) return undefined;
  const live = { revision: published.revision, at: published.at }, before = published.before;
  return [
    { icon: ExternalLink, label: MENU.view, ui: "menu-view", onSelect: () => { window.open(publicUrl(address), "_blank", "noopener,noreferrer"); } },
    ...(before ? [{ icon: History, label: MENU.before, ui: "menu-publish-before", onSelect: () => ask({ kind: "before", live, before, address }) }] : []),
    { icon: EyeOff, label: MENU.unpublish, ui: "menu-unpublish", onSelect: () => ask({ kind: "unpublish", address }) },
  ];
}

/**
 * A visitor's strip, on a server with sign-in, once the work in this browser has changed since the
 * account last had it, until they hide it for this visit; none until the studio has said which work
 * it is open on (for someone signed out in place, their autosave's last word). Only a server with
 * sign-in has a Visitor (useVisitor), which is what says the work has changed. On a ready-made scene
 * the sign-in strip (signInBar); on drawings of their own the list's in its place (listSignInBar,
 * item 23b). Each control is a link the router follows inside this document, as the top bar's is
 * (AccountSlot.tsx), and comes back to the studio.
 */
const visitorBar = (signedIn: boolean, ownHere: boolean | null, changed: boolean, hidden: boolean, hide: () => void): StudioNotice | undefined =>
  signedIn || ownHere === null || !changed || hidden ? undefined : (ownHere ? listSignInBar : signInBar)(hide);

/** On a ready-made scene: the work is in this browser only, and signing in keeps it in their account. */
const signInBar = (hide: () => void): StudioNotice => ({
  icon: CloudOff, lead: BAR.lead, text: BAR.text, short: BAR.short, onHide: hide,
  action: (
    <Link className="btn" href={SIGN_IN} prefetch={false} data-ui="bar-sign-in">
      <span className="hide-narrow">{BAR.action}</span><span className="show-narrow">{BAR.actionShort}</span>
    </Link>
  ),
});

/** On drawings of their own: the list needs an account, so its control is the way to sign in, back to the studio, where the offer then is. */
const listSignInBar = (hide: () => void): StudioNotice =>
  ({ icon: Bell, lead: LIST.lead, text: LIST.signInText, onHide: hide, action: <Link className="btn" href={SIGN_IN} prefetch={false} data-ui="list-sign-in">{LIST.signIn}</Link> });

/**
 * The list's strip (sheet AG) for a person signed in when the studio opened, on drawings of their own
 * (`kept` false: the account keeps a page on a ready-made scene alone) once the work holds something
 * of theirs (`workHere`: the studio's own hasWork, so not on an untouched empty canvas, where nobody
 * is working on drawings of their own yet), as this opening has it: the offer, with "Tell me when it
 * can"; after the press, that they are on it, with the account's own address and "Leave the list"
 * (quiet); or none, for someone on the list as the studio opened, or once it was closed. Its X closes
 * it for this opening alone: the offer is there again at the next.
 */
type ListShown = "offer" | "joined" | "none";
function listBar(email: string | null, kept: boolean, workHere: boolean, shown: ListShown, busy: boolean, press: (join: boolean) => void, close: () => void): StudioNotice | undefined {
  if (email === null || kept || !workHere || shown === "none") return undefined;
  return shown === "offer"
    ? { icon: Bell, lead: LIST.lead, text: LIST.text, onHide: close, action: <Button onClick={() => press(true)} disabled={busy} data-ui="list-join">{LIST.join}</Button> }
    : { icon: Check, lead: LIST.joined, text: LIST.joinedText(email), onHide: close, action: <Button variant="ghost" onClick={() => press(false)} disabled={busy} data-ui="list-leave">{LIST.leave}</Button> };
}

export default function MountedStudio({ signIn, signedIn, saved }: MountedStudioProps) {
  useEffect(() => {
    exposeForChecks();
  }, []);
  // The landing page's "Start with a scene" asks for the scene picker in the address. It opens over
  // the studio's empty start alone, and never for an account that has a page (as the route was sent,
  // once, as the studio opens); the word then leaves the address, so that a reload, or Back and
  // Forward, open the studio as it is. docs/adr/0027-landing-page.md
  useEffect(() => {
    if (!new URLSearchParams(location.search).has(START_WORD)) return;
    if (!saved) openPickerAtStart();
    // Once the route's head has come, which Next.js sends after the page: an address changed before
    // it, from another page of the app, is one Chrome finds no icon for, and asks /favicon.ico of.
    const out = () => { history.replaceState(history.state, "", location.pathname); };
    const icon = () => !!document.head.querySelector('link[rel~="icon"]');
    if (icon()) return out();
    const watch = new MutationObserver(() => { if (icon()) { watch.disconnect(); out(); } });
    watch.observe(document.head, { childList: true });
    return () => watch.disconnect();
  }, []);
  const studio = useRef<StudioControl | null>(null);
  const visitor = useVisitor(signIn, !!signedIn);
  const { keeper, saving, ownHere, workHere } = useAccountSaving(signIn ? signedIn : null, saved, studio, visitor);
  const address = useSyncExternalStore(keeper?.subscribe ?? noSubscribe, keeper?.getAddress ?? noAddress, noAddress);
  const kept = useSyncExternalStore(keeper?.subscribe ?? noSubscribe, keeper?.getKept ?? noKept, noKept);
  const question = useSyncExternalStore(keeper?.subscribe ?? noSubscribe, keeper?.getQuestion ?? noQuestion, noQuestion);
  const published = useSyncExternalStore(keeper?.subscribe ?? noSubscribe, keeper?.getPublished ?? noPublished, noPublished);
  const differs = useSyncExternalStore(keeper?.subscribe ?? noSubscribe, keeper?.getDiffers ?? noKept, noKept);
  const changed = useSyncExternalStore(visitor?.subscribe ?? noSubscribe, visitor?.getChanged ?? noKept, noKept);
  const out = useSyncExternalStore(onBarRoom, outOfBar, noneOut), router = useRouter();
  const hidden = useSyncExternalStore(visitor?.subscribe ?? noSubscribe, visitor?.getHidden ?? noKept, noKept);
  // what this document heard last, for the studio opening again in it (thisDocument)
  useEffect(() => { if (signedIn && published) thisDocument.published.set(signedIn.email, published); }, [signedIn, published]);

  // The list's strip for this opening (listBar): offered unless the account is on the list, as the
  // server read it or as this document last heard (an old copy of the route says what it said then).
  const [list, setList] = useState<ListShown>(() => (signedIn && !(thisDocument.listed.get(signedIn.email) ?? signedIn.waiting) ? "offer" : "none"));
  const [listBusy, setListBusy] = useState(false);
  const listing = useRef(false);
  const pressList = async (join: boolean) => {
    if (listing.current || !signedIn) return;
    listing.current = true;
    setListBusy(true);
    try {
      // an action the server does not know (a tab from before a deploy), or no answer: not done
      const answer = await (join ? joinTheList() : leaveTheList()).catch(() => null);
      if (answer?.ok) {
        thisDocument.listed.set(signedIn.email, join);
        setList(join ? "joined" : "offer");
      } else studio.current?.say(join ? LIST.joinFailed : LIST.leaveFailed, "error");
    } finally {
      listing.current = false;
      setListBusy(false);
    }
  };

  // the picker while it is open, and the address the page had when it opened; the ref is the
  // same, for the handlers, which may run before the next render
  type Picking = { picker: AddressPicker; current: string | null };
  const [picking, setPicking] = useState<Picking | null>(null);
  const open = useRef<Picking | null>(null);
  const pick = () => {
    if (!keeper || open.current) return;
    const name = studio.current?.work().page.profile.displayName ?? "";
    const picker = new AddressPicker({ check: (question) => checkAddress(question), claim: keeper.claim, ...timers }, name, suggestHandle(name) ?? "");
    // noted at once: an effect that runs twice (React's development mode) opens one picker
    open.current = { picker, current: keeper.getAddress() };
    setPicking(open.current);
  };
  const close = (taken: Taken | null) => {
    const was = open.current;
    if (!was) return; // closed already: the dialog's own close event follows the button's
    open.current = null;
    was.picker.close();
    setPicking(null);
    // Publish opened the picker, for a page with no address yet: once it has one, the publish goes on
    const goOn = publishAfter.current;
    publishAfter.current = false;
    if (taken && goOn) void publish();
    else if (taken) studio.current?.say(claimed(taken));
    // put off: it does not open by itself again in this browser
    else if (was.current === null) notePutOff(browserStorage());
  };

  // A publish (the top bar's Publish): `publishing` while its answer is awaited, which is the
  // button's middle face; and the dialog it ends in, while it is open, with the ref the same for
  // the handlers. `publishAfter`: the address picker was opened by Publish, which goes on once
  // the page has an address. `rowAsked`: a row of "This page cannot be published yet" was
  // pressed, and its link is brought up once the dialog has closed and given the focus back.
  const [publishing, setPublishing] = useState(false);
  const [shown, setShown] = useState<PublishShown | null>(null);
  const showing = useRef<PublishShown | null>(null);
  const publishAfter = useRef(false);
  const rowAsked = useRef<string | null>(null);
  const show = (s: PublishShown | null) => { showing.current = s; setShown(s); };
  const publish = async () => {
    // one dialog at a time, and one operation of publishing at a time
    if (!keeper || keeper.getQuestion() || open.current || asking.current || showing.current || working.current) return;
    if (keeper.getAddress() === null) {
      publishAfter.current = true;
      pick();
      return;
    }
    working.current = true;
    setPublishing(true);
    try {
      const answer = await keeper.publish();
      const address = keeper.getAddress();
      show(answer.ok && address ? liveShown(address, keeper.getPublished()) : { kind: "stopped", answer: answer.ok ? { ok: false, reason: "unavailable" } : answer, address });
    } finally {
      working.current = false;
      setPublishing(false);
    }
  };
  const openLive = () => {
    const address = keeper?.getAddress();
    if (!keeper || !address || keeper.getQuestion() || open.current || asking.current || showing.current) return;
    show(liveShown(address, keeper.getPublished()));
  };
  const unshow = () => {
    show(null);
    // the dialog has closed, and the browser has given the focus back: the row's link takes it
    const slot = rowAsked.current;
    rowAsked.current = null;
    if (slot) studio.current?.select(slot);
  };

  // A confirmation of a way back from the published page, while it is open, with what the person
  // was shown; the ref is the same, for the handlers. `busy` while its answer is awaited.
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const asking = useRef<Confirming | null>(null);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const confirm = (c: Confirming) => {
    // one dialog at a time: never over the question, the address picker, a publish's dialog, or another confirmation
    if (!keeper || keeper.getQuestion() || open.current || asking.current || showing.current || working.current) return;
    asking.current = c;
    setConfirming(c);
  };
  const unconfirm = () => {
    asking.current = null;
    setConfirming(null);
  };
  const go = async () => {
    const c = asking.current;
    if (!keeper || !c || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      if (c.kind === "revert") {
        const outcome = await keeper.revert(c.live.revision);
        studio.current?.say(revertSaid(outcome, c.live.at, Date.now()), outcome === "reverted" || outcome === "same" ? "" : "error");
      } else {
        const answer = c.kind === "unpublish" ? await keeper.unpublish() : await keeper.publishBefore(c.live.revision);
        studio.current?.say(said(c.kind, answer, c.address, Date.now()), answer.ok ? "" : "error");
      }
    } finally {
      working.current = false;
      setBusy(false);
      unconfirm();
    }
  };
  // the strip's control: the page live now, as the person is shown it
  const revert = () => {
    const live = keeper?.getPublished();
    if (live?.status === "published" && keeper?.getDiffers()) confirm({ kind: "revert", live: { revision: live.revision, at: live.at } });
  };

  // Once by itself, when the person's page has no address yet (plan §2.1, step 5), unless it was
  // put off in this browser. Not over the question of which version to keep: once that is
  // answered, with the work the person kept open, since the address is the page's either way.
  const pickIfDue = () => {
    if (keeper && signedIn && keeper.getAddress() === null && keeper.getKept() && !keeper.getQuestion() && !asking.current && !showing.current && !putOff(browserStorage())) pick();
  };
  // The studio has opened by now (its effects run first): the address is the newest this browser
  // knows, and the work open is the one the account keeps, or the question is open. Opened again for
  // the account in this document, its route may be an old copy (thisDocument): the server is asked
  // what the account has now, as when the tab is looked at again. Not at a first opening, which
  // the server has just read for, as after signing in.
  useEffect(() => {
    if (keeper && signedIn) {
      if (thisDocument.opened.has(signedIn.email)) void keeper.looked();
      thisDocument.opened.add(signedIn.email);
    }
    pickIfDue();
  }, [keeper]);
  const keep = (choice: Keep) => {
    if (!keeper?.getQuestion()) return; // answered already: the dialog's own close event follows the button's
    keeper.keep(choice);
    pickIfDue();
  };

  // what follows from the page being published, for a person signed in now: signed out in place,
  // the studio has none of it
  const account = signedIn ? published : null;
  // Publish, for a signed-in person whose work the account keeps (a ready-made scene's page): not
  // on drawings of one's own, nor signed out, where Export stays the primary
  const face: Face = publishing ? "publishing" : account?.status === "published" && !differs ? "published" : "publish";
  // the admin took the page down: Publish is off until they allow it again, and the strip says why
  const held = account?.status !== "published" && account?.down?.by === "admin";
  const publishButton = signedIn && keeper && kept ? <PublishButton face={face} off={held} onPress={() => (face === "published" ? openLive() : void publish())} /> : undefined;
  // "Made with Scena", where Publish is: a switch on Pro; held on, with the way to /pro, on Free
  const badge: StudioBadge | undefined = signedIn && keeper && kept ? (signedIn.pro ? { hint: BADGE.pro } : { hint: BADGE.free, held: { link: { words: BADGE.see, href: BADGE.to } } }) : undefined;
  return (
    <>
      <Studio account={signIn ? <AccountSlot signedIn={signedIn} /> : undefined} saving={saving} address={addressRow(signIn, signedIn ? keeper : null, address, kept, account, publishedHint(published, differs), pick)} badge={badge}
        notice={visitorBar(!!signedIn, ownHere ?? (keeper ? !kept : null), changed, hidden, () => visitor?.hide()) ?? takenDownBar(account, kept) ?? unpublishedBar(account, differs, address, revert)
          ?? listBar(signedIn && keeper ? signedIn.email : null, kept, workHere, list, listBusy, (join) => void pressList(join), () => setList("none"))}
        menu={moreMenu(signedIn ? out : 0, (href) => router.push(href), account, address, confirm)} publish={publishButton} fonts={fontsHere()} />
      {keeper ? <KeepDialog question={question} onKeep={keep} /> : null}
      {keeper ? <AddressDialog picker={picking?.picker ?? null} current={picking?.current ?? null} onClose={close} /> : null}
      {keeper ? <PublishingDialog asking={confirming} busy={busy} onGo={() => void go()} onClose={unconfirm} /> : null}
      {keeper ? <PublishDialog shown={shown} onRow={(slot) => { rowAsked.current = slot; show(null); }} onClose={unshow} /> : null}
    </>
  );
}
