// The landing page (item 26, issue 48; sheet AJ, approved by the founder on 17 December 2026;
// docs/adr/0027-landing-page.md): the app's own address, for someone who has never seen Scena. A
// bar, the hero with the desk itself as a real page, live, in a frame of its own, how it works,
// what is free and what Pro adds, and the footer, all on the theme. "Start with a scene" opens the
// studio with its scene picker; someone signed in, by the session's cookie alone (nothing here asks
// Supabase Auth or the database who is there), gets "Open the studio" and the way to their account.
// No module of the studio's loads here. A published page's badge leads here with the page's
// address (?from=<handle>), and on a server with sign-in that arrival is recorded (Arrival.tsx).
import type { Metadata } from "next";
import Link from "next/link";
import { isHandle } from "@scena/scene";
import { ACCOUNT_PATH } from "../account/answer.ts";
import { appOrigin, recordsSteps } from "../auth/env.ts";
import { DESK, deskPage, fontsFor } from "../landing/desk.ts";
import { cookieSaysSignedIn, landingMetadata } from "../landing/landing.ts";
import card from "../landing/link-preview.png";
import { LANDING } from "../landing/messages.ts";
import { START_PATH } from "../landing/start.ts";
import { Arrival } from "./Arrival.tsx";
import { LiveFrame } from "./LiveFrame.tsx";
import { Brand, LegalLinks, NumbersTable } from "./_ui/Shell.tsx";
import styles from "./landing.module.css";

// the image is the build's own file, named by its content (/_next/static/media/…), on the app's origin
export const generateMetadata = (): Metadata => landingMetadata(appOrigin(), card.src);

export default async function Home({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const { from } = await searchParams;
  const signedIn = await cookieSaysSignedIn();
  const go = signedIn ? { href: "/studio", words: LANDING.open } : { href: START_PATH, words: LANDING.start };
  // never prefetched: the studio's route, and its code, are asked for only when it is opened
  const button = (ui: string) => <Link className="btn btn-primary" href={go.href} prefetch={false} data-ui={ui}>{go.words}</Link>;
  return (
    <div className={`${styles.landing} page-scale`}>
      <header className={styles.bar} data-ui="landing-bar">
        <Brand />
        <Link className={styles.barLink} href={signedIn ? ACCOUNT_PATH : "/sign-in"} prefetch={false} data-ui="landing-account">{signedIn ? LANDING.account : LANDING.signIn}</Link>
      </header>
      <main className={styles.column}>
        <section className={styles.hero} aria-labelledby="landing-title" data-ui="landing-hero">
          <div className={styles.words}>
            <p className={styles.for}>{LANDING.for}</p>
            <h1 className={styles.title} id="landing-title">{LANDING.title}</h1>
            <p className={styles.lead}>{LANDING.lead}</p>
            <div className={styles.go}>
              {button("landing-go")}
              <p className={styles.note}>{LANDING.free}</p>
            </div>
          </div>
          <div className={styles.demo}>
            {/* The frame's room is its own from the first paint (landing.module.css), tall enough for
                what a tap opens, so nothing moves as its page arrives, which it does once this page
                is laid out; its page posts nothing to this one, and never scrolls, for a person
                either (LiveFrame.tsx). */}
            <div className={styles.view}>
              <LiveFrame className={styles.frame} title={LANDING.frame(DESK.sample.profile.displayName)} page={deskPage(fontsFor(appOrigin()))} />
            </div>
            <p className={styles.note}>{LANDING.real}</p>
          </div>
        </section>
        <section className={styles.band} aria-labelledby="landing-how" data-ui="landing-how">
          <h2 className={styles.heading} id="landing-how">{LANDING.how}</h2>
          <ol className={styles.steps}>
            {LANDING.steps.map((step, i) => (
              <li key={step.title} className={styles.step}>
                {/* a circle drawn as the mark is, its number for the eye: the list says the order */}
                <span className={styles.n} aria-hidden="true"><svg viewBox="0 0 28 28"><circle cx="14" cy="14" r="13.5" /></svg>{i + 1}</span>
                <h3 className={styles.stepTitle}>{step.title}</h3>
                <p className={styles.stepText}>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>
        <section className={`${styles.band} ${styles.pro}`} aria-labelledby="landing-pro" data-ui="landing-pro">
          <div className={styles.proWords}>
            <h2 className={styles.heading} id="landing-pro">{LANDING.pro}</h2>
            <p className={styles.proText}>{LANDING.proText}</p>
          </div>
          {/* /pro's own table of the two plans, and its line */}
          <div className={styles.card}>
            <NumbersTable head={LANDING.plans.head} rows={LANDING.plans.rows} words ui="landing-plans" />
            <p className={styles.cardNote} data-ui="landing-free">{LANDING.plans.free}</p>
          </div>
          <div className={styles.proGo}>{button("landing-go-pro")}</div>
        </section>
      </main>
      <footer className={styles.column}>
        <div className={styles.foot} data-ui="landing-foot">
          <Brand className={styles.footBrand} />
          <LegalLinks />
        </div>
      </footer>
      {isHandle(from) && recordsSteps() ? <Arrival /> : null}
    </div>
  );
}
