// How the studio and the web app count and name things in a sentence, once for both: its own module,
// which reaches neither the store nor a browser, so that the web app's server and its sentences
// (apps/web/publishing) take it without loading the studio, as they do saved.ts.

import type { NotPlacedLink, SlotKind } from "@scena/scene";

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** A number as a word, up to `upTo` (ten at most), and in digits past it: "three", "12". */
export const numberWord = (n: number, upTo = NUMBERS.length): string => (n <= upTo ? NUMBERS[n - 1] : undefined) ?? String(n);
/** A word as a sentence starts with it: "Three". */
export const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** Names in one phrase: "Shop", "Shop and Blog", "Shop, Blog and Instagram"; or, for a choice, "Shop, Blog or Instagram". */
export const listed = (names: readonly string[], type: "conjunction" | "disjunction" = "conjunction"): string => new Intl.ListFormat("en-GB", { type }).format(names);

/** What a link is for, by its kind. */
export const KIND_LABELS: Record<SlotKind, string> = {
  portfolio: "Portfolio", shop: "Shop", commissions: "Commissions", social: "Social",
  newsletter: "Newsletter", contact: "Contact", custom: "Custom",
};
/** A link not placed as its row, its form and every sentence name it: by its title, or by what it is for while it has none. */
export const linkName = (link: NotPlacedLink): string => link.title.trim() || KIND_LABELS[link.origin.kind];
