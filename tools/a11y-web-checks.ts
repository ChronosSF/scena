// The checks of tools/verify-web.ts for the accessibility pass (docs/research/a11y-m2.md), against
// the local stack and the edge Worker with its stand-ins, as a person who uses the keyboard alone:
// signing in, the studio as the web app mounts it with Publish and the address picker, the report
// page, /admin with its speed for visitors, the stats page, the account page with its deletion, and the app's other pages. axe runs in each
// state, at 1440 and 375 px, light and dark; every form is filled and sent by the keyboard, its
// problems reached and said; the live regions are held by their role and politeness as Chrome gives
// them; and with reduced motion asked for nothing on the app's pages animates. Checks wait for state,
// never for time.
import { randomUUID } from "node:crypto";
import { weeksAt } from "../apps/web/stats/speed.ts";
import { accountPeople, putPickerOff } from "./autosave-checks.ts";
import { LOOKS, UNPRESSABLE, axOf, axeLooks, keys, look, tree, unclear, type AxeFinding } from "./a11y.ts";
import { settled } from "./checks.ts";
import { publishingPeople, type PipelineRun } from "./pipeline-checks.ts";
import { SAMPLE_WEEKS, weekPoint } from "./speed-checks.ts";
import type { Page } from "./cdp.ts";

/** What the page's place for problems and news says, and how Chrome gives it to a screen reader. */
const MESSAGE = '[data-ui="message"]';

export async function a11yWebChecks({ chrome, origin, stack, check, here }: PipelineRun): Promise<void> {
  const h = accountPeople({ chrome, origin, stack });
  const { fillLinks, shown } = publishingPeople(h, here, chrome);
  const found: Record<string, AxeFinding[]> = {};
  const axeAll = (page: Page, state: string) => axeLooks(page, `web ${state}`, found);
  /** The page's place for problems and news (in `within`, where a page has more than one): what it says, and its role and politeness as Chrome gives them. */
  const said = async (page: Page, within = "") => {
    const sel = `${within} ${MESSAGE}`.trim();
    return { text: await page.call<string>(`(sel) => (document.querySelector(sel) || {}).textContent || ""`, sel), ax: await axOf(page, sel) };
  };
  /** Everything in the field with the focus chosen (Ctrl+A), so that what is typed next replaces it. */
  const selectAll = async (page: Page) => {
    for (const type of ["keyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type, key: "a", code: "KeyA", modifiers: 2, windowsVirtualKeyCode: 65 });
  };

  // ── pages anyone sees ──────────────────────────────────────────────────────────────────────
  const visitor = await h.person();
  for (const path of ["/", "/privacy", "/terms", "/no-such-page"]) {
    await visitor.page.goto(`${origin}${path}`);
    await axeAll(visitor.page, path);
  }

  // ── signing in, by the keyboard alone ────────────────────────────────────────────────────
  const p = await h.counted();
  const address = h.newAddress("a11y");
  await p.page.goto(`${origin}/sign-in?next=%2Fstudio`);
  await settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="email-form"] #email')`), (ok) => ok);
  // the address picker put off in this browser ("Not now"), as signIn does, so that Publish is what opens it here
  await putPickerOff(p.page);
  await axeAll(p.page, "sign-in");
  const k = keys(p.page);
  const signInWalk = await k.walk();
  await p.page.goto(`${origin}/sign-in?next=%2Fstudio`);
  const email = await k.tabTo((f) => f.tag === "input");
  await k.type(address);
  const mail = await h.nextCode(address);
  await k.press("Enter");
  await settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="code-form"] #code')`), (ok) => ok, 10_000);
  const code = await mail.code();
  const codeStep = { said: await said(p.page) };
  await axeAll(p.page, "sign-in code");
  // a wrong code first: the problem said, and the field said to be wrong
  const codeField = await k.tabTo((f) => f.tag === "input" && f.name.startsWith("Code"));
  await k.type("000000");
  await k.press("Enter");
  const wrong = await settled(async () => ({ said: await said(p.page), invalid: await p.page.eval<boolean>(`document.getElementById("code")?.getAttribute("aria-invalid") === "true"`) }),
    (w) => w.said.text !== "" && w.said.text !== codeStep.said.text && w.invalid, 10_000);
  await axeAll(p.page, "sign-in wrong code");
  await k.tabTo((f) => f.tag === "input" && f.name.startsWith("Code"));
  await selectAll(p.page);
  await k.type(code ?? "");
  await k.press("Enter");
  const inStudio = await settled(() => h.where(p).catch(() => ""), (path) => path === "/studio", 15_000);
  check("sign-in by the keyboard alone: every control named and showing the focus; the address typed and sent with Enter; the code step says so in the page's live region (polite, atomic); a wrong code is said there too, the field said to be wrong; the right one, with Enter, signs in",
    unclear(signInWalk).length === 0 && signInWalk.length > 2 && email.tag === "input" && !!codeStep.said.text && codeStep.said.ax?.props.live === "polite" && codeStep.said.ax.props.atomic === "true"
    && codeField.tag === "input" && wrong.invalid && wrong.said.text !== codeStep.said.text && inStudio === "/studio",
    { walk: signInWalk.length, unclear: unclear(signInWalk), codeStep: codeStep.said.text, wrong: wrong.said.text, where: inStudio });

  // ── the studio as the web app mounts it: Publish, the address picker, the dialog a publish ends in ──
  await h.studioReady(p);
  /** More opened with Enter, the focus waited for on its first item. */
  const openMore = async () => {
    await k.tabTo("more");
    await k.press("Enter");
    await settled(() => k.focused(), (f) => f.role === "menuitem", 3000);
  };
  // the desk, chosen by the keyboard too: More, down to the scene picker, Enter, and the desk's card with Enter
  await settled(() => h.indicator(p), (i) => !!i && i.saving !== "saving", 10_000);
  await openMore();
  for (let i = 0; i < 8 && (await k.focused()).ui !== "menu-scenes"; i++) await k.press("ArrowDown");
  await k.press("Enter");
  await settled(() => p.page.eval<boolean>(`!!document.querySelector('dialog.picker[open] [data-scene="desk"]')`), (open) => open, 10_000);
  await k.tabTo("scene-use");
  await k.press("Enter");
  await settled(() => p.page.eval<string | null>(`JSON.parse(localStorage.getItem("scene-studio/v1") || "null")?.scene.license ?? null`), (l) => l === "builtin", 10_000);
  await fillLinks(p);
  await h.indicatorAt(p, "saved");
  await axeAll(p.page, "studio signed in");
  await p.page.goto(`${origin}/studio`);
  await h.studioReady(p);
  const studioWalk = await k.walk();
  const publish = await k.tabTo("publish");
  await k.press("Enter");
  await settled(() => p.page.eval<boolean>(`!!document.querySelector('dialog[open] [data-ui="address-dialog"]')`), (o) => o, 10_000);
  const picker = await k.focused();
  await axeAll(p.page, "address picker");
  const handle = `a11y-${Date.now().toString(36)}`;
  // the field holds an address worked out from the name: typed over
  await k.tabTo((f) => f.tag === "input");
  await selectAll(p.page);
  await k.type(handle);
  const free = await settled(() => p.page.eval<string>(`(document.querySelector('[data-ui="address-line"]') || {}).dataset?.line || ""`), (l) => l === "free", 10_000);
  const pickerSaid = await axOf(p.page, '[data-ui="address-said"]');
  await axeAll(p.page, "address picker free");
  await k.tabTo("address-take");
  await k.press("Enter");
  const live = await settled(() => shown(p), (d) => !!d && d.kind === "live-dialog" && d.heading, 20_000);
  await axeAll(p.page, "published");
  const inLive: boolean[] = [];
  for (let i = 0; i < 6; i++) { await k.press("Tab"); inLive.push(await p.page.eval<boolean>(`!!document.activeElement.closest("dialog[open]") || document.activeElement === document.body`)); }
  await k.press("Escape");
  const afterLive = await settled(() => k.focused(), (f) => f.ui === "publish", 3000);
  // More, now with the app's own items (the page is published): every item can be pressed, at 1440, 375
  // and 360 px, where it has the most, the menu opened at each (a list stays where it was put when the screen changes under it)
  const unpressable: string[] = [];
  for (const l of [LOOKS[0], LOOKS[2], { ...LOOKS[2], width: 360 }]) {
    await look(p.page, l);
    await settled(() => p.page.eval<number>(`document.documentElement.scrollWidth`), (now, before) => now === before, 3000);
    await openMore();
    const open = await p.page.eval<boolean>(`!!document.querySelector('[role="menu"] [role="menuitem"]')`);
    unpressable.push(...(open ? await p.page.call<string[]>(UNPRESSABLE) : ["the menu did not open"]).map((item) => `${l.width}: ${item}`));
    await k.press("Escape");
    await settled(() => p.page.eval<boolean>(`!document.querySelector('[role="menu"]')`), (shut) => shut, 3000);
  }
  await look(p.page, LOOKS[0]);
  check("the studio in the web app by the keyboard alone: every control named and showing the focus; Publish with Enter opens the address picker, the focus in it; the address typed, said to be free (a polite live region), taken with Enter; the dialog the publish ends in takes the focus on its heading and keeps it; Escape closes it and gives it back to Publish; More's every item, the app's own among them, can be pressed at 1440, 375 and 360 px",
    unclear(studioWalk).length === 0 && studioWalk.length > 15 && publish.ui === "publish" && picker.tag !== "body" && free === "free" && pickerSaid?.props.live === "polite"
    && !!live && live.heading && inLive.every(Boolean) && afterLive.ui === "publish" && unpressable.length === 0,
    { walk: studioWalk.length, unclear: unclear(studioWalk), picker: picker.ui || picker.tag, free, pickerSaid: pickerSaid?.props, live: live?.kind, inLive, back: afterLive.ui, unpressable });

  // ── the report page, as a visitor, by the keyboard ─────────────────────────────────────
  const r = await h.person();
  const rk = keys(r.page);
  await r.page.goto(`${origin}/report/${handle}`);
  await axeAll(r.page, "report");
  const reportWalk = await rk.walk();
  await r.page.goto(`${origin}/report/${handle}`);
  await rk.tabTo("report-send");
  await rk.press("Enter");
  const noReason = await settled(async () => ({ said: await said(r.page), focus: await rk.focused(), invalid: await r.page.eval<boolean>(`document.getElementById("reason")?.getAttribute("aria-invalid") === "true"`) }),
    (s) => s.said.text !== "" && s.invalid && s.focus.tag === "select", 10_000);
  await axeAll(r.page, "report no reason");
  // the reason chosen by its first letters, as a list takes them ("It pretends to be someone else": not
  // phishing, for which /admin would choose the take-down's reason by itself); the button reached again, and Enter
  await rk.type("It p");
  const chosen = await r.page.eval<string>(`document.getElementById("reason")?.value ?? ""`);
  await rk.tabTo("report-send");
  await rk.press("Enter");
  const thanks = await settled(() => r.page.eval<boolean>(`!!document.querySelector('[data-ui="report-thanks"]')`), (t) => t, 10_000);
  await axeAll(r.page, "report thanks");
  check("the report page by the keyboard alone: every control named and showing the focus; sent with nothing chosen, the problem is said (polite, atomic), the list said to be wrong and the focus on it; a reason chosen by its first letters, sent again with Enter: \"Thank you\"",
    unclear(reportWalk).length === 0 && noReason.said.text !== "" && noReason.said.ax?.props.live === "polite" && noReason.focus.tag === "select" && noReason.invalid && chosen !== "" && thanks,
    { unclear: unclear(reportWalk), said: noReason.said.text, focus: noReason.focus.tag, chosen, thanks });

  // ── /admin, the report in it, by the keyboard: "Take down" said to be off until a reason is chosen ──
  await h.sql`update users set is_admin = true where email = ${address}`;
  // its speed for visitors has a table once there are times: the sheet's sample weeks (tools/speed-checks.ts)
  const weeks = weeksAt(Date.now());
  here.stand.speed.push(...SAMPLE_WEEKS.map(([loads, lcp, inp], w) => weekPoint(randomUUID(), weeks[w]!, loads, lcp, inp)));
  await p.page.goto(`${origin}/admin`);
  await settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="report-acts"]')`), (there) => there, 10_000);
  await axeAll(p.page, "admin");
  const adminWalk = await k.walk();
  await p.page.goto(`${origin}/admin`);
  // the first report on /admin: this page's, the latest reported
  const cases = () => p.page.eval<number>(`document.querySelectorAll('[data-ui="report-acts"]').length`);
  const before = await cases();
  const takeDown = await k.tabTo("take-down");
  // "true" while it is off, "" once it is on, "missing" with no button at all
  const takeDownOff = `(() => { const b = document.querySelector('[data-ui="take-down"]'); return b ? b.getAttribute("aria-disabled") || "" : "missing"; })()`;
  const off = await p.page.eval<string | null>(takeDownOff);
  await k.press("Enter");
  const why = await settled(() => said(p.page, '[data-ui="report-acts"]'), (s) => s.text !== "", 10_000);
  await k.tabTo((f) => f.tag === "select", true);
  await k.type("Sp");
  const on = await p.page.eval<string | null>(takeDownOff);
  await k.tabTo("dismiss");
  await k.press("Enter");
  const dismissed = (await settled(cases, (n) => n === before - 1, 10_000)) === before - 1;
  // the speed for visitors (item 19b), with the weeks given to the stand-in above: it holds
  // no control, so the keyboard goes from Activation's last range to Sign out; to a screen reader, its
  // heading, and its table named by its four columns and by its weeks
  const ax = await tree(p.page);
  const speedRead = { heading: ax.some((n) => n.role === "heading" && n.name === "Speed for visitors" && n.props.level === "2"), tables: ax.filter((n) => n.role === "table").length,
    columns: ax.filter((n) => n.role === "columnheader").map((n) => n.name), rows: ax.filter((n) => n.role === "rowheader").map((n) => n.name) };
  const afterRanges = adminWalk[adminWalk.findIndex((f) => f.ui === "range-90") + 1];
  await h.sql`update users set is_admin = false where email = ${address}`;
  check("/admin by the keyboard alone: every control named and showing the focus; \"Take down\" is said to be off until a reason is chosen, and pressed says why; a reason chosen by its first letters turns it on; \"Dismiss\" with Enter",
    unclear(adminWalk).length === 0 && takeDown.role === "button" && off === "true" && why.text !== "" && on === "" && dismissed, { unclear: unclear(adminWalk), off, why: why.text, on, dismissed });
  check("/admin's speed for visitors to the keyboard and a screen reader: no stop of its own (Activation's last range, then Sign out); its heading, level 2; its one table named by its columns, \"Week of\", \"Loads\", \"LCP\" and \"INP\", and its eight rows by their weeks, \"This week, so far\" last",
    afterRanges?.name === "Sign out" && speedRead.heading && speedRead.tables === 1 && speedRead.columns.join("|") === "Week of|Loads|LCP|INP" && speedRead.rows.length === 8 && speedRead.rows.at(-1) === "This week, so far",
    { afterRanges, ...speedRead });

  // ── the stats page (item 18), with a view and a click of today, by the keyboard ────────────
  const statsPage = (await h.stored(address)).id, now = new Date();
  here.stand.points.push({ at: now, indexes: [statsPage], blobs: [statsPage, "view", "", "", "phone", "IT"] }, { at: now, indexes: [statsPage], blobs: [statsPage, "click", "shop", "", "", "IT"] });
  const statsReady = () => settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="stats-chart"][tabindex="0"]')`), (ok) => ok, 10_000);
  await p.page.goto(`${origin}/stats`);
  await statsReady();
  await axeAll(p.page, "stats");
  const statsWalk = await k.walk();
  await p.page.goto(`${origin}/stats`);
  await statsReady();
  const chartStop = await k.tabTo("stats-chart");
  await k.press("ArrowLeft");
  // what the region says, and how Chrome gives it to a screen reader (a paragraph has no name of its own: its words are what is said)
  const daySaid = await settled(async () => ({ text: await p.page.eval<string>(`[...document.querySelectorAll('[data-ui="stats-said"]')].map((e) => e.textContent).join("")`),
    ax: await axOf(p.page, '[data-ui="stats-said"]') }), (s) => !!s.text, 5000);
  await k.tabTo("stats-switch");
  await k.press("Enter");
  const asTable = await settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="stats-table"] th[scope="row"]')`), (ok) => ok, 10_000);
  await axeAll(p.page, "stats table");
  check("the stats page by the keyboard alone: every control named and showing the focus, the chart among them, which the arrow keys read a day at a time and a polite live region says; \"Show the days as a table\" with Enter, its rows named by their days",
    unclear(statsWalk).length === 0 && statsWalk.some((f) => f.ui === "stats-chart") && chartStop.ui === "stats-chart" && !!daySaid.text && daySaid.ax?.props.live === "polite" && asTable,
    { walk: statsWalk.map((f) => f.ui || f.tag), unclear: unclear(statsWalk), said: daySaid, asTable });

  // ── the account page, its deletion, by the keyboard ───────────────────────────────────────
  await p.page.goto(`${origin}/account`);
  await axeAll(p.page, "account");
  const accountWalk = await k.walk();
  await p.page.goto(`${origin}/account`);
  await k.tabTo("delete-open");
  await k.press("Enter");
  const field = await settled(() => k.focused(), (f) => f.tag === "input", 5000);
  await axeAll(p.page, "account delete");
  await k.type("someone@example.com");
  await k.press("Enter");
  const wrongAddress = await settled(async () => ({ said: await said(p.page, '[data-ui="delete-form"]'), focus: await k.focused(), invalid: await p.page.eval<boolean>(`document.getElementById("delete-email")?.getAttribute("aria-invalid") === "true"`) }),
    (s) => s.said.text !== "" && s.invalid, 10_000);
  await axeAll(p.page, "account delete wrong");
  await k.tabTo((f) => f.tag === "input");
  await selectAll(p.page);
  await k.type(address);
  await k.press("Enter");
  const deleted = await settled(() => p.page.eval<boolean>(`!!document.querySelector('[data-ui="deleted-title"]')`).catch(() => false), (d) => d, 20_000);
  await axeAll(p.page, "deleted");
  check("the account page by the keyboard alone: every control named and showing the focus; \"Delete my account…\" with Enter puts the focus in its field; a wrong address, sent with Enter, is said (polite, atomic), the field said to be wrong, the focus in it; the right one deletes the account",
    unclear(accountWalk).length === 0 && field.tag === "input" && wrongAddress.said.text !== "" && wrongAddress.said.ax?.props.atomic === "true" && wrongAddress.invalid && wrongAddress.focus.tag === "input" && deleted,
    { unclear: unclear(accountWalk), field: field.tag, said: wrongAddress.said.text, deleted });

  // ── axe, every state above ─────────────────────────────────────────────────────────────
  check("axe finds nothing on the app's pages (home, Privacy, Terms, Page not found, sign-in and its code step and a wrong code, the report page and its problem and thanks, /admin with its speed for visitors, the stats page with its chart and as a table, the account page with its form open and a problem said, the page after a deletion) nor in the studio as the web app mounts it (signed in, the address picker, the dialog a publish ends in), at 1440 and 375 px, light and dark",
    Object.keys(found).length === 0, found);

  // ── reduced motion on the app's pages: nothing animates; with motion a field's ring eases in, which shows the check can see it ──
  const moving: Record<string, number[]> = {};
  for (const reduce of [false, true]) {
    await look(visitor.page, LOOKS[0], reduce);
    await visitor.page.goto(`${origin}/sign-in`);
    await keys(visitor.page).tabTo((f) => f.tag === "input");
    moving[reduce ? "reduced" : "motion"] = await visitor.page.eval<number[]>(`document.getAnimations().map((a) => a.effect.getComputedTiming().duration)`);
  }
  check("reduced motion on the app's pages: a field taking the focus starts nothing longer than a millisecond; with motion its ring and colour ease in",
    moving.reduced!.every((d) => d <= 1) && moving.motion!.some((d) => d > 50), moving);

  // Chrome logs the app's own "Page not found", asked for above, as an error; no other
  const logged = h.errors().filter((l) => !/^error: Failed to load resource: the server responded with a status of 404 \(Not Found\)$/.test(l));
  check("no error logged by the accessibility pass's people", logged.length === 0, logged.join(" | ").slice(0, 600));
  await h.done();
}
