"use client";
// A button on /admin pressed by someone who is not the admin any more (the flag taken off, or signed
// out, since the page was opened): the server answers the press as it answers one at an address with
// nothing at it, which knows no action (proxy.ts), and Next.js's client throws. The page is loaded
// again, and is the app's "Page not found". Any other error is Next.js's to show, as on every page.
import { useEffect } from "react";
import { unstable_isUnrecognizedActionError as isUnrecognizedAction } from "next/navigation";

export default function AdminError({ error }: { error: unknown }) {
  if (!isUnrecognizedAction(error)) throw error;
  useEffect(() => location.reload(), []);
  return null;
}
