// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMicRecorder — capture microphone audio via getUserMedia + MediaRecorder.
 *
 * Returns start()/stop(): stop() resolves with the recorded Blob (webm/opus by
 * default). The caller then either uploads the blob (cloud STT) or decodes it to
 * PCM (local Whisper). The mic stream is always released on stop/unmount.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { openMic } from './micDevice';

export function useMicRecorder() {
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  // True only while a start() call is awaiting getUserMedia — the ref guard on
  // recorderRef only catches an ALREADY-open recorder, not one still being
  // requested, so two overlapping start() calls (e.g. a double-click) both used
  // to pass it and open two mic streams; whichever resolved second silently
  // overwrote the refs, orphaning the first stream's tracks forever.
  const startingRef = useRef(false);
  // Set by stop()/cancel()/unmount, reset at the top of start(). Checked right
  // after the getUserMedia await so a stop/cancel/unmount that fires while the
  // permission prompt is still pending is honored instead of ignored — see
  // useConversationListen.ts for the same pattern applied to its own start().
  const cancelledRef = useRef(false);

  const cleanup = useCallback(() => {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    chunksRef.current = [];
  }, []);

  useEffect(() => () => { cancelledRef.current = true; cleanup(); }, [cleanup]);

  const start = useCallback(async (): Promise<boolean> => {
    if (recorderRef.current) return true;
    if (startingRef.current) return false;
    startingRef.current = true;
    cancelledRef.current = false;
    try {
      const stream = await openMic('chat recording');
      // stop()/cancel() or unmount fired while getUserMedia was pending — nothing
      // else will ever release a stream granted after that point, since the
      // caller already believes recording stopped (or is gone).
      if (cancelledRef.current) { stream.getTracks().forEach(t => t.stop()); return false; }
      streamRef.current = stream;
      chunksRef.current = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
      return true;
    } catch (err) {
      console.error('[mic] getUserMedia failed:', err);
      cleanup();
      setRecording(false);
      return false;
    } finally {
      startingRef.current = false;
    }
  }, [cleanup]);

  const stop = useCallback((): Promise<Blob | null> => {
    cancelledRef.current = true;
    return new Promise((resolve) => {
      const rec = recorderRef.current;
      if (!rec) { resolve(null); return; }
      rec.onstop = () => {
        const type = rec.mimeType || 'audio/webm';
        const blob = chunksRef.current.length ? new Blob(chunksRef.current, { type }) : null;
        cleanup();
        setRecording(false);
        resolve(blob);
      };
      try { rec.stop(); } catch { cleanup(); setRecording(false); resolve(null); }
    });
  }, [cleanup]);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    const rec = recorderRef.current;
    if (rec) { rec.onstop = null; try { rec.stop(); } catch { /* ignore */ } }
    cleanup();
    setRecording(false);
  }, [cleanup]);

  return { recording, start, stop, cancel };
}
