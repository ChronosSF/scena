// What item 23b's two server actions answer (gate/actions.ts): plain data, shared by the studio's strip
// and the question's form in the browser and the actions on the server. docs/adr/0024-gate-numbers.md

import type { Answer } from "@scena/db";

/** "Tell me when it can" or "Leave the list": done, for the session's account; or no one signed in; or it could not be done just now (the reason in the server's log). */
export type ListAnswer = { ok: true } | { ok: false; reason: "signed-out" | "unavailable" };

/**
 * The question's page: the question (with the problem when a press could not be recorded just now,
 * not drawn, approved on 16 December 2026); the answer recorded; or a link that does not work, whatever the reason.
 */
export type QuestionState = { kind: "asked"; problem: string | null } | { kind: "answered"; answer: Answer } | { kind: "gone" };

export const ASKED: QuestionState = { kind: "asked", problem: null };
export const GONE: QuestionState = { kind: "gone" };
