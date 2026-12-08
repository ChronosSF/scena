// Who runs Scena, and where privacy requests go: the three details the Privacy and Terms pages print
// where their drafts had words in brackets, kept here and nowhere else. The founder gives them
// before launch ("Later, before launch", 8 December 2026). Until then they are empty: each page
// says in brackets what is missing, as the drafts do (texts.ts, detailWords), and `pnpm legal`
// lists what is missing in one line. A change here is a change of both texts: their date changes
// with it. docs/adr/0017-legal-and-privacy.md

export interface Operator {
  /** The name of the person or company that runs Scena, as it is to be printed. */
  name: string;
  /** Its postal address, on one line. */
  postalAddress: string;
  /** The email address privacy requests go to. */
  privacyEmail: string;
}

export const OPERATOR: Operator = {
  name: "",
  postalAddress: "",
  privacyEmail: "",
};
