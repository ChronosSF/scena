// A placeholder until the app has a first screen of its own (the dashboard). The landing page is
// a separate piece of work (issue 48); until then a published page's badge leads here, with the
// page's address (?from=<handle>), and on a server with sign-in that arrival is recorded
// (Arrival.tsx).
import Link from "next/link";
import { isHandle } from "@scena/scene";
import { recordsSteps } from "../auth/env.ts";
import { Arrival } from "./Arrival.tsx";
import { Shell } from "./_ui/Shell.tsx";
import styles from "./_ui/shell.module.css";

export default async function Home({ searchParams }: { searchParams: Promise<{ from?: string | string[] }> }) {
  const { from } = await searchParams;
  return (
    <Shell>
      <h1 className={styles.title}>Scena</h1>
      <p className={styles.lead}>An illustrated page for your links: a drawing where every object is a link.</p>
      <Link className="btn btn-primary" href="/studio">Open the studio</Link>
      <p className={styles.note}>The studio keeps your work in this browser.</p>
      {isHandle(from) && recordsSteps() ? <Arrival /> : null}
    </Shell>
  );
}
