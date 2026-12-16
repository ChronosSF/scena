// What a person typed as their domain, held to a domain name before anything is asked of anyone
// (item 22; docs/adr/0023-domains.md, Decision 2): the one rule, tested without a database
// (test/domains.test.ts). Nothing here looks a name up in DNS or fetches anything from it:
// Cloudflare does that once the name is connected.
//
// - Trimmed and lowercased; read a character at a time and once each, so that a name of any length
//   takes linear time and no expression can read a long one two ways. Of ASCII, only letters,
//   digits, hyphens and dots, so that a scheme, a path, a port, an address in brackets, a wildcard,
//   a space or an underscore is none.
// - A name with a letter that is not ASCII is taken as its punycode form (the WHATWG URL's host
//   parsing, UTS 46), which is what DNS, Cloudflare and a URL's hostname hold, and is shown so from
//   then on (the record's Name, the link, the email): a name that looks like another cannot pass for
//   it. One that has no such form is no domain name.
// - Then: two labels at least, each of 1 to 63 characters, neither beginning nor ending with a
//   hyphen; 253 characters at most; the last label with a letter in it, so that an IP address is none.
// - A name under an ending nobody can register (RFC 6761's and RFC 2606's: test, example, invalid,
//   localhost, and example.com, .net and .org), which Cloudflare refuses too, is no domain name either.
// - One of Scena's own names, or anything under one (`own`: the public host, the app's host and the
//   record's target, compared label by label), is Scena's.

/** The most a domain name may be, and a label of it: DNS's own limits. */
const NAME_MAX = 253, LABEL_MAX = 63;

/** Endings no one can register a name under, by their labels. */
const UNREGISTRABLE = ["test", "example", "invalid", "localhost", "example.com", "example.net", "example.org"].map((e) => e.split("."));

/** A domain name as the rule takes it, or why not: not a domain name (`invalid`), or one of Scena's own (`ours`). */
export type NameRead = { ok: true; hostname: string } | { ok: false; why: "invalid" | "ours" };

/** Whether `labels` end with the labels of `tail`: the name is `tail`, or under it. */
const endsWith = (labels: readonly string[], tail: readonly string[]): boolean =>
  tail.length <= labels.length && tail.every((label, i) => labels[labels.length - tail.length + i] === label);

/** The labels of a name that is all letters, digits, hyphens and dots, read once, a character at a time; null for one that breaks the rule. */
export function labelsOf(name: string): string[] | null {
  if (name.length === 0 || name.length > NAME_MAX) return null;
  const labels: string[] = [];
  let start = 0, letter = false;
  for (let i = 0; i <= name.length; i++) {
    const c = i < name.length ? name[i]! : ".";
    if (c === ".") {
      const length = i - start;
      if (length === 0 || length > LABEL_MAX || name[start] === "-" || name[i - 1] === "-") return null;
      labels.push(name.slice(start, i));
      start = i + 1;
      // the last label's letters are what tell a name from an address
      if (i < name.length) letter = false;
    } else if (c >= "a" && c <= "z") letter = true;
    else if (!((c >= "0" && c <= "9") || c === "-")) return null;
  }
  return labels.length >= 2 && letter ? labels : null;
}

/** A name's punycode form, as a URL's hostname gives it, for a name whose ASCII is letters, digits, hyphens and dots alone; "" where it has none. */
function punycodeOf(name: string): string {
  try { return new URL(`http://${name}`).hostname; } catch { return ""; }
}

/** What `typed` is as a domain name, against Scena's own names (`own`, hostnames). */
export function domainIn(typed: string, own: readonly string[]): NameRead {
  const trimmed = typed.trim();
  if (trimmed.length === 0 || trimmed.length > NAME_MAX) return { ok: false, why: "invalid" };
  let ascii = true;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code >= 0x80) ascii = false;
    // of ASCII, letters, digits, hyphens and dots: nothing a URL would read as more than a name
    else if (!((code >= 0x61 && code <= 0x7a) || (code >= 0x41 && code <= 0x5a) || (code >= 0x30 && code <= 0x39) || code === 0x2d || code === 0x2e)) return { ok: false, why: "invalid" };
  }
  // its punycode form, which the rule then holds as it holds any other
  const name = ascii ? trimmed.toLowerCase() : punycodeOf(trimmed);
  const labels = labelsOf(name);
  if (!labels) return { ok: false, why: "invalid" };
  // Scena's own first: its names' sentence is the one that says why, whatever they end in
  if (own.some((host) => endsWith(labels, host.toLowerCase().split(".")))) return { ok: false, why: "ours" };
  if (UNREGISTRABLE.some((ending) => endsWith(labels, ending))) return { ok: false, why: "invalid" };
  return { ok: true, hostname: name };
}

/**
 * What the record's note says of a name (sheet AF): its first part, which some providers ask for
 * in place of the whole name, and the bare domain and its www. name, worked out from the name alone,
 * its first label off. A name of two labels is a bare domain already, and has no first part.
 */
export function partsOf(hostname: string): { first: string | null; bare: string; www: string } {
  const labels = hostname.split(".");
  const bare = labels.length > 2 ? labels.slice(1).join(".") : hostname;
  return { first: labels.length > 2 ? labels[0]! : null, bare, www: `www.${bare}` };
}
