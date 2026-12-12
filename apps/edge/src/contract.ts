// What the publish pipeline writes and the Worker reads: the keys in KV and R2, a pointer's shape,
// a page object's metadata, and the typefaces' files with the headers they are served with; and
// what the Worker writes and the web app reads, a beacon's data point in Analytics Engine, and a
// load's times in a dataset of their own. It
// imports nothing of the Worker's, so the web app takes it as it is (@scena/edge/contract), and
// it serves the files with the same headers. docs/adr/0013-edge-worker.md
import { TYPEFACES, fontFile, isHandle } from "@scena/scene";
import { HOST_MAX } from "@scena/scene/beacon";

/** KV: the pointer for a handle, on the public host (scena.example/<handle>). */
export const handleKey = (handle: string): string => `h:${handle}`;

/**
 * KV: the pointer for a custom hostname, which serves its page at its own "/". The hostname as a
 * URL's `hostname` gives it, which is what the Worker looks up: lowercase, punycode, no port.
 */
export const hostKey = (hostname: string): string => `d:${hostname}`;

/**
 * A pointer, as JSON in KV. A page at its published revision; a page that is there and not
 * published at the moment (taken down); or, under a handle alone, an address a page left, which
 * leads to the page's handle now until `until` (an ISO 8601 time: the end of the hold, as
 * heldHandle in @scena/db gives it). No key at all: nothing lives at the address, or a page that
 * has never been published does (the pipeline writes pointers from a page's first publish on).
 */
export type Pointer =
  | { pageId: string; revisionId: string }
  | { pageId: string; revisionId: null }
  | { movedTo: string; until: string };

// Page and revision ids are the database's random UUIDs, and go into an R2 key.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Whether a value is a page's or a revision's id as the database writes one: a UUID, lowercase. A pointer's ids and a beacon's are held to it. */
export const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** A pointer read from KV, or null for anything that is not one: what is not a pointer points nowhere. */
export function readPointer(value: unknown): Pointer | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (isId(v.pageId) && (v.revisionId === null || isId(v.revisionId))) return { pageId: v.pageId, revisionId: v.revisionId };
  if (isHandle(v.movedTo) && typeof v.until === "string" && Number.isFinite(Date.parse(v.until))) return { movedTo: v.movedTo, until: v.until };
  return null;
}

/**
 * R2: where every file of a page is, each revision's page and image: what an account's deletion
 * lists and removes, a file no revision names included (apps/web/account/delete.ts).
 */
export const pageFiles = (pageId: string): string => `p/${pageId}/`;

/**
 * R2: a page as it was rendered for publishing (renderPage with `fonts: "/fonts/"`), under its
 * revision, so the object never changes: a new publish is a new key.
 */
export const pageKey = (pageId: string, revisionId: string): string => `${pageFiles(pageId)}${revisionId}.html`;

/**
 * R2: a page's link preview image (renderOg, drawn at publish), beside the page under the same
 * revision, so it changes with every publish and never for a revision.
 */
export const cardKey = (pageId: string, revisionId: string): string => `${pageFiles(pageId)}${revisionId}.png`;

/**
 * Where the public host serves a page's link preview image: under the page's own address, by its
 * revision (scena.example/pia/<revision>.png). The handle lets the Worker ask the page's pointer,
 * so that the image goes when the page does; the revision makes it another address at each publish,
 * which link previews, keeping an image by its address for a long time, then fetch afresh.
 */
export const cardPath = (handle: string, revisionId: string): string => `/${handle}/${revisionId}.png`;

/** The handle and revision a path names, when it is cardPath's to the letter; null for anything else, which is no image. */
export function cardOf(path: string): { handle: string; revisionId: string } | null {
  const [root, handle, file, ...more] = path.split("/");
  if (root !== "" || more.length || !isHandle(handle) || !file?.endsWith(".png")) return null;
  const revisionId = file.slice(0, -".png".length);
  return isId(revisionId) ? { handle, revisionId } : null;
}

/**
 * A page object's custom metadata: the SHA-256 of its script, in base64, as RUNTIME_SHA256 was
 * when the page was rendered. The policy the Worker sends with the page names it, so a page keeps
 * its own runtime's hash whatever the renderer's is today.
 */
export const SCRIPT_SHA256 = "script-sha256";

/**
 * How long anything may keep an object of R2, whose key changes with its bytes: a year, without
 * asking again. The pipeline writes it on each object it puts, the Worker sends it with what the
 * edge cache keeps, and the typefaces' files are served with it.
 */
export const OBJECT_CACHE = "public, max-age=31536000, immutable";

/** What a link preview image is stored and served with: a PNG, never sniffed for anything else, kept a year. */
export const CARD_HEADERS = {
  "Content-Type": "image/png",
  "Cache-Control": OBJECT_CACHE,
  "X-Content-Type-Options": "nosniff",
} as const;

/** R2: a typeface's file, under the name fontFile gives it; the bytes of fonts/<name>, never replaced. */
export const fontKey = (name: string): string => `fonts/${name}`;

/** The files the Worker serves at /fonts/<name>: the curated typefaces', and never Inter's, which no page is set in. */
export const FONT_FILES: ReadonlySet<string> = new Set(TYPEFACES.flatMap((face) => face.files.map((file) => fontFile(face, file))));

/**
 * What a typeface's file is served with, by the Worker and by the web app alike. Its name
 * changes with its bytes, so any cache may keep it for a year without asking again. A sandboxed
 * frame (the studio's Preview, a scene card) has an opaque origin, so its fetch of a font, which
 * is always a cross-origin request in CORS mode, needs any origin allowed; no cookie goes with
 * it, and none is wanted.
 */
export const FONT_HEADERS = {
  "Content-Type": "font/woff2",
  "Cache-Control": OBJECT_CACHE,
  "Access-Control-Allow-Origin": "*",
} as const;

/**
 * Analytics Engine: a beacon (@scena/scene/beacon) as the Worker writes it, one data point, whose
 * one index is the page's id and whose blobs are these values, in this order, each a string, ""
 * where the beacon has none: the page's id; "view" or "click"; the link's slot (a click's); the host
 * of the referrer and the viewport's class, the plan's device (a view's); and the country, as
 * Cloudflare gives it. The dataset's columns are named by place, blob1 (the page's id) to blob6 (the
 * country), so whatever reads them back (the nightly rollup, the dashboard) takes the place from
 * here, never from memory; and the order never changes, since the points written keep theirs. Not
 * in @scena/scene/beacon beside the beacon's own names: the page's runtime is bundled from that
 * module, and a value it does not use there still changed the runtime's bytes.
 */
export const BLOBS = ["page", "kind", "slot", "referrer", "device", "country"] as const;

/** The column of the dataset a blob of BLOBS is in, by its place there: "referrer" is blob4. What reads the dataset (apps/web/stats) names a column by this alone. */
export const blobColumn = (name: (typeof BLOBS)[number]): string => `blob${BLOBS.indexOf(name) + 1}`;

/**
 * The dataset's name: the binding's in wrangler.jsonc, which cannot import it, and a table's in the
 * SQL API, written as a plain SQL name so that a query needs no quotes. A test holds the two to one
 * name (apps/edge/test/worker.test.ts).
 */
export const DATASET = "scena_beacons";

/**
 * Analytics Engine: a load's two times (@scena/scene/beacon, Times) as the Worker writes them, one
 * data point in a dataset of their own, SPEED_DATASET, whose one index is the page's id and whose
 * doubles are these, in this order, each in whole milliseconds: how long the page's largest part
 * took to draw (its LCP), and its slowest response to a tap or a key (its INP), 0 for a load with
 * none, written so rather than left out, since what a double not written reads back as is not
 * said. No blob: nothing of the visitor, not even the country, is in it. A dataset of its own so
 * that every reader of DATASET (the nightly rollup, the stats page), which holds each row to a view
 * or a click, never meets one, and so that these points are not sampled with a page's counts.
 * docs/adr/0020-speed-for-visitors.md
 */
export const DOUBLES = ["lcp", "inp"] as const;

/** The column of SPEED_DATASET a double of DOUBLES is in, by its place there: "inp" is double2. What reads the times (apps/web/stats/speed.ts) names a column by this alone. */
export const doubleColumn = (name: (typeof DOUBLES)[number]): string => `double${DOUBLES.indexOf(name) + 1}`;

/** The times' dataset: the second binding's in wrangler.jsonc, held to this name by the same test as DATASET. */
export const SPEED_DATASET = "scena_speed";

/**
 * A time is kept under a minute: a page that took longer to draw, or a tap that took longer to
 * answer, is not a wait anyone sat through but a machine asleep or a tab left loading; and a
 * made-up time cannot be larger. The Worker keeps no time outside (0, TIME_MAX), and the reader
 * holds what the SQL API answers to the same.
 */
export const TIME_MAX = 60_000;

/** Whether a value is a time as a data point holds one: whole milliseconds, above nothing and under TIME_MAX. */
export const isTime = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v < TIME_MAX;

/**
 * A referrer's host as a data point holds it, lowercased (the Worker does that first): letters,
 * digits, "-" and "_", in labels that "." parts, none of them empty, HOST_MAX characters at most; or
 * "", no referrer. A web host's name as a URL's hostname gives it is one, "_" included; so is an
 * app's, as Chrome on Android names the app a page was opened from (android-app://com.Slack/, whose
 * hostname keeps its capitals). Looked at a character at a time, once each, so a value of any length
 * takes linear time. The Worker takes a view's referrer by it, and the nightly rollup holds what the
 * dataset gives back to it.
 */
export function isHost(v: string): boolean {
  if (v.length > HOST_MAX) return false;
  for (let i = 0; i < v.length; i++) {
    const c = v[i]!;
    if (c === ".") { if (i === 0 || i === v.length - 1 || v[i - 1] === ".") return false; }
    else if (!((c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c === "-" || c === "_")) return false;
  }
  return true;
}
