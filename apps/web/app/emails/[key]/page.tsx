// The page a reminder's last link opens (sheet AI, approved by the founder on 17 December 2026):
// /emails/<key>, one of the app's own pages in the shell's card, as the one question's is, open to
// anyone with the link: it asks no one to sign in, reads no session, sets no cookie, and is kept out of
// search indexes. It opens on "Stop these emails?" and its one button, and opening it records nothing
// (a mail program that opens links by itself stops nothing): only a press, a form posted, does
// (StopForm.tsx). Opened again once stopped, it says so. A key that does not work, of whatever kind
// (not of the right shape, no reminder's, an account gone), and every key on a server with no
// database, is the one card for that, drawn by the server, the same for every one. A mail app's own
// "Unsubscribe" posts under it, to /emails/<key>/stop (stop/route.ts).
// docs/adr/0026-onboarding-emails.md
import type { Metadata } from "next";
import { recordsSteps } from "../../../auth/env.ts";
import { STOP_GONE } from "../../../onboard/answer.ts";
import { stopAsked } from "../../../onboard/emails.ts";
import { STOP } from "../../../onboard/messages.ts";
import { stopQueries } from "../../../onboard/queries.ts";
import { Shell } from "../../_ui/Shell.tsx";
import { StopForm } from "./StopForm.tsx";

export const metadata: Metadata = { title: STOP.tab, robots: { index: false } };

export default async function StopPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  // held to its shape before anything is asked: stopAsked asks nothing of any other
  const opened = recordsSteps() ? await stopAsked(stopQueries(), key) : STOP_GONE;
  return <Shell><StopForm stopKey={opened.kind === "asked" ? key : ""} opened={opened} /></Shell>;
}
