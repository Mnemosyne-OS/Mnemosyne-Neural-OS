// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ipcErrors — turning a main-process refusal code into a sentence.
 *
 * Every `ipcMain.handle` in this app answers `{ success, error? }`, and `error`
 * is usually a CODE (SCREAMING_CASE) because a reason has to survive the IPC
 * boundary. Wording it is the renderer's job, and for a long time each screen
 * did that by hand: a ternary chain per call site, listing whichever codes its
 * author happened to know. That is how a folder picked in the wrong place ended
 * up printing "MANIFEST_IN_PARENT" at a user, how a second click on a voice
 * download printed "ALREADY_RUNNING", and how several screens fell back to
 * untranslated slugs like 'install-failed'.
 *
 * This is only the mechanism. The TABLES stay next to the subsystem they
 * describe (mnemohub/pluginErrors, voice/voiceErrors, …), because a code means
 * what its own handler meant by it.
 *
 * @module lib/ipcErrors
 */

/** The subset of `t` this needs — a key in, a sentence out. */
export type Translate = (key: string) => string;

/** Code → locale key. */
export type ErrorTable = Readonly<Record<string, string>>;

/**
 * The locale key for a code, or undefined when the table has no sentence for it.
 * `overrides` wins over `table`, and is how one screen says a shared code in its
 * own terms, or names the act a code depends on.
 */
export function ipcErrorKey(
  code: string | undefined,
  table: ErrorTable,
  overrides?: ErrorTable,
): string | undefined {
  if (!code) return undefined;
  return overrides?.[code] ?? table[code];
}

/**
 * Turn a code into a sentence, or hand it to `fallback`.
 *
 * `fallback` is deliberately required and per-call-site. Handlers also refuse
 * with prose (`err.message`, an HTTP status, a `GATE_*` minted at runtime), and
 * that text is still information: the caller decides how to frame what could
 * not be looked up, rather than flattening it into a generic "error". What a
 * fallback must never do is put an untranslated slug on screen.
 */
export function explainIpcError(
  code: string | undefined,
  t: Translate,
  fallback: (code: string | undefined) => string,
  table: ErrorTable,
  overrides?: ErrorTable,
): string {
  const key = ipcErrorKey(code, table, overrides);
  return key ? t(key) : fallback(code);
}

/**
 * The usual fallback: show the handler's own prose, and say "no reason given"
 * only when there genuinely is none. Never a slug, never a bare code the table
 * was supposed to cover.
 */
export function orNoReason(t: Translate): (code: string | undefined) => string {
  return (code) => code?.trim() || t('common.errNoReason');
}
