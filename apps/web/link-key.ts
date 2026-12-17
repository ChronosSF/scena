// The random key a link in an email of ours carries, which is all the page it opens needs to know
// whose it is, with no sign-in: the one question's (gate/question.ts, item 23b) and a reminder's stop
// link (onboard/emails.ts, item 25). 128 random bits, 32 lowercase hex digits in the link, kept
// nowhere but in the email: the database keeps its SHA-256 alone (a fast hash is enough for a key of
// 128 random bits: nobody guesses one), so that a copy of it holds no link that works. What a request
// carries is held to the key's shape before it is hashed or asked about.
// docs/adr/0024-gate-numbers.md, Decision 3; docs/adr/0026-onboarding-emails.md

import { createHash, randomBytes } from "node:crypto";

const KEY = /^[0-9a-f]{32}$/;
/** Whether `v` is a key as a link carries one: 32 lowercase hex digits, one way to match, a fixed length. */
export const isKey = (v: unknown): v is string => typeof v === "string" && KEY.test(v);
/** A new key: 128 random bits from the platform's generator. */
export const newKey = (): string => randomBytes(16).toString("hex");
/** What the database keeps of a key: its SHA-256, in hex. */
export const keyHashOf = (key: string): string => createHash("sha256").update(key).digest("hex");
