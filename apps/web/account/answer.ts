// What the deletion's form is answered (account/actions.ts), which the form shows, and the account
// page's addresses: plain data, shared by the form in the browser and the action on the server.
// docs/adr/0017-legal-and-privacy.md

/** The account page. */
export const ACCOUNT_PATH = "/account";
/** Where anyone who is not signed in is sent from it, and back to it once they are (auth/return-to.ts). */
export const ACCOUNT_SIGN_IN = "/sign-in?next=%2Faccount";
/** The page after a deletion. */
export const DELETED_PATH = "/account/deleted";

/**
 * The page after a deletion, as the deletion sends the browser there: told which page was deleted
 * (`page`, the database's random id), whose work this browser may keep. The page removes that work
 * and loads itself afresh without it (app/account/deleted/ForgetHere.tsx).
 */
export const deletedPath = (pageId: string | null): string => (pageId ? `${DELETED_PATH}?${new URLSearchParams({ page: pageId })}` : DELETED_PATH);

/**
 * A problem, the field it is about, and what was typed, which the field shows again, with
 * JavaScript or without. A deletion that went through is answered with the page after it, and one
 * asked for by nobody signed in with the sign-in page: neither comes back here.
 */
export interface DeleteState {
  problem: string | null;
  field: "email" | null;
  typed: string;
}

export const UNASKED: DeleteState = { problem: null, field: null, typed: "" };
