// The Terms: /terms, one of the app's own pages, open to anyone (sheet V). The footer under every
// app page links here, as sign-in's line does. Its words are legal/texts.ts's.
// docs/adr/0017-legal-and-privacy.md
import type { Metadata } from "next";
import { TERMS } from "../../legal/texts.ts";
import { LegalPage } from "../_ui/LegalPage.tsx";

export const metadata: Metadata = { title: `${TERMS.title} · Scena` };

export default function TermsPage() {
  return <LegalPage text={TERMS} />;
}
