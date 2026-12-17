// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * blockKinds.ts — what each block of a prompt is, by the marker the receipt
 * read (doc 207 §5). One table for Settings › Harness (renderer) and the
 * report (main): a block locked on the page and open in the report would be
 * two answers to the same question.
 *
 * @module shared/harness/blockKinds
 */

/** What can be said about one block. */
export interface BlockKind {
  /** A stable key (`commands`, `provenance`…): the page's i18n key, the report's label. Null = a marker no table knows, shown as is. */
  key: string | null;
  /** Always sent: a rule that bounds what the model may claim (doc 207 §5). */
  locked: boolean;
  /** Set by the person on the page (or an agent, `harness.set`). */
  settable: boolean;
}

const KNOWN: Record<string, { key: string; locked?: boolean; settable?: boolean }> = {
  persona: { key: 'persona' },
  'PERSONA': { key: 'soul' },
  'LENS': { key: 'lens' },
  'MEMORY ONLY': { key: 'memoryOnly', locked: true },
  'OPEN MIND': { key: 'openMind', locked: true },
  'NO LIVE SOURCE THIS TURN': { key: 'noLiveSource', locked: true },
  'COMMANDS': { key: 'commands', settable: true },
  'COMPANION VOICE': { key: 'companionVoice' },
  'MEMORY PROVENANCE': { key: 'provenance', locked: true },
  'ANSWER LANGUAGE': { key: 'language', locked: true },
  'Mnemosyne OS manual': { key: 'manual', settable: true },
  'Manual': { key: 'manual', settable: true },
  'Memory search results': { key: 'memory' },
  'Memory search': { key: 'memoryNotice', locked: true },
  'TODAY': { key: 'today' },
  message: { key: 'message' },
};

/** Every key the table can give: what a label table must cover. */
export const BLOCK_KEYS: readonly string[] = [...new Set(Object.values(KNOWN).map(k => k.key))];

/** How one block is named and marked. */
export function blockKind(label: string): BlockKind {
  const k = KNOWN[label];
  if (!k) return { key: null, locked: false, settable: false };
  return { key: k.key, locked: k.locked === true, settable: k.settable === true };
}
