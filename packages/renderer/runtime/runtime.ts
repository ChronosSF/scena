// Page runtime. Browser code, compiled and minified by scripts/build-runtime.ts into
// src/runtime.generated.ts; renderPage() inlines it, hashed for the page CSP.
// Budget: 5 KB minified. It reads its data from <script type="application/json" id="sd">,
// the element renderPage writes just before this script (see RuntimeData in src/render.ts).

import { CLICK_PATH, TIMES_PATH, VIEW_PATH, VIEWPORTS, type Click, type Times, type View } from "@scena/scene/beacon";

interface Link { t: string; d: string; c: string; u: string; s?: string; sc?: string; m?: string }
interface Data {
  links: Record<string, Link>;
  boil: { s: number[]; i: number } | null;
  motion: "auto" | "reduced" | "off";
  demo: boolean;
  /** studio preview only: ignore the OS reduced-motion setting */
  force?: 1;
  /** the studio's Preview only: tell the studio which drawing was activated, and keep the page's place when it is rendered again */
  ed?: 1;
  /** a publish only: the page's id and its revision's, which its view and its clicks carry */
  p?: string;
  r?: string;
}
type Nav = Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };

(() => {
  const d = document, R = d.documentElement, N = navigator as Nav, W = window, ds = R.dataset;
  const $ = (i: string) => d.getElementById(i)!;
  // The data block is found by its place, the element just before this script, and not by its
  // id. A drawing is markup too, earlier in the page, and an id in it would be the one found.
  const D: Data = JSON.parse(d.currentScript!.previousElementSibling!.textContent || "{}");
  const L = D.links, B = D.boil;
  const objs = [...d.querySelectorAll<SVGGElement>(".obj")];
  const turbs = [...d.querySelectorAll<SVGFETurbulenceElement>("filter.boil feTurbulence")];
  const mq = W.matchMedia("(prefers-reduced-motion: reduce)");

  /* ---------- line boil, with the capability gate from plan section 8.2 ---------- */
  let seeds = B ? B.s : [], ms = B ? B.i : 0, k = 0, timer = 0, seen = true, last = Date.now(), idler = 0;
  let measured = false, measuring = false, tries = 0;
  const sd = !!(N.connection && N.connection.saveData), frames = d.querySelector(".frs");
  let off = !B || !turbs.length || D.motion == "off" || sd;
  // Lite mode: 4 cores or fewer and 4 GB or less; "reduced" motion uses it too, slower.
  if (!off && (D.motion == "reduced" || ((N.hardwareConcurrency || 8) <= 4 && (N.deviceMemory || 8) <= 4))) {
    seeds = seeds.slice(0, 2);
    ms = D.motion == "reduced" ? 400 : 250;
    turbs.forEach((t) => t.setAttribute("numOctaves", "1"));
    ds.lite = "1";
  }
  const tick = () => {
    k = (k + 1) % seeds.length;
    turbs.forEach((t) => t.setAttribute("seed", String(seeds[k])));
  };
  // Boil only while visible, on screen, motion allowed, and touched in the last 45 s.
  const ok = () => !off && !(mq.matches && !D.force) && !d.hidden && seen && Date.now() - last < 45e3;
  const sync = (): void => {
    // frame flips (CSS) pause with the boil; Save-Data holds frame 1
    if (frames) ds.fr = sd ? "off" : d.hidden || !seen || Date.now() - last >= 45e3 ? "paused" : "on";
    if (!ok()) {
      clearInterval(timer);
      timer = 0;
      if (!measuring) ds.boil = off ? "static" : "paused";
      return;
    }
    if (timer || measuring) return;
    if (!measured) return measure();
    timer = setInterval(() => (ok() ? tick() : sync()), ms);
    ds.boil = "on";
  };
  // Time five seed changes (after load and one warm-up frame); go static if a frame averages
  // over 40 ms twice in a row, so load-time jank on a capable phone does not switch it off.
  const measure = () => {
    measuring = true;
    ds.boil = "measuring";
    let n = -1, sum = 0, t0 = 0;
    const f = () => {
      const t = performance.now();
      if (t0 && t - t0 < 1e3) {
        if (n >= 0) sum += t - t0;
        n++;
      }
      if (n < 5) {
        t0 = t;
        tick();
        requestAnimationFrame(f);
        return;
      }
      measuring = false;
      ds.boilMs = (sum / n).toFixed(1);
      if (sum / n > 40 && !tries++) {
        setTimeout(sync, 2e3);
        return;
      }
      measured = true;
      if (sum / n > 40) off = true;
      sync();
    };
    const go = () => requestAnimationFrame(f);
    if (d.readyState == "complete") go();
    else W.addEventListener("load", go);
  };
  const poke = () => {
    const idle = Date.now() - last >= 45e3;
    last = Date.now();
    if (idle) sync();
    clearTimeout(idler);
    idler = setTimeout(sync, 45e3 + 99);
  };
  ["pointerdown", "pointermove", "keydown", "scroll", "focusin", "touchstart"].forEach((e) => W.addEventListener(e, poke, { passive: true, capture: true }));
  d.addEventListener("visibilitychange", sync);
  if (mq.addEventListener) mq.addEventListener("change", sync);
  const svg = d.querySelector(".desk svg");
  if (W.IntersectionObserver && svg) new IntersectionObserver((e) => {
    seen = e[e.length - 1]!.isIntersecting;
    sync();
  }).observe(svg);
  sync();
  idler = setTimeout(sync, 45e3 + 99); // the 45 s idle pause, also for scenes without a boil

  /* ---------- selection and the tag panel ---------- */
  const hint = $("hint"), body = $("tb"), tt = $("tt"), ts = $("ts"), tx = $("tx"), btn = $("tbtn") as HTMLAnchorElement;
  let sel = (key: string | undefined) => {
    const l = key ? L[key] : undefined;
    if (!key || !l) return;
    objs.forEach((o) => {
      const on = o.dataset.k == key;
      o.classList.toggle("selected", on);
      o.setAttribute("aria-pressed", String(on));
      // "once-on-tap" frames: play again from frame 1 on every tap
      if (on) o.querySelectorAll(".fro").forEach((f) => {
        f.classList.remove("play");
        f.getBoundingClientRect();
        f.classList.add("play");
      });
    });
    hint.hidden = true;
    body.hidden = false;
    tt.textContent = l.t;
    ts.textContent = l.s || "";
    ts.hidden = !l.s;
    ts.className = "stat s-" + (l.sc || "");
    tx.textContent = l.d;
    btn.textContent = l.c;
    btn.href = l.u || "#";
    btn.dataset.k = key;
  };
  objs.forEach((o) => {
    o.addEventListener("click", () => sel(o.dataset.k));
    o.addEventListener("keydown", (e) => {
      if (e.key == "Enter" || e.key == " ") {
        e.preventDefault();
        sel(o.dataset.k);
      }
    });
  });
  // Hit areas sit under the art, so a tap near a drawing still finds it.
  d.querySelectorAll<SVGElement>(".hit").forEach((h) => {
    const key = h.dataset.k, o = objs.find((x) => x.dataset.k == key);
    h.addEventListener("click", () => sel(key));
    if (o) {
      h.addEventListener("pointerenter", () => o.classList.add("hov"));
      h.addEventListener("pointerleave", () => o.classList.remove("hov"));
    }
  });

  /** The slot of the page's link a click is on (the panel's button, or a link of the plain list), or "": the foot's links are not the page's. */
  const linkAt = (e: Event) => {
    const k = (e.target as Element).closest?.<HTMLElement>("a[data-k]")?.dataset.k || "";
    return L[k] ? k : "";
  };

  /* ---------- demo pages: explain the link instead of leaving ---------- */
  if (D.demo) {
    const toast = $("toast");
    let tm = 0;
    d.addEventListener("click", (e) => {
      const k = linkAt(e);
      if (!k) return;
      e.preventDefault();
      toast.textContent = L[k]!.m || "";
      toast.classList.add("show");
      clearTimeout(tm);
      tm = setTimeout(() => toast.classList.remove("show"), 2800);
    });
  }

  /* ---------- the studio's Preview only (RenderOptions.editorPreview): a published page runs none of this ---------- */
  if (D.ed) {
    // Tell the studio which link a drawing is when it is activated, so it can bring up that
    // link's form. Every activation goes through sel, so sel is wrapped. The message is the slot
    // id, read off the drawing, and nothing else from the page. The frame's origin is opaque and
    // the studio may be a file:// page, so there is no origin to name as the target: "*" is safe
    // because a slot id is all the message holds.
    const pick = sel;
    sel = (k) => {
      pick(k);
      const o = d.querySelector<HTMLElement>(".obj.selected");
      if (o && o.dataset.k == k) {
        W.name = ""; // a drawing was just activated: the page that follows shows its panel
        parent.postMessage({ type: "scena:tap", slot: o.dataset.k }, "*");
      }
    };
    // After an edit the studio renders the page again with the tapped drawing selected, and the
    // frame starts again at its top. A frame keeps its name across that, so the place the page was
    // last scrolled to is kept in it and put back: the page does not move under a person who has
    // scrolled it, to the plain list for one. Right after a tap there is no such place yet. Then
    // the open panel is brought into view, and once more when the typeface has arrived and moved
    // it, unless the page has been scrolled in between.
    W.addEventListener("scroll", () => { W.name = "" + W.scrollY; }, { passive: true });
    if (!body.hidden) {
      if (W.name) W.scrollTo(0, +W.name);
      else {
        const back = () => body.parentElement!.scrollIntoView({ block: "nearest" });
        back();
        const y = W.scrollY;
        d.fonts.ready.then(() => { if (W.scrollY == y) back(); });
      }
    }
  }

  /* ---------- the beacons (plan §6.4): a published page's alone (RenderOptions.ids), never a demo's, and only where it is served ---------- */
  // Each is sent to the page's own origin and asks nothing back: no cookie, no storage, nothing that
  // tells one visitor from another. A page opened from a file has no origin to send to, and a browser
  // with beacons switched off (Firefox's beacon.enabled) has no sendBeacon: neither sends anything.
  if (D.p && !D.demo && location.protocol.startsWith("http") && N.sendBeacon) {
    const p = D.p, send = (path: string, body: View | Click | Times) => N.sendBeacon(path, JSON.stringify(body));
    // A view, once for a load, when the page is first shown: one loaded hidden (a tab opened
    // behind another, a page prerendered) sends it when it is first looked at. A page Back restores
    // from the browser's cache runs no script again: its view was sent when it loaded (one Back
    // loads again is a load like any other). The referrer's host alone, never
    // its path or query; a page on the same host is where the visitor came from as much as any
    // (another person's page on the public host), so it is sent as it is.
    let viewed = 0;
    const view = () => {
      if (d.hidden || viewed) return;
      viewed = 1;
      send(VIEW_PATH, { p, r: D.r!, ref: d.referrer && new URL(d.referrer).hostname, w: VIEWPORTS.find(([, under]) => W.innerWidth < under)![0] });
    };
    view();
    d.addEventListener("visibilitychange", view);
    // A click on one of the page's links, by the pointer or the keyboard (Enter on a link is a
    // click), with a modifier key or the middle button (a new tab), each of which follows it: the
    // main button's click, or the middle button's auxclick, each once, where a browser fires both;
    // the right button only opens a menu. Nothing waits for the beacon: the link is followed as it would be.
    const follow = (e: MouseEvent) => {
      const s = linkAt(e);
      if (s && e.button == (e.type == "click" ? 0 : 1)) send(CLICK_PATH, { p, s });
    };
    d.addEventListener("click", follow);
    d.addEventListener("auxclick", follow);
    // The load's two times (plan §9.2, Gate 1), sent once, when the page is first hidden: how long
    // its largest part took to draw, the last largest-contentful-paint before then (the browser
    // gives none after the first tap or key); and its slowest response to a tap or a key, the
    // longest event of any interaction (interactionId), the first input among them, which the
    // browser gives however quick (the others only from 16 ms, the least durationThreshold may
    // ask). The slowest is INP itself for a load of under fifty interactions; past that it is above
    // INP, by the one in fifty INP leaves out. Nothing is sent by a page that loaded hidden (a tab
    // opened behind another, a page prerendered), whose times would not be a visitor's wait; by a
    // browser that measures no LCP; nor again: a page Back restores from the browser's cache runs
    // no script, so it was sent as the page was left, and the restore sends none. No work is done
    // on a frame: the browser hands the entries over when it has them.
    if (!d.hidden && W.PerformanceObserver) {
      let l = 0, i = 0;
      const take = (es: PerformanceEntryList) => es.forEach((e) => {
        if (e.entryType[0] == "l") l = e.startTime;
        else if ((e as PerformanceEventTiming).interactionId || e.entryType[0] == "f") i = Math.max(i, e.duration);
      });
      const o = new PerformanceObserver((list) => take(list.getEntries()));
      // a type the browser does not know is let go; one that throws (an older observe) ends the list
      try {
        for (const type of ["largest-contentful-paint", "event", "first-input"]) o.observe({ type, buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
      } catch {}
      // once: the observer let go, a later time to hide finds no LCP left to send
      d.addEventListener("visibilitychange", () => {
        if (!d.hidden) return;
        take(o.takeRecords());
        o.disconnect();
        // whole milliseconds; no INP for no interaction, nor for one the browser timed at 0
        const t: Times = { p, l: Math.round(l) };
        if ((i = Math.round(i))) t.i = i;
        if (l) send(TIMES_PATH, t);
        l = 0;
      });
    }
  }
})();
