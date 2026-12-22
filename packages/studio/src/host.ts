// The seam between the studio and an app that keeps the work somewhere besides this browser
// (StudioProps.saving). The studio knows nothing of servers or accounts: it keeps saving the
// work in this browser as it always has, tells the host when the work changes and when it has
// saved it here, shows the host's words in its save indicator, and lets the host open other
// work in place of what is open, keeping that aside. The host may also put a strip of its own
// under the top bar (StudioProps.notice), items of its own in the More menu (StudioProps.menu),
// and its Publish in the top bar (StudioProps.publish), and bring up a link (StudioControl.select).
// The single-file build has no host and leaves all of this out.
// docs/adr/0007-server-autosave.md

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import type { PageDocument, SceneDocument } from "@scena/scene";

/** What the studio holds: the scene and the page on it. */
export interface StudioWork {
  scene: SceneDocument;
  page: PageDocument;
}

/** What the save indicator in the top bar says, in the host's words. */
export interface SaveWords {
  /** A name for this state, for checks and styles ("saving", "saved", "offline"); it is not shown. */
  state: string;
  /**
   * How it looks: kept where the host keeps it (a cloud with a check), kept in this browser
   * alone (the studio's own quiet check), on its way, or a warning.
   */
  tone: "done" | "local" | "busy" | "warn";
  /** A few words, shown where the bar has room: "Saving…", "Saved", "Offline, retrying". */
  short: string;
  /** The whole of it, in sentences: the tooltip, and what a screen reader finds on the indicator. */
  tip: string;
  /**
   * The short words of the states this one takes turns with ("Saving…" and "Saved", at every
   * save). The indicator is as wide as the widest of them, so the bar does not move as they
   * alternate.
   */
  room?: readonly string[];
}

/**
 * A host's second place for the work (the web app: the person's account), or a host that only
 * hears of the work (the web app, for a visitor who is not signed in: when it first changes, and
 * when it last did). Each callback is called with the documents as they are, which the host must
 * not change.
 */
export interface StudioSaving {
  /**
   * What the save indicator says. Null leaves it to the studio's own words ("Saved in this
   * browser"), as without a host. The studio's own warnings (work that would not open again, or is too big for
   * this browser) are shown before the host's, since nothing was saved anywhere then.
   *
   * With a host the indicator is not a live region: a change of its words is not read out, and a
   * screen reader finds the whole sentence on it. A host says what should be heard through
   * `say` (StudioControl), and the studio says its own warnings the same way, through its live
   * region, which is in the page from the start.
   */
  words: SaveWords | null;
  /** The documents changed: an edit, undo or redo, other work opened. Called at once. */
  onChange?(work: StudioWork): void;
  /**
   * The studio has just saved the work in this browser. Called in the same moment as that
   * write, so what the host records beside it describes the same work.
   */
  onSaved?(work: StudioWork): void;
  /** Called once the studio is on screen, with what the host may ask of it. */
  onOpen?(studio: StudioControl): void;
}

/** What a host may ask of the studio. */
export interface StudioControl {
  /** The work that is open now. */
  work(): StudioWork;
  /**
   * Opens `work` in place of what is open, with no undo step, and saves it in this browser at
   * once. When what was open holds work of the person's that `work` does not, it is set aside in
   * this browser first, kept until they discard it, with `why` as the first sentence of the
   * studio's dialog for set-aside work (the More menu opens it). The host says that it did: the
   * web app asks which version to keep. A `why` of null says the host keeps what is open
   * already (the account took that version, and nothing was changed since): nothing is set aside.
   * Answers "opened", "set-aside" (opened, and what was open kept aside), or "refused": nothing
   * changed, because `work` would not open, or other work is already set aside and would be lost.
   */
  replace(work: StudioWork, why: string | null): "opened" | "set-aside" | "refused";
  /**
   * Opens the work set aside in place of what is open, and keeps what was open aside in its
   * place, with `why`: the person chose the work that `replace` set aside. As `replace`, with no
   * undo step and saved in this browser at once. Answers "refused", and nothing changes, when
   * nothing is set aside, it would not open, or this browser refuses the write.
   */
  swap(why: string): "opened" | "refused";
  /** Says `text` once, as the studio says its own news: a toast, and the live region. */
  say(text: string, tone?: "" | "error"): void;
  /**
   * Brings up a link by its id on the page (its slot's, or its own for a link not placed), as a
   * press on its row in the Links list does: its drawing, if it has one, selected, its form in the
   * inspector with the focus in its title (the web app: a row of "This page cannot be published
   * yet"). An id the page has no link for selects nothing.
   */
  select(id: string): void;
}

/**
 * The page's address, where the host gives pages their addresses (StudioProps.address; the web
 * app, from the person's account). The studio shows `handle` wherever it shows the address, and
 * its draft carries it; with null it shows none. The inspector's "Page address" row shows the
 * address or `none`, the host's `action` beside it, and `hint` under it. The words and the
 * action are the host's: the studio knows nothing of accounts. docs/adr/0008-handles.md
 */
export interface StudioAddress {
  /** The page's address, or null while it has none. */
  handle: string | null;
  /**
   * Where the address leads, once there is a page there to see (the web app's live page): the
   * address is then a link that opens it in a new tab, with no opener and no referrer.
   */
  href?: string;
  /** What the row says while there is none: "No address yet". */
  none: string;
  /** The line under the row. */
  hint: string;
  /** The host's control beside it (a button that opens its picker, a link to sign in), or none. */
  action: ReactNode;
}

/**
 * The "Made with Scena" row, the last of the inspector's "Words" (StudioProps.badge; the web app, for
 * a signed-in person whose page the account keeps): a switch for the line at the foot of the
 * published page, which the page's `hideBadge` keeps, on while it is absent; switching it is a change
 * of the page like any other. The words under it are the host's, as is whether it may be switched:
 * `held`, the host holds it on (the web app, on Free), drawn on and unavailable whatever the page
 * says, which keeps its choice for when it may be switched again, with the host's link after the
 * words (in this tab). The studio knows nothing of plans. docs/adr/0022-webhooks.md
 */
export interface StudioBadge {
  /** The line under the switch: its description. */
  hint: string;
  held?: { link: { words: string; href: string } };
}

/**
 * A strip under the top bar with the host's news and its control (StudioProps.notice; the web
 * app's "sign in to save and publish" bar, its "you have unpublished changes", and its "your page
 * was taken down"). The words and the control are the host's, and the host decides when there is
 * one; the studio draws it in its own style, shows it and takes it away at the first moment the
 * person is not in the middle of something (a pointer down, or typing in a field), since it moves
 * what is under it, says it once in its live region as it appears, and offers an X that calls
 * `onHide` when the host gives one. docs/adr/0010-try-before-sign-up.md,
 * docs/adr/0011-page-revisions.md, docs/adr/0016-abuse-controls.md
 */
export interface StudioNotice {
  /** Its icon, before the words. */
  icon: LucideIcon;
  /** The icon in the theme's warning colour, for news that stops the person from doing something; otherwise it is quiet. */
  tone?: "warn";
  /** Its first sentence, in the text colour. */
  lead: string;
  /** What follows it, where the bar has room for both. */
  text: string;
  /**
   * A part of `text` that is a link (the web app's live page, at its address): its words, as
   * `text` has them, and where it leads, opened in a new tab with no opener and no referrer.
   */
  link?: { words: string; href: string };
  /**
   * All a phone has room for, in place of both, which are then on one line from 900 px. Without
   * it, both are shown at every width, on as many lines as they take, and the strip is as tall as
   * they are: news none of which can be left out.
   */
  short?: string;
  /** The host's control after the words: a link or a button, which may give way on a phone (.hide-narrow, .show-narrow). */
  action: ReactNode;
  /**
   * The X was pressed: the host takes the notice away. Without it there is no X: the strip says
   * how things are, and goes when they are otherwise.
   */
  onHide?(): void;
}

/** An item of the host's in the More menu (StudioProps.menu): its icon, its words, and what it does. */
export interface StudioMenuItem {
  icon: LucideIcon;
  label: string;
  onSelect(): void;
  /** A name for the item, for checks (its data-ui); it is not shown. */
  ui: string;
}

/**
 * The host's callbacks, as the store calls them. App.tsx sets them from its props; without a
 * host they stay empty and the store saves in this browser alone, as it always has.
 */
export const hostHooks: { changed: ((work: StudioWork) => void) | null; saved: ((work: StudioWork) => void) | null } = { changed: null, saved: null };
