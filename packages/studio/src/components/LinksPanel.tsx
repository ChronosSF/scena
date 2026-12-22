// The left panel of a built-in scene: its links, in the order of the plain list, and under them the
// links that came from another scene and have no drawing in this one (sheet AK). The drawings
// are fixed, so there is nothing to upload, reorder or delete; each row opens the link's form.

import { useEffect, useMemo, type ReactNode } from "react";
import { Eye, EyeOff, Link, Lock, Shapes } from "lucide-react";
import { safeHref, type ObjectLayer, type Slot } from "@scena/scene";
import { store, useStudio } from "../store.ts";
import { KIND_LABELS, canTurnOff, isHidden, linkName, notPlacedLinks, slotRows } from "../model.ts";
import { drawingThumb, thumbTheme } from "../thumbs.ts";
import { notPlacedNote } from "../switching.ts";
import * as actions from "../actions.ts";
import { IconButton } from "./ui.tsx";

/** One link's row: a button that opens its form (`opens`, a selection), with `note` beside its name, and what else the row offers (`children`). */
function Row({ opens, name, note, hidden, thumb, children, ...rest }: { opens: string; name: string; note: string; hidden: boolean; thumb: ReactNode; children?: ReactNode } & Record<`data-${string}`, string>) {
  const isSel = useStudio().sel === opens;
  return (
    <li className={`layer${isSel ? " is-sel" : ""}${hidden ? " is-hidden" : ""}`} {...rest}>
      {/* on a phone the form is on the other tab; a row has nothing else to offer, so it goes there */}
      <button type="button" className="layer-main" data-layer-button={opens} aria-pressed={isSel} onClick={() => { store.select(opens); store.set({ tab: "inspect" }); }}>
        {thumb}
        <span className="layer-name">{name}</span>
        {note ? <span className="layer-note">{note}</span> : null}
      </button>
      {children}
    </li>
  );
}

function LinkRow({ slot, layer }: { slot: Slot; layer: ObjectLayer }) {
  const { scene, page, rev } = useStudio();
  const link = page.links[slot.id];
  const hidden = isHidden(page, layer);
  const theme = thumbTheme(page);
  const thumb = useMemo(() => drawingThumb(scene, page, layer, `lk-${layer.id}`), [rev, layer.id]); // documents mutate in place
  // what is still to do, at a glance: a link that is on and goes nowhere
  const note = hidden ? "Off" : !link ? "Not set up" : !safeHref(link.url) ? "No address" : "";
  return (
    <Row opens={layer.id} name={slot.label} note={note} hidden={hidden} data-link-row={slot.id}
      thumb={<span className="layer-thumb">{thumb ? <span className="stage thumb-scope" data-theme={theme} dangerouslySetInnerHTML={{ __html: thumb }} /> : <Shapes aria-hidden="true" strokeWidth={1.75} />}</span>}>
      {link && canTurnOff(scene, slot) ? (
        <span className="layer-tools">
          <IconButton size="sm" icon={hidden ? EyeOff : Eye} label={hidden ? `Show ${slot.label} on the page` : `Hide ${slot.label} from the page`} onClick={() => actions.toggleHidden(layer.id)} data-ui="visibility" />
        </span>
      ) : null}
    </Row>
  );
}

/** What stands for the drawing of a link that has none. */
export const NoDrawing = () => <span className="layer-thumb none"><Link aria-hidden="true" strokeWidth={1.75} /></span>;

/**
 * "Not placed" (sheet AK, frames 4 and 7): the page's links with no drawing in its scene, there only
 * while there are some. A row is named by the link's title, with what it is for beside it, or what a
 * drawing's row says of a link that is off or goes nowhere.
 */
export function NotPlacedLinks() {
  const { scene, page } = useStudio();
  const links = notPlacedLinks(scene, page);
  if (!links.length) return null;
  return (
    <div className="not-placed" data-ui="not-placed">
      <div className="layers-head">
        <span className="section-title" id="not-placed-title">Not placed</span>
        <span className="count-badge">{links.length}</span>
      </div>
      <ol className="layers" aria-labelledby="not-placed-title" aria-describedby="not-placed-note">
        {links.map(({ link, id, sel }) => (
          <Row key={id} opens={sel} name={linkName(link)} hidden={!link.enabled} note={!link.enabled ? "Off" : !safeHref(link.url) ? "No address" : KIND_LABELS[link.origin.kind]} thumb={<NoDrawing />} data-not-placed={id} />
        ))}
      </ol>
      <p className="links-intro" id="not-placed-note">{notPlacedNote(page)}</p>
    </div>
  );
}

/** A request for a row of the panel (actions.ts, remove and removeLink): the row takes the focus. */
export function useRowFocus(): void {
  const { focus } = useStudio();
  useEffect(() => {
    if (focus?.target === "list") document.querySelector<HTMLButtonElement>(`#panel-layers [data-layer-button="${CSS.escape(focus.id)}"]`)?.focus();
  }, [focus?.n]);
}

export function LinksPanel(props: { hidden?: boolean }) {
  const { scene } = useStudio();
  const rows = slotRows(scene);
  useRowFocus();
  return (
    <aside className="panel panel-left" id="panel-layers" aria-label="Links" hidden={props.hidden}>
      <div className="panel-head">
        <h2 className="panel-title">Links</h2>
        <span className="layer-badge" style={{ marginRight: 8 }} data-ui="ready-made"><Lock aria-hidden="true" strokeWidth={2} />Ready-made</span>
      </div>
      <p className="links-intro">Choose a drawing, here or on the canvas, and give it your link.</p>
      <div className="layers-head">
        <span className="section-title" id="links-title">In the plain list's order</span>
        <span className="count-badge">{rows.length || ""}</span>
      </div>
      <ol className="layers" aria-labelledby="links-title">
        {rows.map(({ slot, layer }) => <LinkRow key={slot.id} slot={slot} layer={layer} />)}
      </ol>
      <NotPlacedLinks />
      <div className="panel-foot">
        The drawings in a ready-made scene stay as they were made. To choose another scene, or to start over with drawings of your own, open the More menu.
      </div>
    </aside>
  );
}
