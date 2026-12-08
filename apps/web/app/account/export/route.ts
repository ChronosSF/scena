// POST /account/export: "Download my data" (sheet X), the signed-in account's own data as one JSON
// file (account/export.ts). A POST, from the account page's form, with JavaScript or without: the
// session cookie goes with it from the app's own pages alone (SameSite=Lax, auth/cookie.ts), and
// who is asking comes from the session, never from the request. Anyone not signed in, a session
// that is gone included, is sent to sign in and back to the account page, as the page sends them;
// a file that could not be made, back to the account page, which says so. The redirects are built
// on SCENA_SITE_URL and fixed paths, never on the request. Every other method: nothing here.
// docs/adr/0017-legal-and-privacy.md
import { notFound } from "next/navigation";
import { ACCOUNT_PATH, ACCOUNT_SIGN_IN } from "../../../account/answer.ts";
import { exportFor } from "../../../account/export.ts";
import { exportQueries } from "../../../account/queries.ts";
import { authConfig } from "../../../auth/env.ts";

/** To a page of this app's, as a GET (303): the browser follows a form's POST with one. */
const to = (path: string) => Response.redirect(new URL(path, authConfig()!.siteOrigin), 303);

export async function POST(): Promise<Response> {
  if (!authConfig()) notFound();
  const answer = await exportFor(exportQueries());
  if (answer === "signed-out") return to(ACCOUNT_SIGN_IN);
  if (answer === "failed") return to(`${ACCOUNT_PATH}?notice=export`);
  return new Response(answer.text, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      // the name is made from the account's own address, checked to be a handle (export.ts, exportName)
      "Content-Disposition": `attachment; filename="${answer.name}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
