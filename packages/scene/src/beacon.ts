// @scena/scene/beacon: the beacons a published page sends (plan §6.4, and §9.2's times), declared once for the
// page's runtime, which sends them (packages/renderer/runtime/runtime.ts), and the edge Worker,
// which takes them (apps/edge/src/worker.ts). A module of its own and not in @scena/scene's index,
// as ./card is: the runtime is bundled into every page within its budget and takes this alone. It
// imports nothing, and every value in it is written as it is, so the bundle takes only what it uses.
//
// The runtime cannot take this from the Worker's contract (@scena/edge/contract): the renderer is
// a package the Worker depends on, not the other way, and the contract brings the typefaces' table
// with it. The scene package is the one both already depend on.

/** Where a page sends a view, and a click: paths of its own origin, which the Worker answers on every host it serves a page on. */
export const VIEW_PATH = "/_/v";
export const CLICK_PATH = "/_/c";
/** Where a page sends its load's two times, once, as it is first hidden (Times). */
export const TIMES_PATH = "/_/t";

/**
 * The viewport's classes, as a view gives the visitor's: each name with the width, in CSS pixels,
 * that its viewport is narrower than, the last taking the rest. A phone held upright is under 600,
 * a tablet under 1024, and anything wider is a laptop, a desktop or a tablet on its side: the
 * fewest that tell what a page is seen on (the plan's `device`, §5) without telling one visitor
 * from another.
 */
export const VIEWPORTS = [["phone", 600], ["tablet", 1024], ["wider", Infinity]] as const;
export type Viewport = (typeof VIEWPORTS)[number][0];

/**
 * A view, sent once for a load of a page: the page's id and the id of the revision it is (the
 * database's UUIDs), the host of the page the visitor came from ("" for none), and the class of
 * the viewport. Sent as a string of JSON, plain text, so that the browser asks nothing first.
 */
export interface View { p: string; r: string; ref: string; w: Viewport }

/** A click, sent when a visitor follows one of the page's links: the page's id and the link's slot. */
export interface Click { p: string; s: string }

/**
 * A load's two times (plan §9.2, Gate 1), sent once, as the page is first hidden: the page's id,
 * how long its largest part took to draw (`l`, its Largest Contentful Paint) and its slowest
 * response to a tap or a key (`i`, the load's Interaction to Next Paint), each in whole
 * milliseconds; no `i` for a load with no tap or key. Nothing else, of the visitor or the page.
 */
export interface Times { p: string; l: number; i?: number }

/** The longest host a view may name: a DNS name's 253 characters. */
export const HOST_MAX = 253;

/** The most of a beacon's body the Worker reads: a view at its longest, its host HOST_MAX long, is 362 bytes. */
export const BEACON_BYTES = 512;
