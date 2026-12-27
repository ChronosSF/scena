// The checks of tools/verify-web.ts for a domain of the owner's own (item 22, issue 38, sheet AF;
// docs/adr/0023-domains.md), against the local stack, the edge Worker in workerd, its KV and R2, and
// the local stand-ins for Cloudflare's custom hostnames, Stripe and Resend (tools/outside.ts). No
// Cloudflare account exists: the server is pointed at the stand-in (SCENA_CLOUDFLARE_API_URL), and
// nothing a browser or the server sends reaches Cloudflare. A made-up name reaches the local Worker
// as a browser asks for it: Chrome's requests for it are answered, through the DevTools protocol,
// with the Worker's own answer to a request with that Host, nothing looked up and nothing sent out.
// Checks wait for state, never for time.
//
// In order: Eve publishes on Free, whose account page has no section and whose "Your plan" and /pro
// say what Pro adds; on Pro, the empty section; names refused, each with the sheet's sentence (not a
// domain name, Scena's own, one held for a deleted account, Cloudflare not answering); connected: the
// record, Copy for both rows, the note and the two lines, the domain's pointer written at once; the
// record found while the page is open (it asks again by itself), then "Check now" and live, with the
// page served at the domain by the Worker and opened there in Chrome; unpublished and taken down,
// the domain showing what the address shows; the dialog after Publish handing over the domain;
// "Remove domain" asked once more, by the keyboard (and kept), and by the pointer, then the page gone
// from the domain and the name refused to Fay; connected again at once; "Check now" and "Remove
// domain" without JavaScript; connected again and live, Pro ended at Stripe: the 14 days' state, the
// email once, a Connect from a page opened on Pro refused; the nightly job after the 14 days:
// disconnected; back on Pro: "Connect again"; the account deleted with its domain; 375 px and dark,
// axe on each state; nothing a browser was sent holding the domains' token, nothing asked of
// Cloudflare's hosts, and no error logged in a browser.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { changeHandle, noteSubscription, takePageDown, unpublishPage } from "@scena/db";
import { hostKey, handleKey } from "../apps/edge/src/contract.ts";
import { at } from "../apps/web/address/messages.ts";
import { ACCOUNT } from "../apps/web/account/messages.ts";
import { domainEndsEmail, PLAN, PRO } from "../apps/web/billing/messages.ts";
import { DOMAIN, KEPT_DAYS } from "../apps/web/domains/messages.ts";
import { partsOf } from "../apps/web/domains/name.ts";
import { dayOf } from "../apps/web/drafts/messages.ts";
import { teller } from "../apps/web/publishing/edge.ts";
import { LIVE } from "../apps/web/publishing/messages.ts";
import { axeLooks, keys, LOOKS, look, type AxeFinding } from "./a11y.ts";
import { accountPeople } from "./autosave-checks.ts";
import { CLIPBOARD_HERE, originOf, settled } from "./checks.ts";
import type { Page } from "./cdp.ts";
import { liveCardPath } from "../apps/web/publishing/answer.ts";
import { BESIDE, pressCopyBeside, type Beside } from "./account-checks.ts";
import { publishingPeople, SENT_NOW, type PipelineRun, type Sent } from "./pipeline-checks.ts";

const DAY = 86_400_000;
const FIELD = '[data-ui="address-dialog"] input[name="address"]';

/** "Your own domain" as a person sees it: its state, heading and tally, its problem, the record, the note, the two lines, its buttons and link, the field, and whether it fits. */
interface Seen {
  state: string; heading: string; tally: string | null; problem: string | null; lead: string[]; record: { type: string; name: string; target: string } | null; note: string | null;
  steps: { text: string; done: boolean }[]; buttons: string[]; link: { href: string; text: string } | null; since: string | null;
  field: { value: string; placeholder: string; invalid: string | null; message: string | null; hint: string | null; focused: boolean } | null; inside: boolean;
}
const SECTION_NOW = `(() => { const s = document.querySelector('[data-ui="account-domain"]'); if (!s) return null;
  const t = (sel) => { const e = s.querySelector(sel); return e ? e.textContent : null; }, i = s.querySelector("#domain-name"), r = s.querySelector('[data-ui="domain-record"]'), a = s.querySelector('[data-ui="domain-address"]');
  return { state: s.dataset.state, heading: s.querySelector("h2").textContent, tally: t('[data-ui="domain-tally"]'), problem: t(".message"),
    lead: [...s.querySelectorAll("p")].filter((p) => !p.closest(".field, [data-ui=domain-steps], [data-ui=message]") && !p.classList.contains("message") && !p.dataset.ui).map((p) => p.textContent),
    record: r ? { type: r.querySelector('[data-ui="record-type"]').textContent, name: r.querySelector('[data-ui="record-name"]').textContent, target: r.querySelector('[data-ui="record-target"]').textContent } : null,
    note: t('[data-ui="domain-note"]'), steps: [...s.querySelectorAll('[data-ui="domain-steps"] p')].map((p) => ({ text: p.textContent, done: p.className !== "" })),
    buttons: [...s.querySelectorAll(".btn")].filter((b) => !b.closest('[data-ui="domain-record"]') && b.dataset.ui !== "domain-copy").map((b) => b.textContent), link: a ? { href: a.getAttribute("href"), text: a.textContent } : null,
    since: t('[data-ui="domain-since"]'),
    field: i ? { value: i.value, placeholder: i.placeholder, invalid: i.getAttribute("aria-invalid"), message: t(".field-msg"), hint: t(".field-hint"), focused: document.activeElement === i } : null,
    inside: document.documentElement.scrollWidth <= innerWidth && [...s.querySelectorAll("*")].every((e) => e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).overflowX !== "visible" || e.getBoundingClientRect().right <= innerWidth) }; })()`;

export async function domainChecks({ chrome, origin, stack, check, out, here, secret }: PipelineRun & { secret: string }): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  type Person = Awaited<ReturnType<typeof h.person>>;
  const { publishNow, closeShown, fillLinks } = publishingPeople(h, here, chrome);
  const stand = here.stand, token = here.env.SCENA_DOMAINS_API_TOKEN!, target = here.env.SCENA_DOMAINS_TARGET!;
  const evidence = join(out, "item-22-evidence");
  mkdirSync(evidence, { recursive: true });
  const found: Record<string, AxeFinding[]> = {};
  const run = Date.now().toString(36);
  const seen = (p: Person) => p.page.eval<Seen | null>(SECTION_NOW);
  const at_ = (p: Person) => p.page.eval<string>(`location.pathname + location.search`).catch(() => "");
  const shot = async (p: Person, name: string) => { await p.page.send("Page.bringToFront"); writeFileSync(join(evidence, name), await p.page.screenshot()); };
  /** The account page, read once `ok` holds of the section (or of its absence). */
  const toAccount = async (p: Person, ok: (s: Seen | null) => boolean = (s) => !!s) => { await p.page.goto(`${origin}/account`); return settled(() => seen(p), ok, 10_000); };
  const pointer = async (key: string) => JSON.parse((await here.edge.bindings.POINTERS.get(key)) ?? "null") as { pageId: string; revisionId: string | null } | null;
  const rowOf = async (hostname: string) => (await h.sql<{ page: string | null; cloudflare: string | null; held: number | null; disconnect: number | null; status: string | null }[]>`
    select page_id::text as page, cloudflare_id as cloudflare, (extract(epoch from held_until) * 1000)::float8 as held, (extract(epoch from disconnect_at) * 1000)::float8 as disconnect, status from domains where hostname = ${hostname}`)[0] ?? null;
  const asked = (hostname: string) => stand.seen.filter((s) => s.service === "domains" && (s.body.includes(hostname) || s.query.includes(hostname)));
  /** Everything the app sent these checks' browsers, to be searched for the token. */
  const received: string[] = [];
  const listen = async (p: Person) => {
    await p.page.send("Network.enable");
    p.page.on("Network.loadingFinished", (e: { requestId: string }) => {
      void p.page.send("Network.getResponseBody", { requestId: e.requestId }).then((b: { body: string; base64Encoded: boolean }) => { received.push(b.base64Encoded ? Buffer.from(b.body, "base64").toString("utf8") : b.body); }).catch(() => {});
    });
  };
  /** Types `name` into the field and presses Connect: the section once it has answered. */
  const connect = async (p: Person, name: string, done: (s: Seen | null) => boolean) => {
    await p.keys.typeInto("#domain-name", name);
    await p.keys.clickOn('[data-ui="domain-connect"]');
    return settled(() => seen(p), done, 15_000);
  };
  /**
   * Presses a control of the account page once it stands still (stillCenter, checks.ts), for a press that
   * follows a change of the window (look). The page is looked at with reduced motion, where the theme gives
   * every property a transition of 1 ms: grown from a phone's width, the card has the phone's padding until
   * the next frame, and its controls then move 12 px left and 24 px down. A press in between lands beside.
   */
  const press = async (p: Person, selector: string) => { await p.keys.stillCenter(selector, 5000); await p.keys.clickOn(selector); };
  /** "Check now", pressed, once the tally says `tally`. */
  const checkNow = async (p: Person, tally: string) => { await press(p, '[data-ui="domain-check"]'); return settled(() => seen(p), (s) => s?.tally === tally, 15_000); };
  /** Pays for Pro at the stand-in's payment page, from /pro: the events answered. */
  const pay = async (p: Person) => {
    await p.page.goto(`${origin}/pro`);
    await settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="pro-go"]')`), (ok) => ok, 10_000);
    await p.keys.clickOn('[data-ui="pro-go"]');
    const where = await settled(() => p.page.eval<string>(`location.href`).catch(() => ""), (u) => originOf(u) === stand.origin && new URL(u).pathname.startsWith("/stripe/pay/"), 20_000);
    const from = stand.stripe.events.length;
    await stand.stripe.settle(new URL(where).pathname.split("/").at(-1)!, "pay");
    await settled(() => Promise.resolve(stand.stripe.events.slice(from).map((e) => e.answer)), (a) => a.length > 0 && a.every((x) => typeof x === "number"), 20_000);
  };
  /** A page opened at the domain in Chrome, as a visitor opens it: each request to the name answered by the Worker with that Host. */
  async function visitDomain(name: string) {
    const context = await chrome.newContext();
    const page: Page = await chrome.newPage(context);
    const off = page.on("Fetch.requestPaused", (e: { requestId: string; request: { url: string; method: string; headers: Record<string, string>; postData?: string } }) => {
      const u = new URL(e.request.url);
      void here.ask(u.pathname + u.search, { method: e.request.method, host: name, headers: { "user-agent": e.request.headers["User-Agent"] ?? "" }, body: e.request.postData }).then((a) => page.send("Fetch.fulfillRequest", {
        requestId: e.requestId, responseCode: a.status, body: a.body.toString("base64"),
        responseHeaders: Object.entries(a.headers).filter(([k]) => !/^(content-length|transfer-encoding|connection|keep-alive)$/.test(k)).map(([n, value]) => ({ name: n, value })),
      })).catch(() => {});
    });
    await page.send("Fetch.enable", { patterns: [{ urlPattern: `https://${name}/*`, requestStage: "Request" }] });
    await page.send("Page.navigate", { url: `https://${name}/` });
    const shown = await settled(() => page.call<{ ready: boolean; title: string; boil: string }>(`() => ({ ready: document.readyState === "complete", title: document.title, boil: document.documentElement.dataset.boil || "" })`).catch(() => ({ ready: false, title: "", boil: "" })),
      (s) => s.ready && !!s.boil, 15_000);
    off();
    await chrome.closeContext(context);
    return shown;
  }
  const nightly = async () => (await (await fetch(`${origin}/nightly`, { headers: { "user-agent": "vercel-cron/1.0", authorization: `Bearer ${secret}` } })).json()) as { domains?: { disconnected: number } };

  // ── Eve, on Free, her page published from the studio ───────────────────────────────────────
  const eve = await h.counted(), eveAddress = h.newAddress("dom-eve"), handle = `dom-${run}`;
  await listen(eve);
  await h.toStudio(eve);
  await h.chooseDesk(eve);
  await h.signIn(eve, eveAddress);
  await fillLinks(eve);
  await settled(async () => (await h.pageOf(eveAddress))?.draft.links.shop?.url, (u) => !!u, 10_000);
  await h.indicatorAt(eve, "saved");
  await eve.keys.clickOn('[data-ui="publish"]');
  await settled(() => eve.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (o) => o, 10_000);
  await eve.keys.typeInto(FIELD, handle);
  await settled(() => eve.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
  await eve.keys.clickOn('[data-ui="address-take"]');
  await settled(() => eve.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="live-done"]')`), (o) => o, 15_000);
  await closeShown(eve);
  const eveStored = await h.stored(eveAddress), userId = eveStored.user;
  const pageId = (await h.sql<{ id: string }[]>`select id::text from pages where user_id = ${userId}`)[0]!.id;

  const onFree = await toAccount(eve, (s) => s === null);
  const freePlan = await eve.page.eval<string>(`document.querySelector('[data-ui="account-plan"]').innerText`);
  await eve.page.goto(`${origin}/pro`);
  const proTable = await settled(() => eve.page.eval<string[][]>(`[...document.querySelectorAll("table tr")].map((r) => [...r.children].map((c) => c.textContent))`), (rows) => rows.length > 3, 10_000);
  check("on Free the account page has no \"Your own domain\"; \"Your plan\" says sheet AD's sentence whole, and /pro's table has its third row, \"Address\", \"scena.example/pia\", \"Your own domain too\"",
    onFree === null && freePlan.includes(PLAN.freeText) && JSON.stringify(proTable.at(-1)) === JSON.stringify(PRO.rows[2]) && PRO.rows[2]![0] === "Address" && PRO.rows[2]![2] === "Your own domain too", { onFree, proTable });

  // ── on Pro: the empty section, and the names it will not take ───────────────────────────────
  await pay(eve);
  const empty = await toAccount(eve, (s) => s?.state === "empty");
  const order = await eve.page.eval<string[]>(`[...document.querySelectorAll("section")].map((s) => s.dataset.ui)`);
  check("on Pro, between \"Your page\" and \"Your plan\": \"Your own domain\", \"Show your page at a name of your own.\", the field \"Domain\" (links.yourname.com) with Connect beside it, and the hint",
    !!empty && empty.heading === DOMAIN.title && empty.tally === null && JSON.stringify(empty.lead) === JSON.stringify([DOMAIN.lead]) && empty.field?.placeholder === DOMAIN.placeholder && empty.field.hint === DOMAIN.hint
    && JSON.stringify(empty.buttons) === JSON.stringify([DOMAIN.connect]) && JSON.stringify(order.slice(0, 3)) === JSON.stringify(["account-page", "account-domain", "account-plan"]), { empty, order });
  await shot(eve, "account-domain-empty.png");
  await axeLooks(eve.page, "web account domain empty", found);
  await look(eve.page, LOOKS[0]);

  const askedBefore = stand.seen.filter((s) => s.service === "domains").length;
  const invalid = await connect(eve, "links.yourname.com/pia", (s) => !!s?.field?.message);
  const ours = await connect(eve, `${handle}.scena.example`, (s) => s?.field?.message === DOMAIN.ours);
  const heldName = `links.held-${run}.com`;
  await h.sql`insert into domains (hostname, page_id, held_until) values (${heldName}, null, now() + interval '20 days')`;
  const held = await connect(eve, heldName, (s) => s?.field?.message === DOMAIN.taken);
  const askedAfter = stand.seen.filter((s) => s.service === "domains").length;
  stand.fail.domains = 503;
  const down = await connect(eve, `links.down-${run}.com`, (s) => s?.field?.message === DOMAIN.failed);
  delete stand.fail.domains;
  check("a name it will not take, each said under the field in the warning colour, what was typed kept, the field invalid and with the focus: not a domain name; one of Scena's own; one held (for a deleted account's page); none of these asking Cloudflare anything; and Cloudflare not answering, \"could not be connected just now\"",
    invalid?.field?.message === DOMAIN.invalid && invalid.field.value === "links.yourname.com/pia" && invalid.field.invalid === "true" && invalid.field.focused && invalid.field.hint === null
    && ours?.field?.message === DOMAIN.ours && held?.field?.message === DOMAIN.taken && askedAfter === askedBefore && down?.field?.message === DOMAIN.failed && !(await rowOf(`links.down-${run}.com`)),
    { invalid: invalid?.field, ours: ours?.field?.message, held: held?.field?.message, down: down?.field?.message, asked: askedAfter - askedBefore });
  await connect(eve, "links.yourname.com/pia", (s) => s?.field?.message === DOMAIN.invalid);
  await shot(eve, "account-domain-refused.png");
  await axeLooks(eve.page, "web account domain refused", found);
  await look(eve.page, LOOKS[0]);

  // ── connected: the one record to add ────────────────────────────────────────────────────────
  const name = `links.eve-${run}.com`;
  const waiting = await connect(eve, ` ${name.toUpperCase()} `, (s) => s?.state === "waiting");
  const made = stand.domains.named(name);
  const parts = partsOf(name);
  check("connected: \"Waiting for the record\", the name and that it needs one record, the record (CNAME, the name, the target), the note worked out from the name, the two lines, \"Check now\" and \"Remove domain\"; Cloudflare asked to make one hostname of the name as typed, held to the rule, validated over http, and nothing else",
    waiting?.tally === DOMAIN.tally.waiting && waiting.lead[0] === `${name}${DOMAIN.needs}` && JSON.stringify(waiting.record) === JSON.stringify({ type: "CNAME", name, target })
    && waiting.note === DOMAIN.note(parts) && waiting.note.includes(`without your domain: links.`) && JSON.stringify(waiting.steps) === JSON.stringify([{ text: DOMAIN.waiting, done: false }, { text: DOMAIN.https, done: false }])
    && JSON.stringify(waiting.buttons) === JSON.stringify([DOMAIN.check, DOMAIN.remove]) && !!made
    && JSON.stringify(asked(name).filter((s) => s.method === "POST").map((s) => JSON.parse(s.body))) === JSON.stringify([{ hostname: name, ssl: { method: "http", type: "dv" } }]), { waiting, made });
  const [domainPointer, addressPointer] = [await pointer(hostKey(name)), await pointer(handleKey(handle))];
  check("the domain's pointer is written when it is connected, before Cloudflare has found the record: the page's own, as its address's", !!domainPointer && JSON.stringify(domainPointer) === JSON.stringify(addressPointer) && !!domainPointer.revisionId, { domainPointer, addressPointer });
  await shot(eve, "account-domain-waiting.png");
  await axeLooks(eve.page, "web account domain waiting", found);
  for (const l of [LOOKS[3]]) {
    await look(eve.page, l);
    const s = await settled(() => seen(eve), (x) => !!x, 5000);
    check(`the record at ${l.width} px, ${l.dark ? "dark" : "light"}: nothing off the side`, !!s?.inside && s.record?.name === name, s?.inside);
    await shot(eve, `account-domain-waiting-${l.width}-${l.dark ? "dark" : "light"}.png`);
  }
  await look(eve.page, LOOKS[0]);
  // Copy, for each row: the value in the clipboard, "Copied" in its place, and said
  await eve.page.eval(CLIPBOARD_HERE);
  await press(eve, '[data-ui="record-name-copy"]');
  const nameCopied = await settled(() => eve.page.eval<{ clip: string; copied: boolean; said: string }>(`({ clip: window.__copied || "", copied: document.querySelector('[data-ui="record-name-copy"]').dataset.copied === "true", said: document.querySelector('[data-ui="record-name-copy-said"]').textContent })`), (c) => c.copied, 5000);
  await eve.keys.clickOn('[data-ui="record-target-copy"]');
  const targetCopied = await settled(() => eve.page.eval<{ clip: string; copied: boolean }>(`({ clip: window.__copied || "", copied: document.querySelector('[data-ui="record-target-copy"]').dataset.copied === "true" })`), (c) => c.copied && c.clip === target, 5000);
  check("Copy, the dialog's own control, for both rows: the name and the target in the clipboard, \"Copied\" in its place, said to a screen reader",
    nameCopied.clip === name && nameCopied.said === LIVE.copied && targetCopied.clip === target, { nameCopied, targetCopied });

  // ── the record found while the page is open; then "Check now", and live ───────────────────
  stand.domains.say(name, { status: "active" });
  const almost = await settled(() => seen(eve), (s) => s?.tally === DOMAIN.tally.almost, 45_000);
  check("the record found at Cloudflare: the page open shows it by itself within the half minute it asks again in: \"Almost ready\", the record's line done (its check in the ok colour), the secure connection being set up, and the two buttons",
    almost?.tally === DOMAIN.tally.almost && JSON.stringify(almost.steps) === JSON.stringify([{ text: DOMAIN.found(name), done: true }, { text: DOMAIN.setting, done: false }]) && almost.record === null
    && JSON.stringify(almost.buttons) === JSON.stringify([DOMAIN.check, DOMAIN.remove]), almost);
  await shot(eve, "account-domain-almost.png");
  await axeLooks(eve.page, "web account domain almost", found);
  await look(eve.page, LOOKS[0]);
  stand.domains.say(name, { ssl: "active" });
  const againBefore = stand.domains.again;
  const live = await checkNow(eve, DOMAIN.tally.live);
  const today = dayOf(Date.now(), Date.now());
  check("\"Check now\" asks Cloudflare again at once (a PATCH): the certificate issued, \"Live\", the domain a link that opens it, \"Since\" today, \"Your page is at … and at …\", and \"Remove domain\"",
    stand.domains.again === againBefore + 1 && live?.tally === DOMAIN.tally.live && live.link?.href === `https://${name}` && live.link.text === name && live.since === DOMAIN.since(today)
    && JSON.stringify(live.lead) === JSON.stringify([DOMAIN.both(name, at(handle))]) && JSON.stringify(live.buttons) === JSON.stringify([DOMAIN.remove]), live);
  await shot(eve, "account-domain-live.png");
  await axeLooks(eve.page, "web account domain live", found);
  await look(eve.page, LOOKS[0]);
  // Copy beside the live domain (sheet AH's note, item 24): the domain as a browser opens it, as "Your page" has it for the address
  const domainCopy = await eve.page.call<Beside | null>(BESIDE, "domain-copy"), pageCopy = await eve.page.call<Beside | null>(BESIDE, "page-copy");
  const domainPressed = await pressCopyBeside(eve.page, (selector) => press(eve, selector), "domain-copy");
  check("the live domain has the small Copy beside it, as the page's address has, each described to a screen reader by the address it copies: it puts https:// and the domain in the clipboard, says \"Copied\" in its place, its width kept, and to a screen reader; with the clipboard refused, the domain is selected",
    domainCopy?.place === "beside" && pageCopy?.place === "beside" && domainCopy.height === pageCopy.height && domainCopy.size === "13px" && domainCopy.icon === 14
    && domainCopy.described === name && pageCopy.described === at(handle)
    && domainPressed.copied.clip === `https://${name}` && domainPressed.copied.said === LIVE.copied && domainPressed.before.box === domainPressed.copied.box && domainPressed.selected === name, { domainCopy, pageCopy, domainPressed });
  for (const l of [LOOKS[2], LOOKS[3]]) {
    await look(eve.page, l);
    const s = await settled(() => seen(eve), (x) => !!x, 5000);
    check(`the live domain with its Copy at ${l.width} px, ${l.dark ? "dark" : "light"}: nothing off the side`, !!s?.inside && !!(await eve.page.call<Beside | null>(BESIDE, "domain-copy")), s?.inside);
    await shot(eve, `account-domain-live-${l.width}-${l.dark ? "dark" : "light"}.png`);
  }
  await look(eve.page, LOOKS[0]);
  const [atDomain, atAddress] = [await here.ask("/", { host: name }), await here.ask(`/${handle}`)];
  const opened = await visitDomain(name);
  check("the page at the domain, from the local Worker: the same file as at its address, with the same headers; and opened in Chrome at https:// the name, its runtime running",
    atDomain.status === 200 && atDomain.body.equals(atAddress.body) && atDomain.headers["content-security-policy"] === atAddress.headers["content-security-policy"] && opened.ready && !!opened.boil, { status: atDomain.status, opened });

  // ── unpublished and taken down: the domain shows what the address shows ────────────────────
  // as another device of hers unpublishes, and as the nightly check takes it down: the database's own operations, the edge told as the app tells it
  const tell = teller(here.outside);
  await unpublishPage(h.db, { pageId, userId }, tell);
  const offPointers = [await pointer(hostKey(name)), await pointer(handleKey(handle))];
  await h.toStudio(eve);
  await publishNow(eve);
  await closeShown(eve);
  const back = await pointer(hostKey(name));
  const liveRevision = (await h.sql<{ rev: string }[]>`select published_revision_id::text as rev from pages where id = ${pageId}`)[0]!.rev;
  await takePageDown(h.db, { pageId, by: "check", revision: liveRevision, links: [{ slot: "shop", name: "Shop", url: "https://example.com/shop" }] }, tell);
  const downPointers = [await pointer(hostKey(name)), await pointer(handleKey(handle))];
  check("unpublished, and taken down by the nightly check: the domain's pointer says what the address's says (the page there, not published), and published again, the page again",
    JSON.stringify(offPointers[0]) === JSON.stringify(offPointers[1]) && offPointers[0]?.revisionId === null && back?.revisionId !== null && JSON.stringify(downPointers[0]) === JSON.stringify(downPointers[1]) && downPointers[0]?.revisionId === null,
    { offPointers, back, downPointers });
  // the account page while the page is taken down: neither address is handed over, an address that shows nothing having no Copy (item 24)
  const downSeen = await toAccount(eve, (s) => s?.tally === DOMAIN.tally.live);
  const downCopies = await eve.page.eval<number>(`document.querySelectorAll('[data-ui="page-copy"], [data-ui="domain-copy"]').length`);
  check("while the page is not published, neither its address nor its live domain has Copy beside it; the domain is still a link, as before",
    downCopies === 0 && downSeen?.link?.href === `https://${name}`, { downCopies, link: downSeen?.link });

  // ── the dialog after Publish hands over the domain ─────────────────────────────────────────
  await h.toStudio(eve);
  await eve.page.eval(CLIPBOARD_HERE);
  const republished = await publishNow(eve);
  const dialog = await eve.page.eval<{ value: string; prefix: boolean; view: string | null; copy: string }>(`(() => { const d = document.querySelector('dialog[open] [data-ui="live-dialog"]'), i = d.querySelector('[data-ui="live-address"]');
    return { value: i.value, prefix: !!i.previousElementSibling, view: d.querySelector('[data-ui="live-view"]').getAttribute("href"), copy: d.querySelector('[data-ui="live-copy"]').textContent }; })()`);
  await eve.keys.clickOn('dialog[open] [data-ui="live-copy"]');
  const dialogCopied = await settled(() => eve.page.eval<string>(`window.__copied || ""`), (c) => c.startsWith("https://"), 5000);
  // "How it looks in a message" (sheet AH): the line under the picture names the domain; the picture is the live revision's own, with the Scena address drawn in it
  const sentDomain = await settled(() => eve.page.eval<Sent | null>(SENT_NOW), (s) => !!s?.there && s.loaded, 10_000), eveLive = (await h.stored(eveAddress)).live!;
  await shot(eve, "studio-dialog-domain.png");
  await closeShown(eve);
  // the page's settings in the inspector, where the "Page address" row is
  await eve.page.call(`() => sceneStudio.store.select(null)`);
  const row = await settled(() => eve.page.eval<string>(`(document.querySelector("#inspector") || {}).innerText || ""`), (t) => t.includes(at(handle)), 10_000);
  check("after Publish, the domain live: the dialog's address field holds the domain (no Scena prefix), Copy copies it, View page opens it, and the line under the picture names it, the picture the live revision's own; the studio's \"Page address\" row still says the Scena address, and nothing of the domain",
    republished.shown?.kind === "live-dialog" && dialog.value === name && !dialog.prefix && dialog.view === `https://${name}` && dialogCopied === `https://${name}` && row.includes(at(handle)) && !row.includes(name)
    && !!sentDomain?.there && sentDomain.loaded && sentDomain.lines[2] === name && sentDomain.src === liveCardPath(eveLive), { dialog, dialogCopied, sent: sentDomain && { lines: sentDomain.lines, src: sentDomain.src } });

  // ── "Remove domain", by the keyboard (kept) and by the pointer ─────────────────────────────
  await toAccount(eve, (s) => s?.tally === DOMAIN.tally.live);
  const k = keys(eve.page);
  await eve.page.call(`() => document.querySelector('[data-ui="account-page"] [data-ui="open-studio"]').focus()`);
  await k.tabTo("domain-remove");
  await k.press("Enter");
  const asking = await settled(() => seen(eve), (s) => s?.heading === DOMAIN.ask(name), 10_000);
  const askedAt = await at_(eve);
  await shot(eve, "account-domain-remove.png");
  await axeLooks(eve.page, "web account domain remove", found);
  await look(eve.page, LOOKS[0]);
  await k.tabTo("domain-keep");
  await k.press("Enter");
  const kept = await settled(() => seen(eve), (s) => s?.tally === DOMAIN.tally.live, 10_000);
  check("\"Remove domain\" by the keyboard asks once more, in the section's place (?remove-domain, without JavaScript too): \"Remove … ?\", what it does, \"Remove domain\" (the danger button) and \"Keep it\"; \"Keep it\" by the keyboard keeps it",
    asking?.heading === DOMAIN.ask(name) && JSON.stringify(asking.lead) === JSON.stringify([DOMAIN.askText(at(handle))]) && JSON.stringify(asking.buttons) === JSON.stringify([DOMAIN.remove, DOMAIN.keep])
    && askedAt === "/account?remove-domain" && kept?.tally === DOMAIN.tally.live && !!(await pointer(hostKey(name))), { asking, askedAt, kept: kept?.tally });
  await eve.keys.clickOn('[data-ui="domain-remove"]');
  await settled(() => seen(eve), (s) => s?.heading === DOMAIN.ask(name), 10_000);
  await eve.keys.clickOn('[data-ui="domain-remove-go"]');
  const removed = await settled(() => seen(eve), (s) => s?.state === "empty", 15_000);
  const removedRow = await rowOf(name);
  check("removed by the pointer: the empty section again; the page's pointer at the domain gone, the hostname deleted at Cloudflare, the name held 30 days for this page; the page at its address as it was",
    !!removed && (await pointer(hostKey(name))) === null && !stand.domains.named(name) && removedRow?.page === pageId && removedRow.cloudflare === null && Math.abs((removedRow.held ?? 0) - (Date.now() + 30 * DAY)) < 120_000
    && (await here.ask(`/${handle}`)).status === 200, { removed: removed?.state, removedRow });

  // Fay, on Pro, a page of her own: the name is refused her for its 30 days
  const fay = await h.counted(), fayAddress = h.newAddress("dom-fay");
  await listen(fay);
  await h.toStudio(fay);
  await h.chooseDesk(fay);
  await h.signIn(fay, fayAddress);
  const fayPage = await settled(() => h.pageOf(fayAddress), (s) => !!s, 15_000);
  if (!fayPage) throw new Error("Fay has no page");
  const fayId = fayPage.user;
  const fayPageId = (await h.sql<{ id: string }[]>`select id::text from pages where user_id = ${fayId}`)[0]!.id;
  await changeHandle(h.db, { pageId: fayPageId, userId: fayId, handle: `fay-${run}` });
  await noteSubscription(h.db, fayId, { customer: `cus_Fay${run}`, subscription: `sub_Fay${run}`, plan: "pro", every: "year", status: "active", paidUntil: new Date(Date.now() + 300 * DAY), cancelling: false });
  await toAccount(fay, (s) => s?.state === "empty");
  const fayRefused = await connect(fay, name, (s) => !!s?.field?.message);
  check("the removed name, typed by another account on Pro: \"That domain is connected to another page, or was until recently.\", nothing asked of Cloudflare", fayRefused?.field?.message === DOMAIN.taken && !stand.domains.named(name), fayRefused?.field);

  // ── connected again at once; "Check now" and "Remove domain" without JavaScript ─────────────
  await toAccount(eve, (s) => s?.state === "empty");
  const stale = await h.person(eve.context);
  await stale.page.goto(`${origin}/account`);
  await settled(() => seen(stale), (s) => s?.state === "empty", 10_000);
  const again = await connect(eve, name, (s) => s?.state === "waiting");
  const noJs = await h.person(eve.context);
  await noJs.page.send("Emulation.setScriptExecutionDisabled", { value: true });
  await noJs.page.goto(`${origin}/account`);
  await settled(() => seen(noJs), (s) => s?.state === "waiting", 10_000);
  stand.domains.say(name, { status: "active", ssl: "active" });
  await noJs.keys.clickOn('[data-ui="domain-check"]');
  const noJsLive = await settled(() => seen(noJs), (s) => s?.tally === DOMAIN.tally.live, 15_000);
  await noJs.keys.clickOn('[data-ui="domain-remove"]');
  await settled(() => seen(noJs), (s) => s?.heading === DOMAIN.ask(name), 10_000);
  await noJs.keys.clickOn('[data-ui="domain-remove-go"]');
  const noJsRemoved = await settled(() => seen(noJs), (s) => s?.state === "empty", 15_000);
  check("this page's own held name, connected again at once; without JavaScript, \"Check now\" and the page drawn again live, and \"Remove domain\" asked once more and done",
    again?.state === "waiting" && noJsLive?.tally === DOMAIN.tally.live && noJsRemoved?.state === "empty" && (await pointer(hostKey(name))) === null && !stand.domains.named(name), { again: again?.state, noJsLive: noJsLive?.tally, noJsRemoved: noJsRemoved?.state });

  // ── connected again and live; then Pro ends at Stripe: the 14 days ────────────────────────
  // (a "Check now" this soon after a connect takes a turn of its own: apps/web/domains/domains.ts, checkFor)
  await h.forgetAttempts(eveAddress);
  await toAccount(eve, (s) => s?.state === "empty");
  await connect(eve, name, (s) => s?.state === "waiting");
  stand.domains.say(name, { status: "active", ssl: "active" });
  await checkNow(eve, DOMAIN.tally.live);
  const sub = (await h.sql<{ sub: string }[]>`select stripe_subscription_id as sub from subscriptions where user_id = ${userId}`)[0]!.sub;
  const mailFrom = stand.mail.length, endFrom = stand.stripe.events.length;
  await stand.stripe.end(sub);
  await settled(() => Promise.resolve(stand.stripe.events.slice(endFrom).map((e) => e.answer)), (a) => a.length > 0 && a.every((x) => typeof x === "number"), 20_000);
  const day = await settled(() => rowOf(name), (r) => r?.disconnect != null, 15_000);
  const mails = await settled(() => Promise.resolve(stand.mail.slice(mailFrom).filter((m) => m.to === eveAddress)), (m) => m.length >= 1, 15_000);
  const ending = await toAccount(eve, (s) => !!s?.tally?.startsWith("Live until"));
  const until = new Date(day!.disconnect!), ended = new Date(until.getTime() - KEPT_DAYS * DAY), now = Date.now();
  const email = domainEndsEmail({ domain: name, ended, until, pro: `${origin}/pro`, page: handle, now });
  check("Pro ended at Stripe, its domain live: the day it is disconnected set 14 days on; the section \"Live until\" that day, the domain a link, the problem with the two days, \"See Pro\" and \"Remove domain\"",
    Math.abs(until.getTime() - (Date.now() + KEPT_DAYS * DAY)) < 120_000 && ending?.tally === DOMAIN.liveUntil(dayOf(until.getTime(), now)) && ending.link?.href === `https://${name}`
    && ending.problem === DOMAIN.ended(dayOf(ended.getTime(), now), dayOf(until.getTime(), now)) && JSON.stringify(ending.buttons) === JSON.stringify([PLAN.see, DOMAIN.remove]), { ending, until });
  await shot(eve, "account-domain-ending.png");
  await axeLooks(eve.page, "web account domain ending", found);
  for (const l of [LOOKS[2], LOOKS[1]]) {
    await look(eve.page, l);
    const s = await toAccount(eve, (x) => !!x?.tally?.startsWith("Live until"));
    check(`the 14 days at ${l.width} px, ${l.dark ? "dark" : "light"}: as drawn, nothing off the side`, s?.problem === ending?.problem && !!s?.inside, s?.inside);
  }
  await look(eve.page, LOOKS[0]);
  const ending_ = stand.stripe.events.slice(endFrom).find((e) => e.type === "customer.subscription.deleted")!;
  await stand.stripe.resend(ending_.id);
  await stand.stripe.send("customer.subscription.updated", sub);
  await settled(() => Promise.resolve(stand.stripe.events.at(-1)!.answer), (a) => typeof a === "number", 20_000);
  const allMails = stand.mail.slice(mailFrom).filter((m) => m.to === eveAddress);
  check("its email at the stand-in for Resend, once though its event came again and another followed: the subject and every line of sheet AF, the days in UTC, /pro on this app's origin, from Scena",
    allMails.length === 1 && mails[0]!.subject === email.subject && mails[0]!.text === email.text && mails[0]!.from === here.env.SCENA_EMAIL_FROM, allMails);
  // a Connect from a page opened while on Pro, pressed now: refused, nothing asked of Cloudflare, nothing written
  const strayName = `links.stray-${run}.com`;
  await stale.keys.typeInto("#domain-name", strayName);
  await stale.keys.clickOn('[data-ui="domain-connect"]');
  await settled(() => at_(stale), (w) => w === "/account", 10_000);
  await settled(() => seen(stale), (s) => !!s, 10_000);
  check("on Free, a request to connect, sent from a page drawn on Pro, is refused whatever the browser sends: nothing asked of Cloudflare, nothing written", asked(strayName).length === 0 && !(await rowOf(strayName)), { asked: asked(strayName).length });

  // ── the nightly job after the 14 days ──────────────────────────────────────────────────────
  await h.sql`update domains set disconnect_at = now() - interval '1 minute' where hostname = ${name}`;
  const job = await nightly();
  const off = await toAccount(eve, (s) => s?.tally === DOMAIN.tally.disconnected);
  const offRow = await rowOf(name), heldUntil = new Date(offRow!.held!), on = new Date(heldUntil.getTime() - 30 * DAY), n = Date.now();
  check("after the 14 days the nightly job disconnects it, by nobody: \"Disconnected\", the sentence with the day it was, the address and the day its hold ends, \"See Pro\"; the pointer gone, the hostname deleted at Cloudflare, the name held 30 days",
    (job.domains?.disconnected ?? 0) >= 1 && off?.tally === DOMAIN.tally.disconnected && JSON.stringify(off.lead) === JSON.stringify([DOMAIN.disconnected(name, dayOf(on.getTime(), n), at(handle), dayOf(heldUntil.getTime(), n))])
    && JSON.stringify(off.buttons) === JSON.stringify([PLAN.see]) && (await pointer(hostKey(name))) === null && !stand.domains.named(name) && offRow?.page === pageId, { job: job.domains, off, offRow });
  await shot(eve, "account-domain-disconnected.png");
  await axeLooks(eve.page, "web account domain disconnected", found);
  await look(eve.page, LOOKS[0]);

  // ── back on Pro: "Connect again" ───────────────────────────────────────────────────────────
  await pay(eve);
  const backOn = await toAccount(eve, (s) => s?.state === "disconnected" && s.buttons.includes(DOMAIN.again));
  await eve.keys.clickOn('[data-ui="domain-again"]');
  const reconnected = await settled(() => seen(eve), (s) => s?.state === "waiting", 15_000);
  check("back on Pro within the 30 days: \"Connect again\" in place of \"See Pro\", which connects the name again", JSON.stringify(backOn?.buttons) === JSON.stringify([DOMAIN.again]) && reconnected?.state === "waiting" && !!stand.domains.named(name), { backOn, reconnected: reconnected?.state });

  // ── the account deleted with its domain ────────────────────────────────────────────────────
  await toAccount(eve, (s) => s?.state === "waiting");
  const deleteText = await eve.page.eval<string>(`document.querySelector('[data-ui="account-delete"] p').textContent`);
  await eve.keys.clickOn('[data-ui="delete-open"]');
  await settled(() => eve.page.eval<boolean>(`!!document.querySelector("#delete-email")`), (o) => o, 10_000);
  await eve.keys.typeInto("#delete-email", eveAddress);
  await eve.keys.clickOn('[data-ui="delete-go"]');
  await settled(() => eve.page.eval<string>(`document.readyState === "complete" && !!document.querySelector('[data-ui="deleted-title"]') ? location.pathname : ""`).catch(() => ""), (l) => l.startsWith("/account/deleted"), 30_000);
  const gone = await rowOf(name);
  check("\"Delete your account\" with a domain connected says it goes offline there too and the domain is held with the address; deleted, the domain's pointer is gone, its hostname deleted at Cloudflare, and the name held for nobody",
    deleteText === ACCOUNT.removeText(handle, true, name) && deleteText.includes(`at ${name} too`) && (await pointer(hostKey(name))) === null && !stand.domains.named(name) && gone?.page === null && (gone.held ?? 0) > Date.now() + 29 * DAY,
    { deleteText, gone });

  // ── secrets and Cloudflare ─────────────────────────────────────────────────────────────────
  const browsers = [...eve.page.requests, ...fay.page.requests, ...stale.page.requests, ...noJs.page.requests];
  check("nothing went to Cloudflare's hosts from a browser, and every request for a domain reached the stand-in; nothing a browser was sent holds the domains' token, and the stand-in kept no token of what it was sent",
    browsers.every((u) => !/(^|\.)cloudflare\.com$/.test(new URL(u).hostname)) && stand.seen.some((s) => s.service === "domains") && received.length > 10 && !received.some((b) => b.includes(token))
    && !browsers.some((u) => u.includes(token)) && stand.seen.filter((s) => s.service === "domains").every((s) => !("authorization" in s.headers)), { received: received.length });
  check("axe finds nothing on \"Your own domain\" in each state (empty, refused, waiting, almost ready, live, asked once more, the 14 days, disconnected), at 1440 and 375 px, light and dark", Object.keys(found).length === 0, found);
  const logged = h.errors();
  check("no error logged in a browser while a domain was connected, checked, removed, ended and deleted", logged.length === 0, logged.join(" | ").slice(0, 600));
  await h.done();
}
