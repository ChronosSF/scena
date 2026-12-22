import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, ChevronDown, ExternalLink, Maximize2, RotateCw, Shapes, Trash2 } from "lucide-react";
import { slotStatus } from "@scena/renderer";
import { ADDRESS_PREFIX, HANDLE_RULE, LIMITS, isHandle, safeHref, type CommissionStatus, type Layer, type LinkContent, type Motion, type ObjectLayer, type PageDocument, type SlotKind } from "@scena/scene";
import { addressOf, store, useStudio } from "../store.ts";
import type { StudioAddress, StudioBadge } from "../host.ts";
import { useNarrow, useReducedMotion } from "../hooks.ts";
import { CANVASES, KIND_LABELS, SURFACES, canTurnOff, currentSurface, defaultLink, getLayer, isBuiltIn, linkName, notPlacedAt, offeredPalettes, slotOf, slotRows, type NotPlaced, type Surface } from "../model.ts";
import { listed } from "../words.ts";
import { drawingThumb, thumbTheme } from "../thumbs.ts";
import { assetSummary } from "../describe.ts";
import * as actions from "../actions.ts";
import { APPEARANCE, SceneNameInput, setAppearance } from "./TopBar.tsx";
import { Button, IconButton, Menu, MenuContent, MenuItem, MenuTrigger, NumberField, Section, Segmented, SelectField, Switch, TextField } from "./ui.tsx";
import { NoDrawing } from "./LinksPanel.tsx";
import { FramesSection } from "./FramesSection.tsx";
import { BackgroundInspector, LetteringSection, TypefaceSection, UseAsSection } from "./BoardSections.tsx";
import { isBackground } from "../board.ts";

const MOD = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+";

export function Inspector(props: { hidden?: boolean; address?: StudioAddress | undefined; badge?: StudioBadge | undefined }) {
  const { scene, page, sel, focus, view } = useStudio();
  const narrow = useNarrow();
  const reduced = useReducedMotion();
  const panel = useRef<HTMLElement>(null);
  const locked = isBuiltIn(scene);
  const picked = getLayer(scene, sel);
  // a built-in scene offers its links and the page; nothing else on it is there to select
  const layer = locked && picked?.type !== "object" ? undefined : picked;
  const loose = notPlacedAt(scene, page, sel);
  const label = loose ? "Link settings" : !layer ? "Page settings" : locked ? "Link settings" : isBackground(scene, layer) ? "Background settings" : "Drawing settings";

  // A drawing tapped in the preview asks for its link's title (actions.editLink). The field takes
  // the focus and is scrolled into this panel. On a narrow screen it goes to the top of the form,
  // right under the Page settings row, so it stays above the on-screen keyboard that the focus
  // raises. A link the page has nothing for yet has no field: the panel takes the focus. A request
  // made before this panel was on screen (the web app mounts the studio again on the way back to
  // it) is not acted on. A link put on a drawing or removed changes what this panel shows, and what
  // had the focus goes with it ("panel"): the panel takes it, at its top, and no field, which would
  // raise a phone's keyboard.
  const handled = useRef(focus?.n);
  useEffect(() => {
    if (focus?.n === handled.current) return;
    handled.current = focus?.n;
    if (focus?.target === "panel" && panel.current) { panel.current.scrollTop = 0; panel.current.focus(); return; }
    if (focus?.target !== "title" || focus.id !== sel) return;
    const field = panel.current?.querySelector<HTMLInputElement>('input[name="link-title"]');
    if (!field) { panel.current?.focus(); return; }
    field.focus({ preventScroll: true });
    (field.closest(".field") || field).scrollIntoView({ block: narrow ? "start" : "nearest", behavior: reduced ? "auto" : "smooth" });
  }, [focus?.n]);

  // In Preview, the way back from a drawing to the page's settings. Edit has the canvas for it (a
  // press on the empty workspace, Escape on a drawing) and, on a phone, the tabs. Preview has
  // neither: on a phone the page fills its pane edge to edge, and on a wide screen a press around
  // the page is for a pointer only. The panel then takes the focus, at its top: not the Name
  // field, which would raise a phone's keyboard for what is only a change of panel. Its row stays
  // at the top of the panel while the form scrolls under it, and says which drawing the form is
  // for: a tap in the preview scrolls the form to the Title, past the drawing's own heading.
  const toPage = () => {
    store.select(null);
    requestAnimationFrame(() => {
      const p = panel.current;
      if (!p) return;
      p.scrollTop = 0;
      p.focus();
    });
  };

  return (
    <aside className="panel panel-right" id="inspector" ref={panel} tabIndex={-1} aria-label={label} hidden={props.hidden}>
      {view === "preview" && (layer || loose) ? (
        <div className="insp-back">
          <Button variant="ghost" icon={ArrowLeft} onClick={toPage} data-ui="to-page">Page settings</Button>
          {/* the heading below says it to a screen reader */}
          <span className="insp-back-name" aria-hidden="true">{loose ? linkName(loose.link) : layer!.name || layer!.id}</span>
        </div>
      ) : null}
      {loose ? <NotPlacedInspector key={sel} loose={loose} />
        : !layer ? <PageInspector address={props.address} badge={props.badge} />
        : locked && layer.type === "object" ? <SlotInspector key={layer.id} layer={layer} />
        : isBackground(scene, layer) ? <BackgroundInspector key={layer.id} layer={layer} />
        : <LayerInspector key={layer.id} layer={layer} />}
    </aside>
  );
}

// ------------------------------------------------------------------ a link

/** Where a link is in a page: on a slot's drawing, or among the links not placed. The fields read it there, and write it there. */
type Find = (page: PageDocument) => LinkContent | undefined;
const editor = (find: Find) => (fn: (l: LinkContent) => void) => { store.change(({ page }) => { const l = find(page); if (l) fn(l); }); };

/**
 * The words and the address of one link. The same fields serve a drawing of your own, a slot of a
 * built-in scene and a link not placed. That one has no button on the page, so no button text here
 * (it is kept, sheet AK); its plain-list wording is a field when it has one, since visitors read it.
 */
function LinkFields({ find, placed = true }: { find: Find; placed?: boolean }) {
  const link = find(useStudio().page), edit = editor(find);
  const [worded] = useState(placed || !!link?.listLabel); // as it was opened: a field does not go as it is emptied
  if (!link) return null;
  return (
    <>
      <TitleField find={find} />
      <TextField label="Description" value={link.description} max={LIMITS.description} multiline name="link-description" onChange={(v) => edit((l) => { l.description = v; })} />
      {placed ? <TextField label="Button text" value={link.cta} max={40} name="link-cta" onChange={(v) => edit((l) => { l.cta = v; })} /> : null}
      <UrlField find={find} />
      {worded ? <TextField label="Wording in the plain list" value={link.listLabel || ""} max={60} placeholder={link.title || "Same as the title"}
        hint="The text-only list under the drawing, for screen readers and quick visitors."
        onChange={(v) => edit((l) => { if (v) l.listLabel = v; else delete l.listLabel; })} /> : null}
    </>
  );
}

/**
 * A field whose value in the document has to stay valid, so that saved work always opens.
 * The field shows what was typed; the document gets a value only when the caller says which
 * (the typed text when it is valid, something safe otherwise, or nothing, which leaves the
 * document as it is). When the document changes from elsewhere (undo, a rename, an import)
 * the field follows it.
 */
function useDraft(inDocument: string, write: (v: string) => void): [string, (typed: string, toStore?: string) => void] {
  const [draft, setDraft] = useState(inDocument);
  const wrote = useRef(inDocument); // what this field last put in the document
  useEffect(() => {
    if (inDocument === wrote.current) return;
    wrote.current = inDocument;
    setDraft(inDocument);
  }, [inDocument]);
  return [draft, (typed, toStore) => {
    setDraft(typed);
    if (toStore === undefined || toStore === inDocument) return;
    wrote.current = toStore;
    write(toStore);
  }];
}

/** A link needs a title to be on, so an emptied field keeps the last title in the document and says why. */
function TitleField({ find }: { find: Find }) {
  const link = find(useStudio().page);
  const [draft, type] = useDraft(link?.title ?? "", (v) => editor(find)((l) => { l.title = v; }));
  if (!link) return null;
  return (
    <TextField label="Title" value={draft} max={60} name="link-title"
      check={(v) => (v.trim() ? null : { level: "error", text: link.title ? `A link needs a title. The page keeps "${link.title}" until you type one.` : "A link needs a title." })}
      onChange={(v) => type(v, v.trim() ? v : undefined)} />
  );
}

/**
 * The address is stored only when it is one. While it is not, the link has no address: it
 * does not keep pointing at the one being replaced, and the page stays valid.
 */
function UrlField({ find }: { find: Find }) {
  const link = find(useStudio().page);
  const [draft, type] = useDraft(link?.url ?? "", (v) => editor(find)((l) => { l.url = v; }));
  if (!link) return null;
  return (
    <TextField label="URL" value={draft} type="url" inputMode="url" placeholder="https://… or mailto:…" name="url"
      check={(v) => {
        if (!v.trim()) return { level: "warn", text: "Add an address so the button goes somewhere." };
        const s = safeHref(v);
        if (!s) return { level: "error", text: "Use a web address (https://…) or an email (mailto:…). Until it is one, the link has no address." };
        if (s !== v.trim()) return { level: "", text: `Will open ${s}` };
        return null;
      }}
      onChange={(v) => type(v, safeHref(v) ? v.trim() : "")} />
  );
}

function CommissionFields({ find }: { find: Find }) {
  const link = find(useStudio().page), edit = editor(find);
  if (!link) return null;
  return (
    <>
      <Segmented label="Commission status" full value={link.status || "open"} onChange={(v: CommissionStatus) => edit((l) => { l.status = v; })}
        options={[{ value: "open", label: "Open" }, { value: "closed", label: "Closed" }, { value: "waitlist", label: "Waitlist" }]} />
      <div style={{ marginTop: 12 }}>
        <TextField label="Note" value={link.statusNote || ""} max={80} placeholder="Booking for spring 2027." name="status-note" onChange={(v) => edit((l) => { l.statusNote = v; })} />
      </div>
    </>
  );
}

/**
 * One slot of a built-in scene: the link's words and address, on or off, and the commission
 * status where the slot has one. The drawing itself is not editable, so there is no name
 * field, placement, frames or tap area here (development plan section 2.3).
 */
function SlotInspector({ layer }: { layer: ObjectLayer }) {
  const { scene, page, rev } = useStudio();
  const slot = slotOf(scene, layer);
  const theme = thumbTheme(page);
  const thumb = useMemo(() => drawingThumb(scene, page, layer, `insp-${layer.id}`), [rev, layer.id]); // documents mutate in place
  if (!slot) return null;
  const find: Find = (p) => p.links[slot.id], link = find(page);
  const on = link?.enabled !== false;
  return (
    <div>
      <div className="insp-head">
        <span className="layer-thumb">{thumb ? <span className="stage thumb-scope" data-theme={theme} dangerouslySetInnerHTML={{ __html: thumb }} /> : <Shapes aria-hidden="true" strokeWidth={1.75} />}</span>
        <div className="insp-name">
          <h2 className="insp-title" data-ui="slot-title">{slot.label}</h2>
          <p className="insp-meta">{KIND_LABELS[slot.kind]} link</p>
        </div>
      </div>
      <Section title="Link" action={link && canTurnOff(scene, slot)
        ? <Switch label={`Show ${slot.label} on the page`} checked={on} onChange={() => actions.toggleHidden(layer.id)} id="slot-on" /> : undefined}>
        {link ? (
          <>
            {on ? null : <p className="section-note first">Off: the drawing and its line in the plain list are left out of the page. What you typed is kept.</p>}
            <LinkFields find={find} />
          </>
        ) : (
          <>
            <p className="field-hint">This page has nothing for {slot.label} yet.</p>
            <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => store.change(({ page: p }) => { p.links[slot.id] = defaultLink(slot); })}>Set up this link</button>
          </>
        )}
      </Section>
      {/* a commission link keeps its status on whichever drawing it came to, and the page shows it there */}
      {link && slotStatus(slot, link) ? <Section title="Commissions"><CommissionFields find={find} /></Section> : null}
    </div>
  );
}

/**
 * A link not placed (sheet AK, frame 5): the drawing to put it on, its words and address in the same
 * fields as a drawing's link, the commission status where it has one, and the way to take it off the page.
 */
function NotPlacedInspector({ loose }: { loose: NotPlaced }) {
  const { link, at } = loose, find: Find = (p) => p.notPlaced?.[at];
  return (
    <div>
      <div className="insp-head">
        <NoDrawing />
        <div className="insp-name">
          <h2 className="insp-title" data-ui="link-name">{linkName(link)}</h2>
          <p className="insp-meta">{KIND_LABELS[link.origin.kind]} link · Not placed{link.enabled ? "" : " · Off"}</p>
        </div>
      </div>
      <PutOn loose={loose} />
      <Section title="Link"><LinkFields find={find} placed={false} /></Section>
      {slotStatus(null, link) ? <Section title="Commissions"><CommissionFields find={find} /></Section> : null}
      <div className="section">
        <Button variant="danger" className="btn-block" onClick={() => actions.removeLink(loose)} data-ui="remove-link">Remove this link</Button>
        <p className="section-note">Takes it off the page and out of the plain list. Undo brings it back.</p>
      </div>
    </div>
  );
}

/**
 * "Put it on": the scene's drawings, to choose one. Drawn as a choice (sheet AK) and made as a menu:
 * a choice puts the link there at once and brings up that drawing's form, and an arrow key on a
 * closed <select> would choose on the way.
 */
function PutOn({ loose }: { loose: NotPlaced }) {
  const id = useId(), rows = slotRows(useStudio().scene);
  if (!rows.length) return null;
  return (
    <Section title="Drawing">
      <div className="field">
        <span className="field-label" id={`${id}-l`}>Put it on</span>
        <Menu>
          <span className="select-wrap">
            <MenuTrigger asChild>
              <button type="button" className="select" aria-labelledby={`${id}-l ${id}-v`} aria-describedby={`${id}-h`} data-ui="put-on"><span id={`${id}-v`}>Choose a drawing…</span></button>
            </MenuTrigger>
            <ChevronDown aria-hidden="true" strokeWidth={1.75} />
          </span>
          <MenuContent>
            {rows.map(({ slot }) => <MenuItem key={slot.id} onSelect={() => actions.putOnDrawing(loose, slot.id)} data-put-on={slot.id}>{slot.label}</MenuItem>)}
          </MenuContent>
        </Menu>
        <p className="field-hint" id={`${id}-h`}>{listed(rows.map((r) => r.slot.label), "disjunction")}. The link that is on the drawing now comes here, to Not placed, so nothing is lost.</p>
      </div>
    </Section>
  );
}

// ------------------------------------------------------------------ a drawing

function LayerInspector({ layer }: { layer: Layer }) {
  const { scene, page, rev } = useStudio();
  const slot = slotOf(scene, layer);
  const find: Find = (p) => (slot ? p.links[slot.id] : undefined), link = find(page);
  const clickable = layer.type === "object";
  const name = layer.name || layer.id;
  const t = layer.transform || { x: 0, y: 0 };
  const theme = thumbTheme(page);
  const thumb = useMemo(() => drawingThumb(scene, page, layer, `insp-${layer.id}`), [rev, layer.id]); // documents mutate in place
  const order = scene.layers.filter((l) => l.type !== "background");
  const front = order[order.length - 1]?.id === layer.id, back = order[0]?.id === layer.id;

  const edit = (fn: (l: Layer) => void) => store.change(({ scene: s }) => { const l = getLayer(s, layer.id); if (l) fn(l); });

  return (
    <div>
      <div className="insp-head">
        <span className="layer-thumb">{thumb ? <span className="stage thumb-scope" data-theme={theme} dangerouslySetInnerHTML={{ __html: thumb }} /> : <Shapes aria-hidden="true" strokeWidth={1.75} />}</span>
        <div className="insp-name">
          {/* the panel's heading, for a screen reader: the name is a field here, and the sections under it are a level below */}
          <h2 className="sr-only">{layer.name || layer.id}</h2>
          <input className="input" aria-label="Drawing name" value={name} maxLength={40} data-ui="layer-name"
            onChange={(e) => {
              const v = e.target.value;
              store.change(({ scene: s, page: p }) => {
                const l = getLayer(s, layer.id);
                if (!l) return;
                const was = l.name;
                l.name = v;
                const sl = slotOf(s, l);
                if (sl) {
                  sl.label = v || l.id;
                  const lk = p.links[sl.id];
                  if (lk && v && (lk.title === was || !lk.title)) lk.title = v; // an untouched title follows the name
                }
              });
            }} />
          <p className="insp-meta" title={assetSummary(scene, layer)}>{assetSummary(scene, layer)}</p>
        </div>
        <div className="insp-actions">
          <IconButton size="sm" icon={ArrowUp} label="Bring forward" shortcut="Alt+↑" disabled={front} onClick={() => actions.reorder(layer.id, 1)} />
          <IconButton size="sm" icon={ArrowDown} label="Send back" shortcut="Alt+↓" disabled={back} onClick={() => actions.reorder(layer.id, -1)} />
          <IconButton size="sm" icon={Trash2} label="Delete" shortcut="Del" className="danger" onClick={() => actions.remove(layer.id)} data-ui="delete" />
        </div>
      </div>

      <Section title="Placement">
        <div className="nums">
          <NumberField label="X" prefix="X" value={t.x} onCommit={(v) => actions.moveTo(layer.id, "x", v)} name="x" />
          <NumberField label="Y" prefix="Y" value={t.y} onCommit={(v) => actions.moveTo(layer.id, "y", v)} name="y" />
          <NumberField label="Rotation" prefix={<RotateCw aria-hidden="true" strokeWidth={1.75} />} value={t.rotate || 0} suffix="°" min={-180} max={180} onCommit={(v) => actions.rotateTo(layer.id, v)} name="rotate" />
          <NumberField label="Size" prefix={<Maximize2 aria-hidden="true" strokeWidth={1.75} />} value={Math.round((t.scale ?? 1) * 100)} suffix="%" step={1} min={3} max={2000} onCommit={(v) => actions.scaleTo(layer.id, v / 100)} name="size" />
        </div>
        <p className="section-note">Drag on the canvas, or drag a field's label. Arrows nudge the selected drawing.</p>
      </Section>

      <FramesSection layer={layer} />

      <Section title="Link" action={<Switch label="Clickable" checked={clickable} onChange={() => actions.toggleClickable(layer.id)} id="clickable" />}>
        {clickable && slot && link ? (
          <>
            <SelectField label="Kind" value={slot.kind} onChange={(v: SlotKind) => actions.setKind(slot.id, v)}
              options={(Object.entries(KIND_LABELS) as [SlotKind, string][]).map(([value, label]) => ({ value, label }))} />
            <LinkFields find={find} />
          </>
        ) : (
          <p className="field-hint">Decoration for now: it boils with the rest, but nothing happens on tap. Make it clickable to give it a link, a hover lift, a drawn ring and a line in the plain list.</p>
        )}
      </Section>

      {clickable && link && slotStatus(slot, link) ? (
        <Section title="Commissions"><CommissionFields find={find} /></Section>
      ) : null}

      {clickable && layer.type === "object" ? (
        <Section title="Tap area">
          {layer.hotspot.shape === "auto" ? (
            <>
              <div className="range-row">
                <input type="range" min={0} max={48} step={1} value={layer.hotspot.pad} aria-label="Padding around the drawing"
                  onChange={(e) => edit((l) => { if (l.type === "object" && l.hotspot.shape === "auto") l.hotspot = { shape: "auto", pad: Number(e.target.value) }; })} />
                <output>{layer.hotspot.pad}</output>
              </div>
              <p className="section-note">Padding around the drawing. The ellipse is the ring visitors see on tap, and taps inside it count.</p>
            </>
          ) : (
            <>
              <p className="field-hint">A hand-placed tap area from the scene.</p>
              <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => edit((l) => { if (l.type === "object") l.hotspot = { shape: "auto", pad: 16 }; })}>Use an automatic tap area</button>
            </>
          )}
        </Section>
      ) : null}

      <UseAsSection layer={layer} />
    </div>
  );
}

// ------------------------------------------------------------------ the page

function PageInspector({ address, badge }: { address: StudioAddress | undefined; badge: StudioBadge | undefined }) {
  const studio = useStudio();
  const { scene, page } = studio;
  const shown = addressOf(studio);
  // A built-in scene leaves the page its words, its palette and its motion. The lettering, the
  // typeface and the board belong to the scene, so those sections are not shown.
  const locked = isBuiltIn(scene);
  const pal = scene.theme.palettes.find((p) => p.id === page.theme.palette);
  return (
    <div>
      <div className="panel-head">
        <h2 className="panel-title">Page</h2>
        {shown ? <span className="faint num" style={{ fontSize: 12 }}>{ADDRESS_PREFIX}{shown}</span> : null}
      </div>
      <Section title="Profile">
        <NameField name={page.profile.displayName} />
        <TextField label="Bio" value={page.profile.bio} max={LIMITS.bio} multiline name="bio" onChange={(v) => store.change(({ page: p }) => { p.profile.bio = v; })} />
        {address ? <AddressRow address={address} /> : <HandleField handle={page.handle} />}
      </Section>

      {locked ? null : <LetteringSection />}
      {locked ? null : <TypefaceSection />}

      <Section title="Palette">
        <div className="palettes" role="radiogroup" aria-label="Palette">
          {offeredPalettes(scene).map((p) => (
            <label className="pal" key={p.id} title={p.name || p.id}>
              <input type="radio" name="palette" value={p.id} checked={p.id === page.theme.palette} aria-label={p.name || p.id}
                onChange={() => store.change(({ page: pg }) => { pg.theme.palette = p.id; delete pg.theme.wanted; })} />
              <span className="pal-chip" aria-hidden="true">
                <span style={{ background: p.light.paper }}>{(["line", "accent1", "accent2"] as const).map((r) => <i key={r} style={{ background: p.light[r] }} />)}</span>
                <span style={{ background: p.dark.paper }}>{(["line", "accent1", "accent2"] as const).map((r) => <i key={r} style={{ background: p.dark[r] }} />)}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="pal-caption">{pal?.name || pal?.id}</p>
        <p className="section-note">Two-colour riso pairs, each checked for contrast in light and dark.</p>
      </Section>

      <Section title="Appearance">
        <div className="field-row">
          <span className="field-label">Light or dark</span>
          <Segmented label="Page appearance" iconOnly value={page.theme.mode} onChange={setAppearance} options={APPEARANCE} />
        </div>
        <div className="field-row" style={{ marginTop: 12 }}>
          <span className="field-label">Motion</span>
          <Segmented label="Motion" value={page.motion} onChange={(v: Motion) => store.change(({ page: p }) => { p.motion = v; })}
            options={[{ value: "auto", label: "Auto" }, { value: "reduced", label: "Reduced" }, { value: "off", label: "Off" }]} />
        </div>
        <p className="section-note">Auto boils the lines and respects each visitor's reduced-motion setting. Reduced boils slowly. Off keeps every line still.</p>
      </Section>

      {locked ? null : (
        <Section title="Canvas">
          {/* the top bar has no room for the scene name on a phone */}
          <div className="field show-narrow">
            <label className="field-label" htmlFor="scene-name-narrow"><span>Scene name</span></label>
            <SceneNameInput className="input" id="scene-name-narrow" />
          </div>
          <SelectField label="Surface" value={currentSurface(scene)} onChange={(v: Surface) => actions.setSurface(v)} options={SURFACES.map((s) => ({ value: s.id, label: s.label }))} />
          <SelectField label="Size" value={`${scene.canvas.width}x${scene.canvas.height}`} onChange={(v) => actions.setCanvas(v)}
            options={CANVASES.map((c) => ({ value: c.id, label: c.label }))} />
        </Section>
      )}

      <Section title="Words">
        <TextField label="Prompt under the drawing" value={page.copy?.hint || ""} max={120} placeholder={scene.copy?.hint || "Tap anything in the drawing."}
          onChange={(v) => store.change(({ page: p }) => { p.copy = { ...(p.copy || {}), hint: v }; })} />
        <TextField label="Plain list heading" value={page.fallbackList.heading || ""} max={60} placeholder={scene.fallback.heading || "Or skip the drawing"} name="list-heading"
          onChange={(v) => store.change(({ page: p }) => { p.fallbackList.heading = v; })} />
        <TextField label="Description for screen readers" value={page.copy?.sceneLabel || ""} max={200} multiline placeholder={scene.copy?.sceneLabel || "My desk. Each object opens one of my links."}
          onChange={(v) => store.change(({ page: p }) => { p.copy = { ...(p.copy || {}), sceneLabel: v }; })} />
        {badge ? <BadgeRow badge={badge} hidden={page.hideBadge === true} /> : null}
      </Section>

      {locked ? (
        <Section title="Scene">
          <p className="field-hint" data-ui="scene-note">
            {scene.name}{scene.author.displayName ? `, drawn by ${scene.author.displayName}` : ""}. A ready-made scene: its drawings stay as they were made, and the links, the words and the colours are yours.
          </p>
        </Section>
      ) : (
        <Section title="Keyboard">
          <ul className="kbd-list">
            <li><span>Select a drawing</span><kbd>Tab</kbd></li>
            <li><span>Nudge</span><kbd>Arrows</kbd></li>
            <li><span>Rotate</span><kbd>[ ]</kbd></li>
            <li><span>Resize</span><kbd>− +</kbd></li>
            <li><span>Undo</span><kbd>{MOD}Z</kbd></li>
            <li><span>Zoom to fit / 100%</span><kbd>Shift+1 / Shift+0</kbd></li>
          </ul>
        </Section>
      )}
    </div>
  );
}

/** A page needs a name, so an emptied field keeps the last one in the document and says why. */
function NameField({ name }: { name: string }) {
  const [draft, type] = useDraft(name, (v) => store.change(({ page: p }) => { p.profile.displayName = v; p.seo.title = ""; }));
  return (
    <TextField label="Name" value={draft} max={LIMITS.displayName} name="display-name"
      check={(v) => (v.trim() ? null : { level: "error", text: `A page needs a name. It keeps "${name}" until you type one.` })}
      onChange={(v) => type(v, v.trim() ? v : undefined)} />
  );
}

/**
 * The page's address where the host gives it (StudioProps.address): shown, not typed, with the
 * host's control beside it, and a link to the page there once the host says where it leads. A
 * long address is cut short with an ellipsis, so the control stays in the panel. The row is a
 * group named by its label, which the address and the hint describe.
 */
function AddressRow({ address }: { address: StudioAddress }) {
  const id = useId();
  const href = safeHref(address.href);
  const words = address.handle ? <><span className="addr-host">{ADDRESS_PREFIX}</span>{address.handle}</> : null;
  return (
    <div className="field" role="group" aria-labelledby={`${id}-l`} aria-describedby={`${id}-v ${id}-h`} data-ui="address-row">
      <span className="field-label" id={`${id}-l`}>Page address</span>
      <div className="addr">
        {!address.handle
          ? <span className="addr-value addr-none" id={`${id}-v`}>{address.none}</span>
          : href
            // the address, opening the page in a new tab; the icon says it leaves the studio
            ? <a className="addr-value addr-link" id={`${id}-v`} href={href} target="_blank" rel="noopener noreferrer" title={ADDRESS_PREFIX + address.handle} data-ui="address-link">
                <span className="addr-text">{words}</span><ExternalLink aria-hidden="true" strokeWidth={1.75} />
              </a>
            : <span className="addr-value" id={`${id}-v`} title={ADDRESS_PREFIX + address.handle}>{words}</span>}
        {address.action}
      </div>
      <p className="field-hint" id={`${id}-h`}>{address.hint}</p>
    </div>
  );
}

/**
 * "Made with Scena" (StudioProps.badge; sheet AE): the switch is on while the page keeps no choice to
 * hide the line, and switching it is a change of the page like any other (`hideBadge` set, or taken
 * out, so that a page that never chose stays as it was). Held by the host, it is on whatever the page
 * keeps, which stays for when it may be switched again, and unavailable, the host's link after its
 * line. Its line is its description.
 */
export function BadgeRow({ badge, hidden }: { badge: StudioBadge; hidden: boolean }) {
  const id = useId(), link = badge.held?.link;
  return (
    <div className="switch-row" data-ui="badge-row">
      <span>
        <span className="switch-label">Made with Scena</span>
        <span className="field-hint" id={`${id}-h`}>{badge.hint}{link ? <> <a href={link.href} data-ui="badge-see">{link.words}</a></> : null}</span>
      </span>
      <Switch label="Made with Scena" checked={badge.held ? true : !hidden} disabled={!!badge.held} describedBy={`${id}-h`} id="badge-on"
        onChange={() => store.change(({ page: p }) => { if (p.hideBadge) delete p.hideBadge; else p.hideBadge = true; })} />
    </div>
  );
}

/** The page address is stored only when valid; the field keeps what was typed and says why. */
function HandleField({ handle }: { handle: string }) {
  const [draft, setDraft] = useState(handle);
  useEffect(() => { setDraft(handle); }, [handle]);
  return (
    <TextField label="Page address" value={draft} max={30} hint="Also the export file name."
      check={(v) => (isHandle(v) ? null : { level: "error", text: `${HANDLE_RULE}.` })}
      onChange={(v) => { setDraft(v); if (isHandle(v)) store.change(({ page }) => { page.handle = v; }); }} />
  );
}

