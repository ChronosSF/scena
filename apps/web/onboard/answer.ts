// What the stop page shows (item 25, sheet AI), as it opens and as a press is answered (onboard/actions.ts):
// plain data, shared by the page's form in the browser and the server. docs/adr/0026-onboarding-emails.md

/**
 * The question, "Stop these emails?" (with the problem when a press could not be recorded just now,
 * not drawn, approved on 17 December 2026); the emails stopped, after the press and whenever the link is opened again; or a link
 * that does not work, whatever the reason.
 */
export type StopState = { kind: "asked"; problem: string | null } | { kind: "stopped" } | { kind: "gone" };

export const STOP_ASKED: StopState = { kind: "asked", problem: null };
export const STOPPED: StopState = { kind: "stopped" };
export const STOP_GONE: StopState = { kind: "gone" };
