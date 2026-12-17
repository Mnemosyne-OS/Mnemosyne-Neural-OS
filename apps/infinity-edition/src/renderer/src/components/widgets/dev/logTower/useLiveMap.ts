// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useLiveMap — what changed between two samples, for the map to draw.
 *
 * A sample says what IS: which engines are in memory, how much CPU each side of
 * the bridge uses. The map also draws what just HAPPENED: an engine that came
 * to connect, one that left, a process that went from calm to at work. That is
 * a comparison with the sample before, and this hook holds the "before".
 *
 * It starts when the map appears: the first sample it sees is where it starts,
 * so opening the map replays no arrival and no wake.
 *
 * @module components/widgets/dev/logTower/useLiveMap
 */
import { useEffect, useMemo, useReducer } from 'react';
import type { LogSide } from '../../../../lib/logTower/logSource';
import {
  ASLEEP, dockList, dockMoving, emptyDock, isRemoteEngine, nextDock, nextWake, settleDock, sideLoad,
  type DockState, type MapEngine, type SideLoad, type WakeState,
} from '../../../../lib/logTower/liveMap';
import type { ProcessSampleState } from './useProcessSample';

/**
 * How long an arrival or an exit stays marked: a little longer than its motion
 * (logTower.css, lt-dock-in and lt-dock-out), so the mark outlives the drawing.
 */
export const DOCK_SETTLE_MS = 900;

interface Live {
  dock: DockState<MapEngine>;
  wake: Record<LogSide, WakeState>;
}

type Action =
  | { type: 'sample'; runtimes: readonly MapEngine[] | null; loads: Record<LogSide, SideLoad> }
  | { type: 'settle' }
  | { type: 'forget' };

const START: Live = { dock: emptyDock(), wake: { renderer: ASLEEP, main: ASLEEP } };

function reduce(state: Live, action: Action): Live {
  if (action.type === 'forget') return state === START ? state : START;
  if (action.type === 'settle') {
    const dock = settleDock(state.dock, isRemoteEngine);
    return dock === state.dock ? state : { ...state, dock };
  }
  return {
    dock: nextDock(state.dock, action.runtimes, isRemoteEngine),
    wake: {
      renderer: nextWake(state.wake.renderer, action.loads.renderer),
      main: nextWake(state.wake.main, action.loads.main),
    },
  };
}

export interface LiveMap extends Live {
  /** What each side of the bridge costs by the last sample, unread when there is none. */
  loads: Record<LogSide, SideLoad>;
}

/**
 * What the map draws of `procs`, and what changed since the sample before. A
 * sample that is not « ready » is not compared with anything: it changes
 * neither the dock nor what woke.
 */
export function useLiveMap(procs: ProcessSampleState): LiveMap {
  const [live, dispatch] = useReducer(reduce, START);

  const loads = useMemo<Record<LogSide, SideLoad>>(() => {
    const sample = procs.status === 'ready' ? procs.sample : null;
    const rows = sample?.processes?.rows ?? null;
    const cores = sample?.cores ?? null;
    return { renderer: sideLoad(rows, 'renderer', cores), main: sideLoad(rows, 'main', cores) };
  }, [procs]);

  useEffect(() => {
    // The sampler forgot what it read (the window was hidden, or the panels
    // left): what comes next is where we start again. An engine loaded an hour
    // ago did not « just » come to connect.
    if (procs.status === 'loading') { dispatch({ type: 'forget' }); return; }
    // A sample that failed whole: nothing was read, so nothing changed.
    if (procs.status !== 'ready') return;
    // The engines in memory, then the remote models being called: both are
    // what the main process is tied to right now.
    dispatch({ type: 'sample', runtimes: dockList(procs.sample.runtimes, procs.sample.cloudCalls), loads });
  }, [procs, loads]);

  useEffect(() => {
    if (!dockMoving(live.dock)) return;
    const id = setTimeout(() => dispatch({ type: 'settle' }), DOCK_SETTLE_MS);
    return () => clearTimeout(id);
  }, [live.dock]);

  return { ...live, loads };
}
