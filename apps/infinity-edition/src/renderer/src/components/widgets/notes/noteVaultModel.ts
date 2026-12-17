// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * noteVaultModel — which vault(s) a note enters, answered from the manifests.
 *
 * A note has no vault of its own: the vault is decided by the FOLDER, through
 * the DocWatch targets each vault declares. This module answers "where does
 * this file go" with the same rules the core applies at event time
 * (`DocWatchEngine._matchesTargetContract`), so the panel never says a note is
 * in memory when the watcher would refuse it:
 *
 *   - per vault, the owning target is the LONGEST enabled target containing the
 *     file, compared on a segment boundary (`…/notes-backup` is not under
 *     `…/notes`);
 *   - that target's extension list, when it has one, must accept the file;
 *   - the file must sit within that target's depth (default 5, negative =
 *     unlimited; 0 = directly inside).
 *
 * 🚨 A note can enter SEVERAL vaults: each vault runs its own watcher, so two
 * vaults watching the same folder both ingest it. The answer is a list.
 *
 * ⚠️ The target's `ignore` globs are not evaluated here. A note under an
 * ignored sub-path is reported as covered. Notes folders linked from this app
 * never carry ignore globs, so the gap only concerns targets set up elsewhere.
 *
 * Pure: no React, no window — the component and its tests share it.
 */

/** Mirrors the core's DOCWATCH_DEFAULT_DEPTH (packages/core-engine). */
export const DOCWATCH_DEFAULT_DEPTH = 5;

export interface WatchTargetRef {
  vaultId: string;
  vaultName: string;
  color?: string;
  /** The watch path exactly as persisted in the manifest. */
  path: string;
  /** The core skips any target whose `enabled` is not truthy — absent included. */
  enabled: boolean;
  /** Undefined = the core's default depth. Negative = unlimited. */
  depth?: number;
  /** Undefined or empty = the global extension list decides. */
  extensions?: string[];
  /** True when the target was linked FROM the Notes app. */
  notesLink: boolean;
}

export interface NoteVaultEntry {
  vaultId: string;
  vaultName: string;
  color?: string;
  /** The folder that brings the note into this vault. */
  watchPath: string;
}

function norm(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function extOf(filePath: string): string {
  const leaf = filePath.replace(/\\/g, '/').split('/').pop() ?? '';
  const dot = leaf.lastIndexOf('.');
  return dot > 0 ? leaf.slice(dot).toLowerCase() : '';
}

function normalizeExt(e: string): string {
  const x = e.trim().toLowerCase();
  return x.startsWith('.') ? x : `.${x}`;
}

/** Directory levels between a target root and a file (0 = directly inside). */
function depthBelow(targetPath: string, filePath: string): number {
  const root = norm(targetPath);
  const file = norm(filePath);
  const rel = file.slice(root.length).replace(/^\/+/, '');
  if (!rel) return 0;
  return rel.split('/').length - 1;
}

function contains(targetPath: string, filePath: string): boolean {
  const target = norm(targetPath);
  const file = norm(filePath);
  return file === target || file.startsWith(`${target}/`);
}

/**
 * Every vault the file enters, one entry per vault, in the order the vaults
 * first appear in `targets`.
 *
 * @param filePath - Absolute path of the note
 * @param targets - Every DocWatch target of every vault
 * @returns The vaults that would ingest it; empty = in no memory at all
 */
export function vaultsForNote(
  filePath: string,
  targets: ReadonlyArray<WatchTargetRef>,
): NoteVaultEntry[] {
  // Longest enabled target per vault — the core resolves ownership per vault.
  const owners = new Map<string, WatchTargetRef>();
  for (const t of targets) {
    if (!t.enabled || !t.path) continue;
    if (!contains(t.path, filePath)) continue;
    const best = owners.get(t.vaultId);
    if (!best || norm(t.path).length > norm(best.path).length) owners.set(t.vaultId, t);
  }

  const out: NoteVaultEntry[] = [];
  for (const owner of owners.values()) {
    const ext = extOf(filePath);
    if (owner.extensions?.length && !owner.extensions.map(normalizeExt).includes(ext)) continue;
    const depth = owner.depth ?? DOCWATCH_DEFAULT_DEPTH;
    if (depth >= 0 && depthBelow(owner.path, filePath) > depth) continue;
    out.push({ vaultId: owner.vaultId, vaultName: owner.vaultName, color: owner.color, watchPath: owner.path });
  }
  return out;
}

/**
 * The folders linked from the Notes app that feed this vault — where a note is
 * moved to when the human picks the vault.
 */
export function notesFoldersOf(
  vaultId: string,
  targets: ReadonlyArray<WatchTargetRef>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of targets) {
    if (t.vaultId !== vaultId || !t.notesLink || !t.enabled) continue;
    const key = norm(t.path);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t.path.replace(/\\/g, '/').replace(/\/+$/, ''));
  }
  return out;
}

/**
 * A folder name for a vault's notes, safe on the three OSes.
 *
 * Characters Windows refuses are replaced, trailing dots and spaces are cut
 * (Windows drops them silently, so the folder would not have the name we
 * wrote), and an empty result falls back to the vault id.
 */
export function folderNameForVault(vaultName: string, vaultId: string): string {
  const cleaned = vaultName
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/[. ]+$/g, '')
    .trim();
  return cleaned || vaultId;
}

/** The last segment of a path — how a folder is named on screen. */
export function leafOf(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() || p;
}

/**
 * Should "+" ask which vault before creating a note in `folder`?
 *
 * Yes only when the roster is KNOWN and no vault would ingest a note written
 * directly in that folder. A folder that feeds a vault has answered already;
 * an unread roster (loading, failed, no provider, no vault at all) is not a
 * measurement, and a question built on it would be invented.
 */
export function needsVaultQuestion(
  folder: string | null | undefined,
  roster: { known: boolean; targets: ReadonlyArray<WatchTargetRef> },
): boolean {
  if (!folder || !roster.known) return false;
  const probe = `${folder.replace(/\\/g, '/').replace(/\/+$/, '')}/note.md`;
  return vaultsForNote(probe, roster.targets).length === 0;
}
