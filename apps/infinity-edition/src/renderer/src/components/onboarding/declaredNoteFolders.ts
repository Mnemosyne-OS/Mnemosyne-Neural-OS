// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * declaredNoteFolders — the notes folders a person declares on « Ton usage »
 * (doc 192 §9, Tony 30/10): an AFFiNE export, a Logseq graph, a Notion export,
 * the source folder of a graphify project (doc 208 §5.11), kept here; the Obsidian vaults ticked on the Obsidian track are kept by
 * ObsidianStage under its own key. The vault step reads both and lists them
 * already linked, so nothing declared on the way has to be picked again.
 *
 * Browser storage is the right place: these are picks of one onboarding on this
 * machine, read a few screens later, never the record of what is watched (the
 * vault's DocWatch config is).
 *
 * @module components/onboarding/declaredNoteFolders
 */

export type NoteSource = 'obsidian' | 'logseq' | 'affine' | 'notion' | 'graphify';
export interface DeclaredFolder { path: string; source: NoteSource }

const FOLDERS_KEY = 'mnemo:onboarding_note_folders';
/** ObsidianStage's key: the vault paths ticked there. */
const OBSIDIAN_KEY = 'mnemo:onboarding_obsidian_vaults';

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as unknown : null;
  } catch (err) {
    console.warn(`[declaredNoteFolders] ${key} unreadable:`, err);
    return null;
  }
}

/** The folders declared for Logseq, AFFiNE and Notion. */
export function readNoteFolders(): DeclaredFolder[] {
  const v = readJson(FOLDERS_KEY);
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is DeclaredFolder =>
    !!x && typeof x === 'object' && typeof (x as DeclaredFolder).path === 'string' && typeof (x as DeclaredFolder).source === 'string');
}

function write(list: DeclaredFolder[]): void {
  try { localStorage.setItem(FOLDERS_KEY, JSON.stringify(list)); } catch (err) {
    console.warn('[declaredNoteFolders] could not keep the folders:', err);
  }
}

export function addNoteFolder(path: string, source: NoteSource): DeclaredFolder[] {
  const list = readNoteFolders();
  if (!list.some(f => f.path === path)) list.push({ path, source });
  write(list);
  return list;
}

export function removeNoteFolder(path: string): DeclaredFolder[] {
  const list = readNoteFolders().filter(f => f.path !== path);
  write(list);
  return list;
}

/**
 * The Obsidian vaults ticked on the stage: `null` when nothing was ever decided
 * (the stage never mounted, or left before Obsidian's list came back), `[]`
 * when every vault was unticked on purpose. The vault step only fills in the
 * first case.
 */
export function readObsidianPicks(): string[] | null {
  const v = readJson(OBSIDIAN_KEY);
  return Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string') : null;
}

/** Everything declared on the way: the Obsidian vaults ticked, then the other folders. */
export function readDeclaredFolders(): DeclaredFolder[] {
  const vaults: DeclaredFolder[] = (readObsidianPicks() ?? []).map(path => ({ path, source: 'obsidian' }));
  const rest = readNoteFolders().filter(f => !vaults.some(v => v.path === f.path));
  return [...vaults, ...rest];
}
