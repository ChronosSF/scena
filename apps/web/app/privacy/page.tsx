// The Privacy page: /privacy, one of the app's own pages, open to anyone (sheet V). The footer under
// every app page links here, as sign-in's line does, and so does a published page's foot, by way of
// the edge Worker's /privacy. Its words are legal/texts.ts's. docs/adr/0017-legal-and-privacy.md
import type { Metadata } from "next";
import { PRIVACY } from "../../legal/texts.ts";
import { LegalPage } from "../_ui/LegalPage.tsx";

export const metadata: Metadata = { title: `${PRIVACY.title} · Scena` };

export default function PrivacyPage() {
  return <LegalPage text={PRIVACY} />;
}
