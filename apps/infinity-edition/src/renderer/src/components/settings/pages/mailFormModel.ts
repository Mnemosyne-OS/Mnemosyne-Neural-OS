// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mailFormModel — the arithmetic behind Settings › Mail (doc 154 §8.1):
 * whether the form differs from what is saved, and which steps of the Gmail
 * guide the app can SEE done.
 *
 * A `.ts` of pure functions: a `.tsx` exporting both a component and values is
 * the pair React Fast Refresh refuses.
 *
 * @module settings/pages/mailFormModel
 */
import type { MailAccount, MailServer } from '../../../../../shared/mail/mailConfig';

function sameServer(a: MailServer, b: MailServer): boolean {
  return a.host === b.host && a.port === b.port && a.security === b.security;
}

/**
 * True when two accounts say the same thing, field by field.
 *
 * `fromName` is compared as text: a stored account without one and a field
 * typed then cleared are the same screen, so going back to the saved value
 * must read as « nothing changed ».
 */
export function sameMailAccount(a: MailAccount, b: MailAccount): boolean {
  return a.preset === b.preset
    && a.user === b.user
    && (a.fromName ?? '') === (b.fromName ?? '')
    && a.inBriefing === b.inBriefing
    && sameServer(a.imap, b.imap)
    && sameServer(a.smtp, b.smtp);
}

/**
 * True when the form holds something the saved account does not: any field
 * that differs, or a password typed in the field (the stored one is never on
 * screen, so a typed one is always a change).
 */
export function mailFormDirty(form: MailAccount, saved: MailAccount, typedPassword: string): boolean {
  return typedPassword !== '' || !sameMailAccount(form, saved);
}

/** What the page knows when it draws the Gmail guide. */
export interface GmailGuideSignals {
  /** The address in the field. */
  user: string;
  /** Whatever is typed in the password field (never stored here). */
  typedPassword: string;
  /** A password is stored (sealed in main). */
  hasStoredPassword: boolean;
  /** « Vérifier » answered `ok` for BOTH servers on what is on screen. */
  verifiedOk: boolean;
  /** An account is stored, readable, with its password, and the form equals it. */
  savedAndClean: boolean;
}

/**
 * Which of the six Gmail steps are done, as far as the app can know.
 *
 * Steps 1 to 3 (2-Step Verification, creating the app password, copying it)
 * happen at Google, where the app sees nothing. They are never marked done on
 * their own: only a verification that succeeds proves them (Gmail refuses an
 * account password over IMAP/SMTP, so a working login means an app password
 * exists, which requires 2-Step Verification), and they turn green with step 5.
 */
export function gmailGuideDone(s: GmailGuideSignals): [boolean, boolean, boolean, boolean, boolean, boolean] {
  const pasted = s.user.trim() !== '' && (s.typedPassword !== '' || s.hasStoredPassword);
  const verified = s.verifiedOk;
  return [verified, verified, verified, pasted, verified, s.savedAndClean];
}
