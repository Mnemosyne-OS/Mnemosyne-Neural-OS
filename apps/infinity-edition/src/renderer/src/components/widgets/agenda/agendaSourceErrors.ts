// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaSourceErrors — the refusals of the ICS and CalDAV door in words (doc
 * 168 lot 4). Out of the .tsx for the Fast Refresh rule.
 *
 * @module widgets/agenda/agendaSourceErrors
 */

type T = (key: string, params?: Record<string, string | number>) => string;

/** Every code with its own sentence under `agenda.sources.err.*`. */
export const NAMED_SOURCE_ERRORS = [
  'HTTPS_REQUIRED', 'BAD_URL', 'AUTH_FAILED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT', 'NOT_A_CALENDAR',
  'NO_CALENDARS', 'TOO_LARGE', 'TIMEOUT', 'NETWORK_OFFLINE', 'NETWORK', 'SERVER_ERROR',
  'RECURRING_EDIT', 'ENCRYPTION_UNAVAILABLE', 'SECRET_UNREADABLE', 'READ_ONLY', 'TOO_MANY_REDIRECTS', 'WRITE_FAILED', 'NO_ETAG',
] as const;

/** A refusal in words; an unknown code is the generic sentence WITH the code. */
export function sourceErrorText(code: string, t: T): string {
  return (NAMED_SOURCE_ERRORS as readonly string[]).includes(code)
    ? t(`agenda.sources.err.${code}`)
    : `${t('agenda.sources.err.generic')} (${code})`;
}
