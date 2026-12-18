// The studio as a package: one editor, mounted by the single-file build (apps/studio) and by
// the web app (apps/web). See docs/adr/0004-one-studio-two-apps.md.
//
// The styles are a separate entry, "@scena/studio/studio.css", which the app that mounts the
// studio imports. Nothing here imports a stylesheet, so a test or a server can load a module of
// the studio without a bundler that understands CSS.
//
// The studio reads localStorage and the document, so it renders in a browser only. An app that
// renders on a server has to load this module on the client (apps/web/app/studio).
export { App as Studio, type StudioProps } from "./components/App.tsx";
export type { SaveWords, StudioAddress, StudioBadge, StudioControl, StudioMenuItem, StudioNotice, StudioSaving, StudioWork } from "./host.ts";
// for a host's own dialog over the studio (the web app's address picker), in the studio's style
export { Dialog } from "./components/Dialog.tsx";
export { Button } from "./components/ui.tsx";
export { showMoreFaces } from "./more-faces.ts";
export { exposeForChecks } from "./handle.ts";
// whether the work holds something of the person's own (a drawing, a background or a lettered name
// of theirs, words they typed): the web app offers its list on drawings of one's own by it (item 23b)
export { hasWork } from "./model.ts";
// the scene picker over the empty start, and nowhere else: the web app's landing page leads there (item 26)
export { openPickerAtStart } from "./actions.ts";
