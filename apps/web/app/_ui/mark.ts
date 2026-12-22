// The product's working name and its mark, as the app's own pages draw them (Shell.tsx, Brand) and
// the landing page's link preview image (landing/card.ts): the name in this one place, to change
// when the product's name is chosen (issue 47). The mark is two offset circles, the accent's fill
// and an outline in the text's colour, a nod to riso misregistration (docs/design/studio-ui.md,
// Icons), as the studio's top bar draws it. Plain data, for a page and for a tool alike.

export const NAME = "Scena";

export const MARK = {
  viewBox: "0 0 20 20",
  fill: { cx: 11.5, cy: 11.5, r: 6.5 },
  line: { cx: 8.5, cy: 8.5, r: 6.5, width: 1.6 },
} as const;
