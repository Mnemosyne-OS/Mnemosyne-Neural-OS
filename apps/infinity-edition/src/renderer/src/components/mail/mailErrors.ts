// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * mailErrors — one sentence per code the mail door answers (doc 154 lot 8),
 * shared by Settings › Mail, the recap dialog and the Mail window (doc 157). A code without a sentence
 * is said with its code, never raw.
 *
 * @module mail/mailErrors
 */

/** Every code main's mail door can answer (ipc/mailHandlers, mail/mailClient, mail/mailConfig). */
export const MAIL_ERROR_CODES = [
  'NOT_A_SHELL_WINDOW', 'NOT_CONFIGURED', 'STORE_UNREADABLE', 'STORE_FAILED', 'NO_PASSWORD', 'BAD_PASSWORD',
  'BAD_IMAP', 'BAD_SMTP', 'BAD_USER', 'BAD_NAME', 'BAD_PRESET',
  // The newsletter module's sender (doc 282 §5.4).
  'BAD_ADDRESS',
  'BAD_RECIPIENTS', 'TOO_MANY_RECIPIENTS', 'BAD_SUBJECT', 'BAD_BODY',
  'MAIL_LIB_MISSING', 'NOT_IN_BRIEFING',
  'AUTH_FAILED', 'UNREACHABLE', 'TLS_FAILED', 'TIMEOUT', 'SEND_UNKNOWN', 'NO_DRAFTS_FOLDER', 'REJECTED', 'MAIL_FAILED',
  // The Mail window (doc 157, ipc/mailboxHandlers + mail/mailbox).
  'BAD_REPLY_HEADER', 'BAD_REQUEST', 'BAD_QUERY', 'NO_SUCH_FOLDER', 'NO_ARCHIVE_FOLDER', 'NO_TRASH_FOLDER',
  'UID_CHANGED', 'NO_SUCH_MESSAGE', 'NO_SUCH_PART', 'NOT_MOVABLE', 'MOVE_UNKNOWN', 'SAVE_FAILED', 'UID_VALIDITY_UNKNOWN',
] as const;

/** The sentence for a code. */
export function mailErrorText(code: string, t: (key: string, params?: Record<string, string | number>) => string): string {
  return (MAIL_ERROR_CODES as readonly string[]).includes(code) ? t(`mail.err.${code}`) : t('mail.err.other', { code });
}
