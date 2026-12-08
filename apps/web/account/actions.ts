"use server";
// The account page's server action: the deletion of the signed-in person's account (sheet U), a POST
// to the account page, which Next.js accepts only from this origin, with JavaScript or without. It
// takes what it is sent as if anyone had sent it: who is asking comes from the session, and the
// address typed is checked against the account's on the server. The decisions and the order are in
// delete.ts; this file gives them the session, the database and the world outside as this server
// has them set up (queries.ts). docs/adr/0017-legal-and-privacy.md

import { redirect } from "next/navigation";
import { ACCOUNT_SIGN_IN, deletedPath, type DeleteState } from "./answer.ts";
import { deleteAccountFor } from "./delete.ts";
import { deleteQueries } from "./queries.ts";

/**
 * "Delete my account for good": the problem, under the field or the form; or, once the account is
 * deleted, the page after it, signed out, told which page was deleted, so that it can remove the
 * work the studio kept in this browser for it (app/account/deleted). No one signed in, another tab's
 * deletion included, goes to sign in, as the account page sends them.
 */
export async function deleteMyAccount(_: DeleteState, form: FormData): Promise<DeleteState> {
  const answer = await deleteAccountFor(deleteQueries(), form);
  if (answer === "signed-out") redirect(ACCOUNT_SIGN_IN);
  if ("deletedPage" in answer) redirect(deletedPath(answer.deletedPage));
  return answer;
}
