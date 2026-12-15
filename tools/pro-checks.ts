// The checks of tools/verify-web.ts for Pro (item 20, issue 36, sheet AD; docs/adr/0021-pro.md),
// against the local stack and the stand-in for Stripe (tools/outside.ts), whose payment page and
// billing page are pressed as a person presses them, with buttons alone. No Stripe account exists:
// the server is given the stand-in's address (here.env), and nothing a browser or the server sends
// reaches Stripe. Checks wait for state, never for time.
//
// What is checked, in order: a person on Free, with a page published and a view today: the stats
// page's two locked ranges and its "See Pro", followed to /pro; /pro as sheet AD draws it, at 1440
// and 375 px, light and dark, nothing off the side, axe at each; Monthly chosen and back, by the
// pointer and by the keyboard, the focus staying on the choice; "Continue to payment" reaching the
// stand-in's payment page, with what Stripe was sent; left without paying, /pro as it was; Stripe
// failing, and never answering, on /pro and on the account page's way back; paid with the payment not
// yet confirmed; paid: the account page saying so once, Pro, its price and the day it renews, the
// record of it, the stats page's three ranges, /pro leading to the account page; Stripe's billing
// page: cancelled, the account page saying until when, and taken back; the first subscription ended
// and Pro bought again, then the first payment page's address opened again, changing nothing; a
// renewal nothing has read, "Continue to payment" leading to the account page on Pro with no
// payment page made; another account visiting
// this one's payment page's id, changing nothing; a visitor signed out sent to sign in from /pro and
// back; without JavaScript, the choice and the way to the payment page; the pages by the keyboard
// alone; an account on Pro deleted, Stripe failing first and the deletion stopping, then its
// customer gone at the stand-in; nothing the stand-in or a browser was sent holding the key, no
// request for Stripe's own hosts; and no error logged.

import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { changeHandle, publishPage } from "@scena/db";
import { DELETE } from "../apps/web/account/messages.ts";
import { day } from "../apps/web/address/messages.ts";
import { PLAN, PRO, proPath } from "../apps/web/billing/messages.ts";
import { STATS } from "../apps/web/stats/messages.ts";
import { axeLooks, keys, unclear, type AxeFinding } from "./a11y.ts";
import { accountPeople } from "./autosave-checks.ts";
import { originOf, settled } from "./checks.ts";
import { LEGAL_LINKS_NOW, footerAsDrawn, type LegalLinks } from "./legal-checks.ts";
import type { PipelineRun } from "./pipeline-checks.ts";

/** /pro as a person sees it (sheet AD): its words where the sheet puts them, its look, and whether anything runs off the side. */
interface ProSeen {
  title: string; lead: string; card: number; table: string[][]; cells: boolean; rowName: boolean; free: string; heading: string;
  every: { label: string | null; items: { text: string; href: string | null; current: boolean }[] }; price: string; priceType: string; line: string; lineMuted: boolean;
  go: { text: string; primary: boolean; height: number; full: boolean }; primaries: number; note: string; noteMuted: boolean; message: { text: string; kind: string } | null; back: [string, string] | null; inside: boolean;
}
const PRO_NOW = `(() => { const q = (s) => document.querySelector(s), t = (s) => (q(s) || {}).textContent || "", main = q("main"); if (!main || !q('[data-ui="pro-title"]')) return null;
  const card = main.querySelector(":scope > div"), s = (e) => getComputedStyle(e);
  const colour = (v) => { const p = document.createElement("span"); p.style.color = v; main.append(p); const c = getComputedStyle(p).color; p.remove(); return c; };
  const table = q('[data-ui="pro-plans"]'), go = q('[data-ui="pro-go"]'), price = q('[data-ui="pro-price"]'), line = q('[data-ui="pro-price-line"]'), note = q('[data-ui="pro-get"] > p:last-child');
  const msg = q('[data-ui="message"] .message'), back = main.querySelector(":scope > div:last-child > a"), wide = card.getBoundingClientRect(), inner = wide.width - parseFloat(s(card).paddingLeft) - parseFloat(s(card).paddingRight);
  return { title: t('[data-ui="pro-title"]'), lead: t('[data-ui="pro-title"] + p'), card: Math.round(wide.width),
    table: [...table.querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent)),
    cells: [...table.querySelectorAll("th, td")].every((c) => s(c).textAlign === "left" && s(c).verticalAlign === "top"), rowName: s(table.querySelector("tbody th")).color === colour("var(--ui-text-2)"),
    free: t('[data-ui="pro-free"]'), heading: t("#get-h"),
    every: { label: q('[data-ui="pro-every"]').getAttribute("aria-label"), items: [...q('[data-ui="pro-every"]').children].map((a) => ({ text: a.textContent, href: a.getAttribute("href"), current: a.getAttribute("aria-current") === "true" })) },
    price: price.textContent, priceType: s(price).fontSize + "/" + s(price).lineHeight + " " + s(price).fontWeight, line: line.textContent, lineMuted: s(line).color === colour("var(--ui-text-2)"),
    go: { text: go.textContent, primary: go.classList.contains("btn-primary"), height: Math.round(go.getBoundingClientRect().height), full: Math.abs(go.getBoundingClientRect().width - inner) <= 1 },
    primaries: main.querySelectorAll(".btn-primary").length, note: note ? note.textContent : "", noteMuted: !!note && s(note).color === colour("var(--ui-text-3)"),
    message: msg ? { text: msg.textContent, kind: msg.dataset.kind } : null, back: back ? [back.textContent, back.getAttribute("href")] : null,
    inside: document.documentElement.scrollWidth <= innerWidth && [...main.querySelectorAll("*")].every((e) => { const b = e.getBoundingClientRect(); return b.width === 0 || (b.left >= -0.5 && b.right <= innerWidth + 0.5); }) }; })()`;

/** The account page's "Your plan" as a person sees it, the news or problem said above it, and the deletion's sentence. */
interface PlanSeen { lines: string[]; tally: string; buttons: string[]; message: { text: string; kind: string } | null; remove: string; inside: boolean }
const PLAN_NOW = `(() => { const s = document.querySelector('[data-ui="account-plan"]'); if (!s) return null; const msg = document.querySelector('[data-ui="message"] .message');
  return { lines: s.innerText.split("\\n").map((l) => l.trim()).filter(Boolean), tally: (s.querySelector('[data-ui="plan-tally"]') || {}).textContent || "", buttons: [...s.querySelectorAll(".btn")].map((b) => b.textContent),
    message: msg ? { text: msg.textContent, kind: msg.dataset.kind } : null, remove: (document.querySelector('[data-ui="account-delete"] p') || {}).textContent || "",
    inside: document.documentElement.scrollWidth <= innerWidth }; })()`;

export async function proChecks({ chrome, origin, stack, check, out, here }: PipelineRun): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  type Person = Awaited<ReturnType<typeof h.person>>;
  const stand = here.stand, key = here.env.SCENA_STRIPE_SECRET_KEY!;
  const evidence = join(out, "item-20-evidence");
  mkdirSync(evidence, { recursive: true });
  const found: Record<string, AxeFinding[]> = {};
  const proSeen = (p: Person) => p.page.eval<ProSeen | null>(PRO_NOW);
  const planSeen = (p: Person) => p.page.eval<PlanSeen | null>(PLAN_NOW);
  const at = (p: Person) => p.page.eval<string>(`location.pathname + location.search`).catch(() => "");
  const shot = async (p: Person, name: string) => {
    await p.page.send("Page.bringToFront");
    const png = await p.page.screenshot();
    writeFileSync(join(out, name), png);
    writeFileSync(join(evidence, name), png);
  };
  const look = (p: Person, width: number, dark: boolean) => Promise.all([
    p.page.send("Emulation.setDeviceMetricsOverride", width === 375 ? { width: 375, height: 812, deviceScaleFactor: 2, mobile: true } : { width, height: 900, deviceScaleFactor: 1, mobile: false }),
    p.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }, { name: "prefers-color-scheme", value: dark ? "dark" : "light" }] }),
  ]);
  /** Everything the app sent this person's browser, as it arrived: the documents and the router's answers, kept to be searched for the key. */
  const received: string[] = [];
  const listen = async (p: Person) => {
    await p.page.send("Network.enable");
    p.page.on("Network.loadingFinished", (e: { requestId: string }) => {
      void p.page.send("Network.getResponseBody", { requestId: e.requestId }).then((b: { body: string; base64Encoded: boolean }) => { received.push(b.base64Encoded ? Buffer.from(b.body, "base64").toString("utf8") : b.body); }).catch(() => {});
    });
  };
  const stripeSeen = () => stand.seen.filter((s) => s.service === "stripe" && s.path.startsWith("/stripe/v1/"));
  /** Presses "Continue to payment" and waits for where it leads: the stand-in's payment page, or /pro again. */
  const pressGo = async (p: Person) => {
    await p.keys.clickOn('[data-ui="pro-go"]');
    return settled(async () => ({ where: await p.page.eval<string>(`location.href`).catch(() => ""), pay: await p.page.eval<boolean>(`!!document.querySelector('button[value="pay"]')`).catch(() => false) }),
      (w) => w.pay || (originOf(w.where) === origin && new URL(w.where).searchParams.has("failed")), 20_000);
  };
  /** On the stand-in's payment page: a button pressed, and back at the app's page it leads to. */
  const onPayPage = async (p: Person, button: "pay" | "later" | "leave") => {
    await p.keys.clickOn(`button[value="${button}"]`);
    return settled(() => p.page.eval<string>(`location.href`).catch(() => ""), (u) => originOf(u) === origin && !!(button === "leave" ? true : new URL(u).searchParams.get("checkout")), 15_000);
  };

  // ── Pia, on Free, her page published with a view today ────────────────────────────────────
  const pia = await h.counted(), piaAddress = h.newAddress("pro");
  await listen(pia);
  await h.toStudio(pia);
  await h.chooseDesk(pia);
  await h.signIn(pia, piaAddress);
  const row = await settled(() => h.pageOf(piaAddress), (r) => !!r, 10_000);
  const handle = `pro-${Date.now().toString(36)}`;
  const named = await changeHandle(h.db, { pageId: row!.id, userId: row!.user, handle });
  const stored = await h.stored(piaAddress);
  // published as the pipeline writes a revision, with no file: the stats page reads the database and the counts
  const published = await publishPage(h.db, { pageId: stored.id, userId: stored.user, revision: stored.revision, made: { id: randomUUID(), htmlSha256: createHash("sha256").update(randomUUID()).digest("hex") }, badge: true });
  stand.points.push({ at: new Date(), indexes: [stored.id], blobs: [stored.id, "view", "", "", "phone", "IT"] });
  const userId = stored.user;

  // the stats page on Free: two ranges locked, and the line's way to /pro
  await pia.page.goto(`${origin}/stats`);
  const freeStats = await settled(() => pia.page.eval<{ ranges: string[]; see: string | null }>(`({ ranges: [...document.querySelectorAll('[data-ui="stats-range"] > *')].map((e) => e.tagName.toLowerCase()),
    see: (document.querySelector('[data-ui="stats-see-pro"]') || { getAttribute: () => null }).getAttribute("href") })`), (s) => s.ranges.length === 3, 10_000);
  await pia.keys.clickOn('[data-ui="stats-see-pro"]');
  const reached = await settled(() => proSeen(pia), (s) => !!s, 10_000);
  check("on Free, the stats page's 30 and 90 days are locked, and its \"With Pro\" line's \"See Pro\" leads to /pro",
    named.ok && published.ok && JSON.stringify(freeStats.ranges) === JSON.stringify(["a", "span", "span"]) && freeStats.see === "/pro" && !!reached && (await at(pia)) === "/pro", { freeStats, where: await at(pia) });

  // ── /pro as sheet AD draws it ───────────────────────────────────────────────────────────────
  const yearly: ProSeen["every"]["items"] = [{ text: PRO.every.year, href: "/pro", current: true }, { text: PRO.every.month, href: "/pro?monthly", current: false }];
  const asDrawn = (s: ProSeen | null, phone: boolean) => !!s && s.title === PRO.title && s.lead === PRO.lead && s.card === (phone ? 343 : 640)
    && JSON.stringify(s.table) === JSON.stringify([PRO.head, ...PRO.rows]) && s.cells && s.rowName && s.free === PRO.free && s.heading === PRO.get
    && s.every.label === PRO.everyLabel && JSON.stringify(s.every.items) === JSON.stringify(yearly) && s.price === PRO.price.year && s.priceType === "24px/30px 600" && s.line === PRO.priceLine.year && s.lineMuted
    && s.go.text === PRO.go && s.go.primary && s.primaries === 1 && s.go.height === (phone ? 44 : 40) && s.go.full === phone && s.note === PRO.note && s.noteMuted && s.message === null
    && JSON.stringify(s.back) === JSON.stringify([`← ${PRO.back}`, "/account"]) && s.inside;
  const looks: Record<string, ProSeen | null> = {};
  for (const [width, dark] of [[1440, false], [1440, true], [375, false], [375, true]] as const) {
    await look(pia, width, dark);
    await pia.page.goto(`${origin}/pro`);
    const name = `${width}-${dark ? "dark" : "light"}`;
    looks[name] = await settled(() => proSeen(pia), (now, before) => !!now && JSON.stringify(now) === JSON.stringify(before), 5000);
    const footer = await pia.page.eval<LegalLinks | null>(LEGAL_LINKS_NOW);
    check(`/pro at ${width} px, ${dark ? "dark" : "light"}: its words to the letter of sheet AD; the wide card; the table of the two plans, the stats' row alone, its cells left and from the top; Yearly chosen first; the price at the title's size with its line; \"Continue to payment\" the one dark button${width === 375 ? ", the card's width" : ""}; the note; the way back to the account page and the footer; nothing off the side`,
      asDrawn(looks[name]!, width === 375) && footerAsDrawn(footer, true), { seen: looks[name], footer });
    await shot(pia, `pro-${name}.png`);
  }
  await look(pia, 1440, false);
  await pia.page.goto(`${origin}/pro`);
  await axeLooks(pia.page, "web pro", found);

  // ── Monthly and back, by the pointer and by the keyboard ────────────────────────────────────
  await pia.keys.clickOn('[data-ui="every-month"]');
  const monthly = await settled(() => proSeen(pia), (s) => s?.price === PRO.price.month, 10_000);
  await shot(pia, "pro-monthly.png");
  const k = keys(pia.page);
  await k.tabTo("every-year");
  await k.press("Enter");
  const yearAgain = await settled(async () => ({ s: await proSeen(pia), focus: await k.focused(), where: await at(pia) }), (x) => x.s?.price === PRO.price.year, 10_000);
  await k.tabTo("every-month");
  await k.press("Enter");
  const monthByKeys = await settled(async () => ({ s: await proSeen(pia), focus: await k.focused(), where: await at(pia) }), (x) => x.s?.price === PRO.price.month, 10_000);
  check("Monthly chosen by the pointer: \"€7 a month\" and its line, Monthly current, at /pro?monthly; Yearly again by the keyboard, and Monthly, the focus staying on the choice each time",
    monthly?.line === PRO.priceLine.month && monthly.every.items[1]!.current && !monthly.every.items[0]!.current && yearAgain.s?.line === PRO.priceLine.year && yearAgain.where === "/pro" && yearAgain.focus.ui === "every-year"
    && monthByKeys.s?.line === PRO.priceLine.month && monthByKeys.where === "/pro?monthly" && monthByKeys.focus.ui === "every-month",
    { monthly: monthly?.price, year: [yearAgain.where, yearAgain.focus.ui], month: [monthByKeys.where, monthByKeys.focus.ui] });

  // ── "Continue to payment", Monthly, and left without paying ────────────────────────────────
  const sentBefore = stripeSeen().length;
  const toPay = await pressGo(pia);
  const payPage = await pia.page.eval<{ title: string; buttons: string[]; fields: number }>(`({ title: (document.querySelector("h1") || {}).textContent || "", buttons: [...document.querySelectorAll("button")].map((b) => b.textContent),
    fields: document.querySelectorAll("input:not([type=hidden]), textarea, select, [contenteditable]").length })`);
  await shot(pia, "pro-stand-in-pay.png");
  const asked = stripeSeen().slice(sentBefore);
  const made = asked.find((s) => s.method === "POST" && s.path === "/stripe/v1/checkout/sessions");
  const form = new URLSearchParams(made?.body ?? "");
  check("\"Continue to payment\" reaches the stand-in's payment page, which says what it is and has buttons and no field; Stripe was asked for the monthly price and then the page: a subscription of that price once, Stripe Tax on, the account's id as the reference, its address, the ways back, the pinned version and a key for the press",
    toPay.pay && originOf(toPay.where) === stand.origin && payPage.title === "A stand-in for Stripe's payment page, for local checks" && payPage.fields === 0 && payPage.buttons.length === 3
    && JSON.stringify(asked.map((s) => `${s.method} ${s.path.replace(/\/(price|cs)_[A-Za-z0-9_]+$/, "/$1")}`)) === JSON.stringify(["GET /stripe/v1/prices/price", "POST /stripe/v1/checkout/sessions"])
    && form.get("mode") === "subscription" && form.get("line_items[0][price]") === here.env.SCENA_STRIPE_PRICE_MONTH && form.get("line_items[0][quantity]") === "1" && form.get("automatic_tax[enabled]") === "true"
    && form.get("client_reference_id") === userId && form.get("customer_email") === piaAddress && form.get("success_url") === `${origin}/account?checkout={CHECKOUT_SESSION_ID}` && form.get("cancel_url") === `${origin}/pro?monthly`
    && asked.every((s) => s.headers["stripe-version"] === "2026-11-18.endive") && /^checkout-/.test(made?.headers["idempotency-key"] ?? ""),
    { toPay, payPage, asked: asked.map((s) => `${s.method} ${s.path}`), form: [...form.keys()] });
  await onPayPage(pia, "leave");
  const left = await settled(() => proSeen(pia), (s) => !!s, 10_000);
  check("left without paying: /pro as it was, Monthly still chosen, and no message", (await at(pia)) === "/pro?monthly" && left?.price === PRO.price.month && left.message === null, { where: await at(pia), message: left?.message });

  // ── Stripe failing, and never answering ─────────────────────────────────────────────────────
  stand.fail.stripe = 503;
  const failed = await pressGo(pia);
  const failedSeen = await settled(() => proSeen(pia), (s) => !!s?.message, 10_000);
  await shot(pia, "pro-failed.png");
  await axeLooks(pia.page, "web pro failed", found);
  stand.fail.stripe = "hang";
  await pia.page.goto(`${origin}/pro`);
  const hangFrom = Date.now();
  const hung = await pressGo(pia);
  const hungSeen = await settled(() => proSeen(pia), (s) => !!s?.message, 10_000), hungMs = Date.now() - hangFrom;
  // the account page's way back, read while Stripe never answers: drawn in its few seconds, as it would be without the answer
  const returnFrom = Date.now();
  await pia.page.goto(`${origin}/account?checkout=cs_test_${"0".repeat(24)}`);
  const unread = await settled(() => planSeen(pia), (s) => !!s, 15_000), returnMs = Date.now() - returnFrom;
  stand.fail.stripe = undefined;
  check("Stripe failing, and never answering: \"Continue to payment\" comes back to /pro with \"Payments could not be reached just now, so nothing was charged. Try again in a moment.\", as a problem, the choice kept; never answering, within its few seconds; and the account page, read on the way back while Stripe never answers, is drawn as it would be without the answer, saying nothing",
    !failed.pay && failed.where.endsWith("/pro?monthly&failed") && failedSeen?.message?.text === PRO.unreached && failedSeen.message.kind === "problem" && failedSeen.price === PRO.price.month
    && !hung.pay && hung.where.endsWith("/pro?failed") && hungSeen?.message?.text === PRO.unreached && hungMs < 15_000 && unread?.tally === PLAN.free && unread.message === null && returnMs < 15_000,
    { failed: failed.where, message: failedSeen?.message, hung: hung.where, hungMs, returnMs, unread: unread?.tally });

  // ── paid, and Stripe has not said so yet ──────────────────────────────────────────────────────
  await pia.page.goto(`${origin}/pro`);
  await pressGo(pia);
  await onPayPage(pia, "later");
  const confirming = await settled(() => planSeen(pia), (s) => !!s?.message, 10_000);
  await shot(pia, "account-plan-confirming.png");
  await axeLooks(pia.page, "web account confirming", found);
  // item 21: the subscription is written as Stripe says it, waiting for its first payment, so that Stripe's events find it and no
  // second payment is offered beside it: /pro leads to the account page, which says it again; then it expires at Stripe (23 hours on),
  // which Stripe's event says, and the account is on plain Free with /pro again
  const [waiting] = await h.sql<{ status: string; subscription: string }[]>`select status::text, stripe_subscription_id as subscription from subscriptions where user_id = ${userId}`;
  await pia.page.goto(`${origin}/pro`);
  const heldBack = await settled(() => at(pia), (w) => w === "/account", 10_000);
  const said = await settled(() => planSeen(pia), (s) => !!s, 10_000);
  if (waiting) {
    Object.assign(stand.stripe.subscriptions.get(waiting.subscription)!, { status: "incomplete_expired" });
    await stand.stripe.send("customer.subscription.updated", waiting.subscription);
  }
  const [expired] = await h.sql<{ status: string }[]>`select status::text from subscriptions where user_id = ${userId}`;
  check("paid with the payment not yet confirmed: back at the account page, \"Your payment is being confirmed. Reload this page in a moment.\" as news, and \"Your plan\" Free; its subscription written waiting for its payment, /pro leading to the account page, which says it again; expired at Stripe, plain Free",
    confirming?.message?.text === PLAN.confirming && confirming.message.kind === "news" && confirming.tally === PLAN.free && waiting?.status === "incomplete"
    && heldBack === "/account" && said?.message?.text === PLAN.confirming && said.tally === PLAN.free && JSON.stringify(said.buttons) === "[]" && expired?.status === "incomplete_expired",
    { confirming, waiting, heldBack, said, expired });

  // ── paid ───────────────────────────────────────────────────────────────────────────────────────
  await pia.page.goto(`${origin}/pro`);
  await pressGo(pia);
  const paidAt = await onPayPage(pia, "pay");
  const paid = await settled(() => planSeen(pia), (s) => !!s?.message, 10_000);
  await shot(pia, "account-plan-pro.png");
  await axeLooks(pia.page, "web account pro", found);
  const [row1] = await h.sql<{ customer: string; subscription: string; every: string; status: string; ends: number; cancelling: boolean }[]>`
    select stripe_customer_id as customer, stripe_subscription_id as subscription, every::text, status::text, (extract(epoch from current_period_end) * 1000)::float8 as ends, cancel_at_period_end as cancelling from subscriptions where user_id = ${userId}`;
  const sub = row1 && { ...row1, ends: new Date(row1.ends) };
  const renews = sub ? day(sub.ends) : "";
  const proLines = [PLAN.title, PLAN.pro, PRO.price.year, PLAN.renews(renews), PLAN.billing, PLAN.billingNote];
  await pia.page.goto(paidAt);
  const reloaded = await settled(() => planSeen(pia), (s) => !!s, 10_000);
  const entries = async () => (await h.sql<{ action: string; meta: unknown }[]>`select action, meta from audit_log where user_id = ${userId} and action like 'plan.%' order by id`).map((e) => `${e.action} ${JSON.stringify(e.meta)}`);
  check("paid: back at the account page, \"You are on Pro. Thank you.\" as news, once (the same address again says nothing); \"Your plan\" Pro, \"€60 a year\", \"Renews on\" the day the stand-in's year ends, \"Billing and cancelling\" and its note; the deletion's sentence says Pro ends with it; the row Stripe's, its start recorded",
    paid?.message?.text === PLAN.thanks && paid.message.kind === "news" && JSON.stringify(paid.lines) === JSON.stringify(proLines) && paid.remove.includes("Pro ends at once, and nothing more is charged.") && paid.inside
    && reloaded?.message === null && JSON.stringify(reloaded.lines) === JSON.stringify(proLines) && !!sub && sub.every === "year" && sub.status === "active" && !sub.cancelling
    && stand.stripe.subscriptions.get(sub.subscription)?.customer === sub.customer && JSON.stringify(await entries()) === JSON.stringify(['plan.start {"every":"year"}']),
    { paid, reloaded: reloaded?.message, sub, entries: await entries() });
  for (const [width, dark] of [[375, false], [1440, true]] as const) {
    await look(pia, width, dark);
    await pia.page.goto(`${origin}/account`);
    const s = await settled(() => planSeen(pia), (now, before) => !!now && JSON.stringify(now) === JSON.stringify(before), 5000);
    check(`the account page on Pro at ${width} px, ${dark ? "dark" : "light"}: "Your plan" as drawn, nothing off the side`, JSON.stringify(s?.lines) === JSON.stringify(proLines) && !!s?.inside, s);
    await shot(pia, `account-plan-pro-${width}-${dark ? "dark" : "light"}.png`);
  }
  await look(pia, 1440, false);
  // /pro now leads to the account page; the stats page has its three ranges
  await pia.page.goto(`${origin}/pro`);
  const proLeads = await settled(() => at(pia), (w) => w === "/account", 10_000);
  await pia.page.goto(`${origin}/stats`);
  const proStats = await settled(() => pia.page.eval<{ ranges: string[]; line: boolean }>(`({ ranges: [...document.querySelectorAll('[data-ui="stats-range"] > *')].map((e) => e.tagName.toLowerCase() + " " + e.textContent),
    line: !!document.querySelector('[data-ui="stats-pro"]') })`), (s) => s.ranges.length === 3, 10_000);
  check("on Pro, /pro leads to the account page, and the stats page has its three ranges, each a link, and no \"With Pro\" line",
    proLeads === "/account" && JSON.stringify(proStats.ranges) === JSON.stringify([7, 30, 90].map((d) => `a ${STATS.range(d as 7)}`)) && !proStats.line, { proLeads, proStats });

  // ── Stripe's billing page: cancelled, and taken back ───────────────────────────────────────
  const billing = async (button: "cancel" | "resume") => {
    await pia.page.goto(`${origin}/account`);
    await pia.keys.clickOn('[data-ui="plan-billing"]');
    await settled(() => pia.page.eval<boolean>(`!!document.querySelector('button[value="back"]')`).catch(() => false), (b) => b, 15_000);
    const page = await pia.page.eval<{ title: string; buttons: string[] }>(`({ title: (document.querySelector("h1") || {}).textContent || "", buttons: [...document.querySelectorAll("button")].map((b) => b.value) })`);
    if (button === "cancel") await shot(pia, "pro-stand-in-billing.png");
    await pia.keys.clickOn(`button[value="${button}"]`);
    await settled(() => pia.page.eval<string[]>(`[...document.querySelectorAll("button")].map((b) => b.value)`).catch((): string[] => []), (b) => b.includes(button === "cancel" ? "resume" : "cancel"), 10_000);
    await pia.keys.clickOn('button[value="back"]');
    await settled(() => at(pia), (w) => w === "/account?billing", 10_000);
    return { page, seen: await settled(() => planSeen(pia), (s) => !!s, 10_000) };
  };
  const portalFrom = stripeSeen().length;
  const cancelled = await billing("cancel");
  await shot(pia, "account-plan-cancelled.png");
  await axeLooks(pia.page, "web account cancelled", found);
  const portal = stripeSeen().slice(portalFrom).find((s) => s.path === "/stripe/v1/billing_portal/sessions");
  check("\"Billing and cancelling\" opens the stand-in's billing page for the account's customer, back to the account page; cancelled there and back: the tally \"Pro until\" the day, the drawn sentence and \"Billing and cancelling\"; the row cancelling, its cancellation recorded",
    cancelled.page.title === "A stand-in for Stripe's billing page, for local checks" && JSON.stringify(cancelled.page.buttons) === JSON.stringify(["cancel", "back"])
    && new URLSearchParams(portal?.body ?? "").get("customer") === sub?.customer && new URLSearchParams(portal?.body ?? "").get("return_url") === `${origin}/account?billing`
    && JSON.stringify(cancelled.seen?.lines) === JSON.stringify([PLAN.title, PLAN.until(renews), PLAN.cancelled(renews), PLAN.billing]) && cancelled.seen?.message === null
    && (await h.sql<{ c: boolean }[]>`select cancel_at_period_end as c from subscriptions where user_id = ${userId}`)[0]?.c === true && (await entries()).at(-1) === `plan.cancel {"until":"${sub?.ends.toISOString().slice(0, 10)}"}`,
    { page: cancelled.page, seen: cancelled.seen, entries: await entries() });
  const resumed = await billing("resume");
  check("taken back at the billing page: \"Your plan\" Pro again, renewing; the row renewing, its taking back recorded",
    JSON.stringify(resumed.seen?.lines) === JSON.stringify(proLines) && (await h.sql<{ c: boolean }[]>`select cancel_at_period_end as c from subscriptions where user_id = ${userId}`)[0]?.c === false
    && (await entries()).at(-1) === "plan.resume {}", { seen: resumed.seen, entries: await entries() });

  // ── an old payment page's address, its subscription ended since ─────────────────────────────
  // The first subscription (A) ends at Stripe, as a cancellation does at its period's end, and the way
  // back from the billing page reads it: Free. Pro is bought again (B), for the same customer. Then
  // the first payment page's way back is opened again, as from the browser's history.
  const rowNow = async () => (await h.sql<{ subscription: string; customer: string; status: string; ends: number }[]>`
    select stripe_subscription_id as subscription, stripe_customer_id as customer, status::text, (extract(epoch from current_period_end) * 1000)::float8 as ends from subscriptions where user_id = ${userId}`)[0];
  const firstPage = new URL(paidAt).searchParams.get("checkout")!;
  Object.assign(stand.stripe.subscriptions.get(sub!.subscription)!, { status: "canceled", cancel_at_period_end: false, canceled_at: Math.floor(Date.now() / 1000) });
  await pia.page.goto(`${origin}/account?billing`);
  const ended = await settled(() => planSeen(pia), (s) => !!s, 10_000);
  await pia.page.goto(`${origin}/pro`);
  const pagesBefore = stand.stripe.sessions.size;
  await pressGo(pia);
  await onPayPage(pia, "pay");
  const again = await settled(() => planSeen(pia), (s) => !!s?.message, 10_000);
  const B = await rowNow();
  await pia.page.goto(`${origin}/account?checkout=${firstPage}`);
  const oldPage = await settled(() => planSeen(pia), (s) => !!s, 10_000);
  const afterOld = await rowNow();
  check("bought (A), ended, bought again (B) for the same customer; then A's payment page's address opened again: nothing changes and nothing is said, the account still on Pro with B in its row",
    ended?.tally === PLAN.free && again?.message?.text === PLAN.thanks && !!B && B.subscription !== sub!.subscription && B.customer === sub!.customer && stand.stripe.sessions.size === pagesBefore + 1
    && oldPage?.tally === PLAN.pro && oldPage.message === null && afterOld?.subscription === B.subscription && afterOld.status === "active",
    { ended: ended?.tally, again: again?.message, B, oldPage: [oldPage?.tally, oldPage?.message], afterOld });

  // ── a renewal nothing has read: the row's end put in the past, the stand-in's subscription still active, its end ahead ─
  await h.sql`update subscriptions set current_period_end = now() - interval '1 day' where user_id = ${userId}`;
  await pia.page.goto(`${origin}/account`);
  const lapsed = await settled(() => planSeen(pia), (s) => !!s, 10_000);
  await pia.page.goto(`${origin}/pro`);
  const offered = await settled(() => proSeen(pia), (s) => !!s, 10_000);
  const pagesThen = stand.stripe.sessions.size, askedThen = stripeSeen().length;
  await pia.keys.clickOn('[data-ui="pro-go"]');
  const backTo = await settled(() => at(pia), (w) => w === "/account", 15_000);
  const renewedSeen = await settled(() => planSeen(pia), (s) => !!s, 10_000);
  const renewed = await rowNow();
  const askedNow = stripeSeen().slice(askedThen).map((s) => `${s.method} ${s.path}`);
  check("a renewal nothing has read (the row past its end, the subscription active at Stripe): Free by the row on the account page, and /pro offering Pro; \"Continue to payment\" reads the subscription again, writes it with its end moved on, and leads to the account page on Pro, no payment page made",
    lapsed?.tally === PLAN.free && !!offered && backTo === "/account" && renewedSeen?.tally === PLAN.pro && !!renewed && renewed.subscription === B!.subscription && renewed.ends > Date.now()
    && stand.stripe.sessions.size === pagesThen && JSON.stringify(askedNow) === JSON.stringify([`GET /stripe/v1/subscriptions/${B!.subscription}`]),
    { lapsed: lapsed?.tally, backTo, renewed: renewedSeen?.tally, row: renewed, askedNow });

  // ── another account, Bob: signed out, /pro asks for sign-in and comes back ──────────────────
  const bob = await h.counted(), bobAddress = h.newAddress("pro-b");
  await listen(bob);
  await bob.page.goto(`${origin}/pro`);
  const toSignIn = await settled(() => at(bob), (w) => w.startsWith("/sign-in"), 10_000);
  await settled(() => bob.page.eval<boolean>(`!!document.querySelector('[data-ui="email-form"] #email')`), (ok) => ok, 10_000);
  await bob.keys.typeInto("#email", bobAddress);
  const mail = await h.nextCode(bobAddress);
  await bob.keys.pressEnter();
  await settled(() => bob.page.eval<boolean>(`!!document.querySelector('[data-ui="code-form"] #code')`), (ok) => ok, 10_000);
  const code = await mail.code();
  await bob.page.eval(`document.getElementById("code").focus()`);
  await bob.page.send("Input.insertText", { text: code ?? "000000" });
  await bob.keys.pressEnter();
  const cameBack = await settled(() => at(bob), (w) => w === "/pro", 15_000);
  check("signed out, /pro sends the visitor to sign in, and signed in they come back to /pro", toSignIn === "/sign-in?next=%2Fpro" && cameBack === "/pro" && !!(await proSeen(bob)), { toSignIn, cameBack });

  // someone else's payment page's id in the address: asked about, refused by its reference, nothing written or said
  const piasSession = [...stand.stripe.sessions.values()].find((s) => s.client_reference_id === userId && s.payment_status === "paid")!;
  const askedBefore = stripeSeen().length;
  await bob.page.goto(`${origin}/account?checkout=${piasSession.id}`);
  const notBobs = await settled(() => planSeen(bob), (s) => !!s, 10_000);
  const bobId = (await h.sql<{ id: string }[]>`select id::text from users where email = ${bobAddress}`)[0]?.id;
  check("someone else's payment page's id in the address (Pia's, paid): Stripe asked, and nothing changes and nothing is said: Bob on Free, no row of his",
    notBobs?.tally === PLAN.free && notBobs.message === null && stripeSeen().slice(askedBefore).some((s) => s.path === `/stripe/v1/checkout/sessions/${piasSession.id}`)
    && (await h.sql`select 1 from subscriptions where user_id = ${bobId ?? null}`).length === 0, { notBobs, bobId });

  // without JavaScript: the choice by its links, and the way to the payment page, which a form may lead to (csp.ts)
  await bob.page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await bob.page.goto(`${origin}/pro`);
  await bob.keys.clickOn('[data-ui="every-month"]');
  const noScript = await settled(() => proSeen(bob), (s) => s?.price === PRO.price.month, 10_000);
  const noScriptPay = await pressGo(bob);
  await onPayPage(bob, "leave");
  const noScriptBack = await at(bob);
  await bob.page.send("Emulation.setScriptExecutionDisabled", { value: false });
  check("without JavaScript: Monthly by its link, its price and line; \"Continue to payment\" reaching the stand-in's payment page, and left, back at /pro?monthly",
    noScript?.line === PRO.priceLine.month && noScript.every.items[1]!.current && noScriptPay.pay && originOf(noScriptPay.where) === stand.origin && noScriptBack === proPath("month"),
    { price: noScript?.price, pay: noScriptPay, back: noScriptBack });

  // ── the pages by the keyboard alone ─────────────────────────────────────────────────────────
  await bob.page.goto(`${origin}/pro`);
  const proWalk = await keys(bob.page).walk();
  await pia.page.goto(`${origin}/account`);
  const accountWalk = await keys(pia.page).walk();
  check("/pro and the account page on Pro by the keyboard alone: every control named and showing the focus, the choice, \"Continue to payment\" and \"Billing and cancelling\" among them",
    unclear(proWalk).length === 0 && ["every-year", "every-month", "pro-go"].every((u) => proWalk.some((f) => f.ui === u)) && unclear(accountWalk).length === 0 && accountWalk.some((f) => f.ui === "plan-billing"),
    { pro: proWalk.map((f) => f.ui || f.tag), unclear: [...unclear(proWalk), ...unclear(accountWalk)] });

  // ── Pia's account, on Pro, deleted: Stripe failing first ──────────────────────────────────
  await pia.page.goto(`${origin}/account?delete`);
  await settled(() => pia.page.eval<boolean>(`!!document.getElementById("delete-email")`), (ok) => ok, 10_000);
  stand.fail.stripe = 503;
  await pia.keys.typeInto("#delete-email", piaAddress);
  await pia.keys.clickOn('[data-ui="delete-go"]');
  const stopped = await settled(() => pia.page.eval<string>(`(document.querySelector('[data-ui="delete-form"] [data-ui="message"]') || {}).textContent || ""`), (t) => !!t, 20_000);
  stand.fail.stripe = undefined;
  const stillThere = { user: (await h.sql`select 1 from users where id = ${userId} and deleted_at is null`).length, row: (await h.sql`select 1 from subscriptions where user_id = ${userId}`).length, customer: stand.stripe.customers.get(sub!.customer)?.deleted };
  check("an account on Pro deleted while Stripe does not answer: the deletion stops unfinished, said; the account, its row and its customer as they were, nobody charged by an account that no longer exists",
    stopped === DELETE.unfinished && stillThere.user === 1 && stillThere.row === 1 && stillThere.customer === undefined && stand.stripe.subscriptions.get(B!.subscription)?.status === "active", { stopped, stillThere });
  await pia.keys.clickOn('[data-ui="delete-go"]');
  const gone = await settled(() => pia.page.eval<boolean>(`!!document.querySelector('[data-ui="deleted-title"]')`).catch(() => false), (d) => d, 20_000);
  check("asked again: deleted, its customer deleted at the stand-in first and its subscription cancelled at once, its row and its account gone",
    gone && stand.stripe.customers.get(sub!.customer)?.deleted === true && stand.stripe.subscriptions.get(B!.subscription)?.status === "canceled"
    && (await h.sql`select 1 from subscriptions where user_id = ${userId} union all select 1 from users where id = ${userId}`).length === 0,
    { gone, customer: stand.stripe.customers.get(sub!.customer), status: stand.stripe.subscriptions.get(B!.subscription)?.status });

  // ── money and the key ──────────────────────────────────────────────────────────────────────
  const browsers = [...pia.page.requests, ...bob.page.requests];
  const stripeHosts = browsers.filter((u) => /(^|\.)stripe\.com$/.test(new URL(u).hostname));
  check("nothing went to Stripe: the server's billing names the stand-in, which answered every request it made; no browser asked any of Stripe's hosts; and nothing the stand-in was sent, nor anything the app sent a browser, holds the key",
    originOf(here.env.SCENA_STRIPE_URL!) === stand.origin && stripeSeen().length > 0 && stripeHosts.length === 0 && !JSON.stringify(stand.seen).includes(key)
    && received.length > 20 && !received.some((b) => b.includes(key)) && !browsers.some((u) => u.includes(key)),
    { stripeHosts, asked: stripeSeen().length, received: received.length });

  check("axe finds nothing on /pro (and with its problem said), nor on the account page on Pro with its news, cancelled, and paid with the payment not yet confirmed, at 1440 and 375 px, light and dark", Object.keys(found).length === 0, found);
  const logged = h.errors();
  check("no error logged while Pro was bought, cancelled, taken back and its account deleted", logged.length === 0, logged.join(" | ").slice(0, 600));
  await h.done();
}
