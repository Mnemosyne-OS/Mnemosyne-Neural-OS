// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatimport/destinationModel — WHERE an import lands, decided without a screen.
 * Doc 118 §19.
 *
 * Field 2026-11-19: the window pre-selected the first vault that reads `.md`,
 * which on one real install was the agents' working memory.
 * One press on Import would have poured personal Gemini chats into it.
 *
 * So the window never picks a vault the person did not mean:
 *  - ASSISTED (the default): a vault of the platform's own, « Conversations
 *    Gemini », reused when it exists, created on import when it does not,
 *    born PROVISIONAL (walled from the chat's « all » and the dream until the
 *    person keeps it, doc 58);
 *  - EXPERT: the person names the vault, an existing one or a new one. Nothing
 *    is pre-selected there: an empty choice cannot import.
 *
 * Pure, outside the component (Fast Refresh, see importModel.ts).
 *
 * @module widgets/chatimport/destinationModel
 */

export interface DestVault {
  workspaceId: string;
  name: string;
  extensions: string[];
  /** Still provisional (an app sandbox, a provisional vault, a knowledge pack). */
  sandbox?: boolean;
  /** The vault's own folder (for keeping or dropping it). */
  path?: string | null;
}

/** The expert choice that means « a new vault, named below ». */
export const NEW_VAULT = '__new__';

/** Where the import goes, once the person's choices are read. */
export type Destination =
  | { kind: 'existing'; vault: DestVault }
  | { kind: 'create'; name: string; provisional: boolean }
  | { kind: 'none'; why: 'noChoice' | 'noName' };

/** Whether a vault turns written `.md` files into memory. */
export const readsMarkdown = (v: DestVault): boolean => v.extensions.includes('.md');

const same = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** The platform's own vault, when it already exists and reads `.md`. */
export function findPlatformVault(vaults: readonly DestVault[], name: string): DestVault | null {
  return vaults.find(v => same(v.name, name) && readsMarkdown(v)) ?? null;
}

/**
 * The destination for the person's current choices.
 *
 * 🚨 Assisted never falls back to « the first vault »: it is the platform's
 * vault or a new one of that name. Expert never guesses either: no choice,
 * no import.
 */
export function resolveDestination(input: {
  mode: 'assisted' | 'expert';
  vaults: readonly DestVault[];
  platformName: string;
  expertChoice: string;
  newName: string;
  newProvisional: boolean;
}): Destination {
  if (input.mode === 'assisted') {
    const mine = findPlatformVault(input.vaults, input.platformName);
    return mine ? { kind: 'existing', vault: mine } : { kind: 'create', name: input.platformName, provisional: true };
  }
  if (!input.expertChoice) return { kind: 'none', why: 'noChoice' };
  if (input.expertChoice === NEW_VAULT) {
    const name = input.newName.trim();
    if (!name) return { kind: 'none', why: 'noName' };
    // A name that already exists is that vault, never a twin of it.
    const taken = input.vaults.find(v => same(v.name, name) && readsMarkdown(v));
    return taken ? { kind: 'existing', vault: taken } : { kind: 'create', name, provisional: input.newProvisional };
  }
  const chosen = input.vaults.find(v => v.workspaceId === input.expertChoice && readsMarkdown(v));
  return chosen ? { kind: 'existing', vault: chosen } : { kind: 'none', why: 'noChoice' };
}

/**
 * The folder an import vault watches: its own, `.md` only, deep enough for
 * `<connector>/<conversation>/<day>.md` (two folders down, doc 118 §11).
 */
export const IMPORT_VAULT_TARGET = { path: '', extensions: ['.md'], depth: 3, enabled: true, lastSyncAt: null } as const;
