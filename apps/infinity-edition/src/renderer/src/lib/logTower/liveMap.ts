// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * liveMap — what the map draws beyond the journal: the engines held in memory,
 * docked on the main process, and how hard the two processes are working.
 *
 * The journal says who FAILED. These two readings say what is RUNNING, and they
 * come from a sample taken every few seconds (useProcessSample), so everything
 * here is written against one rule: a sample that was not read changes nothing.
 * An engine "arrives" only against the last list that WAS read, and a process
 * "wakes" only against the last load that WAS measured. A read that failed
 * between two good ones is not an unload followed by a load.
 *
 * Pure: no DOM, no clock, no IPC.
 *
 * @module lib/logTower/liveMap
 */
import type { LogSide } from './logSource';

// ── The engines, docked ──────────────────────────────────────────────────────

/**
 * `in`: read for the first time since the last list (it comes to connect).
 * `out`: gone from the list (its link withdraws). `on`: simply there.
 */
export type DockPhase = 'on' | 'in' | 'out';

export interface DockEntry<R> {
  runtime: R;
  phase: DockPhase;
}

export interface DockState<R> {
  /** False until a list has been read: that first list is where we start, nobody arrived. */
  read: boolean;
  /** One entry per socket. Its index IS its socket: an engine keeps its place while others come. */
  entries: ReadonlyArray<DockEntry<R>>;
}

/** The dock before any list was read: nothing drawn, and nothing to compare the first list with. */
export function emptyDock<R>(): DockState<R> {
  return { read: false, entries: [] };
}

/** One row per id: two rows wearing one id would be two chips with one key. */
function uniqueById<R extends { id: string }>(list: readonly R[]): R[] {
  const seen = new Set<string>();
  return list.filter(r => (seen.has(r.id) ? false : (seen.add(r.id), true)));
}

/**
 * The dock after one more sample of the engine list.
 *
 * `null` is a list nobody could read: the dock is returned as it was. Newcomers
 * take the next free socket, at the end, so nothing already drawn moves.
 *
 * `comesLast` names the chips that come and go all the time (a remote model
 * being called). They keep the END of the dock: an engine that arrives while
 * one is there takes its socket before them. Placed after it, the engine moved
 * to another socket the moment the call was over (seen by the cold review of
 * lot 17: a question to a remote model loads the embedder, and the embedder
 * jumped to the other side of the process when the call ended).
 */
export function nextDock<R extends { id: string }>(
  prev: DockState<R>,
  list: readonly R[] | null,
  comesLast: (r: R) => boolean = () => false,
): DockState<R> {
  if (list === null) return prev;
  const rows = uniqueById(list);
  const ordered = <E extends { runtime: R }>(entries: readonly E[]): E[] =>
    [...entries.filter(e => !comesLast(e.runtime)), ...entries.filter(e => comesLast(e.runtime))];
  if (!prev.read) return { read: true, entries: ordered(rows.map((runtime): DockEntry<R> => ({ runtime, phase: 'on' }))) };

  const live = new Map(rows.map(r => [r.id, r]));
  const known = new Set<string>();
  const kept = prev.entries.map((e): DockEntry<R> => {
    known.add(e.runtime.id);
    const now = live.get(e.runtime.id);
    if (now === undefined) return e.phase === 'out' ? e : { runtime: e.runtime, phase: 'out' };
    // Back while its exit was still drawn: it arrives again, in the same socket.
    return { runtime: now, phase: e.phase === 'out' ? 'in' : e.phase };
  });
  const arrived = rows.filter(r => !known.has(r.id)).map((runtime): DockEntry<R> => ({ runtime, phase: 'in' }));
  // A stable sort: every chip keeps its order among its own kind.
  return { read: true, entries: ordered([...kept, ...arrived]) };
}

/**
 * True for an engine that runs on a graphics card.
 *
 * A device named « cpu » settles it: the graphics-card engine that fell back to
 * the processor is on the processor, whatever its kind is called. A device
 * named anything else is a card. « auto » is not a device, it is the SETTING
 * the registry hands back for the local model (CUDA, else Vulkan, else the
 * processor): like no name at all, it claims nothing, and then only the kind
 * can say.
 */
export function onGraphicsCard(kind: string, device: string | null): boolean {
  const named = (device ?? '').toLowerCase();
  if (named === 'cpu') return false;
  if (named !== '' && named !== 'auto') return true;
  return kind.endsWith('-gpu');
}

/**
 * What a chip of the dock stands for: an engine held in memory, or a remote
 * model being called. `kind` is a string here on purpose: the dock also draws
 * the two kinds below, which no engine registry knows.
 */
export interface MapEngine {
  id: string;
  kind: string;
  detail: string | null;
  busy: boolean;
  approxBytes: number | null;
  device: string | null;
}

/** A model called over the internet, and one called on a server of the person's own network. */
export const KIND_CLOUD = 'cloud';
export const KIND_LAN = 'lan';

/** True for a chip that stands for a remote model: it holds no memory here. */
export function isRemoteKind(kind: string): boolean {
  return kind === KIND_CLOUD || kind === KIND_LAN;
}

/** True for a dock chip that stands for a remote model: what `nextDock` and `settleDock` keep last. */
export function isRemoteEngine(engine: { kind: string }): boolean {
  return isRemoteKind(engine.kind);
}

/** One remote call as main lists it: in flight (`endedAt` null) or ended a few seconds ago. */
export interface RemoteCall {
  provider: string;
  model: string;
  route: string;
  endedAt: number | null;
}

/**
 * The remote models being called, as chips for the dock: one per model, at
 * work while any of its calls is in flight. A model whose calls all ended a
 * few seconds ago is still listed by main, so that a call shorter than the
 * sampling pace is seen once: its chip is drawn, not at work.
 */
export function remoteEngines(calls: readonly RemoteCall[]): MapEngine[] {
  const byModel = new Map<string, MapEngine>();
  for (const call of calls) {
    const kind = call.route === 'selfhosted' ? KIND_LAN : KIND_CLOUD;
    const id = `${kind}:${call.provider}:${call.model}`;
    const seen = byModel.get(id);
    const busy = call.endedAt === null;
    if (seen) { seen.busy = seen.busy || busy; continue; }
    byModel.set(id, { id, kind, detail: `${call.provider} · ${call.model}`, busy, approxBytes: null, device: null });
  }
  return [...byModel.values()];
}

/**
 * What the dock holds: the engines in memory, then the remote models being
 * called. A remote chip comes and goes at every call: it keeps the end of the
 * dock (nextDock and settleDock, told `isRemoteEngine`), so neither its coming
 * nor its going moves an engine. An engine list nobody could read stays unread,
 * whatever is known of the calls.
 */
export function dockList(
  engines: readonly MapEngine[] | null,
  calls: readonly RemoteCall[] | null,
): MapEngine[] | null {
  if (engines === null) return null;
  return [...engines, ...remoteEngines(calls ?? [])];
}

/**
 * How many chips the map keeps room for. One socket is always kept for a remote
 * model, called or not: its chip comes and goes at every call, and the two
 * processes would move apart and back each time it took a new row.
 */
export function dockRoomFor(entries: ReadonlyArray<{ runtime: { kind: string } }>): number {
  const remote = entries.filter(e => isRemoteKind(e.runtime.kind)).length;
  return entries.length - remote + Math.max(1, remote);
}

/** True while an arrival or an exit is being drawn. */
export function dockMoving<R>(state: DockState<R>): boolean {
  return state.entries.some(e => e.phase !== 'on');
}

/**
 * The dock once its arrivals and exits have been drawn: who arrived is simply
 * there, who left is gone.
 *
 * A freed socket is taken by the LAST engine, so one chip moves and the others
 * stay where the eye left them (closing the gap by shifting every later one
 * would move half the dock for one unload).
 */
export function settleDock<R>(state: DockState<R>, comesLast: (r: R) => boolean = () => false): DockState<R> {
  if (!dockMoving(state)) return state;
  const settled = (e: DockEntry<R>): DockEntry<R> | null => {
    if (e.phase === 'out') return null;
    return e.phase === 'in' ? { runtime: e.runtime, phase: 'on' } : e;
  };
  // The chips that come last never fill an engine's freed socket, and their own
  // exit frees the end of the dock: they are settled apart, in their order.
  const lastOnes = state.entries.filter(e => comesLast(e.runtime)).map(settled).filter((e): e is DockEntry<R> => e !== null);
  const slots: Array<DockEntry<R> | null> = state.entries.filter(e => !comesLast(e.runtime)).map(settled);
  let tail = slots.length - 1;
  for (let i = 0; i < slots.length; i++) {
    if (slots[i] !== null) continue;
    while (tail > i && slots[tail] === null) tail--;
    if (tail <= i) break;
    slots[i] = slots[tail] ?? null;
    slots[tail] = null;
    tail--;
  }
  return { read: state.read, entries: [...slots.filter((e): e is DockEntry<R> => e !== null), ...lastOnes] };
}

// ── Where the dock is drawn ──────────────────────────────────────────────────

/** A chip's height, and the gap between two rows of them. */
export const CHIP_H = 34;
export const CHIP_GAP = 6;
/** The shortest and the longest a link may be, between the process and a chip. */
const LINK_MIN = 16;
const LINK_MAX = 44;
/**
 * The room a chip needs, by what it wears (logTower.css, `.lt-model`: 7 px of
 * padding each side, a 12 px code in capitals):
 *   - 56 px: a three-letter code and its graphics-card mark, or four letters alone;
 *   - 84 px: its glyph before the code;
 *   - 160 px: enough left over to read the model it runs.
 */
export const ROOM_CODE = 56;
const ROOM_GLYPH = 84;
const ROOM_DETAIL = 160;
/** What each flank must keep for the process to be drawn at its full width. */
export const FLANK_MIN = LINK_MIN + ROOM_CODE;

/** The most rows the map makes room for on a flank: past twelve engines, the last socket counts the rest. */
const DOCK_ROWS_MAX = 6;

/**
 * How far above the main process's centre the dock rises for `count` engines.
 * The map keeps that much free beside its two processes (it moves them apart),
 * so every engine has a socket before any is folded into a « +N ».
 */
export function dockRise(count: number): number {
  const rows = Math.min(DOCK_ROWS_MAX, Math.max(1, Math.ceil(count / 2)));
  return rows * (CHIP_H + CHIP_GAP) - CHIP_GAP - CHIP_H / 2;
}

/** `code`: the engine's short code alone. `glyph`: its glyph too. `detail`: and the model it runs. */
export type ChipMode = 'code' | 'glyph' | 'detail';

export interface DockBox {
  /** The main process's box: its left and right edges, and its vertical centre. */
  hubLeft: number;
  hubRight: number;
  hubMid: number;
  /** How high a row may reach: the top of the interface's box. */
  top: number;
  /** The width of the map. */
  width: number;
}

export interface DockSlot {
  /** 1 right of the process, -1 left of it. */
  flank: 1 | -1;
  /** The chip's edge nearest the process, where its link starts. */
  edge: number;
  /** The chip's top. */
  y: number;
}

export interface DockLayout {
  /** One slot per chip drawn, in socket order. */
  slots: DockSlot[];
  /** How many engines the last slot stands for when they do not all fit (0: every one is drawn). */
  more: number;
  /** The widest a chip may be. */
  room: number;
  mode: ChipMode;
}

/**
 * Places `count` chips beside the main process.
 *
 * The two flanks beside the processes are the one band of the map no path
 * crosses: a path reaches a process from above or from below, never from the
 * side. The first two chips sit level with the main process, one on each side,
 * and the next ones stack upwards, so a link always ends on the process that
 * holds the engine and never crosses another chip.
 */
export function placeDock(count: number, box: DockBox): DockLayout {
  const flank = Math.max(0, Math.min(box.hubLeft, box.width - box.hubRight));
  const link = Math.max(LINK_MIN, Math.min(LINK_MAX, flank * 0.2));
  const room = Math.max(0, flank - link);
  const mode: ChipMode = room >= ROOM_DETAIL ? 'detail' : room >= ROOM_GLYPH ? 'glyph' : 'code';

  const pitch = CHIP_H + CHIP_GAP;
  const reach = box.hubMid + CHIP_H / 2 - box.top;
  const rows = Math.max(1, Math.floor((reach + CHIP_GAP) / pitch));
  const capacity = rows * 2;
  const drawn = Math.min(count, capacity);

  const slots: DockSlot[] = [];
  for (let i = 0; i < drawn; i++) {
    const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
    slots.push({
      flank: side,
      edge: side === 1 ? box.hubRight + link : box.hubLeft - link,
      y: box.hubMid - CHIP_H / 2 - Math.floor(i / 2) * pitch,
    });
  }
  // The last slot stands for itself and for every engine that has no slot.
  return { slots, more: count > capacity ? count - capacity + 1 : 0, room, mode };
}

/** The engines that get a chip of their own: all of them, or all but those the last socket stands for. */
export function dockShown<R>(entries: ReadonlyArray<DockEntry<R>>, layout: DockLayout): ReadonlyArray<DockEntry<R>> {
  return layout.more > 0 ? entries.slice(0, layout.slots.length - 1) : entries;
}

/** The link of a socket: from its chip's near edge to the side of the main process. */
export function slotLink(slot: DockSlot, box: DockBox): string {
  return linkPath(slot.edge, slot.y + CHIP_H / 2, slot.flank === 1 ? box.hubRight : box.hubLeft, box.hubMid);
}

/**
 * The link from a chip to the process, as a wire: out of the chip, along a
 * trunk, into the process. Drawn FROM the chip, like every path on the map, so
 * what moves on it runs towards the process.
 */
export function linkPath(fromX: number, fromY: number, toX: number, toY: number): string {
  if (Math.abs(fromY - toY) < 1) return `M ${fromX} ${fromY} L ${toX} ${toY}`;
  const mid = (fromX + toX) / 2;
  const dx = toX > fromX ? 1 : -1;
  const dy = toY > fromY ? 1 : -1;
  const r = Math.max(0, Math.min(8, Math.abs(toX - fromX) / 2, Math.abs(toY - fromY) / 2));
  return [
    `M ${fromX} ${fromY}`,
    `L ${mid - dx * r} ${fromY}`,
    `Q ${mid} ${fromY} ${mid} ${fromY + dy * r}`,
    `L ${mid} ${toY - dy * r}`,
    `Q ${mid} ${toY} ${mid + dx * r} ${toY}`,
    `L ${toX} ${toY}`,
  ].join(' ');
}

// ── How hard a process is working ────────────────────────────────────────────

/**
 * A process's CPU as a share of ONE core: 1 is a whole core.
 *
 * Electron reports `percentCPUUsage` divided by the number of logical
 * processors (App::GetAppMetrics), so the figure the metrics channel carries is
 * a share of the whole machine: a main loop pinned on its core reads 4.5 % on
 * 22 processors. Read against one core, the same reading says 100 %.
 */
export function coreShare(cpuPercent: number | null, cores: number | null): number | null {
  if (cpuPercent === null || cores === null || !(cores >= 1)) return null;
  return (cpuPercent * cores) / 100;
}

/** The share as the percentage printed beside « of one core ». */
export function corePercent(share: number): number {
  return Math.round(share * 100);
}
export interface SideLoad {
  /** Cores in use by this side of the bridge, or null when no reading was taken. */
  share: number | null;
  /** True when one of its processes had no reading: the sum is a floor, written « ≥ ». */
  floor: boolean;
}

export const UNREAD_LOAD: SideLoad = { share: null, floor: false };

/**
 * What one side of the bridge costs: the main process for `main`, every window
 * for `renderer`. The GPU process and Chromium's services belong to neither.
 */
export function sideLoad(
  rows: ReadonlyArray<{ role: string; cpuPercent: number | null }> | null,
  side: LogSide,
  cores: number | null,
): SideLoad {
  if (rows === null) return UNREAD_LOAD;
  const mine = rows.filter(r => r.role === (side === 'main' ? 'main' : 'window'));
  let sum = 0;
  let read = 0;
  for (const row of mine) {
    const share = coreShare(row.cpuPercent, cores);
    if (share === null) continue;
    sum += share;
    read++;
  }
  if (read === 0) return UNREAD_LOAD;
  return { share: sum, floor: read < mine.length };
}

/**
 * A process is at work from half a core, and calm again under a third: two
 * thresholds, so one that hovers around a single line does not wake at every
 * sample. Chosen from one reading of one machine (doc 248 §3.10 says which).
 */
export const WAKE_ON = 0.5;
export const WAKE_OFF = 0.35;

export interface WakeState {
  /** False until a load has been measured: that first one is where we start. */
  seen: boolean;
  /** At work, by the last load measured. */
  active: boolean;
  /** How many times it went from calm to at work since we started looking. */
  wakes: number;
}

export const ASLEEP: WakeState = { seen: false, active: false, wakes: 0 };

/**
 * The state after one more load.
 *
 * A process found at work when we start looking did not just wake: nothing is
 * counted for the first load. An unread load changes nothing, and neither does
 * a floor under the line (a sum that misses a window may still be above it).
 */
export function nextWake(prev: WakeState, load: SideLoad): WakeState {
  if (load.share === null) return prev;
  const high = load.share >= WAKE_ON;
  if (load.floor && !high) return prev;
  if (!prev.seen) return { seen: true, active: high, wakes: 0 };
  if (!prev.active && high) return { seen: true, active: true, wakes: prev.wakes + 1 };
  if (prev.active && load.share < WAKE_OFF) return { seen: true, active: false, wakes: prev.wakes };
  return prev;
}
