import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { fontFaces, pageCss, resolvePalette } from "@scena/renderer";
import { TYPEFACES } from "@scena/scene";
import { store, useStudio, type Tab } from "../store.ts";
import { hostHooks, type StudioAddress, type StudioBadge, type StudioControl, type StudioMenuItem, type StudioNotice, type StudioSaving } from "../host.ts";
import { toast } from "../ui.ts";
import * as actions from "../actions.ts";
import { useNarrow } from "../hooks.ts";
import { TopBar } from "./TopBar.tsx";
import { LayersPanel } from "./LayersPanel.tsx";
import { LinksPanel } from "./LinksPanel.tsx";
import { isBuiltIn, notPlacedAt, notPlacedLinks } from "../model.ts";
import { Workspace } from "./Workspace.tsx";
import { Inspector } from "./Inspector.tsx";
import { ExportDialog, FramesChoiceDialog, ImportErrorsDialog, ReplaceDialog, ResetDialog, SetAsideDialog } from "./Dialogs.tsx";
import { ScenePicker } from "./ScenePicker.tsx";
import { Feedback } from "./Feedback.tsx";
import { NoticeBar, useShownQuietly } from "./NoticeBar.tsx";
import { TooltipProvider, hasFiles } from "./ui.tsx";

const inField = (t: EventTarget | null) => !!(t as Element | null)?.closest?.("input, textarea, select, [contenteditable]");

export interface StudioProps {
  /**
   * What the app that mounts the studio shows about the person's account, at the end of the top
   * bar: the web app's sign-in link, or who is signed in, the way to their account page and a way
   * to sign out. The studio knows nothing about accounts; the single-file build has none and
   * leaves this out.
   *
   * The bar says what it has room for through two class names (studio.css): give a line of
   * text that needs a wide window `account-wide`, and the words inside a link or a button
   * `account-words`, as a direct child of it next to its icon. Neither is shown where the bar
   * is too narrow, so each control needs a name of its own (an `aria-label`). A link or a button
   * whose words are `account-wide` shows its icon only where they are not shown. A control the bar
   * has room for on an ample window alone is `account-ample`, and one it has room for down to an
   * ordinary phone `account-phone`: below 1024 px, and below 372 px, it is not shown, and the host
   * offers it in More (`menu`) instead. A box around the controls is best none (`display: contents`),
   * so that one that is not shown leaves no gap.
   */
  account?: ReactNode;
  /**
   * A second place the host keeps the work, beside this browser (the web app: the person's
   * account). The studio still saves the work in this browser as it always has; with this it
   * also tells the host of each change and each save, shows the host's words in its save
   * indicator, and lets the host open other work in place of what is open, keeping that aside
   * (host.ts says what each part does). The single-file build leaves it out, and the indicator
   * then says "Saved in this browser", as it always has.
   */
  saving?: StudioSaving;
  /**
   * The page's address, where the host gives pages their addresses (the web app, from the
   * person's account; host.ts says what each part is). The inspector's "Page address" field
   * becomes a row that shows it, with the host's control beside it; the frame label, the
   * Preview's address bar, the Page panel's head and the export's file names show it, or none;
   * and the draft carries it. The single-file build leaves it out, and the field stays, the
   * draft's handle being the address, as it always was.
   */
  address?: StudioAddress;
  /**
   * The "Made with Scena" row at the end of the inspector's "Words", where the host publishes the page
   * (the web app, for a signed-in person whose page the account keeps; host.ts says what each part
   * is): a switch for the line at the foot of the published page, the host's words under it, and
   * whether the host holds it on. The single-file build leaves it out, and has no such row.
   */
  badge?: StudioBadge;
  /**
   * A strip under the top bar with the host's news and its control (the web app: "sign in to
   * save and publish", for a visitor who is not signed in, once they have changed something; "you
   * have unpublished changes", for a published page whose work has moved on; "your page was taken
   * down", which wraps at every width). The host decides
   * when there is one, and takes it away; the studio shows it and takes it away at a moment that
   * moves nothing under the person's hands (host.ts, StudioNotice). The single-file build leaves
   * it out.
   */
  notice?: StudioNotice;
  /**
   * The host's items in the More menu, between the studio's own and "Start over" (the web app:
   * "Publish the version before…" and "Unpublish…" while the page is published). Their words and
   * what they do are the host's. The single-file build leaves it out, and the menu is as it was.
   */
  menu?: StudioMenuItem[];
  /**
   * The host's Publish control, put in the top bar after Export (the web app: one button of three
   * faces, for a signed-in person whose page the account keeps). With it, Publish is the bar's one
   * primary: Export becomes an ordinary button, and on a phone it goes into the More menu, so that
   * Publish keeps its words there. The control is the host's, words and all; it keeps one width
   * across what it says, so that nothing in the bar moves. The single-file build leaves it out,
   * and Export stays the primary, as it always was. docs/adr/0014-publish-pipeline.md
   */
  publish?: ReactNode;
  /**
   * Where the host serves the curated typefaces' files, as an absolute address ending in "/" (the
   * web app: its own /fonts/). The studio then takes the six faces from there wherever a page's
   * typeface shows: the canvas and the Typeface cards, from @font-face rules in this document;
   * the Preview and the scene picker's cards, whose sandboxed frames have no origin of their own,
   * from that address, which their pages' policy names (RenderOptions.fonts). The single-file
   * build leaves it out: its document links the faces from Google Fonts, and so do the pages it
   * shows and exports. docs/adr/0012-self-hosted-typefaces.md
   */
  fonts?: string;
}

/** What the host may ask of the studio (host.ts). */
const control: StudioControl = {
  work: () => store.work(),
  replace: (work, why) => store.replaceForHost(work, why),
  swap: (why) => store.swapForHost(why),
  say: (text, tone = "") => toast(text, tone),
  select: (id) => {
    const { scene, page } = store.getSnapshot(), loose = notPlacedLinks(scene, page).find((l) => l.id === id);
    const at = loose ? loose.sel : scene.slots.find((s) => s.id === id)?.objectId;
    if (!at) return;
    // as a press on its row in the Links list does: the link's form, on a phone on its tab
    store.set({ tab: "inspect" });
    actions.editLink(at);
  },
};

export function App({ account, saving, address, badge, notice, menu, publish, fonts }: StudioProps = {}) {
  const { sel, view, rev, forceMotion, tab, scene, page } = useStudio();

  // The host's callbacks, for the store to call (host.ts). The latest props are read each time,
  // so the host may hand in new ones with each render; with no host there are none.
  const host = useRef(saving);
  useLayoutEffect(() => { host.current = saving; });
  const hosted = !!saving;
  useEffect(() => {
    if (!hosted) return;
    hostHooks.changed = (work) => host.current?.onChange?.(work);
    hostHooks.saved = (work) => host.current?.onSaved?.(work);
    host.current?.onOpen?.(control);
    return () => { hostHooks.changed = null; hostHooks.saved = null; };
  }, [hosted]);
  // The host's address, for what shows it and for the draft (store.ts, setAddress): before the
  // first paint, so that no address the page does not have is shown for a frame.
  const handle = address ? address.handle : undefined;
  useLayoutEffect(() => { store.setAddress(handle); }, [handle]);
  // A built-in scene is filled in, not designed: its links instead of layers, and a canvas that
  // only selects (model.ts, isBuiltIn).
  const locked = isBuiltIn(scene);
  const narrow = useNarrow();
  const [exportOpen, setExportOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  // Said once, as soon as it happens; the More menu has it after that. Work the host set aside
  // to open its own (host.ts, replace) is the host's to tell of.
  const [setAsideOpen, setSetAsideOpen] = useState(store.setAsideOnLoad);
  const shownNotice = useShownQuietly(notice);
  const [problems, setProblems] = useState<string[]>([]);
  const [dropping, setDropping] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);

  // The page CSS, scoped to .stage. It styles the canvas and the layer thumbnails.
  const stageCss = useMemo(
    () => pageCss(scene, resolvePalette(scene, page), { root: ".stage", body: ".stage", scope: ".stage ", editor: !locked, forceMotion }),
    [rev, forceMotion, locked], // documents are mutated in place
  );
  // The six faces, from where the host serves them, for the canvas and the Typeface cards. A face
  // is fetched only once text is set in it, so the ones no card shows cost nothing. They have a
  // <style> of their own: a browser makes a document's faces again whenever the text of the
  // element that holds their rules changes, and the stage's CSS changes with the scene, the
  // palette and the motion switch.
  const faces = useMemo(() => (fonts ? TYPEFACES.map((f) => fontFaces(f, fonts)).join("\n") : ""), [fonts]);

  // On a phone, picking a drawing on the canvas brings its settings up; picking it in the list stays in the list.
  const prevSel = useRef(sel);
  useEffect(() => {
    if (narrow && sel && sel !== prevSel.current && !document.activeElement?.closest("#panel-layers")) store.set({ tab: "inspect" });
    prevSel.current = sel;
  }, [sel, narrow]);

  // Undo and redo, and the zoom shortcuts. Text fields keep their own undo.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (inField(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && !e.altKey && (k === "z" || k === "y")) {
        e.preventDefault();
        if (k === "y" || e.shiftKey) actions.redo(); else actions.undo();
        return;
      }
      if (!mod && !e.altKey && e.shiftKey && store.getSnapshot().view === "edit") {
        if (e.code === "Digit1") { e.preventDefault(); store.set({ zoom: "fit" }); }
        else if (e.code === "Digit0") { e.preventDefault(); store.set({ zoom: 1 }); }
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  // Drop files anywhere; over the canvas they land where they were dropped.
  useEffect(() => {
    let depth = 0;
    // a built-in scene takes no drawings: no veil invites the drop, and addFiles says why
    const enter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDropping(!isBuiltIn(store.getSnapshot().scene)); } };
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setDropping(false); };
    const over = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      depth = 0;
      setDropping(false);
      if (e.defaultPrevented || !e.dataTransfer?.files?.length) return; // the Frames section took it
      e.preventDefault();
      const inEdit = store.getSnapshot().view === "edit";
      const at = inEdit && (e.target as Element).closest?.(".desk") ? actions.canvasPoint(e.clientX, e.clientY) : null;
      if (!inEdit) store.set({ view: "edit" });
      void actions.addFiles([...e.dataTransfer.files], at);
    };
    addEventListener("dragenter", enter);
    addEventListener("dragleave", leave);
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragenter", enter);
      removeEventListener("dragleave", leave);
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
    };
  }, []);

  const tabs: { id: Tab; label: string; panel: string }[] = [
    { id: "layers", label: locked ? "Links" : "Layers", panel: "panel-layers" },
    { id: "inspect", label: !sel ? "Page" : locked || notPlacedAt(scene, page, sel) ? "Link" : "Drawing", panel: "inspector" },
  ];
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t.id === tab);
    const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : (i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
    store.set({ tab: tabs[next]!.id });
    document.getElementById(`tab-${tabs[next]!.id}`)?.focus();
  };

  return (
    <TooltipProvider delayDuration={400} skipDelayDuration={200}>
      {faces ? <style>{faces}</style> : null}
      <style>{stageCss}</style>
      <div className={`app${dropping ? " dropping" : ""}`} data-view={view} data-notice={shownNotice ? "" : undefined}>
        {/* the workspace, which holds the canvas in Edit and the page in Preview: the canvas itself is not there in Preview */}
        <a className="skip" href="#workspace">Skip to the canvas</a>
        <a className="skip" href="#inspector">Skip to the inspector</a>
        <TopBar onExport={() => setExportOpen(true)} onImport={() => importInput.current?.click()} onReset={() => setResetOpen(true)} onSetAside={() => setSetAsideOpen(true)} account={account} saving={saving?.words ?? null} menu={menu} publish={publish} />
        {/* a strip of other news is a new one, said as it appears */}
        {shownNotice ? <NoticeBar key={shownNotice.lead} notice={shownNotice} /> : null}
        {locked
          ? <LinksPanel hidden={narrow && tab !== "layers"} />
          : <LayersPanel hidden={narrow && tab !== "layers"} />}
        <Workspace fonts={fonts} />
        {/* On a phone the two panels are tabs. The tabs are in a region of their own, as everything else is in a
            landmark, and each controls its panel, which stays the landmark it is on a wider screen. */}
        {narrow && view === "edit" ? (
          <section className="tabs" aria-label="Panels">
            <div role="tablist" aria-label="Panels" onKeyDown={onTabKey}>
              {tabs.map((t) => (
                <button key={t.id} type="button" role="tab" className="tab" id={`tab-${t.id}`} aria-controls={t.panel}
                  aria-selected={tab === t.id} tabIndex={tab === t.id ? 0 : -1} onClick={() => store.set({ tab: t.id })}>
                  {t.label}
                </button>
              ))}
            </div>
          </section>
        ) : null}
        {/* in Preview the inspector is beside the page, or under it on a phone, with no tabs */}
        <Inspector hidden={narrow && view === "edit" && tab !== "inspect"} address={address} badge={badge} />
        <div className="drop-veil" aria-hidden="true"><p>Drop to add your drawings</p></div>
      </div>
      <input ref={importInput} type="file" id="import-file" accept=".json,application/json" multiple hidden
        onChange={async (e) => {
          const fs = [...(e.target.files || [])];
          e.target.value = "";
          if (fs.length) setProblems(await actions.importFiles(fs));
        }} />
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} onImport={() => importInput.current?.click()} />
      <ResetDialog open={resetOpen} onClose={() => setResetOpen(false)} />
      <SetAsideDialog open={setAsideOpen} onClose={() => setSetAsideOpen(false)} />
      <ImportErrorsDialog problems={problems} onClose={() => setProblems([])} />
      <FramesChoiceDialog />
      <ScenePicker fonts={fonts} />
      <ReplaceDialog />
      <Feedback />
    </TooltipProvider>
  );
}
