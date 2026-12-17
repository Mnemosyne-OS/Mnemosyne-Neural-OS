// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * studioBoardStore — the work planes of the image studio, and where they sit.
 *
 * The studio used to be a chat log: one column, newest at the bottom, and every
 * iteration pushed the picture you were comparing against off the top. A board
 * says the same history differently — a child sits NEXT TO its parent, so a
 * variation is something you look at side by side rather than scroll between.
 *
 * What lives here is geometry and lineage. Pixels do not: only the file PATH of
 * a generation is stored (localStorage is no place for PNGs), and the bytes are
 * read back through the host at render time. A plane whose file is gone keeps
 * its words and says the picture is gone, because the prompt is still part of
 * what you tried.
 *
 * Nothing here is memory. Every path points into the staging vault and stays a
 * file until a human saves it into a vault they name.
 */

/** Where a picture came from. Mirrors the main-side route list. */
export type BoardRoute = 'gemini' | 'openai' | 'xai' | 'minimax' | 'qwen' | 'openrouter' | 'vertex' | 'mnemo' | 'local';

/** One work plane. */
import { cleanAdjust, type PlaneAdjust } from './planeFilters';
import { cleanText, type PlaneText } from './planeText';

export interface Artboard {
  id: string;
  /** World position of the top-left corner, in board pixels. */
  x: number;
  y: number;
  /** Display width in world px. The height follows the picture's own ratio. */
  w: number;
  /** The words that produced it, or the name of the tool that did. */
  prompt: string;
  /** The file in the staging vault. Null while pending, or after a discard. */
  path: string | null;
  /**
   * Words, when this plane is a text rather than a picture.
   *
   * ⛔ A text plane has NO FILE. Everything that needs bytes (a matte, a zone,
   * saving into a vault) refuses it by name rather than acting on a plane with
   * nothing to read.
   */
  text?: PlaneText;
  /** The model that actually answered — shown, so it must be true. */
  model: string;
  /**
   * Where a local run drew it: 'cpu', 'cuda', 'mps'. Empty on a cloud route,
   * where the question has no meaning.
   *
   * Kept because a run that quietly fell to the CPU took minutes, and the plane
   * has to be able to say which of the two happened.
   */
  device: string;
  /**
   * What the provider billed for this picture, in USD, as IT reported it.
   *
   * null when nothing was reported — which is every route but OpenRouter
   * today, and an OpenRouter reply without a bill. Never 0 for "unknown": a
   * zero would say the picture was free.
   */
  costUsd: number | null;
  route: BoardRoute;
  /** The shape asked for. Empty means whatever the model does by default. */
  aspect: string;
  /**
   * The prompt that actually reached the model, when it is not what was typed.
   *
   * Mnemosyne can write the prompt from the brand's charter, and the plane is
   * labelled with the human's own words because that is what keeps a board of
   * forty tries readable. The text that was really sent would then exist
   * nowhere, which makes a picture impossible to account for afterwards.
   */
  sentPrompt: string;
  /**
   * The brand kit whose pictures the model was shown, by name. Empty for none.
   *
   * A fact about the call, kept for the same reason as the model and the
   * device: on a board of forty tries, a plane made WITH the charter and one
   * made without are indistinguishable afterwards, and that is precisely the
   * question being asked when comparing them.
   */
  kit: string;
  /** The plane this one came from: a variation, an edit, a duplicate. */
  parentId: string | null;
  /** The layers folder it sits in, or null (doc 92 §17). A missing folder
   *  reads as the top level, never as hidden. */
  groupId?: string | null;
  /** Its own eye: off the board and out of an export when true. */
  hidden?: boolean;
  status: 'pending' | 'ready' | 'error';
  error: string | null;
  /** Where a human promoted it, when they did. */
  savedTo: string | null;
  /**
   * What the human thought of it: 0 to 5, 0 meaning not rated.
   *
   * A judgement, kept apart from everything the machine reported. A board of
   * forty tries is unreadable without one.
   */
  stars: number;
  /** A line in the human's own words — why it was kept, what to change. */
  remark: string;
  /**
   * How the plane SITS on the board: degrees, and the two mirrors.
   *
   * ⚠️ Layout, not pixels. The file on disk is never turned by this — the same
   * model the canvas ornaments use, and the same promise: what you arranged is
   * how the board looks, and the picture you save is the picture that was made.
   */
  rot: number;
  flipX: boolean;
  flipY: boolean;
  /** Light, contrast, colour. Layout too: the file is never re-encoded. */
  adjust: PlaneAdjust;
  at: number;
}

export const STORAGE_KEY = 'mnemo_studio_board';
/** One event, so two instances of the hook never drift apart. */
export const BOARD_EVENT = 'mnemo:studio-board';

/** Default plane width in world px — a 1:1 generation at a comfortable size. */
export const DEFAULT_BOARD_W = 320;
/** The gap between a plane and its child. */
export const BOARD_GAP = 40;
/**
 * How many planes a board keeps.
 *
 * Not a fashion: every plane holds a path this store must keep readable, and a
 * board nobody prunes would grow until localStorage refuses the write, which
 * fails as "the studio forgot everything" rather than as a full disk.
 */
export const MAX_BOARDS = 80;

let seq = 0;

/** A local id. The board is per-machine, so a counter plus the clock is plenty. */
export function newBoardId(now: number): string {
  seq += 1;
  return `ab-${now.toString(36)}-${seq.toString(36)}`;
}

/**
 * Where a new child goes: to the right of its parent, on the first free lane.
 *
 * Siblings stack DOWNWARD from the parent's row rather than spreading further
 * right, so a lineage reads left to right as generations and top to bottom as
 * alternatives. The search is over occupied rows rather than sibling count: a
 * plane the user dragged away must not leave a hole its next sibling refuses.
 */
export function placeChild(parent: Artboard, boards: Artboard[]): { x: number; y: number } {
  const x = parent.x + parent.w + BOARD_GAP;
  const lane = (n: number): number => parent.y + n * (parent.w + BOARD_GAP);
  const taken = (y: number): boolean => boards.some(b =>
    Math.abs(b.x - x) < parent.w * 0.5 && Math.abs(b.y - y) < parent.w * 0.5);
  for (let n = 0; n < MAX_BOARDS; n += 1) {
    const y = lane(n);
    if (!taken(y)) return { x, y };
  }
  return { x, y: lane(0) };
}

/**
 * Where the layers of a split design go: a tight grid of half-size planes
 * right beside their source, top-aligned with it, in the model's order read
 * left to right then down.
 *
 * 🚨 Together, not scattered (field report 2026-09-29, "les calques
 * s'éparpillent, on sait pas où ils sont"): the first version gave each layer
 * the next free lane beside the source, and on a busy board the free lanes
 * were far apart. The grid moves as ONE block, a column-pair to the right at a
 * time, until nothing on the board sits under it.
 *
 * `parentH` is the source's height on the board (the picture decides it, the
 * store only knows the width); the layers share its aspect, so a cell is half
 * of each side. Other planes are assumed square, as `fit` assumes.
 */
export function placeLayers(
  parent: Artboard, count: number, boards: Artboard[], parentH = parent.w,
): { w: number; spots: Array<{ x: number; y: number }> } {
  const cols = count <= 1 ? 1 : 2;
  const w = Math.max(60, Math.round(parent.w / 2));
  const h = Math.max(60, Math.round(parentH / 2));
  const gap = Math.round(BOARD_GAP / 2);
  const rows = Math.ceil(count / cols);
  const blockW = cols * w + (cols - 1) * gap;
  const blockH = rows * h + (rows - 1) * gap;
  const overlaps = (x: number): boolean => boards.some(b =>
    b.id !== parent.id
    && b.x < x + blockW && b.x + b.w > x
    && b.y < parent.y + blockH && b.y + b.w > parent.y);
  let x0 = parent.x + parent.w + BOARD_GAP;
  for (let tries = 0; tries < MAX_BOARDS && overlaps(x0); tries += 1) x0 += blockW + BOARD_GAP;
  const spots = Array.from({ length: count }, (_, i) => ({
    x: x0 + (i % cols) * (w + gap),
    y: parent.y + Math.floor(i / cols) * (h + gap),
  }));
  return { w, spots };
}

/** Where the very first plane goes: under the eye, not at the origin. */
export function placeFirst(view: { x: number; y: number }, width = DEFAULT_BOARD_W): { x: number; y: number } {
  return { x: Math.round(view.x - width / 2), y: Math.round(view.y - width / 2) };
}

/** A plane, ready to be inserted. */
/** Any angle brought back into (-180, 180]. */
export function normaliseAngle(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  // -0 is a real value in JS and it renders as "-0" in a label.
  return a === 0 ? 0 : Math.round(a * 10) / 10;
}

/** The nearest right angle, when the gesture lands close enough to one. */
export const SNAP_DEGREES = 4;

export function snapAngle(deg: number): number {
  const a = normaliseAngle(deg);
  for (const right of [-180, -90, 0, 90, 180]) {
    if (Math.abs(a - right) <= SNAP_DEGREES) return normaliseAngle(right);
  }
  return a;
}

export function makeBoard(input: Partial<Artboard> & { prompt: string; route: BoardRoute; at: number }): Artboard {
  return {
    id: input.id ?? newBoardId(input.at),
    x: input.x ?? 0,
    y: input.y ?? 0,
    w: input.w ?? DEFAULT_BOARD_W,
    prompt: input.prompt,
    path: input.path ?? null,
    ...(cleanText(input.text) ? { text: cleanText(input.text) } : {}),
    model: input.model ?? '',
    device: input.device ?? '',
    // Stored data that survived app versions: a finite, non-negative number or
    // nothing. A "0.04" string or a -1 must not reach the plane's fact list.
    costUsd: typeof input.costUsd === 'number' && Number.isFinite(input.costUsd) && input.costUsd >= 0
      ? input.costUsd : null,
    route: input.route,
    aspect: input.aspect ?? '',
    // Stored data that survived app versions: a name, capped, never an object.
    kit: typeof input.kit === 'string' ? input.kit.slice(0, 80) : '',
    sentPrompt: typeof input.sentPrompt === 'string' ? input.sentPrompt.slice(0, 4000) : '',
    parentId: input.parentId ?? null,
    ...(typeof input.groupId === 'string' && input.groupId ? { groupId: input.groupId } : {}),
    ...(input.hidden === true ? { hidden: true } : {}),
    status: input.status ?? 'pending',
    error: input.error ?? null,
    savedTo: input.savedTo ?? null,
    // Clamped and floored: a stored board is user data that survived app
    // versions, and a rating of 900 or of "4" must not reach the renderer.
    stars: Math.max(0, Math.min(5, Math.round(Number(input.stars) || 0))),
    remark: typeof input.remark === 'string' ? input.remark.slice(0, 2000) : '',
    // Normalised into (-180, 180]: a board is user data that survived app
    // versions, and 1080 degrees must not reach a transform.
    rot: normaliseAngle(Number(input.rot) || 0),
    flipX: input.flipX === true,
    flipY: input.flipY === true,
    adjust: cleanAdjust(input.adjust),
    at: input.at,
  };
}

/**
 * Reads the board back, keeping only what is shaped like a plane.
 *
 * A stored board is user data that survived app versions; one malformed entry
 * must cost that entry, never the board.
 */
export function parseBoards(raw: string | null): Artboard[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    console.warn('[studioBoard] stored board is not JSON — starting empty:', err);
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: Artboard[] = [];
  for (const row of parsed) {
    const b = row as Partial<Artboard>;
    if (typeof b?.id !== 'string' || typeof b?.prompt !== 'string') continue;
    if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) continue;
    out.push(makeBoard({
      ...b,
      id: b.id,
      prompt: b.prompt,
      route: (b.route ?? 'gemini') as BoardRoute,
      at: typeof b.at === 'number' ? b.at : 0,
      // A plane restored from disk is never mid-flight: nothing is generating
      // for it any more, and a spinner that can never stop is worse than an
      // error line.
      status: b.status === 'pending' ? 'error' : (b.status ?? 'ready'),
      error: b.status === 'pending' ? 'INTERRUPTED' : (b.error ?? null),
    }));
  }
  return out.slice(-MAX_BOARDS);
}

/** What gets written back. Pixels are never in here, only paths. */
export function serializeBoards(boards: Artboard[]): string {
  return JSON.stringify(boards.slice(-MAX_BOARDS));
}

/**
 * A copy of a plane, offset so it does not hide the original.
 *
 * The duplicate keeps the picture AND the settings that made it: duplicating is
 * how you say "same thing, one word different", and losing the picture would
 * make the comparison the board exists for impossible.
 */
export function duplicateBoard(source: Artboard, boards: Artboard[], now: number): Artboard {
  const at = placeChild(source, boards);
  return makeBoard({
    ...source,
    id: newBoardId(now),
    x: at.x,
    y: at.y,
    parentId: source.id,
    // A duplicate is not a second promotion: it points at the same staged file
    // and has been saved nowhere of its own.
    savedTo: null,
    at: now,
  });
}

// ── Stacking ────────────────────────────────────────────────────────────────
//
// The order of this array IS the stacking order: later means drawn later, so
// later means on top. No z field, and deliberately so — a number per plane can
// disagree with the order it is stored in, and then two places claim to know
// who is in front. Reordering also persists for free, since the array is what
// gets written.
//
// The canvas has its own z counter for WIDGETS (canvasZOrder). It is a module
// singleton with a ceiling under the shell chrome, which is the right answer
// for windows and the wrong one here: these planes never leave their board.

/** Moves one plane to a new index, keeping every other plane's order. */
export function moveToIndex(boards: Artboard[], id: string, index: number): Artboard[] {
  const from = boards.findIndex(b => b.id === id);
  if (from === -1) return boards;
  const to = Math.max(0, Math.min(boards.length - 1, index));
  if (to === from) return boards;
  const next = [...boards];
  const [plane] = next.splice(from, 1);
  if (!plane) return boards;
  next.splice(to, 0, plane);
  return next;
}

/** In front of everything. */
export function bringToFront(boards: Artboard[], id: string): Artboard[] {
  return moveToIndex(boards, id, boards.length - 1);
}

/** Behind everything. */
export function sendToBack(boards: Artboard[], id: string): Artboard[] {
  return moveToIndex(boards, id, 0);
}

/** One step forward. Already in front: unchanged, not an error. */
export function bringForward(boards: Artboard[], id: string): Artboard[] {
  const at = boards.findIndex(b => b.id === id);
  return at === -1 ? boards : moveToIndex(boards, id, at + 1);
}

/** One step back. */
export function sendBackward(boards: Artboard[], id: string): Artboard[] {
  const at = boards.findIndex(b => b.id === id);
  return at === -1 ? boards : moveToIndex(boards, id, at - 1);
}
