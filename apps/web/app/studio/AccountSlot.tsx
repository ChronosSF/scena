"use client";
// The web app's place in the studio's top bar (StudioProps.account in @scena/studio): a way to
// sign in, or who is signed in, the way to their account page, and a way out. It is given what the
// server knows (page.tsx); it never reads a session.
//
// "Sign in" and the account page's link are links the router follows inside this document, so the
// studio's pending autosave still runs on the way out: the draft is in this browser's storage when
// the person comes back, by the code here or by the link in another tab or on this page again.
import Link from "next/link";
import { ChartColumn, LogOut, UserRound, type LucideIcon } from "lucide-react";
import { ACCOUNT_PATH } from "../../account/answer.ts";
import { ACCOUNT } from "../../account/messages.ts";
import { STATS } from "../../stats/messages.ts";
import { SignOutButton } from "../sign-in/SignOutButton.tsx";
import styles from "./account-slot.module.css";

export interface SignedIn {
  email: string;
  /** Whether the account is on Pro as the studio opened (auth/db.ts, planNow): its "Made with Scena" may be switched off. */
  pro: boolean;
  /** Whether the account is on the list of people waiting to publish their own drawings as the studio opened (item 23b): the strip offers it only to someone who is not. */
  waiting: boolean;
}

/** The way to sign in from the studio, and back to it. */
export const SIGN_IN = "/sign-in?next=%2Fstudio";

// The studio's class names for what its bar has room for (StudioProps.account, studio.css): a
// line of text on a wide window alone, which gives way to its control's icon, and a control's
// words until they give way to its icon. Where the words are not shown, the control's name is its
// title. The controls are the theme's ghost buttons, as the studio's own in the bar.
const WIDE = "account-wide", WORDS = "account-words", BUTTON = "btn btn-ghost";

/** A link of the slot that the bar has no room for below a width, where it is an item of More instead (IN_MORE). */
interface GivesWay {
  /** the studio's class that takes it out of the bar below its width (studio.css) */
  room: string;
  /** the same width, as More asks it (MountedStudio.tsx) */
  below: string;
  icon: LucideIcon;
  /** its name in the bar, and its words in More */
  label: string;
  href: string;
  /** the item's name for checks */
  ui: string;
}
/** The stats page (app/stats/page.tsx). */
const STATS_LINK: GivesWay = { room: "account-ample", below: "(max-width: 1023.98px)", icon: ChartColumn, label: STATS.bar, href: "/stats", ui: "menu-stats" };
const ACCOUNT_LINK: GivesWay = { room: "account-phone", below: "(max-width: 371.98px)", icon: UserRound, label: ACCOUNT.title, href: ACCOUNT_PATH, ui: "menu-account" };
/** The links that give way to More, in the order they do as the window narrows, which is their order there. */
export const IN_MORE: readonly GivesWay[] = [STATS_LINK, ACCOUNT_LINK];

export function AccountSlot({ signedIn }: { signedIn: SignedIn | null }) {
  if (!signedIn) {
    return (
      <Link className={BUTTON} href={SIGN_IN} prefetch={false} data-ui="sign-in" title="Sign in" aria-label="Sign in">
        <UserRound aria-hidden="true" strokeWidth={1.75} />
        <span className={WORDS}>Sign in</span>
      </Link>
    );
  }
  return (
    <span className={styles.account} data-ui="account">
      {/* the stats page (sheet AB), beside the account's address, for whoever is signed in, published
          or not (the page says which): its words where Sign out has its own, its icon alone where
          they give way, named by its words at every width; where the bar has no room for it (the
          studio's account-ample), an item of More (MountedStudio.tsx) */}
      <Link className={`${BUTTON} ${STATS_LINK.room}`} href={STATS_LINK.href} prefetch={false} data-ui="stats-link" title={STATS_LINK.label} aria-label={STATS_LINK.label}>
        <STATS_LINK.icon aria-hidden="true" strokeWidth={1.75} />
        <span className={WORDS}>{STATS_LINK.label}</span>
      </Link>
      {/* who is signed in, for a screen reader at every width */}
      <span className="sr-only">Signed in as {signedIn.email}</span>
      {/* the address on a wide window, the person icon where it gives way (sheet W): the account page, by its
          name, which holds the address it shows, so that speech input finds it by what is seen (WCAG 2.5.3);
          on the narrowest phones, an item of More (sheet AL) */}
      <Link className={`${BUTTON} ${ACCOUNT_LINK.room}`} href={ACCOUNT_LINK.href} prefetch={false} data-ui="account-link" title={ACCOUNT_LINK.label} aria-label={`${ACCOUNT_LINK.label}, ${signedIn.email}`}>
        <ACCOUNT_LINK.icon aria-hidden="true" strokeWidth={1.75} />
        <span className={`${styles.who} ${WIDE}`}>{signedIn.email}</span>
      </Link>
      {/* The button's tooltip says who is signed in, also where the address is not shown. On a
          phone the bar has room for one of the two at most: the person icon, whose account page has
          Sign out, and Sign out gives way (the studio's hide-narrow). */}
      <SignOutButton from="/studio" className={`${BUTTON} hide-narrow`} title={`Sign out (signed in as ${signedIn.email})`}>
        {/* a way out, drawn as one: where the words give way to the icon, signing out must not look like signing in */}
        <LogOut aria-hidden="true" strokeWidth={1.75} />
        <span className={WORDS}>Sign out</span>
      </SignOutButton>
    </span>
  );
}
