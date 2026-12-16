"use server";
// The account page's server actions for "Your own domain" (sheet AF): Connect (and "Connect again"),
// "Check now", and "Remove domain" once it is asked once more, each a POST to the account page, which
// Next.js accepts only from this origin, with JavaScript or without. Each takes what it is sent as if
// anyone had sent it: who is asking comes from the session, and their page and its domain from that;
// nothing sent but the name typed is read. The decisions are domains.ts's; this file gives them the
// session, the database, the edge and Cloudflare as this server has them (queries.ts).
// docs/adr/0023-domains.md

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ACCOUNT_PATH, ACCOUNT_SIGN_IN } from "../account/answer.ts";
import { UNCONNECTED, type ConnectState, type RemoveState } from "./answer.ts";
import { checkFor, connectFor, removeFor } from "./domains.ts";
import { domainQueries } from "./queries.ts";

/** Connect: the field's problem, shown under it; or, connected (or nothing to do), the account page drawn again as it is now. */
export async function connectMyDomain(_: ConnectState, form: FormData): Promise<ConnectState> {
  const answer = await connectFor(domainQueries(), form);
  if (answer === "signed-out") redirect(ACCOUNT_SIGN_IN);
  if (answer !== "done") return answer;
  revalidatePath(ACCOUNT_PATH);
  return UNCONNECTED;
}

/** "Check now": Cloudflare asked again at once, and the account page drawn again with what it says. */
export async function checkMyDomain(): Promise<void> {
  if ((await checkFor(domainQueries())) === "signed-out") redirect(ACCOUNT_SIGN_IN);
  revalidatePath(ACCOUNT_PATH);
}

/** "Remove domain", asked once more: the problem under the question; or, removed, the account page without it. */
export async function removeMyDomain(_: RemoveState, _form: FormData): Promise<RemoveState> {
  const answer = await removeFor(domainQueries());
  if (answer === "signed-out") redirect(ACCOUNT_SIGN_IN);
  if (answer !== "done") return answer;
  redirect(ACCOUNT_PATH);
}
