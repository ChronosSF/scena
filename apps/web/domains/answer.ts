// What a domain's forms are answered (domains/actions.ts), which they show, and the account page's
// address for the question "Remove domain" asks once more: plain data, shared by the forms in the
// browser and the actions on the server. docs/adr/0023-domains.md

/** The field's problem and what was typed, which it shows again, with JavaScript or without. */
export interface ConnectState { problem: string | null; typed: string }
export const UNCONNECTED: ConnectState = { problem: null, typed: "" };

/** The question's problem, when the domain could not be removed. */
export interface RemoveState { problem: string | null }
export const UNREMOVED: RemoveState = { problem: null };

/** The account page with "Remove domain" asked once more in the section's place, so that it opens without JavaScript too, as ?delete does. */
export const REMOVE_DOMAIN = "/account?remove-domain";

/** How much the field takes: more than any domain name, so that what is refused is refused by the rule, never cut. */
export const TYPED_MAX = 300;
