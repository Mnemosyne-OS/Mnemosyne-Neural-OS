// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useShellWork — every long job the app is running, in one list.
 *
 * Four channels already carried this information and each one drew it in its
 * own corner, or nowhere: the ingest wave only inside Settings, the image index
 * pass to whichever window had clicked a button, OCR to the surface that asked
 * for that document, and downloads into a header slot that holds ONE state and
 * overwrites it. So a machine doing three things at once showed one blinking
 * label with no total and no remaining time.
 *
 * This hook subscribes to all four and keys them by id, which is the whole
 * difference: concurrent jobs coexist instead of overwriting each other.
 *
 * ⚖️ **How a row leaves.** Three of the four say when they are done and the row
 * is dropped on their word. OCR never says, so its rows leave on SILENCE after
 * {@link OCR_IDLE_MS} — which is an inference, not a report, and the reason the
 * timeout is generous: dropping a row early tells the human a document finished
 * when it did not. Nothing here ever claims a job is "working"; a row means
 * "this reported recently", exactly the distinction doc 93 draws.
 */
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { summarizeWork, upsertTask, removeTask, applyIngestHold, activitySubject, type WorkTask, type WorkSummary } from './shellWorkModel';
import { onDevWork, setSimulationHeld } from '../../lib/devWorkSimulator';

/**
 * How long an OCR row survives without news. Deliberately long: OCR pages can
 * take tens of seconds each on a loaded machine, and a row that vanishes
 * mid-document reads as "it finished" when the work is still running.
 */
export const OCR_IDLE_MS = 90_000;

export interface ShellWork {
  tasks: WorkTask[];
  summary: WorkSummary;
}

type SetTasks = Dispatch<SetStateAction<WorkTask[]>>;
/** The event a bridge subscription hands its listener. */
type EventOf<S> = S extends (cb: (e: infer E) => void) => unknown ? E : never;
type WaveEvent = EventOf<NonNullable<Window['mnemo']['docwatch']>['onWave']>;
type IndexEvent = EventOf<NonNullable<Window['mnemo']['theia']>['onIndexProgress']>;
type DocImagesEvent = EventOf<NonNullable<Window['mnemo']['theia']>['onDocImageProgress']>;
type OcrEvent = EventOf<NonNullable<Window['mnemo']['ocr']>['onProgress']>;
type ActivityEvt = EventOf<NonNullable<Window['mnemo']['activity']>['on']>;

/**
 * @param enabled Whether this instance should subscribe at all.
 *
 * The readout exists in two surfaces (the floating card, the header dock) and
 * exactly one of them is showing at a time. Both still MOUNT — hooks run before
 * a component can decide to render nothing — so without this flag the app would
 * hold two full sets of listeners and do the work twice for every event of a
 * wave, one of them for a surface nobody can see. Same shape as
 * `useBetaJourney({ enabled })`, and for the same reason (doc 63 §13.10: a HUD
 * that retired itself kept polling six times a minute forever).
 */
export function useShellWork({ enabled = true }: { enabled?: boolean } = {}): ShellWork {
  const [tasks, setTasks] = useState<WorkTask[]>([]);
  /** [INGEST-HOLD] The person's pause is on (main/models/embedPause `hold`). */
  const [held, setHeld] = useState(false);
  /** Per-task idle timers, for the one channel that never says it is done. */
  const idleTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const timers = idleTimers.current;
    if (!enabled) {
      // Rows this instance collected before it was switched off would otherwise
      // stay frozen on screen the moment it is switched back on, describing a
      // wave that finished while nobody was listening.
      setTasks(prev => (prev.length === 0 ? prev : []));
      return;
    }
    return followWork(timers, setTasks);
  }, [enabled]);

  // [INGEST-HOLD] Follow the person's pause: the ingest rows say "paused" and
  // the dev simulator stops advancing, so the pause can be tried without a
  // real backlog. Unknown (no answer yet, or a failed read) is "not held".
  useEffect(() => {
    if (!enabled) return;
    return followHold(setHeld);
  }, [enabled]);

  useEffect(() => {
    if (enabled) setSimulationHeld(held);
  }, [enabled, held]);

  const shown = useMemo(() => applyIngestHold(tasks, held), [tasks, held]);
  const summary = useMemo(() => summarizeWork(shown), [shown]);
  return { tasks: shown, summary };
}

// ── Steps of the work list ───────────────────────────────────────────────────

/** The work effect, switched on: every channel followed, rows keyed by id; returns the cleanup. */
function followWork(timers: Map<string, ReturnType<typeof setTimeout>>, setTasks: SetTasks): () => void {
  const clearIdle = (id: string): void => {
    const t = timers.get(id);
    if (t) { clearTimeout(t); timers.delete(id); }
  };
  const armIdle = (id: string, ms: number): void => {
    clearIdle(id);
    timers.set(id, setTimeout(() => {
      timers.delete(id);
      setTasks(prev => removeTask(prev, id));
    }, ms));
  };
  const drop = (id: string): void => {
    clearIdle(id);
    setTasks(prev => removeTask(prev, id));
  };

  // ── 1. DocWatch catch-up waves ──────────────────────────────────────────
  // The only source with a census AND a measured rate, so the only one that
  // can carry a real remaining time.
  const stopWave = window.mnemo?.docwatch?.onWave?.((evt) => waveRow(evt, drop, setTasks));

  // ── 2. The image index pass ─────────────────────────────────────────────
  // No census until it has pre-counted its debt, so `total: 0` means "not
  // measured" and must not become a 0% bar.
  const stopIndex = window.mnemo?.theia?.onIndexProgress?.((p) => indexRow(p, drop, setTasks));

  // ── 3. The image catch-up over documents already in memory ──────────────
  // A long job with no question attached: it fires 120 s after boot and used
  // to read a hundred containers with nothing on screen.
  const stopDocImages = window.mnemo?.theia?.onDocImageProgress?.((p) => docImagesRow(p, drop, setTasks));

  // ── 4. OCR, per document ────────────────────────────────────────────────
  const stopOcr = window.mnemo?.ocr?.onProgress?.((p) => ocrRow(p, drop, armIdle, setTasks));

  // ── 5. Downloads and installs, off the global activity bus ──────────────
  const stopActivity = window.mnemo?.activity?.on?.((ev) => downloadRow(ev, drop, setTasks));

  // ── 6. The dev simulator (renderer-local, never IPC) ────────────────────
  // It replaces its own rows wholesale and flags every one of them, so a
  // simulated backlog can never be mistaken for a measured one.
  const stopDev = onDevWork((simulated) => {
    setTasks(prev => [...prev.filter(t => !t.simulated), ...simulated]);
  });

  return () => {
    stopWave?.(); stopIndex?.(); stopDocImages?.(); stopOcr?.(); stopActivity?.(); stopDev();
    // Rule 10: every listener AND every timer this effect created.
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
  };
}

/** 1. A DocWatch wave: a row while it runs, dropped on its own word. */
function waveRow(evt: WaveEvent, drop: (id: string) => void, setTasks: SetTasks): void {
  const id = `wave:${evt.vaultId}`;
  // 'pending' is the QUESTION, not the work: IngestWavePrompt owns it, and
  // a row for a wave nobody has started yet would count as running.
  if (evt.kind === 'pending' || evt.status === 'pending' || evt.status === 'census') return;
  if (evt.kind === 'completed' || evt.kind === 'deferred') { drop(id); return; }
  setTasks(prev => upsertTask(prev, {
    id, kind: 'ingest', subject: evt.vaultName,
    done: evt.processed, total: evt.fileCount,
    etaSeconds: evt.etaSeconds,
    throttled: evt.status === 'throttled',
    vaultId: evt.vaultId,
  }));
}

/** 2. The image index pass: `total: 0` is not measured, never a 0% bar. */
function indexRow(p: IndexEvent, drop: (id: string) => void, setTasks: SetTasks): void {
  const id = 'theia-index';
  if (p.finished) { drop(id); return; }
  setTasks(prev => upsertTask(prev, {
    id, kind: 'imageIndex', subject: p.vaultName,
    done: typeof p.done === 'number' ? p.done : null,
    total: typeof p.total === 'number' && p.total > 0 ? p.total : null,
    etaSeconds: null,
  }));
}

/** 3. The image catch-up over documents: the vault and the document being read. */
function docImagesRow(p: DocImagesEvent, drop: (id: string) => void, setTasks: SetTasks): void {
  const id = 'doc-images';
  if (p.finished) { drop(id); return; }
  setTasks(prev => upsertTask(prev, {
    // The vault and the document being read: "Images des documents 3/3"
    // alone did not say what was being opened (field, 2026-10-21).
    id, kind: 'docImages', subject: p.vault ?? '',
    done: p.done, total: p.total > 0 ? p.total : null,
    etaSeconds: null,
    ...(p.document ? { detail: p.document } : {}),
  }));
}

/** 4. OCR, per document: the row leaves on its last page, or on silence. */
function ocrRow(p: OcrEvent, drop: (id: string) => void, armIdle: (id: string, ms: number) => void, setTasks: SetTasks): void {
  const id = `ocr:${p.filePath}`;
  const name = p.filePath.split(/[\\/]/).pop() ?? p.filePath;
  if (p.phase === 'reading' && p.of > 0 && p.page >= p.of) { drop(id); return; }
  setTasks(prev => upsertTask(prev, p.phase === 'queued'
    ? { id, kind: 'ocr', subject: name, done: null, total: null, etaSeconds: null, detail: `queue +${p.ahead}` }
    : { id, kind: 'ocr', subject: name, done: p.page, total: p.of, etaSeconds: null }));
  armIdle(id, OCR_IDLE_MS);
}

/** 5. A download or an install, one row per job. */
function downloadRow(ev: ActivityEvt, drop: (id: string) => void, setTasks: SetTasks): void {
  if (ev.type !== 'download') return;   // the rest is already a header glyph
  // One row per JOB: a label that carries its own percentage names the same job at every step.
  const subject = activitySubject(ev.label);
  const id = `download:${subject}`;
  if (ev.done) { drop(id); return; }
  setTasks(prev => upsertTask(prev, {
    id, kind: 'download', subject,
    // Whole percents: an emitter's float printed « 12.0033541/100 ».
    done: typeof ev.progress === 'number' ? Math.round(ev.progress) : null,
    total: typeof ev.progress === 'number' ? 100 : null,
    etaSeconds: null,
    ...(ev.stage ?? ev.speed ? { detail: ev.stage ?? ev.speed } : {}),
  }));
}

/** [INGEST-HOLD] The pause effect, switched on: read once, then followed; returns the cleanup. */
function followHold(setHeld: Dispatch<SetStateAction<boolean>>): () => void {
  let alive = true;
  const model = window.mnemo?.model;
  model?.embedState?.()
    .then((r) => { if (alive && r?.success) setHeld(!!r.data.hold); })
    .catch((err: unknown) => console.warn('[useShellWork] could not read the pause:', err));
  const off = model?.onEmbedState?.((s) => { if (alive) setHeld(!!s.hold); });
  return () => { alive = false; if (typeof off === 'function') off(); };
}
