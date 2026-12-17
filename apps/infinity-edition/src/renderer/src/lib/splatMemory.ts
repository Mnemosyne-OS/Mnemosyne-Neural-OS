// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * splatMemory — a finished 3D object enters a vault, and the chat can open it
 * again (doc 163 §10).
 *
 * What enters is a NOTE and the object's THUMBNAIL, handed to the capture flow
 * (doc 87, door `splat`): the person picks the vault, nothing enters on its
 * own (doc 79). The note names the object, its date, the video it came from,
 * the numbers the job measured, and the folder the object lives in. The scene
 * itself (20 to 80 MB) is referenced, never copied into the vault.
 *
 * The chat finds a recalled object by the marker line `mnemo-splat:<id>` the
 * note carries right under its title (a DocWatch chronicle has a `filePath`,
 * never a `sourceRef`, and the source text it shows is cut at 200 chars), or,
 * for a recalled thumbnail, by its file name.
 *
 * Pure, no imports: the capture action, the chat and its side panel use it.
 * @module lib/splatMemory
 */

export const OBJETS_3D_ID = '@mnemosyne-plugins/objets-3d';
/** The intent the Objets 3D app reads when the chat opens it on an object. */
export const OPEN_INTENT_PREFIX = 'open:';
/** At most this many chips under one answer: past that they are noise. */
export const MAX_SPLAT_CHIPS = 3;

const FILE_PREFIX = '3d-object-';
const MARKER = 'mnemo-splat:';
const ID = '[\\p{L}\\p{N}_-]{1,80}';
const MARKER_RE = new RegExp(`${MARKER}(${ID})`, 'u');
// `uniqueTargetPath` names a second copy `<base>_1.<ext>`: the suffix is not the id's.
const FILE_RE = new RegExp(`^${FILE_PREFIX}(${ID}?)(?:_\\d+)?\\.(?:md|jpe?g)$`, 'iu');

/** The note's file name in the vault: the id makes it findable again. */
export const noteFileName = (id: string): string => `${FILE_PREFIX}${id}.md`;
/** The thumbnail's file name in the vault. */
export const thumbFileName = (id: string): string => `${FILE_PREFIX}${id}.jpg`;

/** The object's name from its folder id (`20261021-103903-Bottines-salon` → `Bottines salon`). */
export function nameFromId(id: string): string {
  return id.replace(/^\d{8}-\d{6}-?/, '').replace(/-/g, ' ').trim() || id;
}

/** What the note says. A field nobody measured is null and its line is left out, never a 0. */
export interface SplatNoteInput {
  id: string;
  /** The object's name (the video's name, from the id). */
  name: string;
  /** When the job started (ISO), null when the manifest does not say. */
  createdAt: string | null;
  /** The video's file name only: its folder is the person's and stays out. */
  video: string | null;
  quality: 'preview' | 'full' | null;
  trainSteps: number | null;
  coverageDeg: number | null;
  framesTotal: number | null;
  framesKept: number | null;
  posesPlaced: number | null;
  /** The object's folder on this computer. */
  folder: string;
}

type Tr = (key: string, params?: Record<string, string | number>) => string;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The note's fields from a manifest (main/splat/splatJob.ts), as far as it can be read. */
export function noteFieldsFromManifest(raw: unknown): Pick<SplatNoteInput, 'createdAt' | 'video' | 'quality' | 'trainSteps' | 'coverageDeg' | 'framesTotal' | 'framesKept' | 'posesPlaced'> {
  const m = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const frames = (m.frames && typeof m.frames === 'object' ? m.frames : {}) as Record<string, unknown>;
  const video = typeof m.video === 'string' ? m.video.split(/[\\/]/).pop()?.trim() || null : null;
  return {
    createdAt: typeof m.createdAt === 'string' && !Number.isNaN(Date.parse(m.createdAt)) ? m.createdAt : null,
    video,
    quality: m.quality === 'full' || m.quality === 'preview' ? m.quality : null,
    trainSteps: num(m.trainSteps),
    coverageDeg: num(m.coverageDeg),
    framesTotal: num(frames.total),
    framesKept: num(frames.kept),
    posesPlaced: num(m.posesPlaced),
  };
}

/** `2026/10/21`: the prose date form the timeline reads (core `buildSourceDate`). */
function proseDate(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
}

/**
 * The note, in the language of the app. One title only (a note with several
 * headings is cut into several chronicles, doc 57 §9), the marker on the line
 * under it so it survives the chat's 200-char cut.
 */
export function buildSplatNote(n: SplatNoteInput, tr: Tr): string {
  const lines = [`# ${tr('splatMemory.title', { name: n.name })}`, `${MARKER}${n.id}`, ''];
  if (n.createdAt) lines.push(`Date: ${proseDate(n.createdAt)}`);
  if (n.video) lines.push(tr('splatMemory.video', { video: n.video }));
  if (n.quality) {
    const q = tr(n.quality === 'full' ? 'splatMemory.qualityFull' : 'splatMemory.qualityQuick');
    lines.push(n.trainSteps !== null ? tr('splatMemory.qualitySteps', { quality: q, steps: n.trainSteps }) : tr('splatMemory.quality', { quality: q }));
  }
  if (n.coverageDeg !== null) lines.push(tr('splatMemory.coverage', { deg: n.coverageDeg }));
  if (n.framesKept !== null && n.framesTotal !== null) lines.push(tr('splatMemory.frames', { kept: n.framesKept, total: n.framesTotal }));
  if (n.posesPlaced !== null) lines.push(tr('splatMemory.placed', { placed: n.posesPlaced }));
  lines.push(tr('splatMemory.folder', { folder: n.folder }));
  lines.push('', tr('splatMemory.howToOpen'));
  return `${lines.join('\n')}\n`;
}

/** One recalled object: its id, and the intent that opens it in Objets 3D. */
export interface SplatRecall { id: string; intent: string }

/**
 * The distinct objects among the sources SHOWN (never the model's prose) and
 * the images recalled, in the order they rank, capped.
 */
export function splatObjectsOf(
  sources: ReadonlyArray<{ text?: string; filePath?: string | null }> | null | undefined,
  images: ReadonlyArray<{ filePath?: string | null; fileName?: string }> | null | undefined = [],
): SplatRecall[] {
  const out: SplatRecall[] = [];
  const seen = new Set<string>();
  const add = (id: string | undefined) => {
    if (!id || seen.has(id) || out.length >= MAX_SPLAT_CHIPS) return;
    seen.add(id);
    out.push({ id, intent: `${OPEN_INTENT_PREFIX}${id}` });
  };
  const fromName = (p: string | null | undefined) => (typeof p === 'string' ? FILE_RE.exec(p.split(/[\\/]/).pop() ?? '')?.[1] : undefined);
  for (const s of sources ?? []) add((typeof s.text === 'string' ? MARKER_RE.exec(s.text)?.[1] : undefined) ?? fromName(s.filePath));
  for (const i of images ?? []) add(fromName(i.filePath) ?? fromName(i.fileName));
  return out;
}

/** The object id an `open:<id>` intent names; null for anything else. */
export function openIntentId(intent: unknown): string | null {
  if (typeof intent !== 'string' || !intent.startsWith(OPEN_INTENT_PREFIX)) return null;
  const id = intent.slice(OPEN_INTENT_PREFIX.length);
  return new RegExp(`^${ID}$`, 'u').test(id) ? id : null;
}
