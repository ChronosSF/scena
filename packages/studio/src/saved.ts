// Where the studio keeps work in this browser's storage (store.ts): its own module, with nothing
// else in it, so that a host can name the keys without loading the studio, whose store opens the
// saved work as it loads. The web app removes a deleted account's work by them
// (apps/web/account/here.ts).

/** The work as the studio last saved it. */
export const SAVED_KEY = "scene-studio/v1";
/** Where saved work goes when this build cannot open it, or a host sets it aside. Autosave never writes here. */
export const ASIDE_KEY = "scene-studio/v1/set-aside";
/**
 * Why the copy set aside was put there, when the host did it (replaceForHost), in the host's
 * words. Absent for work this build could not open, whose reasons are worked out again.
 */
export const ASIDE_WHY_KEY = "scene-studio/v1/set-aside/why";
