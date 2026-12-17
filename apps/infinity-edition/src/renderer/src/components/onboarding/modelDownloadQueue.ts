// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * modelDownloadQueue — the models the onboarding fetches, one at a time (Tony,
 * 30/10): the embedder picked on « La mémoire » may still be downloading when
 * the intelligence step asks for its models, and main runs every
 * `model:download` at once, splitting a slow line between them. Here they wait
 * their turn, and the drawer on the right (ModelQueueDrawer) shows each one.
 *
 * A module store, not component state: it outlives the steps (each step unmounts
 * as the next opens) and reaches the board once the onboarding ends. A window
 * reload empties it; a download main already runs keeps going there.
 *
 * Three kinds of download share the line (Tony, 30/10): the models
 * (`model:download`, one weights file), the local voices (`tts:localDownload`,
 * an engine's runtime then its weights) and the listening models (Whisper,
 * `stt:downloadLocal`; a large one installs the GPU engine first, as Settings
 * does), and on « La vision » the document reader (`ocr:download`, then made the
 * active engine) and image understanding (Theia: engine, then weights, then on).
 * Each kind has its own runner and its own progress events; the line is one.
 *
 * Rows use the settings' DownloadState, plus `queued` for a model waiting its turn.
 *
 * Plans (Tony, 30/10: « les downloads se lancent pas, faudrait une modale qui
 * récap avant de tout lancer »): a step whose pick is not on the disk records
 * it here, keyed by its slot (one list per step, replaced as the pick moves).
 * The recap before awakening (DownloadRecap) lists the plans not in line yet,
 * or failed, and « Tout télécharger » sends them in.
 *
 * @module components/onboarding/modelDownloadQueue
 */
import { useSyncExternalStore } from 'react';
import type { DownloadState } from '../settings/api/models.catalog';

export type QueueStatus = 'queued' | DownloadState['status'];
export interface QueueRow extends Omit<DownloadState, 'status'> {
  status: QueueStatus;
  id: string;
  /** What the drawer names it, and what it is for. */
  label: string;
  kind: 'embedding' | 'llm' | 'voice' | 'stt' | 'ocr' | 'images';
  sizeLabel?: string;
  /** The id the row's own door takes: a voice engine (`piper`, `qwen3`…) or a Whisper model id. */
  engine?: string;
  /** A listening model that runs in the GPU engine, installed first when missing. */
  gpu?: boolean;
}

let rows: QueueRow[] = [];
/** What a step asks to fetch, and what enqueueModel takes. */
export type PlannedDownload = Pick<QueueRow, 'id' | 'label' | 'kind' | 'sizeLabel' | 'engine' | 'gpu'>;
const plans = new Map<string, PlannedDownload[]>();
let running: string | null = null;
let progressOff: (() => void) | null = null;
let voiceProgressOff: (() => void) | null = null;
let sttProgressOff: (() => void) | null = null;
let visionProgressOff: (() => void) | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  rows = [...rows];
  for (const l of listeners) l();
}
function patch(id: string, p: Partial<QueueRow>): void {
  const i = rows.findIndex(r => r.id === id);
  const cur = rows[i];
  if (!cur) return;
  rows[i] = { ...cur, ...p };
  emit();
}

/** Main's progress events land on the row being fetched. */
function listenProgress(): void {
  if (progressOff) return;
  const off = window.mnemo?.model?.onDownloadProgress?.((raw: unknown) => {
    const p = raw as { modelId?: string; status?: string; bytesReceived?: number; bytesTotal?: number; speedBps?: number; etaSeconds?: number };
    if (!p?.modelId || !rows.some(r => r.id === p.modelId)) return;
    const total = p.bytesTotal ?? 0;
    patch(p.modelId, {
      ...(p.status === 'ready' || p.status === 'error' ? { status: p.status } : {}),
      progress: total > 0 ? ((p.bytesReceived ?? 0) / total) * 100 : null,
      speed: (p.speedBps ?? 0) > 0 ? `${((p.speedBps ?? 0) / 1e6).toFixed(1)} MB/s` : '',
      eta: (p.etaSeconds ?? 0) > 0 ? `${Math.ceil(p.etaSeconds ?? 0)}s` : '',
    });
  });
  progressOff = typeof off === 'function' ? off : null;
}

/** A voice engine's install reports a percentage per engine. */
function listenVoiceProgress(): void {
  if (voiceProgressOff) return;
  const off = window.mnemo?.tts?.onLocalProgress?.(({ engine, data }: { engine: string; data: unknown }) => {
    const row = rows.find(r => r.kind === 'voice' && r.engine === engine && r.status === 'downloading');
    const pct = (data as { progress?: number })?.progress;
    if (row && typeof pct === 'number') patch(row.id, { progress: pct });
  });
  voiceProgressOff = typeof off === 'function' ? off : null;
}

/** A listening model reports its download, and its GPU engine's install, as percentages. */
function listenSttProgress(): void {
  if (sttProgressOff) return;
  const offDl = window.mnemo?.stt?.onDownloadProgress?.((p: unknown) => {
    const row = rows.find(r => r.kind === 'stt' && r.status === 'downloading');
    const pct = (p as { progress?: number })?.progress;
    if (row && typeof pct === 'number') patch(row.id, { progress: pct });
  });
  const offSetup = window.mnemo?.stt?.onSetupGpuProgress?.((p: { pct: number; stage?: string }) => {
    const row = rows.find(r => r.kind === 'stt' && r.status === 'downloading');
    if (row && typeof p?.pct === 'number') patch(row.id, { progress: p.pct, ...(p.stage ? { speed: p.stage } : {}) });
  });
  sttProgressOff = () => { if (typeof offDl === 'function') offDl(); if (typeof offSetup === 'function') offSetup(); };
}

/** A Whisper model: the GPU engine first when the model needs it and it is missing, then the model. */
async function runStt(row: QueueRow): Promise<{ success?: boolean; error?: string }> {
  listenSttProgress();
  const id = row.engine ?? row.id;
  if (row.gpu) {
    const status = await window.mnemo.stt.status(id);
    if (!status?.data?.gpuEngineReady) {
      const setup = await window.mnemo.stt.setupGpu(row.label);
      if (!setup?.success) return { success: false, error: setup?.error ?? 'GPU_ENGINE_SETUP_FAILED' };
    }
  }
  return window.mnemo.stt.downloadLocal(id, row.label);
}

/** The document reader's and Theia's installs report percentages on their own channels. */
function listenVisionProgress(): void {
  if (visionProgressOff) return;
  const offOcr = window.mnemo?.ocr?.onDownloadProgress?.((p: { engine: string; pct: number; stage?: string }) => {
    const row = rows.find(r => r.kind === 'ocr' && r.status === 'downloading');
    if (row && typeof p?.pct === 'number') patch(row.id, { progress: p.pct, ...(p.stage ? { speed: p.stage } : {}) });
  });
  const offTheia = window.mnemo?.theia?.onProgress?.((p: { kind: string; pct: number; stage?: string }) => {
    if (p?.kind !== 'install' && p?.kind !== 'download') return;
    const row = rows.find(r => r.kind === 'images' && r.status === 'downloading');
    if (row && typeof p.pct === 'number') patch(row.id, { progress: p.pct, ...(p.stage ? { speed: p.stage } : {}) });
  });
  visionProgressOff = () => { if (typeof offOcr === 'function') offOcr(); if (typeof offTheia === 'function') offTheia(); };
}

/** A document reader: installed, then made the engine documents are read with. */
async function runOcr(row: QueueRow): Promise<{ success?: boolean; error?: string }> {
  listenVisionProgress();
  const engine = row.engine ?? row.id;
  const res = await window.mnemo.ocr.download(engine);
  if (!res?.success) return res;
  await window.mnemo.ocr.setActive(engine);
  return { success: true };
}

/** Image understanding (Theia): its engine, its weights, then switched on, the order Settings uses. */
async function runImages(): Promise<{ success?: boolean; error?: string }> {
  listenVisionProgress();
  const inst = await window.mnemo.theia.install();
  if (!inst?.success) return inst;
  const model = await window.mnemo.theia.downloadModel();
  if (!model?.success) return model;
  await window.mnemo.theia.setEnabled(true);
  return { success: true };
}

/** Runs one row with the door of its kind; the answer has the same shape for every kind. */
async function run(row: QueueRow): Promise<{ success?: boolean; error?: string; cancelled?: boolean } | undefined> {
  if (row.kind === 'stt') return runStt(row);
  if (row.kind === 'ocr') return runOcr(row);
  if (row.kind === 'images') return runImages();
  if (row.kind === 'voice') {
    listenVoiceProgress();
    return window.mnemo.tts.localDownload(row.engine ?? row.id);
  }
  listenProgress();
  return window.mnemo.model.download(row.id) as Promise<{ success?: boolean; error?: string } | undefined>;
}

/** Starts the next model waiting, when none is being fetched. */
async function pump(): Promise<void> {
  if (running) return;
  const next = rows.find(r => r.status === 'queued');
  if (!next) return;
  running = next.id;
  patch(next.id, { status: 'downloading', progress: null, speed: '', eta: '' });
  try {
    const res = await run(next);
    const row = rows.find(r => r.id === next.id);
    // A cancel already reset the row: its answer is not news.
    if (row?.status === 'downloading') {
      patch(next.id, res?.success === false
        ? { status: 'error', progress: null, speed: '', eta: '', ...(res.error ? { error: res.error } : {}) }
        : { status: 'ready', progress: 100, speed: '', eta: '' });
    }
  } catch (err) {
    console.error('[modelDownloadQueue] download failed:', err);
    patch(next.id, { status: 'error', progress: null, speed: '', eta: '', error: err instanceof Error ? err.message : String(err) });
  } finally {
    // A cancel may already have freed the line for another row: only ours is let go here.
    if (running === next.id) running = null;
    void pump();
  }
}

/** Puts a model in line; one already waiting, running or fetched is left as it is (a failed one goes back in line). */
export function enqueueModel(row: Pick<QueueRow, 'id' | 'label' | 'kind' | 'sizeLabel' | 'engine' | 'gpu'>): void {
  const known = rows.find(r => r.id === row.id);
  if (known && known.status !== 'error' && known.status !== 'idle') return;
  if (known) patch(row.id, { status: 'queued', progress: null, speed: '', eta: '', error: undefined });
  else {
    rows.push({ ...row, status: 'queued', progress: null, speed: '', eta: '' });
    emit();
  }
  void pump();
}

/** Takes a model out of line, or stops it if it is the one being fetched. */
export function cancelModel(id: string): void {
  const row = rows.find(r => r.id === id);
  if (!row) return;
  if (row.status === 'downloading') {
    try {
      if (row.kind === 'voice') void window.mnemo.tts.localCancel(row.engine ?? row.id);
      // A Whisper download has no stop in main: it leaves the line and finishes there.
      // Nor a reader's or Theia's install.
      else if (row.kind === 'embedding' || row.kind === 'llm') window.mnemo.model.cancelDownload(id);
    } catch (err) { console.warn('[modelDownloadQueue] cancel failed:', err); }
  }
  rows = rows.filter(r => r.id !== id);
  emit();
  // The line is freed now, not when a download main cannot stop finishes on its
  // own: the model waiting behind it starts at once.
  if (running === id) {
    running = null;
    void pump();
  }
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
const snapshot = () => rows;

/** Every model in line, in the order they were asked for. */
export function useModelQueue(): QueueRow[] {
  return useSyncExternalStore(subscribe, snapshot);
}

/** The row of one model, the shape the steps already render (queued reads as downloading soon). */
export function rowOf(list: QueueRow[], id: string): QueueRow | undefined {
  return list.find(r => r.id === id);
}

/** A step's picks to fetch, replacing that step's earlier ones; an empty list forgets them. */
export function planDownloads(slot: string, list: PlannedDownload[]): void {
  if (list.length > 0) plans.set(slot, list);
  else plans.delete(slot);
}

/** The plans not in line yet, or whose download failed: what « Tout télécharger » sends. */
export function pendingPlans(): PlannedDownload[] {
  const seen = new Set<string>();
  const out: PlannedDownload[] = [];
  for (const p of [...plans.values()].flat()) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    const row = rows.find(r => r.id === p.id);
    if (!row || row.status === 'error') out.push(p);
  }
  return out;
}

/** Sends every pending plan into the line, one after the other as usual. */
export function launchPlans(): void {
  for (const p of pendingPlans()) enqueueModel(p);
}

/** For tests: forget everything. */
export function resetModelQueue(): void {
  plans.clear();
  progressOff?.();
  progressOff = null;
  voiceProgressOff?.();
  voiceProgressOff = null;
  sttProgressOff?.();
  sttProgressOff = null;
  visionProgressOff?.();
  visionProgressOff = null;
  rows = [];
  running = null;
  emit();
}
