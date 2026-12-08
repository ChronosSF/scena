"use client";
// On the page after a deletion, as the deletion sent the browser there: the work the studio kept in
// this browser for the page just deleted is removed (account/here.ts), and the page is loaded
// afresh, with the sentence that says so when there was any. Loaded afresh so that nothing of the
// studio this document may still hold, opened before the account page in the same tab, is left in
// it either; and so that the page's id leaves the address and the history. Nothing is shown: the
// page's own words are around it. docs/adr/0017-legal-and-privacy.md
import { useEffect } from "react";
import { DELETED_PATH } from "../../../account/answer.ts";
import { forgetHere } from "../../../account/here.ts";
import { browserStorage } from "../../../activation/here.ts";

export function ForgetHere({ pageId }: { pageId: string }) {
  useEffect(() => {
    const removed = forgetHere(browserStorage(), pageId);
    location.replace(removed ? `${DELETED_PATH}?here` : DELETED_PATH);
  }, [pageId]);
  return null;
}
