"use client";
// The home page opened by a published page's badge (its link to the landing page carries the
// page's address, ?from=<handle>, which the edge Worker passes on): this browser's arrival is
// recorded, once for the browser, as its activation steps are (activation/here.ts). It draws
// nothing. Which page it came from is not sent. docs/adr/0014-publish-pipeline.md, Decision 12
import { useEffect } from "react";
import { visitorHere } from "../activation/here.ts";

export function Arrival() {
  useEffect(() => { void visitorHere().arrived(); }, []);
  return null;
}
