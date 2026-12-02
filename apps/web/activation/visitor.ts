// The browser's part of the activation steps (docs/adr/0010-try-before-sign-up.md), on a server
// with sign-in. It is plain TypeScript with what it needs from the browser handed in, so that it
// is tested without one (test/activation.test.ts); app/studio/MountedStudio.tsx gives it the real
// things.
//
// - The browser stands for itself by a random id it makes once and keeps in its storage on the
//   app's origin (VISITOR_KEY), never a cookie. It is the "draft id" of the plan as well: a browser
//   keeps one draft, the studio's saved work, so one id names both. Two tabs opened at once make
//   one id between them (`alone`, the Web Locks API). A browser that keeps nothing (storage
//   refused) sends nothing: an id it could not keep would be a new visit at every load.
// - It sends each of its steps until the server has recorded it, and then no more: the studio's
//   first opening here, the first change, and the first sign-in; and, from the app's home page,
//   the browser's arrival by a published page's badge (app/Arrival.tsx). The server records each
//   once whatever is sent, so two tabs that both send one are one step.
// - It notes when the work here last changed since the account last had it, which the question of
//   which version to keep shows, and says whether the "sign in to save and publish" bar is due:
//   once the work here has changed and the account does not have it, until the person hides it
//   for this visit (HIDDEN_KEY, in the tab's session). A signed-in tab says when the account has
//   the work open here (accountHas): from its own save's answer, or as its studio opens, never
//   from something it only heard of.

import type { SignInSent, StepAnswer, VisitSent } from "./answer.ts";

/** This browser's id and the steps the server has recorded for it. */
export const VISITOR_KEY = "scena-web/v1/visitor";
/** When the work in this browser last changed since the account last had it, in milliseconds. */
export const CHANGED_KEY = "scena-web/v1/changed-at";
/** In the tab's session: the bar was hidden for this visit. */
export const HIDDEN_KEY = "scena-web/v1/sign-in-bar";
/** The browser's lock (the Web Locks API) under which one tab at a time reads or makes the id. */
export const VISITOR_LOCK = "scena-web/visitor";

type Step = VisitSent["step"] | "signed-in";
const STEPS: readonly unknown[] = ["opened", "changed", "signed-in", "arrived"] satisfies Step[];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What the visitor needs from the browser and the server. */
export interface VisitorBrowser {
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | null;
  /** The tab's session storage. */
  session: Pick<Storage, "getItem" | "setItem"> | null;
  /** Runs `fn` while no other tab of this browser runs it (a lock of the browser's), or at once where there is none. */
  alone<T>(fn: () => T): Promise<T>;
  /** A new random id (crypto.randomUUID). */
  newId(): string;
  now(): number;
  visit(sent: VisitSent): Promise<StepAnswer>;
  signedIn(sent: SignInSent): Promise<StepAnswer>;
}

interface Kept { id: string; noted: Step[] }

export class Visitor {
  private readonly browser: VisitorBrowser;
  private readonly listeners = new Set<() => void>();
  private id: Promise<string | null> | null = null;
  /** The steps sent from this page: each goes once per load, and one that failed goes again at the next. */
  private readonly tried = new Set<Step>();
  private changedAt: number | null;
  private hidden: boolean;

  constructor(browser: VisitorBrowser) {
    this.browser = browser;
    const at = Number(this.get(browser.storage, CHANGED_KEY));
    this.changedAt = Number.isFinite(at) && at > 0 ? at : null;
    this.hidden = this.get(browser.session, HIDDEN_KEY) === "1";
  }

  // ── what the studio and its bar read ──────────────────────────────────────────────────
  /** The work in this browser has changed since the account last had it, now or on an earlier visit: the bar is due unless hidden. */
  getChanged = (): boolean => this.changedAt !== null;
  getHidden = (): boolean => this.hidden;
  /** When the work here last changed since the account last had it, or null. */
  changedHere = (): number | null => this.changedAt;
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  private notify(): void {
    for (const l of this.listeners) l();
  }

  /** The studio opened: its steps that are due go, the sign-in's too when someone is signed in. */
  opened = async (signedIn: boolean): Promise<void> => {
    await this.send("opened");
    // a change whose step got no answer before goes now
    if (this.changedAt !== null) await this.send("changed");
    if (signedIn) await this.send("signed-in");
  };

  /** The browser came to the app by a published page's badge: the arrival goes, once for this browser. */
  arrived = (): Promise<void> => this.send("arrived");

  /** The documents changed (StudioSaving.onChange): noted, and the first change goes to the server. */
  changed = (): void => {
    const first = this.changedAt === null;
    this.changedAt = this.browser.now();
    this.set(this.browser.storage, CHANGED_KEY, String(this.changedAt));
    if (first) this.notify();
    void this.send("changed");
  };

  /**
   * The account has the work that is open here, as a signed-in tab learnt from its own save's
   * answer or its own opening: nothing of it is only in this browser, so its change time goes, and
   * the strip is not due again, signed out in this tab or a later one, until the next change.
   */
  accountHas = (): void => {
    if (this.changedAt === null) return;
    this.changedAt = null;
    try { this.browser.storage?.removeItem(CHANGED_KEY); } catch { /* kept: the strip comes once more */ }
    this.notify();
  };

  /** The bar's X: it stays hidden for the rest of this visit. */
  hide = (): void => {
    this.hidden = true;
    this.set(this.browser.session, HIDDEN_KEY, "1");
    this.notify();
  };

  // ── the steps ─────────────────────────────────────────────────────────────────────────
  private async send(step: Step): Promise<void> {
    if (this.tried.has(step)) return;
    this.tried.add(step);
    const id = await this.ownId();
    if (id === null || this.read()?.noted.includes(step)) return;
    let answer: StepAnswer;
    try {
      answer = step === "signed-in" ? await this.browser.signedIn({ visitor: id }) : await this.browser.visit({ visitor: id, step });
    } catch {
      return; // no answer: sent again at the next load
    }
    if (!answer.ok) return;
    const kept = this.read();
    if (kept && !kept.noted.includes(step)) this.write({ ...kept, noted: [...kept.noted, step] });
  }

  /** This browser's id, made once for all its tabs; null when this browser keeps nothing. */
  private ownId(): Promise<string | null> {
    this.id ??= this.browser.alone(() => {
      const kept = this.read();
      if (kept) return kept.id;
      const made: Kept = { id: this.browser.newId(), noted: [] };
      return this.write(made) && this.read()?.id === made.id ? made.id : null;
    }).catch(() => null);
    return this.id;
  }

  private read(): Kept | null {
    try {
      const k = JSON.parse(this.get(this.browser.storage, VISITOR_KEY) ?? "null");
      if (!(k && typeof k.id === "string" && UUID.test(k.id) && Array.isArray(k.noted))) return null;
      return { id: k.id, noted: k.noted.filter((s: unknown): s is Step => STEPS.includes(s)) };
    } catch {
      return null;
    }
  }
  private write(kept: Kept): boolean {
    return this.set(this.browser.storage, VISITOR_KEY, JSON.stringify(kept));
  }
  private get(storage: VisitorBrowser["session"], key: string): string | null {
    try { return storage?.getItem(key) ?? null; } catch { return null; }
  }
  private set(storage: VisitorBrowser["session"], key: string, value: string): boolean {
    try { storage?.setItem(key, value); return !!storage; } catch { return false; }
  }
}
