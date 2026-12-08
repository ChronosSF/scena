// What the sign-in form shows, as the server action hands it back (actions.ts). Shared by the
// form in the browser and the action on the server, so it holds nothing but plain data; and the
// rule an email address typed into a form is held to, and how a field is read from what a form
// posted, which the report page's form shares (publishing/reports.ts).

/** The longest an email address may be. */
export const EMAIL_MAX = 254;
// One "@" with text around it, and no space: linear on any input. Supabase Auth checks the rest.
const EMAIL = /^[^\s@]+@[^\s@]+$/;

/** Whether `text` is an email address, by the rule the forms hold it to. */
export const isEmail = (text: string): boolean => text.length <= EMAIL_MAX && EMAIL.test(text);

/** A form's field as text, "" for none (a form posted by anyone may leave out or replace any field). */
export const field = (form: FormData, name: string): string => {
  const v = form.get(name);
  return typeof v === "string" ? v : "";
};

export interface SignInState {
  /** Asking for the email, or typing the code from it. */
  step: "email" | "code";
  /** The address the person typed. It is theirs, and it is sent back so the code step can name it. */
  email: string;
  /** What went wrong just now, as a sentence for the person, or null. */
  problem: string | null;
  /** The field the problem is about. */
  field: "email" | "code" | null;
  /** How many emails were sent from this page, so that a new one is announced as new. */
  sent: number;
}

export const START: SignInState = { step: "email", email: "", problem: null, field: null, sent: 0 };
