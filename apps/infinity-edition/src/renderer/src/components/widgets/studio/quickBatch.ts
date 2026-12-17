// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * quickBatch — one prompt, several models, from the studio's far view (doc 92 §32).
 *
 * Seen from afar the studio is a place to make a picture QUICKLY: pick the
 * models, type the words, press once. Each picked model draws the same prompt
 * once, never twice: comparing two models on one sentence is the point, and a
 * second picture from the same model is what the near view's variations are for.
 *
 * TWO KINDS OF DOOR, TWO RHYTHMS.
 *  - A cloud model is a network call: they all leave at once.
 *  - A local model holds the graphics card: one at a time, loaded, drawn,
 *    released, then the next. Two pipelines in VRAM is how a 6 GB card ends a
 *    run in swap (doc 92 §10.10, the 20-minute step).
 *
 * Pure: no React, no bridge. The hook that runs the jobs is `useQuickBatch`.
 *
 * @module studio/quickBatch
 */
import { DEFAULT_BOARD_W, BOARD_GAP, type Artboard, type BoardRoute } from './studioBoardStore';

/** One drawing door as `theia:imageRoutes` reports it — only what a batch reads. */
export interface QuickRouteRow {
  route: BoardRoute;
  available: boolean;
  needsModelName?: boolean;
  models: Array<{ id: string; label?: string; method: 'generateContent' | 'predict'; vendor?: string; onDisk?: boolean }>;
}

/** One model a batch can draw with. */
export interface QuickModel {
  /** `route|id`: the same model id can exist behind two doors. */
  key: string;
  route: BoardRoute;
  id: string;
  label: string;
  method: 'generateContent' | 'predict';
  /** Who made it, on a door serving many makers. Empty when unsaid. */
  vendor: string;
  /** Drawn on this machine's card, one at a time. */
  local: boolean;
}

/** Where one job is. */
export type QuickStage = 'queued' | 'loading' | 'drawing' | 'done' | 'failed';

/** One model drawing the batch's prompt onto its own plane. */
export interface QuickJob {
  /** Echoed on every progress event, so each tile reads only its own steps. */
  jobId: string;
  boardId: string;
  model: QuickModel;
  prompt: string;
  aspect: string;
  /** The plane this one was drawn again from (Regenerate), or null. */
  parentId: string | null;
  stage: QuickStage;
  /** Step progress, local only. null = the door has nothing to report. */
  pct: number | null;
  /** The last step preview (a small JPEG data URL), local only. */
  preview: string | null;
  /** When its call left. null while queued. */
  startedAt: number | null;
  /** The reason, as a code the studio phrases. */
  error: string | null;
  /**
   * Whether the local model was let go after this picture: null before it
   * matters (cloud, or not drawn yet), false while releasing, true once done.
   */
  released: boolean | null;
}

/** Every quick job id starts with this, so the far view's listener ignores the rest. */
export const QUICK_JOB_PREFIX = 'quick-';

/** Most models one press may draw with: each one is a picture, and often a bill. */
export const QUICK_MAX_PICKS = 8;

/** Where the picked models are remembered: a comfort, never a promise. */
export const QUICK_PICKS_KEY = 'mnemo_studio_quick_picks';

/**
 * A model's key: `route|id`. The same id can sit behind two doors (a Gemini
 * model on the credits and on a personal key), and the stored picks must
 * name the door as well as the model.
 */
export function modelKey(route: string, id: string): string {
  return `${route}|${id}`;
}

/**
 * Every model a batch can use right now.
 *
 * Only doors that can DRAW: an unavailable door has its own reason, said in
 * the near view's picker, and a tile picked here would only fail. A door that
 * needs its model typed by hand (a Vertex project that will not list its
 * catalogue) is left to the near view, where the field is.
 */
export function quickModelsOf(rows: readonly QuickRouteRow[] | null): QuickModel[] {
  if (!rows) return [];
  const seen = new Set<string>();
  const out: QuickModel[] = [];
  for (const row of rows) {
    if (!row.available) continue;
    for (const m of row.models) {
      if (!m.id) continue;
      // Local means downloaded (doc 92 §33): a custom repo not on this disk
      // would be fetched INSIDE the generate call, gigabytes behind a tile.
      if (row.route === 'local' && m.onDisk === false) continue;
      const key = modelKey(row.route, m.id);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        key,
        route: row.route,
        id: m.id,
        label: m.label || m.id,
        method: m.method,
        vendor: typeof m.vendor === 'string' ? m.vendor : '',
        local: row.route === 'local',
      });
    }
  }
  return out;
}

/**
 * The picked models, in the order their tiles appear: cloud first (they finish
 * first), then the local ones in the order they will run. Each model once,
 * never more than QUICK_MAX_PICKS, and a pick no longer offered is dropped.
 */
export function orderPicks(picks: readonly string[], models: readonly QuickModel[]): QuickModel[] {
  const byKey = new Map(models.map(m => [m.key, m]));
  const chosen: QuickModel[] = [];
  const seen = new Set<string>();
  for (const k of picks) {
    const m = byKey.get(k);
    if (!m || seen.has(k)) continue;
    seen.add(k);
    chosen.push(m);
    if (chosen.length >= QUICK_MAX_PICKS) break;
  }
  return [...chosen.filter(m => !m.local), ...chosen.filter(m => m.local)];
}

/** Adds the model to the picks, or takes it back out. Refuses past the cap. */
export function togglePick(picks: readonly string[], key: string): string[] {
  if (picks.includes(key)) return picks.filter(k => k !== key);
  if (picks.length >= QUICK_MAX_PICKS) return [...picks];
  return [...picks, key];
}

/** The remembered picks, read defensively: this is localStorage. */
export function parsePicks(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((k): k is string => typeof k === 'string' && k.includes('|') && k.length <= 300)
      .slice(0, QUICK_MAX_PICKS);
  } catch (err) {
    console.warn('[STUDIO] quick picks unreadable:', err);
    return [];
  }
}

/** A new job, waiting for its turn. */
export function makeJob(
  boardId: string, model: QuickModel, prompt: string, aspect: string, parentId: string | null = null,
): QuickJob {
  return {
    jobId: `${QUICK_JOB_PREFIX}${boardId}`,
    boardId, model, prompt, aspect, parentId,
    stage: 'queued', pct: null, preview: null, startedAt: null, error: null,
    released: null,
  };
}

/** True once the job has an answer, good or bad. */
export function isFinished(job: QuickJob): boolean {
  return job.stage === 'done' || job.stage === 'failed';
}

/**
 * One step reported by the local engine, applied to its job.
 *
 * The engine says `load` while the weights come off the disk and `draw` for
 * every step after. A job that already has its answer ignores a late line: the
 * picture is what counts, not the last echo of the run that made it.
 */
export function progressed(job: QuickJob, p: { pct?: number | null; stage?: string; preview?: string }): QuickJob {
  if (isFinished(job)) return job;
  const pct = typeof p.pct === 'number' && Number.isFinite(p.pct) ? Math.max(0, Math.min(100, Math.round(p.pct))) : job.pct;
  if (p.stage === 'load') return { ...job, stage: 'loading', pct };
  if (p.stage === 'draw') return { ...job, stage: 'drawing', pct, preview: p.preview ?? job.preview };
  return { ...job, pct };
}

/** The next local job to run, or null. One at a time, in the order picked. */
export function nextLocal(jobs: readonly QuickJob[]): QuickJob | null {
  return jobs.find(j => j.model.local && j.stage === 'queued') ?? null;
}

/** 1 for the next local job to run, 2 for the one after it; null when not waiting. */
export function queuePosition(jobs: readonly QuickJob[], jobId: string): number | null {
  const waiting = jobs.filter(j => j.model.local && j.stage === 'queued');
  const i = waiting.findIndex(j => j.jobId === jobId);
  return i < 0 ? null : i + 1;
}

/**
 * A new press of Generate, applied to the tiles on screen: the running and
 * waiting jobs stay (their pictures are coming), the finished ones make room.
 */
export function withNewBatch(jobs: readonly QuickJob[], fresh: readonly QuickJob[]): QuickJob[] {
  return [...jobs.filter(j => !isFinished(j)), ...fresh];
}

/** A plane's height for an aspect like "16:9", at width `w`. Square when unsaid. */
export function heightFor(aspect: string, w: number): number {
  const m = /^(\d+):(\d+)$/.exec(aspect);
  if (!m) return w;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a > 0 && b > 0 ? Math.round((w * b) / a) : w;
}

/**
 * Where a batch's planes go on the board: one row, BELOW everything already
 * there, so a batch never lands on top of work, and left-aligned with it so the
 * board reads as rows of tries. On an empty board the row is centred on `eye`.
 */
export function batchRow(
  boards: readonly Pick<Artboard, 'x' | 'y' | 'w' | 'aspect'>[],
  count: number,
  eye: { x: number; y: number },
  w = DEFAULT_BOARD_W,
): Array<{ x: number; y: number }> {
  if (count <= 0) return [];
  const step = w + BOARD_GAP;
  if (boards.length === 0) {
    const width = count * w + (count - 1) * BOARD_GAP;
    const x0 = Math.round(eye.x - width / 2);
    const y0 = Math.round(eye.y - w / 2);
    return Array.from({ length: count }, (_, i) => ({ x: x0 + i * step, y: y0 }));
  }
  const left = Math.min(...boards.map(b => b.x));
  const bottom = Math.max(...boards.map(b => b.y + heightFor(b.aspect, b.w)));
  const y0 = Math.round(bottom + BOARD_GAP * 2);
  return Array.from({ length: count }, (_, i) => ({ x: Math.round(left + i * step), y: y0 }));
}

/**
 * The tile grid that shows every job at the largest size the box allows.
 *
 * Tried column by column: one wide column for a single picture, three for six,
 * whichever leaves each tile widest once the rows also have to fit the height.
 * `ratio` is height over width of the tallest picture, `footer` the label line
 * under each one. Never negative: a box not measured yet gives 0.
 */
export function fitGrid(
  n: number, width: number, height: number, ratio: number, footer: number, gap: number,
): { cols: number; tileW: number } {
  let best = { cols: 1, tileW: 0 };
  if (n <= 0 || width <= 0 || height <= 0) return best;
  const r = ratio > 0 ? ratio : 1;
  for (let cols = 1; cols <= n; cols += 1) {
    const rows = Math.ceil(n / cols);
    const byW = (width - gap * (cols - 1)) / cols;
    const byH = ((height - gap * (rows - 1)) / rows - footer) / r;
    const tileW = Math.floor(Math.min(byW, byH));
    if (tileW > best.tileW) best = { cols, tileW };
  }
  return { cols: best.cols, tileW: Math.max(0, best.tileW) };
}

/**
 * The doors of one side (cloud or this machine), in the order the host lists
 * them, each with its models. The composer shows ONE door at a time: a single
 * grid mixing the credits, a Gemini key and fifty OpenRouter models was a list
 * nobody could find their way in (field 2026-11-17).
 */
export function doorsOf(models: readonly QuickModel[], local: boolean): Array<{ route: BoardRoute; models: QuickModel[] }> {
  const byDoor = new Map<BoardRoute, QuickModel[]>();
  for (const m of models) {
    if (m.local !== local) continue;
    const list = byDoor.get(m.route);
    if (list) list.push(m);
    else byDoor.set(m.route, [m]);
  }
  return [...byDoor].map(([route, list]) => ({ route, models: list }));
}

/**
 * The second line of a model tile: its maker on a door serving many, and its
 * id when another model of the same door carries the same name (two « Nano
 * Banana Pro » are two different models, and only the id says which).
 */
export function subLineOf(m: QuickModel, door: readonly QuickModel[]): string {
  const twin = door.some(o => o.key !== m.key && o.label === m.label);
  return [m.vendor, twin ? m.id : ''].filter(Boolean).join(' · ');
}

/** The models of a door whose name, maker or id contains every word typed. */
export function filterModels(models: readonly QuickModel[], query: string): QuickModel[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...models];
  return models.filter(m => {
    const hay = `${m.label} ${m.vendor} ${m.id}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}
