// The checks of tools/verify-web.ts for what follows the payment (item 21, issue 37, sheet AE;
// docs/adr/0022-webhooks.md), against the local stack, the edge Worker's own KV and R2, and the
// stand-in for Stripe (tools/outside.ts), which now sends its events, signed, to the app's route as
// Stripe would. No Stripe account exists, and nothing a browser or the server sends reaches Stripe.
// Checks wait for state, never for time.
//
// In order: Cleo publishes on Free; the studio's "Made with Scena" row on Free, held on and
// unavailable, by the pointer and by the keyboard; Pro paid for and the tab closed, the event making
// the account Pro, and the way back opened after it saying "You are on Pro. Thank you." once; on Pro
// the row a switch, switched off, saved, unpublished, and published without the line, "Report this
// page" and "Privacy" kept; cancelled and taken back at the stand-in's billing page with no way back,
// the event alone; a renewal moving the end on; a renewal that fails, its two events held and the
// subscription's let go first, the invoice's then sent twice: the seven days at the first, "Your
// plan" as sheet AD draws it and the email once, to the letter of sheet AE; paid within the seven
// days; failed again, the invoice's event let go first this time, and the days run out: "Your plan"
// as sheet AE draws it, /pro and "Continue to payment" leading to the account page, the nightly job
// giving the page its line back and recording the end once; on Free a publish carrying the line
// whatever the draft says; paid again, the line off again with the next Publish; a renewal whose
// events are held past the period's end, the nightly job reading Stripe and leaving the line off;
// failed once more, the days over and the tries run out to unpaid: the line back at that event;
// paid again, the line off, and the subscription ended: the line back at the event; events with a
// wrong signature, an old timestamp and of the other mode changing nothing; two in the wrong order;
// one for an account that does not exist; Dan's first payment not yet confirmed and then confirmed;
// 375 px and dark, axe at each new state; nothing a browser was sent holding the key or the signing
// secret, and no request for Stripe's hosts.

import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { handleKey, pageKey } from "../apps/edge/src/contract.ts";
import { ADDRESS_PREFIX } from "@scena/scene";
import { day } from "../apps/web/address/messages.ts";
import { BADGE, paymentFailedEmail, PLAN, PRO } from "../apps/web/billing/messages.ts";
import { readBillingConfig } from "../apps/web/billing/config.ts";
import { stripeOf } from "../apps/web/billing/stripe.ts";
import { dayOf } from "../apps/web/drafts/messages.ts";
import { axeLooks, axOf, keys, LOOKS, look, type AxeFinding } from "./a11y.ts";
import { accountPeople } from "./autosave-checks.ts";
import { originOf, settled } from "./checks.ts";
import { publishingPeople, type PipelineRun } from "./pipeline-checks.ts";

const DAY = 86_400_000;
const FIELD = '[data-ui="address-dialog"] input[name="address"]';

/** "Your plan" as a person sees it: the tally, the problem in the section, its buttons and its lines; and the page's own news or problem above it. */
interface PlanSeen { tally: string; problem: string | null; buttons: string[]; lines: string[]; news: string | null; inside: boolean }
const PLAN_NOW = `(() => { const s = document.querySelector('[data-ui="account-plan"]'); if (!s) return null; const title = document.querySelector('[data-ui="account-title"]');
  const top = title && title.parentElement.querySelector(':scope > [data-ui="message"] .message'), problem = s.querySelector(".message");
  return { tally: (s.querySelector('[data-ui="plan-tally"]') || {}).textContent || "", problem: problem ? problem.textContent : null, buttons: [...s.querySelectorAll(".btn")].map((b) => b.textContent),
    lines: s.innerText.split("\\n").map((l) => l.trim()).filter(Boolean), news: top ? top.textContent : null, inside: document.documentElement.scrollWidth <= innerWidth }; })()`;

/** The studio's "Made with Scena" row: its switch's name, state and description, the link after its line, how dim its track is, and whether it is the last row of "Words". */
interface RowSeen { label: string | null; checked: boolean; disabled: boolean; hint: string; see: { text: string; href: string | null; underline: string } | null; dim: string; last: boolean; section: string }
const ROW_NOW = `(() => { const r = document.querySelector('[data-ui="badge-row"]'); if (!r) return null; const i = r.querySelector('input[role="switch"]'), hint = document.getElementById(i.getAttribute("aria-describedby")), see = r.querySelector("a"), section = r.closest("section");
  return { label: i.getAttribute("aria-label"), checked: i.checked, disabled: i.disabled, hint: hint ? hint.textContent : "", see: see ? { text: see.textContent, href: see.getAttribute("href"), underline: getComputedStyle(see).textDecorationLine } : null,
    dim: getComputedStyle(r.querySelector(".switch-track")).opacity, last: !!section && section.lastElementChild === r, section: section ? (section.querySelector(".section-title") || {}).textContent : "" }; })()`;

export async function webhookChecks({ chrome, origin, stack, check, out, here, secret }: PipelineRun & { secret: string }): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  type Person = Awaited<ReturnType<typeof h.person>>;
  const { publishNow, closeShown, fillLinks } = publishingPeople(h, here, chrome);
  const stand = here.stand, key = here.env.SCENA_STRIPE_SECRET_KEY!, signing = here.env.SCENA_STRIPE_WEBHOOK_SECRET!;
  const config = readBillingConfig(here.env);
  if (!config?.ok) throw new Error("the stand-ins' billing is not one");
  const evidence = join(out, "item-21-evidence");
  mkdirSync(evidence, { recursive: true });
  const found: Record<string, AxeFinding[]> = {};
  const at = (p: Person) => p.page.eval<string>(`location.pathname + location.search`).catch(() => "");
  const planSeen = (p: Person) => p.page.eval<PlanSeen | null>(PLAN_NOW);
  const rowSeen = (p: Person) => p.page.eval<RowSeen | null>(ROW_NOW);
  const shot = async (p: Person, name: string) => { await p.page.send("Page.bringToFront"); writeFileSync(join(evidence, name), await p.page.screenshot()); };
  const toAccount = async (p: Person, ok: (s: PlanSeen | null) => boolean = (s) => !!s) => { await p.page.goto(`${origin}/account`); return settled(() => planSeen(p), ok, 10_000); };
  /** Every event the stand-in made since `from` answered by the app (or failed), and their answers. */
  const answered = (from: number) => settled(() => Promise.resolve(stand.stripe.events.slice(from).map((e) => e.answer)), (a) => a.every((x) => typeof x === "number" || x === "failed"), 20_000);
  const rowOf = async (userId: string) => (await h.sql<{ subscription: string; status: string; ends: number; grace: number | null; cancelling: boolean }[]>`
    select stripe_subscription_id as subscription, status::text, (extract(epoch from current_period_end) * 1000)::float8 as ends, (extract(epoch from grace_until) * 1000)::float8 as grace, cancel_at_period_end as cancelling
    from subscriptions where user_id = ${userId}`)[0] ?? null;
  const entries = async (userId: string) => (await h.sql<{ action: string }[]>`select action from audit_log where user_id = ${userId} and (action like 'plan.%' or action = 'page.follow-plan') order by id`).map((e) => e.action);
  /** The foot of the page the address serves, as the edge has it: its pointer's revision, and that revision's file. */
  const served = async (handle: string) => {
    const pointer = JSON.parse((await here.edge.bindings.POINTERS.get(handleKey(handle))) ?? "null") as { pageId: string; revisionId: string | null } | null;
    const file = pointer?.revisionId ? await here.edge.bindings.FILES.get(pageKey(pointer.pageId, pointer.revisionId)) : null;
    const html = file ? Buffer.from(await file.arrayBuffer()).toString() : "";
    return { revision: pointer?.revisionId ?? null, foot: /<p class="foot">.*?<\/p>/.exec(html)?.[0] ?? "" };
  };
  const report = (handle: string) => `<a href="https://${ADDRESS_PREFIX}report/${handle}" rel="nofollow">Report this page</a> · <a href="https://${ADDRESS_PREFIX}privacy">Privacy</a>`;
  const withLine = (handle: string) => `<p class="foot"><a href="https://${ADDRESS_PREFIX}?from=${handle}">Made with Scena</a> · ${report(handle)}</p>`;
  const withoutLine = (handle: string) => `<p class="foot">${report(handle)}</p>`;
  /** Everything the app sent the browsers of these checks, to be searched for the key and the signing secret. */
  const received: string[] = [];
  const listen = async (p: Person) => {
    await p.page.send("Network.enable");
    p.page.on("Network.loadingFinished", (e: { requestId: string }) => {
      void p.page.send("Network.getResponseBody", { requestId: e.requestId }).then((b: { body: string; base64Encoded: boolean }) => { received.push(b.base64Encoded ? Buffer.from(b.body, "base64").toString("utf8") : b.body); }).catch(() => {});
    });
  };
  /** The studio, its page settings in the inspector, the row read once it is there. */
  const studioRow = async (p: Person) => {
    await h.toStudio(p);
    await p.page.call(`() => sceneStudio.store.select(null)`);
    return settled(() => rowSeen(p), (r) => !!r, 10_000);
  };
  /** Presses "Continue to payment" on /pro and waits for the stand-in's payment page: its id. */
  const toPayPage = async (p: Person) => {
    await p.page.goto(`${origin}/pro`);
    await settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="pro-go"]')`), (ok) => ok, 10_000);
    await p.keys.clickOn('[data-ui="pro-go"]');
    const where = await settled(() => p.page.eval<string>(`location.href`).catch(() => ""), (u) => originOf(u) === stand.origin && new URL(u).pathname.startsWith("/stripe/pay/"), 20_000);
    return new URL(where).pathname.split("/").at(-1)!;
  };
  /** At the stand-in's billing page from the account page: `button` pressed, and its events answered; back to the app only when asked. */
  const atBilling = async (p: Person, from: "plan-billing" | "plan-update", button: "cancel" | "resume" | "pay", back: boolean) => {
    await toAccount(p);
    await p.keys.clickOn(`[data-ui="${from}"]`);
    await settled(() => p.page.eval<string[]>(`[...document.querySelectorAll("button")].map((b) => b.value)`).catch((): string[] => []), (b) => b.includes(button), 15_000);
    const before = stand.stripe.events.length;
    await p.keys.clickOn(`button[value="${button}"]`);
    await settled(() => Promise.resolve(stand.stripe.events.length), (n) => n > before, 10_000);
    const answers = await answered(before);
    if (back) {
      await p.keys.clickOn('button[value="back"]');
      await settled(() => at(p), (w) => w === "/account?billing", 10_000);
    }
    return answers;
  };
  /** The nightly job, as Vercel's Cron asks for it: its numbers. */
  const nightly = async () => (await (await fetch(`${origin}/nightly`, { headers: { "user-agent": "vercel-cron/1.0", authorization: `Bearer ${secret}` } })).json()) as { plans?: { lapsed: number; lines: number; waiting: number } };

  // ── Cleo, on Free, her page published from the studio ─────────────────────────────────────
  const cleo = await h.counted(), cleoAddress = h.newAddress("wh-cleo"), handle = `wh-${Date.now().toString(36)}`;
  await listen(cleo);
  await h.toStudio(cleo);
  await h.chooseDesk(cleo);
  await h.signIn(cleo, cleoAddress);
  await fillLinks(cleo);
  await settled(async () => (await h.pageOf(cleoAddress))?.draft.links.shop?.url, (u) => !!u, 10_000);
  await h.indicatorAt(cleo, "saved");
  await cleo.keys.clickOn('[data-ui="publish"]');
  await settled(() => cleo.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (o) => o, 10_000);
  await cleo.keys.typeInto(FIELD, handle);
  await settled(() => cleo.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
  await cleo.keys.clickOn('[data-ui="address-take"]');
  await settled(() => cleo.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="live-done"]')`), (o) => o, 15_000);
  await closeShown(cleo);
  const userId = (await h.stored(cleoAddress)).user;

  // ── the row on Free: held on, unavailable, by the pointer and by the keyboard ──────────────
  const free = await studioRow(cleo);
  const freeAx = await axOf(cleo.page, "#badge-on");
  await cleo.keys.clickOn("#badge-on");
  const pressed = await rowSeen(cleo);
  // by the keyboard, from the field before it: the switch is no stop, the link after its line is
  await cleo.page.call(`() => [...document.querySelectorAll("#inspector section")].find((s) => (s.querySelector(".section-title") || {}).textContent === "Words").querySelector("textarea").focus()`);
  const stops = (await keys(cleo.page).walk(6)).map((f) => f.ui || f.tag);
  await shot(cleo, "studio-row-free.png");
  await axeLooks(cleo.page, "web studio badge row free", found);
  check("on Free, the studio's page settings end \"Words\" with \"Made with Scena\": a switch held on, unavailable at the theme's dimming, its line \"Always there on Free. See Pro\" its description, \"See Pro\" a link to /pro underlined; pressed, it stays on and the page keeps no change; by the keyboard it is no stop and \"See Pro\" is",
    !!free && free.section === "Words" && free.last && free.label === "Made with Scena" && free.checked && free.disabled && free.hint === `${BADGE.free} ${BADGE.see}` && free.see?.href === BADGE.to && free.see.underline === "underline"
    && Number(free.dim) === 0.45 && freeAx?.role === "switch" && freeAx.name === "Made with Scena" && freeAx.props.checked === "true" && freeAx.props.disabled === "true"
    && pressed?.checked === true && (await h.pageOf(cleoAddress))?.draft.hideBadge === undefined && !stops.includes("badge-on") && stops.includes("badge-see"),
    { free, freeAx, pressed, stops });

  // ── paid, and the tab closed: Stripe's event makes the account Pro ─────────────────────────
  const opened = await h.person(cleo.context);
  await opened.page.goto(`${origin}/pro`);
  const session = await toPayPage(cleo);
  await cleo.page.goto(`${origin}/studio`);
  const paidFrom = stand.stripe.events.length;
  await stand.stripe.settle(session, "pay");
  const paidAnswers = await answered(paidFrom);
  const proRow = await rowOf(userId);
  const onPro = await toAccount(cleo, (s) => s?.tally === PLAN.pro);
  check("paid and the tab closed, no way back: Stripe's event makes the account Pro, \"Your plan\" Pro, \"€60 a year\", and nothing said; its start recorded once",
    JSON.stringify(paidAnswers) === "[200,200]" && proRow?.status === "active" && onPro?.tally === PLAN.pro && onPro.lines.includes(PRO.price.year) && onPro.news === null
    && JSON.stringify(await entries(userId)) === JSON.stringify(["plan.start"]), { paidAnswers, proRow, onPro });
  await cleo.page.goto(`${origin}/account?checkout=${session}`);
  const thanked = await settled(() => planSeen(cleo), (s) => !!s, 10_000);
  await cleo.page.goto(`${origin}/account?checkout=${session}`);
  const reloaded = await settled(() => planSeen(cleo), (s) => !!s, 10_000);
  check("the way back opened after the event wrote the row: \"You are on Pro. Thank you.\", once; the same address again says nothing; nothing more recorded",
    thanked?.news === PLAN.thanks && reloaded?.news === null && reloaded.tally === PLAN.pro && JSON.stringify(await entries(userId)) === JSON.stringify(["plan.start"]), { thanked: thanked?.news, reloaded: reloaded?.news });

  // ── on Pro: the switch, off, saved, published without the line ────────────────────────────
  const pro = await studioRow(cleo);
  await shot(cleo, "studio-row-pro.png");
  await axeLooks(cleo.page, "web studio badge row pro", found);
  await cleo.keys.clickOn("#badge-on");
  const switched = await settled(async () => ({ row: await rowSeen(cleo), draft: (await h.pageOf(cleoAddress))?.draft.hideBadge, notice: await h.notice(cleo) }), (s) => s.draft === true && !!s.notice, 10_000);
  await h.indicatorAt(cleo, "saved");
  const done = await publishNow(cleo);
  await closeShown(cleo);
  const offServed = await served(handle);
  check("on Pro, the row is a switch, on as it starts, its line \"The line at the foot of your page.\" and no link; switched off, it is a change saved to the account and unpublished (the strip); published, the page at the address has no \"Made with Scena\", and keeps \"Report this page\" and \"Privacy\"",
    !!pro && pro.checked && !pro.disabled && pro.hint === BADGE.pro && pro.see === null && Number(pro.dim) === 1 && switched.row?.checked === false && switched.draft === true && !!switched.notice
    && done.shown?.kind === "live-dialog" && offServed.foot === withoutLine(handle), { pro, switched, offServed });

  // ── cancelled at the billing page, and taken back, with no way back: the events alone ──────
  const cancelAnswers = await atBilling(cleo, "plan-billing", "cancel", false);
  const cancelled = await toAccount(cleo, (s) => !!s?.tally.startsWith("Pro until"));
  const resumeAnswers = await atBilling(cleo, "plan-billing", "resume", false);
  const resumed = await toAccount(cleo, (s) => s?.tally === PLAN.pro);
  const sub = (await rowOf(userId))!.subscription;
  check("cancelled at the stand-in's billing page, and the app's page not gone back to: Stripe's event alone says \"Pro until\" the day; taken back the same way, Pro renewing",
    JSON.stringify(cancelAnswers) === "[200]" && cancelled?.tally === PLAN.until(day(new Date((await rowOf(userId))!.ends))) && JSON.stringify(resumeAnswers) === "[200]" && resumed?.tally === PLAN.pro
    && JSON.stringify((await entries(userId)).slice(-2)) === JSON.stringify(["plan.cancel", "plan.resume"]), { cancelAnswers, cancelled: cancelled?.tally, resumeAnswers, resumed: resumed?.tally });

  // ── a renewal: the end moved on, nobody pressing anything ─────────────────────────────────
  const endBefore = (await rowOf(userId))!.ends;
  const renewFrom = stand.stripe.events.length;
  await stand.stripe.renew(sub, true);
  const renewAnswers = await answered(renewFrom);
  const renewedEnd = (await rowOf(userId))!.ends;
  const renewed = await toAccount(cleo);
  check("a renewal at Stripe: its events move the row's end on by the year, and the account page says the new day it renews on",
    renewAnswers.every((a) => a === 200) && renewedEnd > endBefore + 300 * DAY && !!renewed?.lines.includes(PLAN.renews(day(new Date(renewedEnd)))), { renewAnswers, endBefore, renewedEnd, renewed: renewed?.lines });

  /** A renewal that fails at the stand-in, its two events held, and the first `first` of them let go alone: the types answered so far. */
  const failHeld = async (first: "invoice.payment_failed" | "customer.subscription.updated") => {
    const from = stand.stripe.events.length;
    stand.stripe.hold = true;
    await stand.stripe.renew(sub, false);
    stand.stripe.hold = false;
    // the stand-in makes the invoice's first: "made" lets it go first, "reversed" the subscription's
    await stand.stripe.release(first === "invoice.payment_failed" ? "made" : "reversed", 1);
    return { from, let: stand.stripe.events.slice(from).filter((e) => e.answer !== "held").map((e) => e.type) };
  };
  const failedMails = (from: number) => stand.mail.slice(from).filter((m) => m.to === cleoAddress);

  // ── a renewal that fails, the subscription's event let go before the invoice's, which comes twice: the seven days at the first, sheet AD's state, one email ─
  const mailFrom = stand.mail.length;
  const failed = await failHeld("customer.subscription.updated");
  const graced = await rowOf(userId);
  const failedSeen = await toAccount(cleo, (s) => !!s?.problem);
  const firstMails = await settled(() => Promise.resolve(failedMails(mailFrom)), (m) => m.length >= 1, 10_000);
  await stand.stripe.release("made");
  const failAnswers = await answered(failed.from);
  const failure = stand.stripe.events.slice(failed.from).find((e) => e.type === "invoice.payment_failed")!;
  const twice = await stand.stripe.resend(failure.id);
  const grace = graced?.grace ?? 0, now = Date.now();
  const email = paymentFailedEmail({ failed: new Date(grace - 7 * DAY), until: new Date(grace), account: `${origin}/account`, page: handle, domain: false, now });
  check("a renewal's payment fails, the subscription's event let go before the invoice's (Stripe keeps no order), the invoice's then sent twice: the seven days begun at the first, \"Your plan\" as sheet AD draws it (\"Pro\", the problem with the two days, \"Update your card\" alone), recorded once",
    JSON.stringify(failed.let) === JSON.stringify(["customer.subscription.updated"]) && graced?.status === "past_due" && Math.abs(grace - (now + 7 * DAY)) < 120_000 && firstMails.length === 1
    && failAnswers.every((a) => a === 200) && twice.answer === 200 && (await rowOf(userId))?.grace === grace && failedSeen?.tally === PLAN.pro
    && failedSeen.problem === PLAN.failed(dayOf(grace - 7 * DAY, now), dayOf(grace, now)) && JSON.stringify(failedSeen.buttons) === JSON.stringify([PLAN.update])
    && (await entries(userId)).filter((e) => e === "plan.payment-failed").length === 1, { failed, graced, failedSeen, failAnswers });
  await shot(cleo, "account-plan-failed.png");
  await axeLooks(cleo.page, "web account payment failed", found);
  for (const l of [LOOKS[2], LOOKS[1]]) {
    await look(cleo.page, l);
    const s = await toAccount(cleo, (x) => !!x?.problem);
    check(`"Your plan" in its seven days at ${l.width} px, ${l.dark ? "dark" : "light"}: as drawn, nothing off the side`, s?.problem === failedSeen?.problem && !!s?.inside, s);
    await shot(cleo, `account-plan-failed-${l.width}-${l.dark ? "dark" : "light"}.png`);
  }
  await look(cleo.page, LOOKS[0]);
  const mails = failedMails(mailFrom);
  check("its email at the stand-in for Resend, once though two events told of the failure and one came twice: the subject and every line of sheet AE, the page's address in it, the account page's link on this app's origin, from Scena, replies to the address set up",
    mails.length === 1 && mails[0]!.subject === email.subject && mails[0]!.text === email.text && mails[0]!.from === here.env.SCENA_EMAIL_FROM && mails[0]!.replyTo === here.env.SCENA_EMAIL_REPLY_TO, mails);

  // ── paid within the days, at the billing page ─────────────────────────────────────────────
  const payAnswers = await atBilling(cleo, "plan-update", "pay", true);
  const paidIn = await settled(() => planSeen(cleo), (s) => !!s, 10_000);
  const afterPay = await rowOf(userId);
  check("\"Update your card\" opens the stand-in's billing page, where what is open is paid: \"Your plan\" Pro, renewing, the seven days gone, recorded",
    payAnswers.every((a) => a === 200) && paidIn?.tally === PLAN.pro && paidIn.problem === null && afterPay?.status === "active" && afterPay.grace === null && (await entries(userId)).at(-1) === "plan.recover",
    { payAnswers, paidIn, afterPay });

  // ── failed again, the invoice's event let go first this time; then the days run out ────────
  const againMail = stand.mail.length;
  const again = await failHeld("invoice.payment_failed");
  const againRow = await rowOf(userId);
  const againSeen = await toAccount(cleo, (s) => !!s?.problem);
  await stand.stripe.release("made");
  const againAnswers = await answered(again.from);
  const againMails = await settled(() => Promise.resolve(failedMails(againMail)), (m) => m.length >= 1, 10_000);
  check("failed again, the invoice's event let go before the subscription's this time: Pro with the seven days begun at the first, kept by the second, recorded once more, one email more",
    JSON.stringify(again.let) === JSON.stringify(["invoice.payment_failed"]) && againRow?.status === "past_due" && (againRow.grace ?? 0) > Date.now() + 6 * DAY && againSeen?.tally === PLAN.pro
    && againAnswers.every((a) => a === 200) && (await rowOf(userId))?.grace === againRow.grace && (await entries(userId)).filter((e) => e === "plan.payment-failed").length === 2 && againMails.length === 1,
    { again, againRow, againSeen: againSeen?.tally, againAnswers, againMails: againMails.length });
  // the clock: the seven days over
  await h.sql`update subscriptions set grace_until = now() - interval '1 minute' where user_id = ${userId}`;
  const ran = await rowOf(userId);
  const lapsed = await toAccount(cleo, (s) => s?.tally === PLAN.free);
  await shot(cleo, "account-plan-lapsed.png");
  await axeLooks(cleo.page, "web account payment lapsed", found);
  for (const l of [LOOKS[2], LOOKS[1]]) {
    await look(cleo.page, l);
    const s = await toAccount(cleo, (x) => x?.tally === PLAN.free);
    check(`"Your plan" after the seven days at ${l.width} px, ${l.dark ? "dark" : "light"}: as drawn, nothing off the side`, s?.problem === lapsed?.problem && !!s?.inside, s);
    await shot(cleo, `account-plan-lapsed-${l.width}-${l.dark ? "dark" : "light"}.png`);
  }
  await look(cleo.page, LOOKS[0]);
  check("the seven days over, still unpaid: \"Your plan\" as sheet AE draws it (\"Free\", the problem with the two days, \"Update your card\" alone, no \"See Pro\")",
    lapsed?.problem === PLAN.lapsed(dayOf(ran!.grace! - 7 * DAY, Date.now()), dayOf(ran!.grace!, Date.now())) && JSON.stringify(lapsed.buttons) === JSON.stringify([PLAN.update]), lapsed);
  await cleo.page.goto(`${origin}/pro`);
  const proLeads = await settled(() => at(cleo), (w) => w === "/account", 10_000);
  const pages = stand.stripe.sessions.size;
  await opened.keys.clickOn('[data-ui="pro-go"]');
  const pressLeads = await settled(() => at(opened), (w) => w === "/account", 15_000);
  check("after them, /pro leads to the account page, and \"Continue to payment\" on a /pro page opened before leads there too: no second subscription beside the unpaid one, no payment page made",
    proLeads === "/account" && pressLeads === "/account" && stand.stripe.sessions.size === pages, { proLeads, pressLeads });
  const stillOff = await served(handle);
  const job = await nightly();
  const lineBack = await served(handle);
  const draftKept = (await h.pageOf(cleoAddress))?.draft.hideBadge;
  check("the clock's end waits for the nightly job, which gives the published page its line back by itself (\"Report this page\" and \"Privacy\" kept), the draft and its choice untouched, and records Pro's end once",
    stillOff.foot === withoutLine(handle) && (job.plans?.lines ?? 0) >= 1 && (job.plans?.lapsed ?? 0) >= 1 && lineBack.foot === withLine(handle) && lineBack.revision !== stillOff.revision && draftKept === true
    && JSON.stringify((await entries(userId)).slice(-2)) === JSON.stringify(["plan.lapse", "page.follow-plan"]) && !!(await nightly()).plans && (await served(handle)).revision === lineBack.revision
    && (await entries(userId)).filter((e) => e === "plan.lapse").length === 1, { job, stillOff, lineBack, draftKept });

  // ── on Free, the studio: held on, the choice kept; a publish carries the line ──────────────
  const kept = await studioRow(cleo);
  const face = await settled(() => cleo.page.eval<string>(`(document.querySelector('[data-ui="publish"]') || {}).dataset?.face || ""`), (f) => !!f, 10_000);
  await cleo.page.call(`() => sceneStudio.store.change(({ page }) => { page.profile.bio = "Back on Free."; })`);
  await h.indicatorAt(cleo, "saved");
  await publishNow(cleo);
  await closeShown(cleo);
  const onFree = await served(handle);
  check("back on Free, the studio's row is held on again, the choice kept in the page, and the page Published (the line back is no change of the person's); published again with the draft saying the line is off, it carries the line",
    !!kept && kept.checked && kept.disabled && face === "published" && (await h.pageOf(cleoAddress))?.draft.hideBadge === true && onFree.foot === withLine(handle), { kept, face, onFree });

  /** What was open paid at the billing page, and the studio's Publish with the line off: whether the studio showed the unpublished change, and the page served after. */
  const offOnPro = async () => {
    await atBilling(cleo, "plan-update", "pay", true);
    await studioRow(cleo);
    const differs = await settled(() => h.notice(cleo), (n) => !!n, 10_000);
    await publishNow(cleo);
    await closeShown(cleo);
    return { differs, served: await served(handle) };
  };

  // ── paid again, the line off with the next Publish; a renewal whose events are late: the nightly job reads Stripe and leaves the line off ─
  const paidAgain = await offOnPro();
  const lateFrom = stand.stripe.events.length;
  stand.stripe.hold = true;
  await stand.stripe.renew(sub, true);
  stand.stripe.hold = false;
  // the clock: the period over, its renewal's events not yet heard
  await h.sql`update subscriptions set current_period_end = now() - interval '1 minute' where user_id = ${userId}`;
  const lateRow = await rowOf(userId), lateEntries = JSON.stringify(await entries(userId));
  const lateJob = await nightly();
  const lateServed = await served(handle), lateAfter = await rowOf(userId);
  await stand.stripe.release("made");
  const lateAnswers = await answered(lateFrom);
  check("a renewal whose events are late, the row \"active\" past its period's end: the nightly job reads Stripe first, the row moved on by the year, and the published page keeps its line off, nothing recorded; the events let go after it change nothing",
    !!paidAgain.differs && paidAgain.served.foot === withoutLine(handle) && lateRow!.ends < Date.now() && !!lateJob.plans && lateServed.foot === withoutLine(handle) && lateServed.revision === paidAgain.served.revision
    && lateAfter?.status === "active" && lateAfter.ends > Date.now() + 300 * DAY && JSON.stringify(await entries(userId)) === lateEntries && lateAnswers.every((a) => a === 200) && (await rowOf(userId))?.ends === lateAfter.ends,
    { lateRow, lateJob, lateServed, lateAfter, lateAnswers });

  // ── failed once more, the seven days over, and the tries run out to unpaid: the line back at that event, no nightly job ─
  const outFrom = stand.stripe.events.length;
  await stand.stripe.renew(sub, false);
  await answered(outFrom);
  await h.sql`update subscriptions set grace_until = now() - interval '1 minute' where user_id = ${userId}`;
  const beforeOut = await served(handle);
  const unpaidFrom = stand.stripe.events.length;
  await stand.stripe.giveUp(sub, "unpaid");
  const unpaidAnswers = await answered(unpaidFrom);
  const unpaidServed = await settled(() => served(handle), (s) => s.foot === withLine(handle), 15_000);
  const unpaidSeen = await toAccount(cleo, (s) => s?.tally === PLAN.free);
  check("failed once more and the seven days over, the tries run out to unpaid: the line back at that event, by itself, recorded, before any nightly job; \"Your plan\" Free with \"Update your card\" alone",
    beforeOut.foot === withoutLine(handle) && JSON.stringify(unpaidAnswers) === "[200]" && unpaidServed.foot === withLine(handle) && (await rowOf(userId))?.status === "unpaid"
    && (await entries(userId)).at(-1) === "page.follow-plan" && JSON.stringify(unpaidSeen?.buttons) === JSON.stringify([PLAN.update]), { beforeOut, unpaidAnswers, unpaidServed, unpaidSeen });

  // ── paid again, the line off again; then the subscription ends: the line back at the event ─
  const { differs, served: offAgain } = await offOnPro();
  const endFrom = stand.stripe.events.length;
  await stand.stripe.end(sub);
  await answered(endFrom);
  const endedServed = await settled(() => served(handle), (s) => s.foot === withLine(handle), 15_000);
  const ended = await toAccount(cleo);
  check("on Pro again the line goes with the next Publish (the page has an unpublished change); the subscription ended at Stripe: the line back at once, by its event, recorded; \"Your plan\" plain Free, with sheet AE's sentence and \"See Pro\"",
    !!differs && offAgain.foot === withoutLine(handle) && endedServed.foot === withLine(handle) && ended?.tally === PLAN.free && ended.lines.includes(PLAN.freeText)
    && JSON.stringify(ended.buttons) === JSON.stringify([PLAN.see]) && JSON.stringify((await entries(userId)).slice(-2)) === JSON.stringify(["plan.end", "page.follow-plan"]), { differs, offAgain, endedServed, ended });
  await shot(cleo, "account-plan-free.png");

  // ── events that must change nothing ──────────────────────────────────────────────────────
  const dan = await h.counted(), danAddress = h.newAddress("wh-dan");
  await listen(dan);
  await h.toStudio(dan);
  await h.chooseDesk(dan);
  await h.signIn(dan, danAddress);
  const danId = (await h.sql<{ id: string }[]>`select id::text from users where email = ${danAddress}`)[0]!.id;
  const danSession = await toPayPage(dan);
  await dan.keys.clickOn('button[value="later"]');
  await settled(() => at(dan), (w) => w.startsWith("/account?checkout="), 15_000);
  const waiting = await settled(() => planSeen(dan), (s) => !!s?.news, 10_000);
  await dan.page.goto(`${origin}/pro`);
  const danLeads = await settled(() => at(dan), (w) => w === "/account", 10_000);
  const confirmFrom = stand.stripe.events.length;
  await stand.stripe.confirm(danSession);
  await answered(confirmFrom);
  const confirmed = await toAccount(dan, (s) => s?.tally === PLAN.pro);
  check("a first payment not yet confirmed: \"being confirmed\", Free, /pro leading to the account page; confirmed at Stripe, its events make the account Pro, recorded once",
    waiting?.news === PLAN.confirming && waiting.tally === PLAN.free && danLeads === "/account" && confirmed?.tally === PLAN.pro && JSON.stringify(await entries(danId)) === JSON.stringify(["plan.start"]),
    { waiting, danLeads, confirmed: confirmed?.tally });
  const danSub = (await rowOf(danId))!.subscription, before = JSON.stringify(await rowOf(danId));
  Object.assign(stand.stripe.subscriptions.get(danSub)!, { cancel_at_period_end: true });
  const forged = [await stand.stripe.send("customer.subscription.updated", danSub, { wrongSignature: true }), await stand.stripe.send("customer.subscription.updated", danSub, { age: 600 }),
    await stand.stripe.send("customer.subscription.updated", danSub, { live: true })].map((s) => s.answer);
  check("an event with a wrong signature, one with an old timestamp (400 each), and one of the other mode (200, not handled): nothing changes", JSON.stringify(forged) === "[400,400,200]" && JSON.stringify(await rowOf(danId)) === before, { forged });
  // two in the wrong order: cancelled, then taken back, the second arriving first; each read again now, not cancelling
  stand.stripe.hold = true;
  await stand.stripe.send("customer.subscription.updated", danSub);
  Object.assign(stand.stripe.subscriptions.get(danSub)!, { cancel_at_period_end: false });
  await stand.stripe.send("customer.subscription.updated", danSub);
  stand.stripe.hold = false;
  const orderFrom = stand.stripe.events.length - 2;
  await stand.stripe.release("reversed");
  check("two events in the wrong order end in what Stripe says now: not cancelling, nothing recorded", JSON.stringify(await answered(orderFrom)) === "[200,200]" && (await rowOf(danId))?.cancelling === false
    && JSON.stringify(await entries(danId)) === JSON.stringify(["plan.start"]), await rowOf(danId));
  // an account that does not exist: its payment page's reference no account's
  const nobody = randomUUID(), stripe = stripeOf(config.config);
  const ghost = await stripe.checkout({ price: config.config.prices.year, reference: nobody, customer: null, email: "nobody@example.com", success: `${origin}/account?checkout={CHECKOUT_SESSION_ID}`, cancel: `${origin}/pro` }, `ghost-${nobody}`);
  const ghostFrom = stand.stripe.events.length;
  await stand.stripe.settle(ghost.id, "pay");
  check("an event for an account that does not exist: answered as any other (200), nothing written", JSON.stringify(await answered(ghostFrom)) === "[200,200]" && (await h.sql`select 1 from subscriptions where user_id = ${nobody}`).length === 0);

  // ── money and secrets ──────────────────────────────────────────────────────────────────────
  const browsers = [...cleo.page.requests, ...dan.page.requests, ...opened.page.requests];
  check("nothing went to Stripe's hosts from a browser; every event the stand-in sent was answered by this app, the forged ones as they should be; and nothing a browser was sent holds the key or the signing secret",
    browsers.every((u) => !/(^|\.)stripe\.com$/.test(new URL(u).hostname)) && stand.stripe.events.every((e) => typeof e.answer === "number") && received.length > 10
    && !received.some((b) => b.includes(key) || b.includes(signing)) && !browsers.some((u) => u.includes(key) || u.includes(signing)), { events: stand.stripe.events.length, received: received.length });
  check("axe finds nothing on the studio's row on Free and on Pro, nor on the account page in the seven days and after them, at 1440 and 375 px, light and dark", Object.keys(found).length === 0, found);
  const logged = h.errors();
  check("no error logged in a browser while Pro was paid for, failed, recovered, lapsed and ended", logged.length === 0, logged.join(" | ").slice(0, 600));
  await h.done();
}
