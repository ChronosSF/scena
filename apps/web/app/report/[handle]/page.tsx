// The report page (sheet Q, approved by the founder on 7 December 2026): /report/<handle>, where
// "Report this page" at the foot of a published page leads, by way of the edge Worker. One of the
// app's own pages, open to anyone: it asks no one to sign in, sets no cookie, and is kept out of
// search indexes. Only for an address with a page live at it; anything else (no such address, a
// handle that is not one, a page not published or taken down, an address a page has left) is the
// app's "Page not found", as an address with nothing at it is. The form is ReportForm.tsx; what it
// sends is checked again in publishing/reports.ts. docs/adr/0016-abuse-controls.md
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getPageByHandle, REPORT_TEXT_MAX } from "@scena/db";
import { isHandle } from "@scena/scene";
import { database } from "../../../auth/db.ts";
import { recordsSteps } from "../../../auth/env.ts";
import { REPORT } from "../../../publishing/messages.ts";
import { Shell } from "../../_ui/Shell.tsx";
import { ReportForm } from "./ReportForm.tsx";

export const metadata: Metadata = { title: `${REPORT.title} · Scena`, robots: { index: false } };

export default async function ReportPage({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  // a server with no sign-in has no database, and so no page live anywhere
  if (!recordsSteps() || !isHandle(handle)) notFound();
  const page = await getPageByHandle(database(), handle);
  if (!page?.publishedRevisionId) notFound();
  return (
    <Shell>
      <ReportForm handle={handle} max={REPORT_TEXT_MAX} />
    </Shell>
  );
}
