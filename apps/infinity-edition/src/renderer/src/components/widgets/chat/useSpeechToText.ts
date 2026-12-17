// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useSpeechToText — hybrid voice input orchestrator.
 *
 * Three paths, chosen automatically:
 *   ✦ stream — LIVE transcription while you speak (local GPU sidecar models):
 *              continuous PCM capture → sidecar re-transcribes a rolling buffer →
 *              partials update the composer in real time. Finalizes on stop.
 *   ✦ local  — batch offline Whisper (transformers.js worker, small models)
 *   ✦ cloud  — OpenAI/Gemini via the configured key
 * Engine choice is persisted; availability comes from stt:status (gates the UI).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMicRecorder } from './useMicRecorder';
import { blobToPcm16k, pcmBuffer, pcmToWav } from './audioDecode';
import { readSttModel, isGpuSidecarModel, resolveSttEngine } from './sttModels';
import { cleanTranscript } from './sttCorrections';
import { startPcmCapture, type PcmCapture } from './pcmCapture';
import { withCeiling, STT_START_CEILING_MS, MIC_CEILING_MS } from './sttCeiling';

export type SttEngine = 'local' | 'cloud';
/** A step of a live-dictation start, as main pushes it (stt:streamStage). */
export type SttStartStage = 'starting' | 'checking' | 'loading' | 'ready';
const ENGINE_KEY = 'mnemo:chat_stt_engine';

interface SttStatus { cloudReady: boolean; cloudProvider: string; localReady: boolean }

/** The engine chosen in Settings › Voice (or the chat's own caret), read NOW. */
function readEngine(): SttEngine {
  try { return localStorage.getItem(ENGINE_KEY) === 'local' ? 'local' : 'cloud'; } catch { return 'cloud'; }
}

/** The hook's refs, setters and readings one press of the mic touches. */
interface SttKit {
  startGenRef: { current: number };
  finalizeGenRef: { current: number };
  statusModelRef: { current: string };
  streamingRef: { current: boolean };
  captureRef: { current: PcmCapture | null };
  offPartialRef: { current: (() => void) | null };
  startingStreamRef: { current: boolean };
  cancelledRef: { current: boolean };
  setTranscribing: (v: boolean) => void;
  setStreaming: (v: boolean) => void;
  setEngineState: (e: SttEngine) => void;
  setStarting: (v: boolean) => void;
  setStartStage: (s: SttStartStage | null) => void;
  recording: boolean;
  stop: ReturnType<typeof useMicRecorder>['stop'];
  start: ReturnType<typeof useMicRecorder>['start'];
  status: SttStatus;
  engine: SttEngine;
  refreshStatus: () => Promise<SttStatus | null>;
}

/** What one press was handed. */
interface SttPress {
  lang: string | undefined;
  onText: (text: string) => void;
  onError?: (msg: string) => void;
  onPartial?: (text: string) => void;
}

/** ── Stop an active LIVE stream → finalize ── */
async function finalizeLive(k: SttKit, press: SttPress): Promise<void> {
  const { streamingRef, finalizeGenRef, captureRef, offPartialRef, setStreaming, setTranscribing } = k;
  const { onText, onError, onPartial } = press;
  streamingRef.current = false; setStreaming(false);
  const gen = ++finalizeGenRef.current;
  try {
    await captureRef.current?.stop(); captureRef.current = null;
    offPartialRef.current?.(); offPartialRef.current = null;
    setTranscribing(true);
    const res = await window.mnemo.stt.streamStop();
    if (gen !== finalizeGenRef.current) return; // cancelled by the person
    setTranscribing(false);
    if (res?.success && typeof res.text === 'string') {
      const clean = cleanTranscript(res.text);
      (onPartial ?? onText)(clean); // fill the composer with the clean final
    } else onError?.(res?.error ?? 'transcription-failed');
  } catch (err) {
    if (gen !== finalizeGenRef.current) return;
    setTranscribing(false); onError?.(err instanceof Error ? err.message : String(err));
  }
}

/** ── Stop batch recording → transcribe the whole clip ── */
async function transcribeClip(k: SttKit, press: SttPress, chosen: SttEngine): Promise<void> {
  const { stop, status, finalizeGenRef, setTranscribing } = k;
  const { lang, onText, onError } = press;
  const blob = await stop();
  if (!blob) return;
  const choice = resolveSttEngine(status, { chosenLocal: chosen === 'local', isGpuModel: isGpuSidecarModel(readSttModel()) });
  const useLocal = choice === 'stream' || choice === 'local'; // a gpu model in batch mode transcribes locally too
  if (!choice) { onError?.('no-engine'); return; }
  const gen = ++finalizeGenRef.current;
  setTranscribing(true);
  try {
    const pcm = await blobToPcm16k(blob);
    const duration = pcm.length / 16000;
    let energy = 0;
    for (let i = 0; i < pcm.length; i++) { const s = pcm[i] ?? 0; energy += s * s; }
    const rms = Math.sqrt(energy / (pcm.length || 1));
    console.info(`[stt] engine=${useLocal ? 'local' : 'cloud'} duration=${duration.toFixed(2)}s rms=${rms.toFixed(4)} samples=${pcm.length}`);
    if (duration < 0.4 || rms < 0.006) { onError?.('no-speech'); return; }
    const res = useLocal
      ? await window.mnemo.stt.transcribeLocal(pcmBuffer(pcm), lang, readSttModel())
      : await window.mnemo.stt.transcribeCloud(pcmToWav(pcm), lang);
    if (gen !== finalizeGenRef.current) return; // cancelled by the person
    if (res?.success && res.text) { const clean = cleanTranscript(res.text); if (clean) onText(clean); }
    else onError?.(res?.error ?? 'transcription-failed');
  } catch (err) {
    if (gen !== finalizeGenRef.current) return;
    onError?.(err instanceof Error ? err.message : String(err));
  } finally {
    if (gen === finalizeGenRef.current) setTranscribing(false);
  }
}

/** ── Start: LIVE streaming on a ready local GPU model ── */
async function startLive(k: SttKit, press: SttPress, model: string, onPartial: (text: string) => void): Promise<void> {
  const { startingStreamRef, cancelledRef, startGenRef, offPartialRef, captureRef, streamingRef, setStarting, setStartStage, setStreaming } = k;
  const { lang, onError } = press;
  // A start already in flight — do not open a second sidecar session + mic.
  if (startingStreamRef.current) return;
  startingStreamRef.current = true;
  cancelledRef.current = false;
  const gen = ++startGenRef.current;
  // Unmounted, or cancelled by the person while this start was pending.
  const dead = () => cancelledRef.current || gen !== startGenRef.current;
  setStarting(true); setStartStage('starting');
  const offStage = window.mnemo.stt.onStreamStage((p) => { if (!dead()) setStartStage(p.stage); });
  try {
    const res = await withCeiling(window.mnemo.stt.streamStart(model, lang, 'dictation'), STT_START_CEILING_MS, 'start');
    if (!res?.success) { if (!dead()) onError?.(res?.error ?? 'stream-failed'); return; }
    // stop() (via cancel/unmount) may have already fired while the sidecar was
    // warming up — no mic has opened yet, but the sidecar session has, and
    // nothing else will ever close it once this function returns.
    if (dead()) { window.mnemo.stt.streamStop().catch(() => {}); return; }
    offPartialRef.current = window.mnemo.stt.onStreamPartial((p) => {
      if (cancelledRef.current) return;
      const text = `${p.committed} ${p.partial}`.trim();
      // No `|| text` fallback: a fully-hallucinated partial cleans to '' and
      // must stay hidden rather than flash the raw phantom into the composer.
      onPartial(cleanTranscript(text));
    });
    captureRef.current = await withCeiling(
      startPcmCapture((pcm) => { if (!cancelledRef.current) window.mnemo.stt.streamChunk(pcmBuffer(pcm)); }),
      MIC_CEILING_MS,
      'mic',
      undefined,
      undefined,
      // The mic-open ceiling won and startPcmCapture went on to resolve anyway:
      // it opened a live mic stream + AudioContext that captureRef never got a
      // chance to hold, so it has to be released here instead.
      (cap) => { cap.stop().catch((err) => console.warn('[stt] failed to stop an orphaned mic capture:', err)); },
    );
    // The mic prompt (or the capture graph's own setup) can also outlive a
    // cancellation that landed while it was pending.
    if (dead()) {
      const cap = captureRef.current; captureRef.current = null;
      offPartialRef.current?.(); offPartialRef.current = null;
      await cap?.stop().catch((err) => console.warn('[stt] failed to stop the mic capture after cancellation:', err));
      window.mnemo.stt.streamStop().catch(() => {});
      return;
    }
    streamingRef.current = true; setStreaming(true);
  } catch (err) {
    streamingRef.current = false; setStreaming(false);
    offPartialRef.current?.(); offPartialRef.current = null;
    await captureRef.current?.stop().catch((e) => console.warn('[stt] failed to stop the mic capture after a start error:', e));
    captureRef.current = null;
    if (!dead()) onError?.(err instanceof Error ? err.message : String(err));
  } finally {
    offStage();
    startingStreamRef.current = false;
    if (gen === startGenRef.current) { setStarting(false); setStartStage(null); }
  }
}

/** One press of the mic: finalize a live stream, transcribe a recording, or start. */
async function pressMic(k: SttKit, press: SttPress): Promise<void> {
  const { engine, setEngineState, streamingRef, recording, statusModelRef, status, refreshStatus, start } = k;
  const { onError, onPartial } = press;
  const chosen = readEngine();
  if (chosen !== engine) setEngineState(chosen);

  // ── Stop an active LIVE stream → finalize ──────────────────────────────────
  if (streamingRef.current) {
    await finalizeLive(k, press);
    return;
  }

  // ── Stop batch recording → transcribe the whole clip ───────────────────────
  if (recording) {
    await transcribeClip(k, press, chosen);
    return;
  }

  // ── Start: LIVE streaming when a local GPU model is ready, else batch ──────
  // Match the batch engine resolution: local is used when it's the chosen
  // engine OR cloud isn't configured (so a GPU model streams even if the
  // engine toggle still says "cloud" but no cloud key is set).
  const model = readSttModel();
  // The readiness was probed for another model (changed in Settings since):
  // probe again before deciding, or a ready model reads as missing.
  const current = model === statusModelRef.current ? status : ((await refreshStatus()) ?? status);
  const choice = resolveSttEngine(current, { chosenLocal: chosen === 'local', isGpuModel: isGpuSidecarModel(model) });
  const canStream = !!onPartial && choice === 'stream';
  if (canStream) {
    await startLive(k, press, model, onPartial);
    return;
  }

  // Batch fallback (cloud, or local worker models).
  const ok = await start();
  if (!ok) onError?.('mic-denied');
}

export function useSpeechToText() {
  const { recording, start, stop, cancel } = useMicRecorder();
  const [transcribing, setTranscribing] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [status, setStatus] = useState<SttStatus>({ cloudReady: false, cloudProvider: '', localReady: false });
  const [engine, setEngineState] = useState<SttEngine>(readEngine);
  // A live start in flight, and the step main last reported for it.
  const [starting, setStarting] = useState(false);
  const [startStage, setStartStage] = useState<SttStartStage | null>(null);
  // Bumped by abort(): a start or a final transcription begun under an older
  // value was cancelled by the person, so its late result is dropped.
  const startGenRef = useRef(0);
  const finalizeGenRef = useRef(0);
  // The model `status` was probed for; a model changed in Settings since the
  // mount makes that readiness stale, so the next start probes again.
  const statusModelRef = useRef('');

  const streamingRef = useRef(false);
  const captureRef = useRef<PcmCapture | null>(null);
  const offPartialRef = useRef<(() => void) | null>(null);
  // True only while the streaming-start branch of toggle() is awaiting
  // streamStart/startPcmCapture — streamingRef only flips true once that finishes,
  // so a second toggle() firing during the window (e.g. a double-click) used to
  // re-enter this whole branch, opening a second sidecar session + mic capture
  // and overwriting offPartialRef/captureRef, leaking the first one.
  const startingStreamRef = useRef(false);
  // Set on unmount, reset at the top of a fresh streaming-start. Checked right
  // after each await in that path so an unmount that lands mid-start is honored
  // instead of silently opening a stream nothing will ever stop — same pattern
  // as useConversationListen.ts / useMicRecorder.ts.
  const cancelledRef = useRef(false);

  const refreshStatus = useCallback(async (): Promise<SttStatus | null> => {
    try {
      const model = readSttModel();
      const res = await window.mnemo.stt.status(model);
      if (res?.success && res.data) { statusModelRef.current = model; setStatus(res.data); return res.data; }
    } catch (err) { console.warn('[stt] failed to refresh engine status:', err); }
    return null;
  }, []);

  useEffect(() => { refreshStatus(); }, [refreshStatus]);

  // Tear down any live stream on unmount (mic + listener released).
  useEffect(() => () => {
    cancelledRef.current = true;
    if (streamingRef.current) {
      captureRef.current?.stop().catch((err) => console.warn('[stt] failed to stop the mic capture on unmount:', err));
      offPartialRef.current?.();
      window.mnemo.stt.streamStop().catch((err) => console.warn('[stt] failed to stop the sidecar stream on unmount:', err));
    }
  }, []);

  const setEngine = useCallback((e: SttEngine) => {
    setEngineState(e);
    try { localStorage.setItem(ENGINE_KEY, e); } catch { /* ignore */ }
  }, []);

  const available = status.cloudReady || status.localReady;

  /**
   * Cancel what the person is waiting on: a live start still warming the engine,
   * or a final transcription still running. The work in main is not interrupted
   * (a start finishes and is then closed; a transcription's result is dropped):
   * what ends at once is the wait, so the button is never a dead control.
   */
  const abort = useCallback(() => {
    if (startingStreamRef.current) {
      startGenRef.current++;
      setStarting(false); setStartStage(null);
      return;
    }
    finalizeGenRef.current++;
    setTranscribing(false);
  }, []);

  /**
   * Toggle voice input. On start it picks streaming (live) when a local GPU
   * model is ready + `onPartial` is provided, else batch. `onPartial(text)` gets
   * live updates (streaming); `onText(text)` gets the final batch result.
   * The engine choice is read from storage at each press: Settings › Voice
   * writes it, and a chat opened before the change must follow it.
   */
  const toggle = useCallback((
    lang: string | undefined,
    onText: (text: string) => void,
    onError?: (msg: string) => void,
    onPartial?: (text: string) => void,
  ): Promise<void> => pressMic({
    startGenRef, finalizeGenRef, statusModelRef, streamingRef, captureRef, offPartialRef, startingStreamRef, cancelledRef,
    setTranscribing, setStreaming, setEngineState, setStarting, setStartStage,
    recording, stop, start, status, engine, refreshStatus,
  }, { lang, onText, onError, onPartial }), [recording, stop, start, status, engine, refreshStatus]);

  return {
    recording: recording || streaming, transcribing, starting, startStage, available, status, engine,
    setEngine, toggle, abort, cancel, refreshStatus,
  };
}
