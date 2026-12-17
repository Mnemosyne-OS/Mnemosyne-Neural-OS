// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * graphView — WHICH of the three renderers the Neural Map is showing, and the
 * localStorage line that remembers it.
 *
 * It used to be a boolean: `mnemo:graph_webgl_mode`, "3D or not". A third view
 * cannot be spelled by a boolean, and the old key still has to be readable in
 * BOTH directions — an install that has only ever known the boolean must open
 * on the view it was left in, and a build older than this file reading the new
 * state must not open on nothing. So the boolean keeps being written beside the
 * view name, as the honest projection of it: the atlas degrades to `false`,
 * which is the flat canvas the atlas actually draws on. An older build then
 * opens the 2D reading view — a real view, never a blank one.
 *
 * Pure `.ts` with an injected storage (the `neuralDrawerState` pattern): the
 * settings hook reads the ceilings, the controls component switches the view,
 * and neither needs a browser to be tested.
 */

/**
 * The three views, in the order the drawer lists them and the chip cycles them.
 *
 * The atlas is first because it is the one a person opens the map FOR: what is
 * in my memory, and what sits next to what. The two others answer "what shape is
 * it", which is a question you ask second.
 */
export const GRAPH_VIEWS = ['atlas', '3d', '2d'] as const;
export type GraphView = typeof GRAPH_VIEWS[number];

/**
 * What a map that was never configured opens on.
 *
 * 🚨 It applies to an install that has chosen NOTHING, and to nothing else. An
 * install carrying the legacy boolean chose its view before this file existed —
 * `false` is a person who picked the flat canvas, not an absence — and a stored
 * view name is a choice too. Changing a default is allowed; overwriting a choice
 * with it is not.
 */
export const DEFAULT_GRAPH_VIEW: GraphView = 'atlas';

export const GRAPH_VIEW_KEY = 'mnemo:graph_view';
export const LEGACY_WEBGL_KEY = 'mnemo:graph_webgl_mode';

/** The subset of `window.localStorage` this module uses — injectable for tests. */
export interface ViewStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isGraphView(value: unknown): value is GraphView {
  return typeof value === 'string' && (GRAPH_VIEWS as ReadonlyArray<string>).includes(value);
}

/**
 * The stored view. The new key wins; failing that the legacy boolean answers
 * ('true' → 3D, present-but-false → 2D), which is exactly what every install
 * written before this file has; and a storage holding neither opens on the
 * default. An unreadable storage falls back to the default and SAYS so — rule 7,
 * no silent catch.
 */
export function readGraphView(storage: ViewStorage): GraphView {
  try {
    const raw = storage.getItem(GRAPH_VIEW_KEY);
    if (isGraphView(raw)) return raw;
    const legacy = storage.getItem(LEGACY_WEBGL_KEY);
    if (legacy === 'true') return '3d';
    // 🚨 PRESENT but not 'true' = a person who turned the WebGL renderer off.
    // Only a storage with neither key has chosen nothing, and only that one gets
    // the default — otherwise the new default would silently overrule a choice
    // every 2D user made.
    if (legacy !== null) return '2d';
    return DEFAULT_GRAPH_VIEW;
  } catch (err) {
    console.warn('[NeuralGraph] could not read the stored view:', err);
    return DEFAULT_GRAPH_VIEW;
  }
}

/** Writes the view AND its boolean projection (see the header). */
export function writeGraphView(storage: ViewStorage, view: GraphView): void {
  try {
    storage.setItem(GRAPH_VIEW_KEY, view);
    storage.setItem(LEGACY_WEBGL_KEY, String(view === '3d'));
  } catch (err) {
    console.warn('[NeuralGraph] could not persist the view:', err);
  }
}

/**
 * Grouping (by spine or by vault) runs a force layout that weighs every node
 * against every other one, every frame, until it cools. Past this many nodes
 * that is the frame budget several times over, so the forces — and the hulls
 * that only mean something once the forces have clustered the groups — are not
 * run. The drawer says so (NeuralGraphControls). It is the canvas painter's old
 * ceiling: below it, grouping behaves exactly as before.
 */
export const GROUPING_MAX_NODES = 1_500;

/** The 2D view's ceiling when the GPU draws it (neuralGL2d). */
export const GL_2D_CEILING = 10_000;
/** The 2D view's ceiling on the canvas painter, the one it has always had. */
export const CANVAS_2D_CEILING = 1_500;

/**
 * The most nodes a view can hold.
 *
 * 3D: tens of thousands of instanced points. 2D: depends on who draws it —
 * the canvas painter pays six paths per node and stops at 1 500; the GPU layer
 * (neuralGL2d, 2026-09-29) drew 10 000 in 41 ms a frame where the canvas took
 * 97 ms for 1 500, on the same machine. `webglOk` is the session's verdict
 * (webglSupport), and it is REQUIRED so no caller can forget that a machine
 * without WebGL gets the canvas and its ceiling.
 * Atlas: 6 000 — it paints flat batched dots (one path per colour, no bloom, no
 * comet), and it is the view whose whole point is breadth. Not higher, because
 * the ceiling is also a cost on MAIN: the topology handler computes k-NN over
 * the population before anything is drawn.
 */
export function nodeCeiling(view: GraphView, webglOk: boolean): number {
  switch (view) {
    case '3d': return 100_000;
    case 'atlas': return 6_000;
    default: return webglOk ? GL_2D_CEILING : CANVAS_2D_CEILING;
  }
}

/** The slider's step for that ceiling. */
export function nodeStep(view: GraphView, webglOk: boolean): number {
  switch (view) {
    case '3d': return 500;
    case 'atlas': return 100;
    default: return webglOk ? 100 : 50;
  }
}

/**
 * The fewest nodes a view is worth opening with.
 *
 * Only the atlas has one. The stored limit's default is 400, which across ~30
 * vaults is thirteen dots per plot: the view would be technically correct and
 * practically empty on the first open. Raising it is OBSERVABLE — the slider
 * moves, the node count moves — which is what separates it from changing
 * someone's setting behind their back. Nothing is ever raised on the way OUT
 * of the atlas.
 */
export function nodeFloor(view: GraphView): number {
  return view === 'atlas' ? 1_200 : 50;
}

/** The stored limit, made legal for `view`: inside the ceiling, above the floor. */
export function clampLimitForView(limit: number, view: GraphView, webglOk: boolean): number {
  const ceiling = nodeCeiling(view, webglOk);
  const floor = Math.min(nodeFloor(view), ceiling);
  if (!Number.isFinite(limit)) return floor;
  return Math.min(ceiling, Math.max(floor, Math.floor(limit)));
}

/**
 * Which links are DRAWN, which ones ARRANGE the map, and which nodes are on it.
 *
 * "Inter-vault links only" used to filter everything, and over the 2D
 * constellation that was wrong (terrain, 2026-09-29): the layout saw only the
 * bridges, every bridge became a two-node island stretched between two
 * vaults, and the vault names piled up at the centre. Over a constellation the
 * option means "same islands, only the bridges drawn": the layout and the node
 * population keep every link above the threshold, only the drawn links are
 * filtered. The figures (3D) and the atlas keep the old meaning.
 */
export function splitLinksForView<L extends { source: number; target: number; weight: number; interVault: boolean }>(
  all: readonly L[],
  threshold: number,
  interVaultOnly: boolean,
  view: GraphView,
): { drawn: L[]; layout: L[]; nodeIds: Set<number> } {
  const layout = all.filter(l => l.weight >= threshold);
  const drawn = interVaultOnly ? layout.filter(l => l.interVault) : layout;
  const population = view === '2d' ? layout : drawn;
  const nodeIds = new Set<number>();
  for (const l of population) { nodeIds.add(l.source); nodeIds.add(l.target); }
  return { drawn, layout, nodeIds };
}

/** The next view in the cycle — what one press of the toolbar chip does. */
export function nextGraphView(view: GraphView, webglOk = true): GraphView {
  const offered: readonly GraphView[] = webglOk ? GRAPH_VIEWS : GRAPH_VIEWS.filter(v => v !== '3d');
  const idx = offered.indexOf(view);
  return offered[(idx + 1) % offered.length] ?? DEFAULT_GRAPH_VIEW;
}

/**
 * The view that is DRAWN, from the one the human chose. Only the 3D view needs
 * WebGL; on a machine that refuses it (webglSupport) it is drawn as the 2D one.
 * The choice itself is never rewritten: this is read, not stored.
 */
export function resolveView(chosen: GraphView, webglOk: boolean): GraphView {
  return chosen === '3d' && !webglOk ? '2d' : chosen;
}

/** The two-to-five letters the toolbar chip prints. */
export function viewChipLabel(view: GraphView): string {
  switch (view) {
    case '3d': return '3D';
    case '2d': return '2D';
    default: return 'ATLAS';
  }
}

/** Fewest nodes per streamed batch: small maps keep their arrival animation. */
const STREAM_MIN_BATCH = 10;
/** How many batches a load is spread over, at most. */
const STREAM_TARGET_BATCHES = 60;

/**
 * How many nodes each streamed batch carries.
 *
 * The map streams its nodes in batches, 30 ms apart, and the atlas lays its
 * whole board out again on every batch. At a fixed 10 per batch, 6 000 nodes
 * (a limit the map reaches since the budget is shared smallest-first) took
 * 600 batches: 18 s before the map was complete, and ~5 s of layout work,
 * measured on 2026-09-28 (17 ms per layout at 6 000). The batch now grows with
 * the load, so a load lasts about 60 batches (under 2 s) whatever its size.
 */
export function streamBatchSize(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return STREAM_MIN_BATCH;
  return Math.max(STREAM_MIN_BATCH, Math.ceil(total / STREAM_TARGET_BATCHES));
}
