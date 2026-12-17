// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LocalTtsSection — the local neural half of the read-aloud output (Piper /
 * Qwen3-TTS / Chatterbox): owns every local-engine state (install, residency, voice, tuning,
 * the shared voice-clone sample) and lays out one LocalEngineCard per engine,
 * the conversation / reader routing, the voiceprint panel and the Piper voice
 * browser.
 *
 * Stays mounted while another engine is picked and only hides its block, so the
 * install probe, the resident-model read and the mic cleanup keep the lifetime
 * they had inside TtsOutputSection.
 *
 * 2026-11-14 (voix-clone-cache): the voice-clone block is drawn ONCE, above
 * the engines and outside the `visible` guard. It lived under each installed
 * cloning engine's card, so « Clone my voice » did not exist on screen until
 * a multi-gigabyte engine was installed AND the « Local neural » tile was
 * picked, and two installed engines drew two blocks for one shared sample.
 * Recording needs no engine (main only writes the file), so the block is
 * there whatever reads aloud; a line names the engines that will speak it
 * when none is installed yet.
 *
 * @module settings/pages/voice/LocalTtsSection
 */
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { explainIpcError, orNoReason } from '../../../../lib/ipcErrors';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { VOICE_ERROR_KEYS, voiceDownloadErrorKey, voiceRepairText } from './voiceErrors';
import { EngineUpdateNotice, type EngineUpdate } from '../../EngineUpdateNotice';
import { playPcmBase64 } from '../../../widgets/chat/useTextToSpeech';
import {
  LOCAL_TTS_ENGINES, readLocalEngine, writeLocalEngine, readLocalVoice, writeLocalVoice,
  readLocalSpeed, writeLocalSpeed, readLocalExaggeration, writeLocalExaggeration,
  readVoiceEngineRaw, writeVoiceEngine,
  readReaderEngineRaw, writeReaderEngine, clearRetiredNotice, engineRunsHere,
} from '../../../widgets/chat/localTtsEngines';
import { mirrorVoicePrefs } from '../../../widgets/chat/ttsPreferences';
import { blobToPcm, pcmToWav, CLONE_RATE } from '../../../widgets/chat/audioDecode';
import { openMic } from '../../../widgets/chat/micDevice';
import { sectionLabel, voiceTestText } from './voiceSharedValues';
import { useLocalTtsInstall, beginLocalTtsInstall, endLocalTtsInstall } from '../../../widgets/chat/localTtsInstalls';
import { PiperVoiceBrowser } from './PiperVoiceBrowser';
import { CLONE_MAX_SECONDS, runtimeIdOf, piperOptions } from './localTtsModel';
import { LocalEngineCard } from './LocalEngineCard';
import { LocalEngineTuning } from './LocalEngineTuning';
import { VoiceCloneControls } from './VoiceCloneControls';
import { LocalEngineRouting } from './LocalEngineRouting';
import { RetiredXttsNotice } from './RetiredXttsNotice';

interface LocalTtsSectionProps {
  t: (key: string) => string;
  lang?: string;
  volume: number; // 0..1
  /** Whether the local engines are the picked engine; the section stays mounted either way. */
  visible: boolean;
  /** The test playback in flight, shared with the ElevenLabs test button. */
  playRef: MutableRefObject<{ stop: () => void } | null>;
}

export function LocalTtsSection({ t, lang, volume, visible, playRef }: LocalTtsSectionProps) {
  const [localEngine, setLocalEngineSt] = useState<string>(readLocalEngine);
  // undefined = NOT ANSWERED YET (boot, or the probe threw). Deliberately not
  // a boolean: a failed question used to read as 'not installed', so every
  // card offered to re-download 5 GB it already had. Absent is not unknown.
  const [localReady, setLocalReady] = useState<Record<string, boolean | undefined>>({});
  // Recipe updates per engine (main/models/engineRecipe.ts); null = nothing to offer.
  const [localUpdates, setLocalUpdates] = useState<Record<string, EngineUpdate | null>>({});
  const [localVoices, setLocalVoices] = useState<Record<string, string>>(() => {
    const m: Record<string, string> = {};
    for (const e of LOCAL_TTS_ENGINES) if (e.available) m[e.id] = readLocalVoice(e.id);
    return m;
  });
  // stage: which step of a multi-GB install is running (python / torch / coqui /
  // model…). Without it the percentage sits still for minutes and reads as frozen.
  //
  // Held OUTSIDE this component: the install runs in main and outlives every
  // mount, so leaving Settings and coming back used to show "Download" on a
  // torch wheel that was already 13% in.
  const localDl = useLocalTtsInstall();
  const [cancelling, setCancelling] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const [testingLocal, setTestingLocal] = useState<string | null>(null);
  const [warming, setWarming] = useState(false); // a cold engine is loading its model
  // The sample AS IT IS ON DISK (mtime + length), read from main. Not a
  // boolean: a save that silently fails leaves the previous file in place, and
  // "you have one" cannot tell that apart from "today's recording landed" —
  // which is exactly how a month-old sample passed for a fresh one.
  // `undefined` until a cloning engine has answered: only that answer says
  // « none ». The block is drawn from the first frame since 2026-11-14, and a
  // `null` start made it say « No voice recorded » over a speaker.wav on disk
  // (remounted during an install, or before the probes), with « Clone my voice »
  // one click from overwriting it (review of the UX pass, high).
  const [voiceSample, setVoiceSample] = useState<{ at: string; seconds: number } | null | undefined>(undefined);
  /** The sample could not be read at all: said, never shown as « none ». */
  const [sampleUnreadable, setSampleUnreadable] = useState(false);
  // Decoding + writing, after the mic stops. It is not instant, and the button
  // flipping straight back to "Re-clone" is what read as "nothing happened".
  const [savingClone, setSavingClone] = useState(false);
  // What is capturing: the one clone block (CLONE_BLOCK) or a picked file
  // being decoded (FILE_IMPORT, which locks the buttons without lighting a
  // stop state). Kept as an id, not a boolean, from the time one block per
  // engine card was drawn.
  const FILE_IMPORT = 'file';
  const CLONE_BLOCK = 'clone';
  const [recordingFor, setRecordingFor] = useState<string | null>(null);
  // A recording or an import that failed is said in the clone block itself:
  // the block is on screen whatever engine reads aloud, the engines' error
  // line only when the local engines are picked.
  const [cloneErr, setCloneErr] = useState<string | null>(null);
  const [recSecs, setRecSecs] = useState(0);           // elapsed clone-recording seconds
  // Engines resident in (V)RAM right now, by engine id, straight from the
  // runtime registry — the same list the diagnostics panel shows, so there is no
  // second idea of "loaded" to drift out of step.
  const [warmEngines, setWarmEngines] = useState<Set<string>>(new Set());
  const [busyEngine, setBusyEngine] = useState<string | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const recTimerRef = useRef<number | null>(null);     // countdown interval
  const recCapRef = useRef<number | null>(null);       // 60 s safety timeout
  /** False from the unmount cleanup on: nothing may open the mic after it. */
  const mounted = useRef(true);
  const speakerFileRef = useRef<HTMLInputElement>(null);
  const [piperInstalled, setPiperInstalled] = useState<string[]>([]); // ids on disk (voice browser + defaults)
  const [showBrowser, setShowBrowser] = useState(false);
  const [localSpeed, setLocalSpeedSt] = useState<number>(readLocalSpeed); // pacing (1 = natural)
  const changeLocalSpeed = (v: number) => { setLocalSpeedSt(v); writeLocalSpeed(v); mirrorVoicePrefs(); };
  const [localExag, setLocalExagSt] = useState<number>(readLocalExaggeration); // Chatterbox `exaggeration`
  const changeLocalExag = (v: number) => { setLocalExagSt(v); writeLocalExaggeration(v); };
  // '' = the ∞ conversation follows the read-aloud engine. Anything else is a
  // deliberate split, because the two surfaces do not want the same trade.
  const [voiceEngine, setVoiceEngineSt] = useState<string>(readVoiceEngineRaw);
  const changeVoiceEngine = (v: string) => { setVoiceEngineSt(v); writeVoiceEngine(v); };
  const [readerEngine, setReaderEngineSt] = useState<string>(readReaderEngineRaw);
  const changeReaderEngine = (v: string) => { setReaderEngineSt(v); writeReaderEngine(v); };

  // ── Local neural TTS (Piper / Qwen3-TTS / Chatterbox) ──────────────────────
  //
  // Re-read on mount AND every time an install SETTLES. Reading it once was the
  // last of the day's three "only the mount that started it ever knew" bugs:
  // the card that launches a download flips its own flag, so a page left open
  // across the end of an install — or reopened elsewhere — kept offering to
  // download an engine over a finished, working install. Main is asked instead of
  // assumed, so a failed or cancelled run corrects the display too.
  const installing = localDl !== null;
  useEffect(() => {
    let alive = true;
    if (installing) {
      // The engines are asked once the install settles, not on every tick.
      // The shared sample is not theirs to wait for: the clone block is on
      // screen, so it is read now, from one cloning engine.
      const cloner = LOCAL_TTS_ENGINES.find(e => e.available && e.canClone);
      if (cloner) {
        withIpcTimeout(window.mnemo.tts.localStatus(cloner.id), 'tts.localStatus')
          .then(r => {
            if (!alive) return;
            if (r?.data && 'speaker' in r.data) setVoiceSample(r.data.speaker ?? null);
            else setSampleUnreadable(true);
          })
          .catch((err: unknown) => {
            console.warn('[tts] the voice sample could not be read:', err instanceof Error ? err.message : err);
            if (alive) setSampleUnreadable(true);
          });
      }
      return () => { alive = false; };
    }
    (async () => {
      const m: Record<string, boolean | undefined> = {};
      const u: Record<string, EngineUpdate | null> = {};
      let sampleRead = false;
      for (const e of LOCAL_TTS_ENGINES) {
        if (!e.available) continue;
        try {
          const r = await window.mnemo.tts.localStatus(e.id);
          // A reply without `data` answered nothing — leave it unknown.
          m[e.id] = r?.data ? !!r.data.ready : undefined;
          u[e.id] = r?.data?.update ?? null;
          // Any cloning engine reports the same shared sample, present or
          // not (main answers `speaker: null` when there is none).
          if (e.canClone && r?.data && 'speaker' in r.data && alive) {
            setVoiceSample(r.data.speaker ?? null);
            setSampleUnreadable(false);
            sampleRead = true;
          }
        } catch (err) {
          // Main not up yet, or the channel failed. That is an UNKNOWN, and it
          // must not be shown as "not installed": at boot it made four engines
          // offer a fresh multi-gigabyte download of what was on disk.
          console.warn(`[tts] could not read ${e.id} status:`, err);
          m[e.id] = undefined;
        }
      }
      // No cloning engine answered: the sample is unknown, and it says so.
      if (alive && !sampleRead) setSampleUnreadable(true);
      if (alive) { setLocalReady(m); setLocalUpdates(u); }
      try {
        const inst = await window.mnemo.tts.piperInstalled();
        if (alive && inst?.success && inst.data) setPiperInstalled(inst.data.voices);
      } catch { /* browser will show none until it loads */ }
    })();
    return () => { alive = false; };
  }, [installing]);

  const pickLocalEngine = (id: string) => {
    setLocalEngineSt(id); writeLocalEngine(id); mirrorVoicePrefs();
    // A cloning engine picked: the retired-XTTS notice has said what it had to.
    if (LOCAL_TTS_ENGINES.some(e => e.id === id && e.canClone)) clearRetiredNotice();
    // Every cloning engine pays a cold start (a server or a sidecar, weights →
    // VRAM): kick it off now, in the background, so the first test/read-aloud
    // doesn't pay it. Fire-and-forget by design.
    if (id !== 'piper') void window.mnemo.tts.localWarm(id);
  };
  const pickLocalVoice = (engine: string, v: string) => { setLocalVoices(p => ({ ...p, [engine]: v })); writeLocalVoice(engine, v); mirrorVoicePrefs(); };

  const downloadLocal = async (engine: string) => {
    // Only a FIRST install picks the engine it installed. Piper's « Update
    // voices » and a recipe update run this same download on an engine already
    // on disk, and picking it there moved read-aloud off Qwen3-TTS or
    // Chatterbox, and off the cloned voice, without a word (review, 2026-11-14).
    const firstInstall = localReady[engine] !== true;
    setLocalErr(null); setCancelling(false);
    // Progress arrives through the module store, which listens for the whole
    // session — this call no longer owns the subscription, so unmounting the
    // card mid-install stops losing it.
    beginLocalTtsInstall(engine);
    try {
      const res = await window.mnemo.tts.localDownload(engine);
      // A stop is an outcome, not a failure: leave the row as it was, silently.
      if (res?.cancelled) return;
      if (!res?.success) {
        // A refusal with a value in its code (DOWNLOAD_HTTP_404…) is worded
        // here; the code itself stays in main's journal.
        const dlKey = voiceDownloadErrorKey(res?.error);
        setLocalErr(dlKey ? t(dlKey) : explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS));
      }
      else {
        setLocalReady(p => ({ ...p, [engine]: true }));
        if (firstInstall) pickLocalEngine(engine);
      }
    } catch (e) { setLocalErr(e instanceof Error ? e.message : String(e)); }
    // This runs even if the card was unmounted long ago — the async call
    // outlives the mount, which is exactly why the store must be cleared here.
    finally { endLocalTtsInstall(engine); setCancelling(false); }
  };

  /** Stop the install in flight. main resolves the download as cancelled. */
  const cancelLocalDownload = async (engine: string) => {
    setCancelling(true);
    try {
      const res = await window.mnemo.tts.localCancel(engine);
      // 🚨 `stopped` is the actual verdict and nothing read it. main answers
      // `{ success: true, stopped: false }` when it has NO job under that key —
      // nothing was aborted, so `downloadLocal`'s finally never runs and the row
      // read "Stopping…" for the rest of the session over a click that did
      // nothing. `stopped: true` keeps the label: the abort is on its way.
      if (res && res.stopped === false) {
        setCancelling(false);
        setLocalErr(t('voice.stopNothing'));
      }
    } catch (e) {
      setCancelling(false);
      setLocalErr(e instanceof Error ? e.message : String(e));
    }
  };

  const testLocal = async (engine: string) => {
    setLocalErr(null); setTestingLocal(engine);
    // A cold engine takes seconds before any audio; main reports it via a
    // 'warming' stage so the button can say why instead of spinning silently.
    const off = window.mnemo.tts.onLocalProgress(({ engine: e, data }) => {
      if (e === engine && (data as { stage?: string })?.stage === 'warming') setWarming(true);
    });
    try {
      const v = localVoices[engine] || '';
      // Engines whose voice id IS the language code ('fr') vs Piper's
      // 'fr_FR-siwis-medium', which carries the locale in its first two chars.
      const spec = LOCAL_TTS_ENGINES.find(e => e.id === engine);
      const voiceLang = spec?.voiceIsLanguage ? v : v.slice(0, 2);
      // The test must hear what the sliders say, or tuning them is guesswork.
      // Expressivity is left at 1: a test sentence has no neighbour to read.
      const res = await window.mnemo.tts.localSpeak(engine, voiceTestText(voiceLang), v, localSpeed, 1, localExag);
      if (res?.success && res.pcmBase64) {
        playRef.current?.stop();
        playRef.current = playPcmBase64(res.pcmBase64, res.sampleRate ?? 24000, volume, () => { playRef.current = null; });
      }
      // This code carries the engine name in the code itself, so it is split
      // here rather than living in the table.
      else if (res?.error?.startsWith('ENGINE_NOT_INSTALLED:')) {
        setLocalErr((t('tts.fallback.notInstalled'))
          .replace('{engine}', res.error.slice('ENGINE_NOT_INSTALLED:'.length)));
      } else setLocalErr((voiceRepairText(res?.error, t) ?? explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS)));
    } catch (e) { setLocalErr(e instanceof Error ? e.message : String(e)); }
    finally { off(); setWarming(false); setTestingLocal(null); }
  };

  const refreshWarm = useCallback(async () => {
    try {
      const res = await window.mnemo.runtime.list();
      const ids = new Set((res?.data?.runtimes ?? []).map(r => r.id));
      setWarmEngines(new Set(
        LOCAL_TTS_ENGINES
          .map(e => e.id)
          .filter(id => { const rid = runtimeIdOf(id); return rid !== null && ids.has(rid); }),
      ));
    } catch (err) {
      // Unknown, not empty: leave the previous answer rather than claiming
      // every model just got dropped.
      console.warn('[tts] could not read the loaded runtimes:', err);
    }
  }, []);

  useEffect(() => { void refreshWarm(); }, [refreshWarm]);

  /** Load a model into (V)RAM now, so the first sentence does not pay for it.
   *  Cold start is tens of seconds — the button says so while it runs. */
  const loadEngine = async (engine: string) => {
    setLocalErr(null); setBusyEngine(engine);
    try {
      const res = await window.mnemo.tts.localWarm(engine);
      // `&& res.error` meant a refusal that carried no code said NOTHING, on a
      // button whose whole point is that the model is now in memory.
      if (res && res.success === false) setLocalErr(explainIpcError(res.error, t, orNoReason(t), VOICE_ERROR_KEYS));
    } catch (e) { setLocalErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusyEngine(null); void refreshWarm(); }
  };

  /** Drop it, freeing its VRAM. The next sentence reloads it (cold start again),
   *  which is the trade the user is making here deliberately. */
  const unloadEngine = async (engine: string) => {
    const rid = runtimeIdOf(engine);
    if (!rid) return;
    setLocalErr(null); setBusyEngine(engine);
    try {
      const res = await window.mnemo.runtime.unload(rid, true);
      // `dropped: false` means the subsystem refused — say so instead of
      // leaving a button that looks like it did nothing. A FAILED call is the
      // same button and the same silence, so it gets the same treatment: the
      // comment above used to describe only half of what the code did.
      if (res?.success && res.data?.dropped === false) {
        setLocalErr(t('voice.unloadRefused'));
      } else if (!res?.success) {
        setLocalErr(explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS));
      }
    } catch (e) { setLocalErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusyEngine(null); void refreshWarm(); }
  };

  const clearRecTimers = () => {
    if (recTimerRef.current) { clearInterval(recTimerRef.current); recTimerRef.current = null; }
    if (recCapRef.current) { clearTimeout(recCapRef.current); recCapRef.current = null; }
  };

  // Toggle recording of the user's voice. The sample is SHARED by every cloning
  // engine, so `engine` only says which block to light up — not who gets it.
  // The user records as long as they like (a longer clean sample clones better)
  // up to a 60 s cap, and taps again to stop.
  const toggleRecord = async (engine: string) => {
    if (recRef.current && recRef.current.state !== 'inactive') { recRef.current.stop(); return; } // stop now
    setCloneErr(null);
    let stream: MediaStream | null = null;
    try {
      // 🚨 The label is what the title-bar light NAMES. This button records the
      // person's own voice as the cloning reference, not an output test: a
      // light saying "output check" while the microphone is taking a voice
      // sample is a light that is wrong, and one wrong light is a light nobody
      // reads again.
      stream = await openMic('voice sample');
      // 🚨 The permission prompt pends for as long as the human takes to answer,
      // and Settings may be closed by then: the unmount cleanup has already run,
      // so nothing would ever stop this recorder. It ran its full 60 s cap and
      // then WROTE the result — overwriting `speaker.wav`, a recording of the
      // user's own voice that nothing can fetch back, with room noise.
      if (!mounted.current) { stream.getTracks().forEach(tr => tr.stop()); return; }
      const rec = new MediaRecorder(stream);
      recRef.current = rec;
      const chunks: Blob[] = [];
      const open = stream;
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = async () => {
        open.getTracks().forEach(t => t.stop());
        recRef.current = null; clearRecTimers();
        setSavingClone(true);
        try {
          // CLONE_RATE, not the STT rate: a 16 kHz reference costs likeness.
          const pcm = await blobToPcm(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), CLONE_RATE);
          const res = await window.mnemo.tts.recordSpeaker(pcmToWav(pcm, CLONE_RATE));
          // The card shows what main says is on disk — never an optimistic flag.
          if (res?.success) { setVoiceSample(res.data?.speaker ?? null); setSampleUnreadable(false); }
          else setCloneErr(res?.error || t('voice.cloneFailed'));
        } catch (e) { setCloneErr(e instanceof Error ? e.message : String(e)); }
        finally { setSavingClone(false); setRecordingFor(null); setRecSecs(0); }
      };
      rec.start();
      setRecordingFor(engine); setRecSecs(0);
      recTimerRef.current = window.setInterval(() => setRecSecs(s => s + 1), 1000);
      recCapRef.current = window.setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, CLONE_MAX_SECONDS * 1000);
    } catch (e) {
      // `new MediaRecorder` can throw AFTER the mic is open; without this the
      // stream has no owner left and the mic light stays on until the app quits.
      if (stream) stream.getTracks().forEach(tr => tr.stop());
      recRef.current = null;
      clearRecTimers();
      setCloneErr(e instanceof Error ? e.message : String(e)); setRecordingFor(null);
    }
  };

  // Stop recording, timers and any test playback if the panel unmounts.
  useEffect(() => {
    // 🪤 RE-ARMED here, not only cleared below. A cleanup does not run at
    // unmount alone: React tears effects down and sets them up again when it
    // hides and reveals a subtree, and StrictMode does both twice on the first
    // mount. Written one-way, this ref stays `false` for a panel that is on
    // screen — and every guard reading it then silently drops its result. On
    // this panel that is the worst possible shape: `toggleRecord` would see a
    // dead ref, stop the stream it just opened and return, so the Record
    // button would do nothing at all, with no error and no explanation.
    // (doc 119 §14.6, the same idiom found backwards in three other places.)
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearRecTimers();
      try { recRef.current?.stop(); } catch { /* ignore */ }
      try { playRef.current?.stop(); } catch { /* nothing was playing */ }
    };
    // `playRef` is the parent's stable ref object, never a new one.
  }, [playRef]);

  // Use an existing audio file (mp3/wav/m4a/…) as the cloning reference.
  const pickSpeakerFile = async (file: File) => {
    setCloneErr(null); setRecordingFor(FILE_IMPORT); setSavingClone(true);
    try {
      const pcm = await blobToPcm(file, CLONE_RATE);              // any browser-supported format → mono 24k
      const cap = CLONE_RATE * CLONE_MAX_SECONDS;
      const trimmed = pcm.length > cap ? pcm.slice(0, cap) : pcm; // up to 60 s of reference
      const res = await window.mnemo.tts.recordSpeaker(pcmToWav(trimmed, CLONE_RATE));
      if (res?.success) { setVoiceSample(res.data?.speaker ?? null); setSampleUnreadable(false); }
      else setCloneErr(res?.error || t('voice.cloneFailed'));
    } catch (e) { setCloneErr(e instanceof Error ? e.message : String(e)); }
    finally { setSavingClone(false); setRecordingFor(null); }
  };

  // The engines that will speak the sample, on this computer. While one of
  // them has not answered its status, nothing is said: unknown is not absent.
  const cloners = LOCAL_TTS_ENGINES.filter(e => e.available && e.canClone && engineRunsHere(e));
  const clonerReady = cloners.some(e => localReady[e.id] === true);
  const clonersAnswered = cloners.every(e => localReady[e.id] !== undefined);

  return (
    <>
      {/* The voice-clone block: one, whatever reads aloud (voix-clone-cache). */}
      <div
        data-testid="voice-clone-block"
        style={{ marginTop: 12, padding: '12px 14px', borderRadius: 10, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}
      >
        <p style={{ ...sectionLabel, margin: 0 }}>{t('voice.cloneTitle')}</p>
        {!clonerReady && clonersAnswered && cloners.length > 0 && (
          <div data-testid="clone-no-engine" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4, lineHeight: 1.45 }}>
            {t('voice.cloneNoEngine')
              .replace('{engines}', cloners.map(e => e.name).join(' / '))
              .replace('{tile}', t('voice.ttsLocal'))}
          </div>
        )}
        <VoiceCloneControls
          t={t}
          lang={lang}
          engineId={CLONE_BLOCK}
          recordingFor={recordingFor}
          savingClone={savingClone}
          recSecs={recSecs}
          voiceSample={voiceSample}
          sampleUnreadable={sampleUnreadable}
          onToggleRecord={(id) => { void toggleRecord(id); }}
          onPickFile={() => speakerFileRef.current?.click()}
        />
        {cloneErr && (
          <div role="alert" style={{ fontSize: 12, marginTop: 6, color: 'var(--accent-danger-hover)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>⚠ {cloneErr}</div>
        )}
        {/* The one hidden input of the import, beside the block that opens it:
            inside the `visible` block it vanished with the local engines and
            « From audio file » would click nothing. */}
        <input
          ref={speakerFileRef}
          type="file"
          accept="audio/*"
          style={{ display: 'none' }}
          onChange={e => { const f = e.target.files?.[0]; if (f) void pickSpeakerFile(f); e.target.value = ''; }}
        />
      </div>

      {/* Local neural engines (pick + download + voice + test) */}
      {visible && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
          <RetiredXttsNotice t={t} />
          {(() => {
            // WHICH engine speaks, stated plainly. The per-card "✓ active" tick
            // only reads as an answer if you already know the question.
            const sel = LOCAL_TTS_ENGINES.find(e => e.id === localEngine);
            if (!sel) return null;
            const cannotClone = voiceSample && !sel.canClone;
            return (
              <div style={{
                fontSize: 12, padding: '8px 10px', borderRadius: 8,
                background: 'var(--bg-void, rgba(0,0,0,0.18))',
                border: `1px solid ${cannotClone ? 'var(--accent-warning-border)' : 'var(--border-subtle)'}`,
                color: cannotClone ? 'var(--accent-warning-text)' : 'var(--text-secondary)',
              }}>
                {(t('voice.localActive')).replace('{engine}', sel.name)}
                {cannotClone && ` — ${t('voice.localNoClone')}`}
              </div>
            );
          })()}
          {LOCAL_TTS_ENGINES.map(eng => (
            <div key={eng.id} style={{ display: 'flex', flexDirection: 'column' }}>
            <LocalEngineCard
              t={t}
              eng={eng}
              readyState={localReady[eng.id]}
              active={localEngine === eng.id}
              localDl={localDl}
              cancelling={cancelling}
              // The local voice is free since 2026-10-29 (feature.localTts): no padlock.
              locked={false}
              warm={warmEngines.has(eng.id)}
              busyEngine={busyEngine}
              testingLocal={testingLocal}
              warming={warming}
              voice={localVoices[eng.id] || ''}
              voiceOptions={eng.id === 'piper' ? piperOptions(piperInstalled, localVoices.piper) : eng.voices}
              setLocalErr={setLocalErr}
              onPickEngine={pickLocalEngine}
              onDownload={(id) => { void downloadLocal(id); }}
              onCancelDownload={(id) => { void cancelLocalDownload(id); }}
              onLoad={(id) => { void loadEngine(id); }}
              onUnload={(id) => { void unloadEngine(id); }}
              onPickVoice={pickLocalVoice}
              onTest={(id) => { void testLocal(id); }}
              onBrowse={() => setShowBrowser(true)}
              tuning={(
                <LocalEngineTuning
                  t={t}
                  eng={eng}
                  localSpeed={localSpeed}
                  localExag={localExag}
                  onSpeedChange={changeLocalSpeed}
                  onExagChange={changeLocalExag}
                />
              )}
            />
            {localReady[eng.id] === true && (
              <EngineUpdateNotice
                update={localUpdates[eng.id]}
                busy={localDl !== null}
                onUpdate={() => { void downloadLocal(eng.id); }}
              />
            )}
            </div>
          ))}
          {/* 🚨 Two neural engines resident at once, measured 2026-08-20 on a 6 GB
              card: the realtime factor went from 1.4x with one to 5.8-11.6x with
              two, and one synthesis took 62 s to produce 11 s of audio. CUDA
              raises NOTHING on saturation - it spills and crawls - so the symptom
              reads as "the engine got worse" and never as "the card is full".
              Nothing said so anywhere except a startup log line nobody opens.
              Said here, next to the Unload buttons that fix it. */}
          {LOCAL_TTS_ENGINES.filter(e => warmEngines.has(e.id)).length > 1 && (
            <div style={{
              marginTop: 12, padding: '10px 14px', borderRadius: 10, fontSize: 12, lineHeight: 1.45,
              background: 'var(--accent-danger-bg, rgba(255,90,90,0.10))',
              border: '1px solid var(--accent-danger-hover)',
              color: 'var(--text-primary)',
            }}>
              {(t('voice.twoEnginesLoaded'))
                .replace('{engines}', LOCAL_TTS_ENGINES.filter(e => warmEngines.has(e.id)).map(e => e.name).join(' + '))}
            </div>
          )}

          <LocalEngineRouting
            t={t}
            localReady={localReady}
            voiceEngine={voiceEngine}
            readerEngine={readerEngine}
            onVoiceEngineChange={changeVoiceEngine}
            onReaderEngineChange={changeReaderEngine}
          />

          {localErr && <div style={{ fontSize: 12, color: 'var(--accent-danger-hover)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>⚠ {localErr}</div>}

          {/* 🚨 "Learn my voice" is NOT here: the one enrolment lives in the
              « Ma voix » tab of this page (2026-10-23). Settings once ran a
              second one on XTTS's cloning encoder with an uncalibrated 0.72
              threshold: the same person scored 0.29 against a sample recorded
              a minute earlier (2026-09-23), and had to enrol twice in two
              places that disagreed. */}
        </div>
      )}

      {showBrowser && (
        <PiperVoiceBrowser
          t={t}
          lang={lang}
          volume={volume}
          currentVoice={localVoices.piper || ''}
          onPick={(id) => {
            pickLocalVoice('piper', id);
            setPiperInstalled(prev => (prev.includes(id) ? prev : [...prev, id]));
            setLocalReady(prev => ({ ...prev, piper: true }));
          }}
          onClose={() => setShowBrowser(false)}
        />
      )}
    </>
  );
}
