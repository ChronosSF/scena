// The studio, inside the web app. This file renders on the server and holds only what a server
// can know: the title, the stylesheet, who is signed in, and their saved page. The typefaces
// and the theme the stylesheet builds on are the root layout's, for every page.
// The studio itself reads localStorage and the document, so it is loaded in the browser
// (StudioLoader.tsx) and nothing of it is in the HTML the server sends.
import type { Metadata } from "next";
import "@scena/studio/studio.css";
import { studioAccount } from "../../auth/server.ts";
import { StudioLoader } from "./StudioLoader.tsx";

/**
 * How long a request to this route may run where it is hosted, in seconds: its server actions run
 * here, the publish pipeline among them, whose calls outside are each given a few seconds at most
 * (publishing/outside.ts, WAIT_MS), and one that fails after it may have told the edge tells it
 * again. Well inside this, so that a publish is never cut off between its steps by the limit.
 */
export const maxDuration = 30;

export const metadata: Metadata = {
  title: "Scena Studio",
  description: "Bring your own drawings: turn illustrations into a tappable link-in-bio page.",
};

export default async function StudioPage() {
  // the person's address, for the top bar, and their page, for the studio to open or save
  // over: never the session, which stays in its cookie
  const { signIn, signedIn, saved } = await studioAccount();
  return (
    // the studio's stylesheet lays out the children of #root as children of the body
    <div id="root">
      <StudioLoader signIn={signIn} signedIn={signedIn} saved={saved} />
    </div>
  );
}
