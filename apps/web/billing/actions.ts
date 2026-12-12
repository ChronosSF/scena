"use server";
// The two presses that lead to Stripe's pages (sheet AD): "Continue to payment" on /pro, and
// "Billing and cancelling" on the account page. Each is a form that posts here, which Next.js
// accepts only from this origin, with JavaScript or without, and is taken as if anyone had sent it:
// who is asking comes from the session, and nothing sent names an account, a price or an address.
// The browser is sent to Stripe's page by the address Stripe answered (pro.ts); a form may lead
// there, and nowhere else off this origin (csp.ts, form-action). docs/adr/0021-pro.md

import { redirect } from "next/navigation";
import { ACCOUNT_PATH, ACCOUNT_SIGN_IN } from "../account/answer.ts";
import { PRO_SIGN_IN, proPath } from "./messages.ts";
import { billingPage, everyIn, startPayment } from "./pro.ts";
import { billingQueries } from "./queries.ts";

/** "Continue to payment": Stripe's payment page; the account page for an account on Pro; /pro saying the problem. */
export async function startPro(form: FormData): Promise<void> {
  const started = await startPayment(billingQueries(), form);
  redirect(typeof started === "object" ? started.go : started === "signed-out" ? PRO_SIGN_IN : started === "pro" ? ACCOUNT_PATH : proPath(everyIn(form), true));
}

/** "Billing and cancelling": Stripe's billing page; the account page saying the problem. */
export async function openBilling(): Promise<void> {
  const page = await billingPage(billingQueries());
  redirect(typeof page === "object" ? page.go : page === "signed-out" ? ACCOUNT_SIGN_IN : `${ACCOUNT_PATH}?notice=billing`);
}
