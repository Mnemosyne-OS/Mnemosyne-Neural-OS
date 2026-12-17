// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * courseVaults — the COURS vault and one sub-vault per subject (doc 164 §5.0, lot 2).
 *
 * Tony, 2026-10-21: a COURS vault, a sub-vault per subject. Each subject
 * sub-vault watches its own folder `<course root>/<Subject>/`, where the
 * evening's files land in a `<YYYY-MM-DD>/` folder. The parent watches NOTHING:
 * a parent watching `Cours/` with its subfolders would read every file twice.
 *
 * The course root is a folder the person picks in the OS dialog: that click is
 * the consent. No standing rule of doc 79 is added: a file arriving live in a
 * watched folder is read at once, and a first census under 150 files starts on
 * its own (read in docwatch-engine.ts, 2026-10-21).
 *
 * Refused at pick time, with the vault named:
 * - a root inside the workspace (the vaults' own folders live there, and
 *   `vault:create` collides with a folder it did not make);
 * - a root inside a folder another vault already reads: every file would be
 *   read twice, and nothing checks overlaps between vaults when a folder is
 *   attached. A subject folder is checked the same way before it is created.
 *
 * The parent of a sub-vault is read from its POSITION in the tree, never from
 * the manifest's `parentId` (the Notes binding's rule: a folder moved by hand
 * leaves the two disagreeing).
 *
 * @module lib/scenarios/courseVaults
 */
import { withIpcTimeout } from '../ipcTimeout';
import { createWatchedVault, type WatchedFolder } from '../createWatchedVault';
import { emitVaultTreeChanged } from '../vaultEvents';
import { foldTopic } from './topics';
import { COURSE_EXTENSIONS } from './scenarioFiles';
import { COURSE_VAULT_NAME, findCourseNode, subjectFolderOf } from '../../../../shared/scenario/courseTree';

/**
 * The parent vault's name, as it shows in the tree. Main fences `makeFolder`
 * and `openRoot` with the same rule (`courseTree`), so it lives there once.
 */
export { COURSE_VAULT_NAME };
/**
 * The colour of COURS and its subjects, chosen: one colour for the parent and
 * every subject, so the pad reads them as one family from a distance. It
 * replaces the RESEARCH family tint on those vaults (`vaultAccent` prefers a
 * chosen colour), which is the point.
 */
export const COURSE_VAULT_COLOR = '#5b8def';
/** How deep a subject folder is read: its date folders, and room for her own. */
export const COURSE_FOLDER_DEPTH = 5;

/** The part of a scanned vault this module reads. */
export interface CourseTreeNode {
  manifest: {
    id: string;
    displayName: string;
    absolutePath: string;
    docWatchTargets?: Array<{ path: string; enabled?: boolean }>;
  };
  children?: CourseTreeNode[];
}

export interface SubjectVault {
  id: string;
  name: string;
  absolutePath: string;
  /** Its enabled watched folder, or null when it has none (made by hand, never attached). */
  folder: string | null;
}

export interface CourseVaults {
  parent: { id: string; absolutePath: string } | null;
  subjects: SubjectVault[];
}

/** A watched folder of a vault that is not one of the course's own. */
export interface OtherTarget {
  vaultName: string;
  path: string;
}

// ── paths (the renderer has no node:path) ──

/** Compared as Windows compares: case and separators aside, no trailing slash. */
function norm(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

/**
 * The same folder, as Windows compares it. ⚠️ Case is folded on every OS: on
 * Linux two folders that differ only by case read as one, which errs toward
 * refusing a folder, never toward reading one twice.
 */
export function samePath(a: string, b: string): boolean {
  return norm(a) === norm(b);
}

/** True when `child` is strictly below `parent`, on a folder boundary (`C:/Cours2` is not in `C:/Cours`). */
export function isInsidePath(child: string, parent: string): boolean {
  const c = norm(child);
  const p = norm(parent);
  return c.length > p.length && c.startsWith(`${p}/`);
}

/** The separator the path already uses: a Windows path stays a Windows path. */
export function joinPath(dir: string, name: string): string {
  const sep = dir.includes('\\') ? '\\' : '/';
  return `${dir.replace(/[\\/]+$/, '')}${sep}${name}`;
}

/** The folder that holds `p`. */
export function parentPath(p: string): string {
  const trimmed = p.replace(/[\\/]+$/, '');
  const i = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'));
  return i > 0 ? trimmed.slice(0, i) : trimmed;
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * The folder name of a subject, as she typed it, accents kept: only what
 * Windows refuses is taken out. Null when nothing is left.
 */
export function subjectFolderName(subject: string): string | null {
  // Control characters (\u0000-\u001f) are refused by Windows too.
  let name = subject.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  name = name.replace(/[. ]+$/, '');
  if (!name) return null;
  return RESERVED.test(name) ? `${name}_` : name;
}

/** The evening's folder: the local date, `YYYY-MM-DD`. */
export function dateFolderName(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// ── reading the tree ──

/** The COURS vault (a ROOT vault with that name) and its sub-vaults. */
export function findCourseVaults(nodes: readonly CourseTreeNode[]): CourseVaults {
  const parent = findCourseNode(nodes);
  if (!parent) return { parent: null, subjects: [] };
  return {
    parent: { id: parent.manifest.id, absolutePath: parent.manifest.absolutePath },
    subjects: (parent.children ?? []).map(c => ({
      id: c.manifest.id,
      name: c.manifest.displayName,
      absolutePath: c.manifest.absolutePath,
      folder: subjectFolderOf(c),
    })),
  };
}

/** Every enabled watched folder of every vault, except the course's own subject folders. */
export function otherTargets(nodes: readonly CourseTreeNode[], course: CourseVaults): OtherTarget[] {
  const own = new Set(course.subjects.map(s => s.id));
  const out: OtherTarget[] = [];
  const walk = (list: readonly CourseTreeNode[]) => {
    for (const n of list) {
      if (!own.has(n.manifest.id)) {
        for (const t of n.manifest.docWatchTargets ?? []) {
          if (t.enabled === true && typeof t.path === 'string') out.push({ vaultName: n.manifest.displayName, path: t.path });
        }
      }
      if (n.children) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/** The subject vault she meant, accents and case aside. */
export function matchSubject(subject: string, subjects: readonly SubjectVault[]): SubjectVault | null {
  const key = foldTopic(subject);
  return subjects.find(s => foldTopic(s.name) === key) ?? null;
}

/** The root her subject folders share (the most common parent); null when none has a folder. */
export function courseRootFrom(subjects: readonly SubjectVault[]): string | null {
  const counts = new Map<string, { path: string; n: number }>();
  for (const s of subjects) {
    if (!s.folder) continue;
    const parent = parentPath(s.folder);
    const entry = counts.get(norm(parent)) ?? { path: parent, n: 0 };
    entry.n += 1;
    counts.set(norm(parent), entry);
  }
  let best: { path: string; n: number } | null = null;
  for (const e of counts.values()) if (!best || e.n > best.n) best = e;
  return best?.path ?? null;
}

export type RootProblem =
  | { code: 'inside-workspace' }
  | { code: 'read-by-another'; vaultName: string };

/** Why a picked root cannot be the course root, or null. */
export function rootProblem(root: string, workspaceRoot: string | null, others: readonly OtherTarget[]): RootProblem | null {
  if (workspaceRoot && (samePath(root, workspaceRoot) || isInsidePath(root, workspaceRoot))) return { code: 'inside-workspace' };
  const reader = others.find(t => samePath(root, t.path) || isInsidePath(root, t.path));
  return reader ? { code: 'read-by-another', vaultName: reader.vaultName } : null;
}

/** Why a subject folder cannot be created where it would go, or null: another vault reads it, holds it, or sits in it. */
export function folderProblem(folder: string, others: readonly OtherTarget[]): { vaultName: string } | null {
  const hit = others.find(t => samePath(folder, t.path) || isInsidePath(folder, t.path) || isInsidePath(t.path, folder));
  return hit ? { vaultName: hit.vaultName } : null;
}

/** The watched folder of a subject, in `vault.setDocWatch`'s shape. */
export function courseTarget(folder: string): WatchedFolder {
  return { path: folder, extensions: [...COURSE_EXTENSIONS], depth: COURSE_FOLDER_DEPTH, enabled: true, lastSyncAt: null };
}

// ── the bridge ──

export interface CourseSnapshot {
  workspaceRoot: string | null;
  course: CourseVaults;
  others: OtherTarget[];
}

/** Reads the vault tree once. Throws when it cannot be read: an unread tree is never « no COURS yet ». */
export async function readCourseSnapshot(): Promise<CourseSnapshot> {
  const [cfg, tree] = await Promise.all([
    withIpcTimeout(window.mnemo.vault.getConfig(), 'vault.getConfig'),
    withIpcTimeout(window.mnemo.vault.scanTree(), 'vault.scanTree'),
  ]);
  if (!tree?.success) throw new Error(tree?.error ?? 'vault.scanTree failed');
  const nodes = tree.nodes as CourseTreeNode[];
  const course = findCourseVaults(nodes);
  return { workspaceRoot: cfg?.rootPath ?? null, course, others: otherTargets(nodes, course) };
}

/** The COURS vault, created when missing (`vault:create` answers an existing one as it is). */
export async function ensureCourseParent(snapshot: CourseSnapshot): Promise<{ id: string; absolutePath: string }> {
  if (snapshot.course.parent) return snapshot.course.parent;
  if (!snapshot.workspaceRoot) throw new Error('NO_WORKSPACE_ROOT');
  const created = await withIpcTimeout(window.mnemo.vault.create({
    parentDir: snapshot.workspaceRoot, parentId: null,
    displayName: COURSE_VAULT_NAME, type: 'RESEARCH', color: COURSE_VAULT_COLOR, icon: '🎓',
  }), 'vault.create');
  if (created?.success === false || !created?.manifest) throw new Error(created?.error ?? 'vault:create failed');
  emitVaultTreeChanged({ reason: 'created' });
  return { id: created.manifest.id, absolutePath: created.manifest.absolutePath };
}

/**
 * The folder a subject's files go to, its sub-vault created and attached when
 * missing. An existing sub-vault keeps its own folder, wherever she put it.
 *
 * @throws `BAD_SUBJECT_NAME`, `READ_BY_ANOTHER:<vault>`, or what the bridge refused.
 */
export async function ensureSubjectFolder(
  subject: string, root: string, parent: { id: string; absolutePath: string }, snapshot: CourseSnapshot,
): Promise<{ folder: string; created: boolean }> {
  const existing = matchSubject(subject, snapshot.course.subjects);
  if (existing?.folder) return { folder: existing.folder, created: false };
  const name = subjectFolderName(subject);
  if (!name) throw new Error('BAD_SUBJECT_NAME');
  const problem = folderProblem(joinPath(root, name), snapshot.others);
  if (problem) throw new Error(`READ_BY_ANOTHER:${problem.vaultName}`);
  // Made by main and not by `dialog:mkdir`, which is fenced to the home folder:
  // a course folder on another drive would never get a new subject.
  const made = await withIpcTimeout(window.mnemo.scenario.filing({ op: 'makeFolder', root, name }), 'scenario.filing.makeFolder');
  if (!made.success) throw new Error(made.error);
  const folder = made.data.path;
  if (existing) {
    // A sub-vault made by hand with no folder: it gets this one.
    const dw = await withIpcTimeout(window.mnemo.vault.setDocWatch(existing.absolutePath, courseTarget(folder)), 'vault.setDocWatch');
    if (dw?.success === false) throw new Error(dw.error ?? 'setDocWatch failed');
    emitVaultTreeChanged({ reason: 'created' });
    return { folder, created: false };
  }
  await createSubjectVault(subject, folder, parent);
  return { folder, created: true };
}

/** A short, stable ASCII tag of a subject (FNV-1a), for a vault folder its name cannot give. */
export function subjectTag(subject: string): string {
  let h = 0x811c9dc5;
  for (const ch of subject) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `matiere-${h.toString(16).padStart(8, '0')}`;
}

/**
 * The sub-vault of a subject. A name whose letters a vault folder cannot carry
 * (Cyrillic, Chinese: `EMPTY_SLUG`) or that lands on another vault's folder
 * (`NAME_TAKEN`) gets an ASCII folder name (`subjectTag`), then its display
 * name back. Her own folder in the course root always keeps her words.
 */
async function createSubjectVault(subject: string, folder: string, parent: { id: string; absolutePath: string }): Promise<void> {
  const base = { target: courseTarget(folder), parent, type: 'RESEARCH', color: COURSE_VAULT_COLOR, icon: '📘', caller: 'scenario' };
  try {
    await createWatchedVault({ ...base, name: subject });
    return;
  } catch (err) {
    const code = err instanceof Error ? err.message : String(err);
    if (code !== 'EMPTY_SLUG' && code !== 'NAME_TAKEN') throw err;
  }
  const { absolutePath } = await createWatchedVault({ ...base, name: subjectTag(subject) });
  const renamed = await withIpcTimeout(window.mnemo.vault.updateManifest(absolutePath, { displayName: subject }), 'vault.updateManifest');
  // The subject works either way; only its name in the vault list would be the tag.
  if (!renamed?.success) console.warn('[scenario] the subject vault keeps its folder tag as its name:', subject, renamed?.error);
  emitVaultTreeChanged({ reason: 'created' });
}
