// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useProcessSample — Mnemosyne's own processes and the engines it holds in
 * memory, sampled while someone is looking.
 *
 * Both readings already exist (`metrics:get` carries `appProcesses`,
 * `runtime:list` the resident engines): this adds no channel. One sample
 * serves the map and the process panel, so both draw the same reading. It
 * polls only while one of the two is on screen (`enabled`): a closed column
 * costs nothing.
 *
 * What a sample cannot see: a job shorter than the interval. An engine that
 * worked for one second between two samples was never « busy » here.
 *
 * @module components/widgets/dev/logTower/useProcessSample
 */
import { useEffect, useState } from 'react';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import type { LoadedRuntime } from '../devDiagnosticsTypes';

type Metrics = Awaited<ReturnType<typeof window.mnemo.metrics.get>>;
export type AppProcesses = NonNullable<Metrics['appProcesses']>;
export type AppProcessRow = AppProcesses['rows'][number];
type RuntimeList = NonNullable<Awaited<ReturnType<typeof window.mnemo.runtime.list>>['data']>;
export type CloudCall = NonNullable<RuntimeList['cloudCalls']>[number];

export interface ProcessSample {
  /**
   * `null` when no process block was read this time: unknown, not empty.
   *
   * Two ways to get there, and both are a FAILED read: `metrics:get` did not
   * answer, or it answered without the block, which main does only when its
   * attribution threw for that sample (metricsHandlers: « ABSENT when it
   * fails »). No build of this app answers without it on purpose, so there is
   * no sentence to write about the build: the panel draws a dash.
   */
  processes: AppProcesses | null;
  /** `null` when the engine list could not be read this time. */
  runtimes: LoadedRuntime[] | null;
  /**
   * The remote models being called, or called a few seconds ago. `null` when
   * the list could not be read, or when main does not list them. The map then
   * draws no remote chip: it has none to draw, and says nothing about them.
   */
  cloudCalls: CloudCall[] | null;
  /**
   * How many logical processors this machine has, or `null` when nobody could
   * say. A process's CPU is a share of ALL of them (Electron divides by this
   * count): the screen needs it to say what share of ONE core that is.
   */
  cores: number | null;
}

export type ProcessSampleState =
  | { status: 'loading' }
  | { status: 'error'; reason: string }
  | { status: 'ready'; sample: ProcessSample };

/**
 * The Diagnostics window's own pace (its POLL_MS), and never faster: each
 * `metrics:get` is a whole machine sample, taken by the metrics worker through
 * WMI, and the process block only rides on it. Two windows asking together
 * share one sample (sampleMetrics coalesces); a faster one would add samples.
 *
 * The process block is shared too since lot 13: main reads Chromium's CPU once
 * for every requester within a second (processMetrics, PROCESS_READ_MIN_MS).
 * Before, the second of two requests that landed together got a CPU measured
 * over the instant since the first, a false « 100 % of one core ».
 */
export const PROCESS_POLL_MS = 4000;

/** No sample yet: what a panel draws before the first read answers. */
export const NOT_SAMPLED: ProcessSampleState = { status: 'loading' };

/**
 * The machine's logical processors: the length of the per-core loads the sample
 * carries (main's own count), else what this renderer reports. Both ask the OS
 * the same question.
 */
function coresOf(metrics: Metrics | null): number | null {
  const sampled = metrics?.cpuCores?.length ?? 0;
  if (sampled > 0) return sampled;
  const here = typeof navigator === 'undefined' ? Number.NaN : navigator.hardwareConcurrency;
  return Number.isFinite(here) && here >= 1 ? here : null;
}

type RuntimeAnswer = Awaited<ReturnType<typeof window.mnemo.runtime.list>>;

/**
 * Both reads settled, for the showing that asked: an error when neither
 * answered, else the sample with whatever did (each failure said once).
 */
function settleSample(
  metrics: PromiseSettledResult<Metrics>,
  runtimes: PromiseSettledResult<RuntimeAnswer>,
  setState: (s: ProcessSampleState) => void,
): void {
  if (metrics.status === 'rejected' && runtimes.status === 'rejected') {
    console.error('[DevLogs] process sample failed:', metrics.reason);
    const why = metrics.reason instanceof Error ? metrics.reason.message : String(metrics.reason);
    setState({ status: 'error', reason: why });
    return;
  }
  if (metrics.status === 'rejected') console.warn('[DevLogs] metrics not read:', metrics.reason);
  if (runtimes.status === 'rejected') console.warn('[DevLogs] runtimes not read:', runtimes.reason);
  else if (!runtimes.value?.success) console.warn('[DevLogs] runtimes refused:', runtimes.value?.error ?? 'no reason given');
  const answer = runtimes.status === 'fulfilled' && runtimes.value?.success && runtimes.value.data
    ? runtimes.value.data
    : null;
  const read = metrics.status === 'fulfilled' ? (metrics.value ?? null) : null;
  setState({
    status: 'ready',
    sample: {
      processes: read?.appProcesses ?? null,
      runtimes: answer?.runtimes ?? null,
      cloudCalls: answer?.cloudCalls ?? null,
      cores: coresOf(read),
    },
  });
}

/**
 * The last sample, taken every PROCESS_POLL_MS while `enabled`. Switched off
 * it asks nothing and forgets what it read: a sample is what is true now, never
 * what was true before the panels left.
 */
export function useProcessSample(enabled = true): ProcessSampleState {
  const [state, setState] = useState<ProcessSampleState>(NOT_SAMPLED);

  useEffect(() => {
    if (!enabled) {
      // What was read before the panels left is not what is true when they
      // come back: the next read starts from « reading ».
      setState(NOT_SAMPLED);
      return;
    }
    let alive = true;
    let inFlight = false;
    let listInFlight = false;
    // Which showing of the window a read belongs to. It changes every time the
    // window hides or shows: an answer to a read asked before that is dropped.
    // Without it, a read in flight when the window hid wrote its answer AFTER
    // the window had forgotten, and an hour later the engines loaded meanwhile
    // « came to connect » against that stale list.
    let showing = 0;

    /**
     * The engine list alone, while the machine sample is still awaited. The
     * machine sample can take ten seconds on a bad day, and a remote call is
     * listed by main for six: held for the pair, the list was read every twelve
     * seconds and a short call went by unseen.
     */
    const listOnly = async () => {
      if (listInFlight) return;
      listInFlight = true;
      const mine = showing;
      try {
        const answer = await withIpcTimeout(window.mnemo.runtime.list(), 'runtime.list');
        if (!alive || mine !== showing || !answer?.success || !answer.data) return;
        const { runtimes: list, cloudCalls: calls = null } = answer.data;
        setState(prev => (prev.status === 'ready'
          ? { status: 'ready', sample: { ...prev.sample, runtimes: list, cloudCalls: calls } }
          : prev));
      } catch (err) {
        console.warn('[DevLogs] runtimes not read:', err);
      } finally {
        listInFlight = false;
      }
    };

    const sample = async () => {
      // A hidden window keeps its timers; it does not need its numbers.
      if (document.hidden) return;
      if (inFlight) { void listOnly(); return; }
      inFlight = true;
      const mine = showing;
      try {
        const asked = [
          withIpcTimeout(window.mnemo.metrics.get(), 'metrics.get'),
          withIpcTimeout(window.mnemo.runtime.list(), 'runtime.list'),
        ] as const;
        // The engine list answers at once, the machine sample can take
        // seconds: the list is drawn when IT answers. Held for the pair, a
        // list already read was drawn « unread », and an engine « at work »
        // late by that wait.
        let whole = false;
        asked[1].then(early => {
          if (!alive || mine !== showing || whole || !early?.success || !early.data) return;
          const list = early.data.runtimes;
          const calls = early.data.cloudCalls ?? null;
          setState(prev => ({
            status: 'ready',
            sample: prev.status === 'ready'
              ? { ...prev.sample, runtimes: list, cloudCalls: calls }
              : { processes: null, runtimes: list, cloudCalls: calls, cores: null },
          }));
        }, () => { /* said below, once both have settled */ });
        const [metrics, runtimes] = await Promise.allSettled(asked);
        whole = true;
        if (!alive || mine !== showing) return;
        settleSample(metrics, runtimes, setState);
      } finally {
        // A read from a showing that is over does not hold the next one back:
        // the window that came back has already asked again.
        if (mine === showing) inFlight = false;
      }
    };

    // The first read is asked on the next tick, and a cleanup that comes before
    // that tick cancels it. In development React runs every effect twice in a
    // row (strict mode): asked at once, two requests left at the same instant
    // and the answer kept was the second. `metrics:get` reads Chromium once PER
    // REQUESTER, and Chromium's CPU is « since the previous read »: the second
    // one measured the millisecond main had just spent answering the first,
    // and the map wrote « main process: 101 % of one core » for four seconds
    // at every opening (measured by the cold review of lot 12).
    const first = setTimeout(() => { void sample(); }, 0);
    const id = setInterval(() => { void sample(); }, PROCESS_POLL_MS);
    // A window that was hidden read nothing meanwhile. What it shows when it
    // comes back is not « now »: it forgets when it hides, and reads at once
    // when it shows again, from « reading ».
    const onVisibility = () => {
      // Whatever was asked before this instant belongs to another showing.
      showing++;
      inFlight = false;
      listInFlight = false;
      if (document.hidden) setState(NOT_SAMPLED);
      else void sample();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      clearInterval(id);
      clearTimeout(first);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled]);

  return state;
}
