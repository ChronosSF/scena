// "Start with a scene" (the landing page): the studio's address that opens it with its scene picker,
// where it would otherwise show a visitor its empty start (app/studio/MountedStudio.tsx, which then
// takes the word out of the address). A word no person reads. A module of its own, so that the
// studio's script carries this and none of the landing page's words. docs/adr/0027-landing-page.md

export const START_WORD = "scenes";
export const START_PATH = `/studio?${START_WORD}`;
