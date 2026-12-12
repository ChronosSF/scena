// The sign-in page: /sign-in?next=/studio. The studio links here, and a person comes back to
// where they started (auth/return-to.ts). Their draft stays where it was all along, in the
// studio's storage in this browser, and nothing here touches it.
import type { Metadata } from "next";
import Link from "next/link";
import { authConfig } from "../../auth/env.ts";
import { NOTICES, noticeFor } from "../../auth/messages.ts";
import { firstOf, returnPath, type ReturnPath } from "../../auth/return-to.ts";
import { currentAccount } from "../../auth/server.ts";
import { Shell } from "../_ui/Shell.tsx";
import styles from "../_ui/shell.module.css";
import { SignInForm } from "./SignInForm.tsx";
import { SignOutButton } from "./SignOutButton.tsx";

export const metadata: Metadata = {
  title: "Sign in · Scena",
  robots: { index: false },
};

type Search = Promise<Record<string, string | string[] | undefined>>;

/** The way on, for someone signed in already, to where they were going. */
// "Go to your stats": added for item 18 (the stats page), as "Go to your account" was for 12b, and
// approved by the founder on 11 December 2026 ("Approve"; docs/adr/0019-stats-page.md, Decision 10).
// "See Pro": added for item 20 (/pro), the drawn words of the way there (sheet AD); not drawn here,
// and approved by the founder on 12 December 2026 ("Approve"; docs/adr/0021-pro.md).
const GO_TO: Record<ReturnPath, string> = { "/studio": "Go to the studio", "/admin": "Go to admin", "/account": "Go to your account", "/stats": "Go to your stats", "/pro": "See Pro" };

export default async function SignInPage({ searchParams }: { searchParams: Search }) {
  const search = await searchParams;
  const next = returnPath(firstOf(search.next));
  const notice = noticeFor(firstOf(search.notice));
  const config = authConfig();
  const account = config ? await currentAccount() : null;
  const back = next === "/admin" ? undefined : { href: "/studio", words: "Back to the studio" };

  if (!config) {
    return (
      <Shell back={back}>
        <h1 className={styles.title}>Sign in</h1>
        <p className={styles.lead}>Sign-in is not set up on this server. The studio works without it, and keeps your work in this browser.</p>
      </Shell>
    );
  }

  if (account) {
    return (
      <Shell back={back}>
        <h1 className={styles.title}>You are signed in</h1>
        <p className={styles.lead}>Signed in as <span className={styles.who}>{account.email}</span>.</p>
        <div className={styles.row}>
          <Link className="btn btn-primary" href={next} prefetch={false}>{GO_TO[next]}</Link>
          <SignOutButton from={next} />
        </div>
      </Shell>
    );
  }

  return (
    <Shell back={back}>
      <h1 className={styles.title}>Sign in to Scena</h1>
      <p className={styles.lead}>We will email you a link and a code. There is no password. Your work in the studio stays in this browser while you sign in.</p>
      <SignInForm next={next} google={config.google} notice={notice ? NOTICES[notice] : null} noticeKind={notice === "signed-out" ? "news" : "problem"} />
    </Shell>
  );
}
