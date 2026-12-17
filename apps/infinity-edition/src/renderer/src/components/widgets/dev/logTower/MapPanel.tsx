// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MapPanel — where the problem is, drawn.
 *
 * Two processes write the journal: the interface (renderer) and the main
 * process. They sit in the middle, and every source is drawn under the one that
 * WROTE for it: above the interface what its windows and its code logged,
 * below the main process what the engines, the cartridge host and the
 * main-side halves of the windows logged.
 *
 * A source both sides wrote for is drawn twice, once per half. The Explorer's
 * React warning and its thumbnailer's refusal are two different halves of one
 * window, reported by two different processes, and one icon tied to one of them
 * said the wrong process for the other (until 2026-11-18 a source was placed by
 * its KIND: a warning main wrote for the Mail window ran to the interface).
 *
 * A line on this map is still until something fails. Then the half that failed
 * lights up and its path runs to the process that reported it, for the two
 * minutes the failure counts as "now". The half, its path and its process are
 * lit by the same problem (halfHeats): a lit path never ends on a dark process.
 *
 * Only sources with lines are drawn, and none wears a "healthy" mark: no line
 * from a cartridge means its console reached nobody, not that it is fine.
 *
 * The journal says who failed. The map also says what is RUNNING, from the
 * sample its screen takes every few seconds: each process wears its CPU as a
 * share of one core, and the engines held in memory are plugged into the main
 * process (ModelDock). A process that goes from calm to at work sends one wave.
 *
 * @module components/widgets/dev/logTower/MapPanel
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppWindow, Server } from 'lucide-react';
import type { IconPackId } from '../../../../theme/iconPacks';
import {
  FLANK_MIN, dockRise, dockRoomFor, dockShown, placeDock, slotLink, type DockBox, type SideLoad, type WakeState,
} from '../../../../lib/logTower/liveMap';
import type { LogSide } from '../../../../lib/logTower/logSource';
import { compactCount } from '../../../../lib/logTower/sourceFace';
import {
  halfKey, rankHalves, sideTotals, type SideTotal, type SourceHalf, type TowerState,
} from '../../../../lib/logTower/towerState';
import CoreBar from './CoreBar';
import FlowLayers, { type FlowPath } from './FlowLayers';
import ModelDock from './ModelDock';
import SourceIcon from './SourceIcon';
import { coreText, type FaceLookup, type Translate } from './towerTypes';
import { useLiveMap } from './useLiveMap';
import { NOT_SAMPLED, type ProcessSampleState } from './useProcessSample';

interface MapPanelProps {
  tower: TowerState;
  faceOf: FaceLookup;
  pack: IconPackId;
  now: number;
  selected: string | null;
  onSelect: (sourceId: string | null) => void;
  /** Our processes and the engines in memory, as the screen last sampled them. */
  procs: ProcessSampleState;
  /**
   * Seen from across the board (the window's distant view): no title, nothing
   * scrolls, and the map is enlarged to fill its box.
   */
  far?: boolean;
  t: Translate;
}

/** Layout units, px. The map is a column: it reads top to bottom at any width. */
const NODE_W = 92;
const NODE_H = 68;
/** Wide enough for « Processus principal » and its two counts at 13 px. */
const HUB_W = 240;
/** The narrowest a process is drawn, in a panel too narrow for its full width and two flanks. */
const HUB_MIN = 200;
/** Two lines: the process and its counts, then its CPU. */
const HUB_H = 58;
/** The shortest a path may be, and how far it may stretch when the panel is tall. */
const GAP = 36;
const GAP_MAX = 150;
const HUB_GAP = 26;
const HUB_GAP_MAX = 72;
const ROWS_MAX = 2;
/** The margin the map keeps inside its panel (logTower.css, `.lt-map`). */
const MAP_MARGIN = 24;
/** The width assumed before the box is measured (first paint, or no layout at all). */
const FALLBACK_W = 520;

/**
 * How much the distant map may be enlarged, the largest first, and the
 * narrowest box it is drawn for (the width a 375 px window leaves it).
 */
const FAR_SCALES = [3, 2.75, 2.5, 2.25, 2, 1.75, 1.5, 1.25, 1, 0.85, 0.7];
const FAR_MIN_W = 351;

/** The size a « +N » node is drawn at: a node's icon size. */
const MORE_ICON = { '--lt-icon': '24px' } as React.CSSProperties;

interface PlacedNode {
  half: SourceHalf | null;
  /** How many halves a `+N` node stands for. */
  more: number;
  /** One of the halves a `+N` node stands for is writing now: the node says so, since they have no place of their own. */
  moreWriting: boolean;
  x: number;
  y: number;
}

/**
 * Deals a group's halves into two rows, the hottest first, a `+N` node closing
 * an overflow.
 *
 * The second row holds one node fewer and sits BETWEEN the first one's columns:
 * a path from the outer row then passes between two icons instead of through
 * one (seen on the first render: Review's path crossed Translator's icon).
 */
function place(group: readonly SourceHalf[], perRow: number, top: number, width: number): { nodes: PlacedNode[]; height: number } {
  const second = Math.max(1, perRow - 1);
  const room = perRow + second;
  const shown = group.length > room ? group.slice(0, room - 1) : group;
  const cells: Array<SourceHalf | null> = [...shown];
  if (group.length > room) cells.push(null);
  const more = group.length - shown.length;
  const moreWriting = group.slice(shown.length).some(half => half.writing);
  const cell = width / perRow;

  const first = cells.slice(0, perRow);
  const rest = cells.slice(perRow, perRow + second);
  // A row that is not full is centred; the staggered one moves by whole cells
  // only, so it stays between the columns above it.
  const firstShift = (width - first.length * cell) / 2;
  const restShift = Math.floor((second - rest.length) / 2) * cell;

  const nodes: PlacedNode[] = [
    ...first.map((half, k) => ({ half, more: half === null ? more : 0, moreWriting: half === null && moreWriting, x: firstShift + cell * (k + 0.5), y: top })),
    ...rest.map((half, k) => ({ half, more: half === null ? more : 0, moreWriting: half === null && moreWriting, x: restShift + cell * (k + 1), y: top + NODE_H })),
  ];
  // An empty group still takes one row: the process it would be tied to keeps its place.
  return { nodes, height: (rest.length > 0 ? ROWS_MAX : 1) * NODE_H };
}

interface HubProps {
  side: LogSide;
  total: SideTotal;
  load: SideLoad;
  wake: WakeState;
  x: number;
  y: number;
  w: number;
  t: Translate;
}

function Hub({ side, total, load, wake, x, y, w, t }: HubProps) {
  const Icon = side === 'renderer' ? AppWindow : Server;
  return (
    <div
      className="lt-hub" data-side={side} data-heat={total.heat}
      // At work by the last load that was measured; without a load on screen, nothing is claimed.
      data-active={(wake.active && load.share !== null) || undefined}
      style={{ left: x - w / 2, top: y, width: w, height: HUB_H }}
    >
      <span className="lt-hub-head">
        <Icon size={16} strokeWidth={1.6} aria-hidden="true" />
        <span className="lt-hub-name">{t(`devLogs.side.${side}`)}</span>
        {total.errors > 0 && <span className="lt-badge" data-level="error">{compactCount(total.errors)}</span>}
        {total.warnings > 0 && <span className="lt-badge" data-level="warn">{compactCount(total.warnings)}</span>}
      </span>
      <span className="lt-hub-load">
        <CoreBar share={load.share} />
        <span className="lt-hub-cpu">{coreText(load.share, load.floor, t)}</span>
      </span>
      {/* One wave per time it went from calm to at work: a new element each
          time, so the motion plays once and never again for the same rise. */}
      {wake.wakes > 0 && <span key={wake.wakes} className="lt-wake" aria-hidden="true" />}
    </div>
  );
}

export default function MapPanel({
  tower, faceOf, pack, now, selected, onSelect,
  // The default only serves a hot reload that swaps this file before its parent.
  procs = NOT_SAMPLED,
  far = false,
  t,
}: MapPanelProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const live = useLiveMap(procs);

  // Why the engines are not drawn, when the list was not read. Unread is not
  // empty: the dock then draws one dashed chip, never nothing.
  const modelsUnread = procs.status === 'loading' ? t('devLogs.proc.loading')
    : procs.status === 'error' ? t('devLogs.proc.failed', { why: procs.reason })
      : procs.sample.runtimes === null ? t('devLogs.map.modelsUnread')
        : null;
  const modelCount = modelsUnread !== null ? 1 : live.dock.entries.length;
  // The room kept beside the processes: one socket more than the engines when
  // no remote model is being called, so its chip never moves the map when it comes.
  const dockRoom = modelsUnread !== null ? 1 : dockRoomFor(live.dock.entries);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // Same size, same object: a report that changes nothing draws nothing.
    const read = () => setBox(was => (was.w === el.clientWidth && was.h === el.clientHeight
      ? was : { w: el.clientWidth, h: el.clientHeight }));
    // ⛔ No flushSync here. It flushes every pending update of the whole app
    // inside the observer's delivery: another window resized by one of them
    // made Chromium log « ResizeObserver loop completed with undelivered
    // notifications », an error this very viewer then counted (lot 14 to 18).
    // The map holds still under a resize because its box keeps the scrollbar's
    // place (logTower.css), measured with and without the flush: same figures.
    const ro = new ResizeObserver(read);
    ro.observe(el);
    read();
    return () => ro.disconnect();
  }, []);

  const sides = useMemo(() => sideTotals(tower, now), [tower, now]);

  const layout = useMemo(function layoutImpl() {
    const above = rankHalves(tower, 'renderer', now);
    const below = rankHalves(tower, 'main', now);
    // The two processes stand far enough apart for every engine in memory to
    // have its socket beside them: the dock rises from the main process's
    // centre to the interface's top, and no higher (paths run above it).
    const hubGapMin = Math.max(HUB_GAP, dockRise(dockRoom) - HUB_H * 1.5);

    /** The map drawn for a box of this size, and the least height it needs. */
    const build = (boxW: number, boxH: number) => {
      const W = boxW > 0 ? boxW : FALLBACK_W;
      const perRow = Math.max(2, Math.min(8, Math.floor(W / NODE_W)));
      // A tall panel gets longer paths rather than an empty half: the height
      // left over goes into the three gaps, up to a length that still reads as
      // one drawing.
      const groupsH = place(above, perRow, 0, W).height + place(below, perRow, 0, W).height;
      const natural = groupsH + HUB_H * 2 + GAP * 2 + hubGapMin;
      const spare = Math.max(0, boxH - MAP_MARGIN - natural);
      const gap = Math.min(GAP_MAX, GAP + spare * 0.4);
      const hubGap = Math.max(hubGapMin, Math.min(HUB_GAP_MAX, HUB_GAP + spare * 0.2));

      const top = place(above, perRow, 0, W);
      const hubRendererY = top.height + gap;
      const hubMainY = hubRendererY + HUB_H + hubGap;
      const bottom = place(below, perRow, hubMainY + HUB_H + gap, W);
      // A panel too narrow for the full process and a chip on each side gives the
      // chips their room first: the process's name shortens, a chip's code cannot.
      const hubW = Math.max(HUB_MIN, Math.min(HUB_W, W - 2 * FLANK_MIN));
      // The engines dock on the MAIN process: it is what loads them, and the
      // interface's top is as high as a chip may sit.
      const dockBox: DockBox = {
        hubLeft: W / 2 - hubW / 2,
        hubRight: W / 2 + hubW / 2,
        hubMid: hubMainY + HUB_H / 2,
        top: hubRendererY,
        width: W,
      };
      return {
        W,
        H: hubMainY + HUB_H + gap + bottom.height,
        natural,
        above: top.nodes,
        below: bottom.nodes,
        hubRendererY,
        hubMainY,
        hubW,
        dockBox,
        dock: placeDock(modelCount, dockBox),
      };
    };

    // From across the board the map is drawn for a smaller box and enlarged to
    // fill the real one: the largest size at which it is still whole, in width
    // and in height. Nothing scrolls from there, so a map too tall for its box
    // is drawn smaller than up close before its foot is cut.
    if (far && box.w > 0) {
      const smallest = FAR_SCALES[FAR_SCALES.length - 1] ?? 1;
      for (const scale of FAR_SCALES) {
        if (scale > 1 && box.w / scale < FAR_MIN_W) continue;
        const tried = build(box.w / scale, box.h / scale);
        if (tried.natural + MAP_MARGIN <= box.h / scale || scale === smallest) return { ...tried, scale };
      }
    }
    return { ...build(box.w, box.h), scale: 1 };
  }, [tower, now, box, modelCount, dockRoom, far]);

  const cx = layout.W / 2;
  const { hubW } = layout;
  /** Where an edge lands on a hub: spread along its edge, so thirty edges do not share one pixel. */
  const landing = (x: number) => cx + Math.max(-hubW / 2 + 14, Math.min(hubW / 2 - 14, (x - cx) * 0.3));

  const edge = (n: PlacedNode, side: LogSide): string => {
    const x1 = n.x;
    const x2 = landing(n.x);
    // Always drawn FROM the half TO the process that wrote it: the dashes of a
    // failing path run towards the process that reported it, on both halves.
    const y1 = side === 'renderer' ? n.y + NODE_H - 8 : n.y + 2;
    const y2 = side === 'renderer' ? layout.hubRendererY : layout.hubMainY + HUB_H;
    const bend = (y2 - y1) * 0.55;
    return `M ${x1} ${y1} C ${x1} ${y1 + bend}, ${x2} ${y2 - bend}, ${x2} ${y2}`;
  };

  const node = (n: PlacedNode, side: LogSide) => {
    if (n.half === null) {
      return (
        <div
          key={`more-${side}`} className="lt-node" data-more data-writing={n.moreWriting || undefined}
          title={t('devLogs.map.more', { n: n.more })}
          style={{ left: n.x - NODE_W / 2, top: n.y, width: NODE_W, height: NODE_H }}
        >
          <span className="lt-face" data-face="more" style={MORE_ICON}>+{n.more}</span>
        </div>
      );
    }
    const { stat, heat } = n.half;
    const count = stat.bySide[side];
    const named = faceOf(stat.source.id);
    const chosen = selected === stat.source.id;
    return (
      <button
        key={halfKey(stat.source.id, side)}
        type="button"
        className="lt-node"
        data-side={side}
        data-heat={heat}
        data-writing={n.half.writing || undefined}
        data-chosen={chosen || undefined}
        aria-pressed={chosen}
        // From across the board nothing is chosen: the node is not a stop for the keyboard.
        tabIndex={far ? -1 : undefined}
        title={named.name}
        style={{ left: n.x - NODE_W / 2, top: n.y, width: NODE_W, height: NODE_H }}
        onClick={() => onSelect(chosen ? null : stat.source.id)}
      >
        <SourceIcon face={named.face} pack={pack} size={24} />
        <span className="lt-node-name">{named.name}</span>
        {count.errors > 0
          ? <span className="lt-badge lt-node-badge" data-level="error">{compactCount(count.errors)}</span>
          : count.warnings > 0 && <span className="lt-badge lt-node-badge" data-level="warn">{compactCount(count.warnings)}</span>}
      </button>
    );
  };

  const paths = (nodes: readonly PlacedNode[], side: LogSide) => nodes.map(n => n.half && (
    <path
      key={halfKey(n.half.stat.source.id, side)}
      className="lt-edge" data-side={side} data-heat={n.half.heat} d={edge(n, side)}
    />
  ));

  const bridge = `M ${cx} ${layout.hubRendererY + HUB_H} L ${cx} ${layout.hubMainY}`;
  // What runs: dashes along the path of every half that failed in the last two
  // minutes, along the bridge when the interface did, and along the link of
  // every engine at work. All of them on ONE set of layers (FlowLayers says why
  // they are layers), drawn over the still paths.
  const flows: FlowPath[] = [];
  for (const [nodes, side] of [[layout.above, 'renderer'], [layout.below, 'main']] as const) {
    for (const n of nodes) {
      if (n.half === null) continue;
      // A half that failed keeps its failure's dashes while it writes: the
      // quieter ones of a line being written would hide what matters more.
      const tone = n.half.heat !== 'calm' ? n.half.heat : n.half.writing ? 'write' : null;
      if (tone === null) continue;
      flows.push({ key: halfKey(n.half.stat.source.id, side), d: edge(n, side), tone });
    }
  }
  if (sides.renderer.heat !== 'calm') flows.push({ key: 'bridge', d: bridge, tone: sides.renderer.heat });
  if (modelsUnread === null) {
    dockShown(live.dock.entries, layout.dock).forEach((entry, i) => {
      const slot = layout.dock.slots[i];
      // An engine that left while it worked withdraws its link: nothing runs along that.
      if (!slot || !entry.runtime.busy || entry.phase === 'out') return;
      flows.push({ key: `link:${entry.runtime.id}`, d: slotLink(slot, layout.dockBox), tone: 'work' });
    });
  }

  return (
    <section className="lt-panel" data-panel="map" data-far={far || undefined} aria-label={t('devLogs.panel.map')}>
      {!far && (
        <header className="lt-panel-head">
          <span className="lt-panel-title">{t('devLogs.panel.map')}</span>
        </header>
      )}
      <div className="lt-panel-body" ref={boxRef}>
        {/* No line yet, or a cleared view: said in words, and the two processes
            and the engines stay drawn. What runs does not depend on the journal.
            (From across the board the distant view says it, above the map.) */}
        {!far && tower.sources.size === 0 && <p className="lt-empty">{t('devLogs.waitingOutput')}</p>}
        {(
          <div
            className="lt-map" data-scale={far ? layout.scale : undefined}
            style={far
              ? { height: layout.H, width: layout.W, transform: `scale(${layout.scale})` }
              : { height: layout.H }}
          >
            <svg className="lt-map-edges" viewBox={`0 0 ${layout.W} ${layout.H}`} width={layout.W} height={layout.H} aria-hidden="true">
              {paths(layout.above, 'renderer')}
              {paths(layout.below, 'main')}
              {/* What the interface logs reaches the journal through main: the
                  bridge carries a failure of the interface, never one of main. */}
              <path
                className="lt-edge lt-edge-bridge" data-heat={sides.renderer.heat}
                d={bridge}
              />
            </svg>
            {layout.above.map(n => node(n, 'renderer'))}
            <Hub
              side="renderer" total={sides.renderer} load={live.loads.renderer} wake={live.wake.renderer}
              x={cx} y={layout.hubRendererY} w={hubW} t={t}
            />
            <Hub
              side="main" total={sides.main} load={live.loads.main} wake={live.wake.main}
              x={cx} y={layout.hubMainY} w={hubW} t={t}
            />
            <ModelDock
              entries={live.dock.entries} unread={modelsUnread}
              box={layout.dockBox} layout={layout.dock} height={layout.H} t={t}
            />
            <FlowLayers paths={flows} width={layout.W} height={layout.H} />
            {layout.below.map(n => node(n, 'main'))}
          </div>
        )}
      </div>
    </section>
  );
}
