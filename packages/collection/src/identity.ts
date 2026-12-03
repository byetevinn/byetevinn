export interface Identity {
  login: string;
  /** Validated alias e-mails (lowercase) that count as "me" for commit authorship. */
  emails: string[];
  /** Logins of own automations to exclude (e.g. the metrics bot). */
  excludedLogins: string[];
}

const same = (a: string | null | undefined, b: string): boolean =>
  a !== null && a !== undefined && a.toLowerCase() === b.toLowerCase();

export function isMe(identity: Identity, login: string | null | undefined): boolean {
  return same(login, identity.login);
}

export function isExcludedActor(identity: Identity, login: string | null | undefined): boolean {
  return identity.excludedLogins.some((l) => same(login, l));
}

export function isMyEmail(identity: Identity, email: string | null | undefined): boolean {
  return identity.emails.some((e) => same(email, e));
}

const COAUTHOR = /^co-authored-by:\s*.*<([^>]+)>\s*$/gim;

export function coAuthorEmails(message: string): string[] {
  return [...message.matchAll(COAUTHOR)].map((m) => (m[1] ?? '').toLowerCase());
}
