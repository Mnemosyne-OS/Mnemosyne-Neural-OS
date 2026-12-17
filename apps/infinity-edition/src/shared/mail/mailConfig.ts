// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mailConfig — the mail account as the app understands it (doc 154 lot 8).
 *
 * IMAP + SMTP with an APP PASSWORD the person types in the app: the Gmail
 * scopes that read and send mail need a paid security audit every year, an app
 * password needs nothing from us. Pure, no import: the renderer may bundle the
 * presets and the address rule.
 *
 * Presets carry hosts and ports only. Two facts written down rather than
 * hidden:
 *   - ⚠️ Outlook.com personal accounts: Microsoft announced the end of basic
 *     authentication (an app password IS basic auth) for IMAP/SMTP in
 *     September 2024. The preset stays for work accounts whose admin still
 *     allows it, and the screen says so. Not measured from here.
 *   - Proton Mail Bridge serves IMAP and SMTP on the loopback with its OWN
 *     self-signed certificate. ⚖️ Certificate checking is relaxed for a
 *     LOOPBACK host only (127.0.0.1, ::1, localhost): a connection that never
 *     leaves the machine has nobody in the middle. Every other host is
 *     verified, whatever the preset.
 *
 * @module shared/mail/mailConfig
 */

export type MailSecurity = 'tls' | 'starttls';

export interface MailServer {
  host: string;
  port: number;
  /** `tls` = encrypted from the first byte (993/465); `starttls` = upgraded, and REQUIRED (never plain). */
  security: MailSecurity;
}

export type MailPresetId = 'gmail' | 'outlook' | 'icloud' | 'proton';

export interface MailAccount {
  preset: MailPresetId | 'custom';
  imap: MailServer;
  smtp: MailServer;
  /** The login, which is also the sender address. */
  user: string;
  /** The name shown to recipients; absent = the address alone. */
  fromName?: string;
  /** The person ticked « dans le briefing » (doc 154 lot 3). Never true by default. */
  inBriefing: boolean;
}

export const MAIL_PRESETS: Readonly<Record<MailPresetId, { imap: MailServer; smtp: MailServer; note?: 'oauth-only-personal' | 'bridge-loopback' }>> = {
  gmail: { imap: { host: 'imap.gmail.com', port: 993, security: 'tls' }, smtp: { host: 'smtp.gmail.com', port: 465, security: 'tls' } },
  outlook: {
    imap: { host: 'outlook.office365.com', port: 993, security: 'tls' },
    smtp: { host: 'smtp.office365.com', port: 587, security: 'starttls' },
    note: 'oauth-only-personal',
  },
  icloud: { imap: { host: 'imap.mail.me.com', port: 993, security: 'tls' }, smtp: { host: 'smtp.mail.me.com', port: 587, security: 'starttls' } },
  proton: {
    imap: { host: '127.0.0.1', port: 1143, security: 'starttls' },
    smtp: { host: '127.0.0.1', port: 1025, security: 'starttls' },
    note: 'bridge-loopback',
  },
};

/** At most this many recipients on one recap. */
export const MAX_RECIPIENTS = 50;
export const MAX_SUBJECT_CHARS = 300;
export const MAX_BODY_CHARS = 100_000;
/** An app password is 16 characters at Google; this is a bound, not a rule. */
export const MAX_PASSWORD_CHARS = 512;

const HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const EMAIL_RE = /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\]+$/;

/** Whether a host name or address may be used: no scheme, no path, no space. */
export function validHost(host: string): boolean {
  const h = host.trim();
  if (h === '::1') return true;
  return IPV4_RE.test(h) ? h.split('.').every((n) => Number(n) <= 255) : HOST_RE.test(h);
}

/** A host that never leaves the machine. */
export function isLoopback(host: string): boolean {
  const h = host.trim().toLowerCase();
  return h === 'localhost' || h === '::1' || h === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

/**
 * An address as it may travel: trimmed, lowercased, one address. Null when it
 * is not one — including anything carrying a line break or a comma, which is
 * how a header gets a second recipient nobody chose.
 */
export function cleanAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (!s || s.length > 254 || /[\r\n,;]/.test(s)) return null;
  return EMAIL_RE.test(s) ? s : null;
}

function server(raw: unknown): MailServer | null {
  const r = raw as { host?: unknown; port?: unknown; security?: unknown } | null;
  if (!r || typeof r.host !== 'string' || !validHost(r.host)) return null;
  const port = typeof r.port === 'number' ? r.port : Number(r.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (r.security !== 'tls' && r.security !== 'starttls') return null;
  return { host: r.host.trim().toLowerCase(), port, security: r.security };
}

/** One error code per field, so the screen points at the field that is wrong. */
export type AccountError = 'BAD_IMAP' | 'BAD_SMTP' | 'BAD_USER' | 'BAD_NAME' | 'BAD_PRESET';

/**
 * Read an account from anything (the renderer, the sealed file). A field that
 * is not what it should be is refused by name, never replaced by a default.
 */
export function normalizeAccount(raw: unknown): { ok: true; account: MailAccount } | { ok: false; error: AccountError } {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return { ok: false, error: 'BAD_PRESET' };
  const preset = r.preset;
  if (preset !== 'custom' && !(typeof preset === 'string' && preset in MAIL_PRESETS)) return { ok: false, error: 'BAD_PRESET' };
  const imap = server(r.imap);
  if (!imap) return { ok: false, error: 'BAD_IMAP' };
  const smtp = server(r.smtp);
  if (!smtp) return { ok: false, error: 'BAD_SMTP' };
  const user = cleanAddress(r.user);
  if (!user) return { ok: false, error: 'BAD_USER' };
  let fromName: string | undefined;
  if (r.fromName !== undefined && r.fromName !== null && r.fromName !== '') {
    if (typeof r.fromName !== 'string' || r.fromName.length > 120 || /[\r\n"<>]/.test(r.fromName)) return { ok: false, error: 'BAD_NAME' };
    fromName = r.fromName.trim() || undefined;
  }
  return {
    ok: true,
    account: { preset: preset as MailAccount['preset'], imap, smtp, user, ...(fromName ? { fromName } : {}), inBriefing: r.inBriefing === true },
  };
}

/** Whether certificate checking may be relaxed for this server: the loopback only. */
export function relaxCertificate(s: MailServer): boolean {
  return isLoopback(s.host);
}

/** One line of a header: never a line break (header injection). */
export function headerSafe(text: string, max: number): string {
  return text.replace(/[\r\n]+/g, ' ').trim().slice(0, max);
}

/** At most this many Message-IDs in a reply's References header. */
export const MAX_REFERENCES = 20;

/**
 * A Message-ID as it may travel in a header (a reply's In-Reply-To and
 * References, doc 157): one `<…>`, no space, no line break, bounded. Null when
 * it is not one — a header is where a line break becomes a second header.
 */
export function cleanMessageId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  return /^<[^<>\s]{1,250}>$/.test(s) ? s : null;
}

/** An outgoing message as main accepts it. The reply headers are absent on a new message; Cc and Bcc when empty. */
export interface Outgoing { to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string; inReplyTo?: string; references?: string[] }

/**
 * The message as main accepts it, or the reason it does not.
 *
 * To, Cc and Bcc (doc 157) are each read address by address through
 * {@link cleanAddress}: one unreadable address refuses the whole message, never
 * dropped in silence. An address appears once: in To if it is there, else in
 * Cc, else in Bcc (the same person twice is one delivery, and a Bcc that is also
 * in To is no longer blind). {@link MAX_RECIPIENTS} bounds the three together.
 */
export function normalizeOutgoing(raw: unknown): ({ ok: true } & Outgoing) | { ok: false; error: 'BAD_RECIPIENTS' | 'TOO_MANY_RECIPIENTS' | 'BAD_SUBJECT' | 'BAD_BODY' | 'BAD_REPLY_HEADER' } {
  const r = raw as RawOutgoing | null;
  const recipients = readRecipients(r);
  if (!recipients.ok) return recipients;
  const { to, cc, bcc } = recipients;
  const rr = r as RawOutgoing;
  if (typeof rr.subject !== 'string' || !rr.subject.trim() || rr.subject.length > MAX_SUBJECT_CHARS) return { ok: false, error: 'BAD_SUBJECT' };
  if (typeof rr.text !== 'string' || !rr.text.trim() || rr.text.length > MAX_BODY_CHARS) return { ok: false, error: 'BAD_BODY' };
  const reply = readReplyHeaders(rr);
  if (!reply.ok) return reply;
  const { inReplyTo, references } = reply;
  return {
    ok: true, to, ...(cc.length ? { cc } : {}), ...(bcc.length ? { bcc } : {}),
    subject: headerSafe(rr.subject, MAX_SUBJECT_CHARS), text: rr.text,
    ...(inReplyTo ? { inReplyTo } : {}), ...(references && references.length ? { references } : {}),
  };
}

/** An outgoing message as the renderer sent it, every field unchecked. */
type RawOutgoing = { to?: unknown; cc?: unknown; bcc?: unknown; subject?: unknown; text?: unknown; inReplyTo?: unknown; references?: unknown };

/** To, Cc and Bcc, each address cleaned and kept in the first list that names it. */
function readRecipients(r: RawOutgoing | null): { ok: true; to: string[]; cc: string[]; bcc: string[] } | { ok: false; error: 'BAD_RECIPIENTS' | 'TOO_MANY_RECIPIENTS' } {
  if (!r || !Array.isArray(r.to) || r.to.length === 0) return { ok: false, error: 'BAD_RECIPIENTS' };
  if (r.cc !== undefined && !Array.isArray(r.cc)) return { ok: false, error: 'BAD_RECIPIENTS' };
  if (r.bcc !== undefined && !Array.isArray(r.bcc)) return { ok: false, error: 'BAD_RECIPIENTS' };
  const ccRaw = (r.cc as unknown[] | undefined) ?? [];
  const bccRaw = (r.bcc as unknown[] | undefined) ?? [];
  if (r.to.length + ccRaw.length + bccRaw.length > MAX_RECIPIENTS) return { ok: false, error: 'TOO_MANY_RECIPIENTS' };
  const seen = new Set<string>();
  const read = (list: unknown[]): string[] | null => {
    const out: string[] = [];
    for (const a of list) {
      const c = cleanAddress(a);
      if (!c) return null;
      if (!seen.has(c)) { seen.add(c); out.push(c); }
    }
    return out;
  };
  const to = read(r.to);
  const cc = to && read(ccRaw);
  const bcc = cc && read(bccRaw);
  if (!to || !cc || !bcc) return { ok: false, error: 'BAD_RECIPIENTS' };
  return { ok: true, to, cc, bcc };
}

/** In-Reply-To and References. */
function readReplyHeaders(r: RawOutgoing): { ok: true; inReplyTo?: string; references?: string[] } | { ok: false; error: 'BAD_REPLY_HEADER' } {
  // The reply headers: absent = a new message; present and not a Message-ID is refused, never dropped.
  let inReplyTo: string | undefined;
  if (r.inReplyTo !== undefined) {
    const id = cleanMessageId(r.inReplyTo);
    if (!id) return { ok: false, error: 'BAD_REPLY_HEADER' };
    inReplyTo = id;
  }
  let references: string[] | undefined;
  if (r.references !== undefined) {
    if (!Array.isArray(r.references) || r.references.length > MAX_REFERENCES) return { ok: false, error: 'BAD_REPLY_HEADER' };
    references = [];
    for (const ref of r.references) {
      const id = cleanMessageId(ref);
      if (!id) return { ok: false, error: 'BAD_REPLY_HEADER' };
      references.push(id);
    }
  }
  return { ok: true, inReplyTo, references };
}

/**
 * Whether the server files a copy of what it sends in Sent by itself (doc 157).
 * Gmail does (SMTP through smtp.gmail.com, a Google Workspace address too): an
 * app copy there would be a second one. Every other server gets the app's copy.
 * ⚠️ Office 365 is said to file SMTP submissions too: not measured, so it is
 * treated like the rest (a duplicate is visible and harmless, a missing copy is
 * not visible at all).
 */
export function serverKeepsSent(account: Pick<MailAccount, 'smtp'>): boolean {
  return /(^|\.)(gmail|googlemail)\.com$/i.test(account.smtp.host.trim());
}
