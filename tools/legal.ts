// Lists, in one line, what the Privacy and Terms pages still miss before launch: the operator's
// details (who runs Scena, its postal address, and the address privacy requests go to), which
// apps/web/legal/operator.ts holds and the founder gives, and the example hosts the two texts still
// name (scena.example, app.scena.example), which the real ones replace in apps/web/legal/texts.ts.
// Run before the site goes live: docs/adr/0017-legal-and-privacy.md.
//   pnpm legal
import { PRIVACY, TERMS, hostsIn, launchLine, missingDetails } from "../apps/web/legal/texts.ts";

console.log(launchLine(missingDetails(), [...new Set([PRIVACY, TERMS].flatMap(hostsIn))]));
