// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * studioDocs — several plans open at once, and the one you are looking at.
 *
 * The studio had exactly one board, in one localStorage key. This adds the
 * layer above it: a list of documents, each with its own planes, its own
 * camera and its own format, and one of them active. Switching is a selector,
 * the way an editor lists the files it has open.
 *
 * ⛔ These are not files on disk, and the UI must never imply they are. A plan
 * holds PATHS into the staging vault, not pictures: a file exported today and
 * reopened in three months would point at generations discarded since, and
 * would open as a grid of holes. Living inside the app, they are exactly as
 * durable as the pictures they point at.
 *
 * 🚨 THE MIGRATION IS THE DANGEROUS PART. Someone has a board right now, under
 * the old key. Reading the new key first and finding nothing must not present
 * them with an empty studio — their work is one key away and would look
 * deleted. So the old board is adopted as the first document, and the old key
 * is left untouched, so a downgrade still finds it.
 *
 * @module studio/studioDocs
 */
import { parseBoards, serializeBoards, type Artboard } from './studioBoardStore';
import { FREE_FORMAT_ID } from './boardFormats';
import { ZOOM_MAX, ZOOM_MIN, type BoardView } from './boardView';
import { parseGroups, type LayerGroup } from './layerTree';

export const DOCS_STORAGE_KEY = 'mnemo:studio_docs';

/** One open plan. */
export interface StudioDoc {
  id: string;
  name: string;
  boards: Artboard[];
  /** Where the camera was left. Per document: switching back to a plan should
   *  return you to where you were, not to the origin. */
  view: BoardView;
  /** The frame this plan is for, by id. Free plane by default. */
  formatId: string;
  /** The layers folders of this plan (doc 92 §17). Absent on older plans. */
  groups?: LayerGroup[];
  /**
   * Put away, not thrown away.
   *
   * 🚨 The control used to be called "close" and it DELETED the plan. "Close"
   * promises a way back — that is what the word means everywhere else — and
   * there was none (field 2026-08-29, Tony: "close pas vraiment, on le rappelle
   * comment ?"). Archiving is the way back; deleting still exists and says what
   * it does.
   */
  archived?: boolean;
}

export interface DocsState {
  docs: StudioDoc[];
  activeId: string;
}

/**
 * How many plans may be open.
 *
 * Not a limit anyone should meet; it is the wall that stops a bug from filling
 * localStorage, which fails the WHOLE write and would take the plans with it.
 */
export const MAX_DOCS = 24;

export function newDocId(stamp: number): string {
  return `doc-${stamp.toString(36)}`;
}

export function makeDoc(name: string, stamp: number, boards: Artboard[] = []): StudioDoc {
  return {
    id: newDocId(stamp),
    name: name.trim().slice(0, 60) || name,
    boards,
    view: { x: 0, y: 0, zoom: 1, rot: 0 },
    formatId: FREE_FORMAT_ID,
  };
}

/**
 * A stored name that is really a TRANSLATION KEY, not a name.
 *
 * 🪤 Field 2026-08-29: the first plan came out called `imageStudio.doc.first`.
 * The name is read from `t()` when the document is created, and `t()` answers
 * with the key when the key is not loaded yet — which is what a half-reloaded
 * dev build does. The wrong value is then PERSISTED and outlives the reload.
 *
 * ⛔ Matched EXACTLY, never by shape. "a lowercase word, dots, no spaces" also
 * describes `v1.2`, and someone who named their plan that would have it
 * silently replaced by a default — this repair would then be the second bug,
 * worse than the first. Only the keys this module can itself produce qualify.
 */
export function looksLikeTranslationKey(name: string): boolean {
  return /^imageStudio\.doc\.[A-Za-z]+$/.test(name.trim());
}

function asView(raw: unknown): BoardView {
  const v = raw as { x?: unknown; y?: unknown; zoom?: unknown; rot?: unknown };
  const num = (n: unknown, fallback: number) => (Number.isFinite(n) ? Number(n) : fallback);
  return {
    x: num(v?.x, 0),
    y: num(v?.y, 0),
    // A stored zoom of 0 or of NaN would render an invisible board that looks
    // like a lost document.
    zoom: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, num(v?.zoom, 1))),
    // Normalised into (-180, 180]: stored user data, and 1080 degrees must not
    // reach a transform.
    rot: ((num(v?.rot, 0) % 360) + 540) % 360 - 180,
  };
}

/**
 * Reads the documents, adopting a pre-document board when there is one.
 *
 * @param raw - The stored documents, or null.
 * @param legacyRaw - The old single-board key, or null.
 * @param legacyName - What to call the adopted plan, in the reader's language.
 * @param stamp - The clock, injected so a test can hold it still.
 */
/** The name to show: the stored one, repaired when it is a key, or a fallback. */
function nameOf(stored: unknown, localized: string, id: string): string {
  if (typeof stored !== 'string' || !stored.trim()) return id;
  const name = stored.slice(0, 60);
  return looksLikeTranslationKey(name) ? localized : name;
}

export function parseDocs(
  raw: string | null,
  legacyRaw: string | null,
  legacyName: string,
  stamp: number,
): DocsState {
  const docs: StudioDoc[] = [];
  let activeId = '';
  if (raw) {
    try {
      const j = JSON.parse(raw) as { docs?: unknown; activeId?: unknown };
      for (const row of Array.isArray(j?.docs) ? j.docs : []) {
        const d = row as { id?: unknown; name?: unknown; boards?: unknown; view?: unknown; formatId?: unknown };
        if (typeof d?.id !== 'string' || !d.id) continue;
        docs.push({
          id: d.id,
          name: nameOf(d?.name, legacyName, d.id),
          // The planes go through the SAME reader as before, so a malformed
          // plane costs that plane and never the document.
          boards: parseBoards(typeof d.boards === 'string' ? d.boards : JSON.stringify(d.boards ?? [])),
          view: asView(d.view),
          formatId: typeof d?.formatId === 'string' && d.formatId ? d.formatId : FREE_FORMAT_ID,
          groups: parseGroups((d as { groups?: unknown }).groups),
          ...((d as { archived?: unknown }).archived === true ? { archived: true } : {}),
        });
        if (docs.length >= MAX_DOCS) break;
      }
      if (typeof j?.activeId === 'string') activeId = j.activeId;
    } catch (err) {
      // A rotted blob is a fresh start for the DOCUMENT list; the legacy board
      // below is still adopted, so the fallback is never an empty studio when
      // there was work.
      console.warn('[studioDocs] stored documents are not JSON — starting from the old board:', err);
    }
  }

  if (docs.length === 0) {
    // 🚨 Their board is one key away. Adopt it rather than showing an empty
    // studio, which would read as "my work is gone".
    docs.push(makeDoc(legacyName, stamp, parseBoards(legacyRaw)));
  }

  const first = docs[0];
  // Unreachable: the block above guarantees one. Written as a fallback rather
  // than an assertion so a future edit to that block cannot make it a crash.
  if (!first) return { docs: [makeDoc(legacyName, stamp)], activeId: '' };
  const bench = docs.filter(d => !d.archived);
  // Every plan put away is a studio with nothing to draw into: the oldest comes
  // back rather than leaving an empty room.
  if (bench.length === 0 && docs[0]) docs[0].archived = false;
  if (!docs.some(d => d.id === activeId && !d.archived)) {
    activeId = (docs.find(d => !d.archived) ?? first).id;
  }
  return { docs, activeId };
}

export function serializeDocs(state: DocsState): string {
  return JSON.stringify({
    activeId: state.activeId,
    docs: state.docs.map(d => ({
      id: d.id,
      name: d.name,
      // Reuses the board serializer, so the pruning it does (a board nobody
      // prunes grows until localStorage refuses the write) applies per plan.
      boards: JSON.parse(serializeBoards(d.boards)),
      view: d.view,
      formatId: d.formatId,
      ...(d.groups && d.groups.length > 0 ? { groups: d.groups } : {}),
      ...(d.archived ? { archived: true } : {}),
    })),
  });
}

/** The plans on the bench. This is what the selector lists. */
export function openDocs(state: DocsState): StudioDoc[] {
  return state.docs.filter(d => !d.archived);
}

/** The plans put away, newest first — the drawer they are recalled from. */
export function archivedDocs(state: DocsState): StudioDoc[] {
  return state.docs.filter(d => d.archived);
}

export function activeDoc(state: DocsState): StudioDoc {
  const found = state.docs.find(d => d.id === state.activeId && !d.archived)
    ?? openDocs(state)[0]
    ?? state.docs[0];
  // A state with no document at all cannot be drawn into; an empty plan is a
  // usable answer where a throw would take the whole studio down.
  return found ?? makeDoc('', 0);
}

/** Replaces the active document, leaving every other one exactly as it was. */
export function patchActive(state: DocsState, patch: Partial<StudioDoc>): DocsState {
  return {
    ...state,
    docs: state.docs.map(d => (d.id === state.activeId ? { ...d, ...patch } : d)),
  };
}

/**
 * Opens a new plan and switches to it.
 *
 * At the cap, this is a NO-OP the caller can see (same object): the studio says
 * the list is full rather than silently closing someone's oldest plan.
 */
export function addDoc(state: DocsState, name: string, stamp: number): DocsState {
  // The cap counts what is on the bench: plans put away must not stop you from
  // opening a new one.
  if (openDocs(state).length >= MAX_DOCS) return state;
  const doc = makeDoc(name, stamp);
  return { docs: [...state.docs, doc], activeId: doc.id };
}

/**
 * Puts one plan away. Its planes are kept, exactly as they were.
 *
 * The last one on the bench is never archived: a studio with nothing open has
 * no state to draw into, and "New" would be the only thing on screen.
 */
export function archiveDoc(state: DocsState, id: string): DocsState {
  if (openDocs(state).length <= 1) return state;
  const docs = state.docs.map(d => (d.id === id ? { ...d, archived: true } : d));
  const stillOpen = docs.filter(d => !d.archived);
  const first = stillOpen[0];
  if (!first) return state;
  return { docs, activeId: state.activeId === id ? first.id : state.activeId };
}

/** Brings one back to the bench, and looks at it. */
export function restoreDoc(state: DocsState, id: string): DocsState {
  if (!state.docs.some(d => d.id === id && d.archived)) return state;
  if (openDocs(state).length >= MAX_DOCS) return state;
  return {
    docs: state.docs.map(d => (d.id === id ? { ...d, archived: false } : d)),
    activeId: id,
  };
}

/**
 * Throws one away for good.
 *
 * Named for what it does. The studio only offers it from the drawer, on a plan
 * already put away, so nothing on the bench can vanish under a click meant for
 * something else.
 */
export function deleteDoc(state: DocsState, id: string): DocsState {
  const docs = state.docs.filter(d => d.id !== id);
  const stillOpen = docs.filter(d => !d.archived);
  const first = stillOpen[0];
  if (!first) return state;
  return { docs, activeId: state.activeId === id ? first.id : state.activeId };
}

export function renameDoc(state: DocsState, id: string, name: string): DocsState {
  return {
    ...state,
    docs: state.docs.map(d => (d.id === id ? { ...d, name: name.slice(0, 60) } : d)),
  };
}
