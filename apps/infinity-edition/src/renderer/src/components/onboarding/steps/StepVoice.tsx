// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Loader2, Volume2, Mic, VolumeX } from 'lucide-react';
import type { OnboardingProfile } from '../Onboarding';
import { useI18n } from '../../../i18n/useI18n';
import { playPcmBase64 } from '../../widgets/chat/useTextToSpeech';
import { LOCAL_TTS_ENGINES, defaultLocalVoice, engineRunsHere } from '../../widgets/chat/localTtsEngines';
import { vendorOf, type GpuController } from '../../settings/pages/gpuVendorModel';
import { voiceRepairText } from '../../settings/pages/voice/voiceErrors';
import { enqueueModel, planDownloads, useModelQueue, type QueueRow } from '../modelDownloadQueue';
import HuggingFaceLink from '../HuggingFaceLink';
import { sttRepo, voiceRepo } from '../modelSources';
import { STT_MODELS, isGpuSidecarModel, writeSttModel } from '../../widgets/chat/sttModels';

type LocalEngineId = 'piper' | 'qwen3' | 'chatterbox';
/** The listening model offered where an NVIDIA card runs the GPU engine. */
const STT_TURBO = 'faster-whisper-large-v3-turbo';
const storedLocalEngine = (): LocalEngineId => {
  const v = localStorage.getItem('mnemo:tts_local_engine');
  return v === 'qwen3' || v === 'chatterbox' ? v : 'piper';
};

interface Props {
  profile: Partial<OnboardingProfile>;
  onNext: (data: Partial<OnboardingProfile>) => void;
  /** Told as the voice family or the local engine changes: the stage shows that engine. */
  onVoiceChange?: (v: { enabled: boolean; engine: 'system' | 'elevenlabs' | 'local'; local: 'piper' | 'qwen3' | 'chatterbox'; stt?: string }) => void;
}

type TtsEngine = 'system' | 'elevenlabs' | 'local';

type Setter<V> = Dispatch<SetStateAction<V>>;
type T = ReturnType<typeof useI18n>['t'];

/** What the step's blocks are drawn from. */
interface VoiceCtx {
  t: T;
  enabled: boolean;
  setEnabled: Setter<boolean>;
  elevenKey: string;
  setElevenKey: Setter<string>;
  elevenVoice: string;
  setElevenVoice: Setter<string>;
  elevenVoices: { id: string; name: string }[];
  loadingVoices: boolean;
  elevenErr: string | null;
  testingEleven: boolean;
  localEngine: LocalEngineId;
  enginesHere: LocalEngineId[];
  localReady: boolean;
  localDlPct: number | null;
  localVoice: string;
  setLocalVoice: Setter<string>;
  pickLocalEngine: (e: LocalEngineId) => void;
  testingLocal: boolean;
  localErr: string | null;
  systemVoices: SpeechSynthesisVoice[];
  systemVoice: string;
  setSystemVoice: Setter<string>;
  loadElevenVoices: () => Promise<void>;
  testElevenVoice: () => Promise<void>;
  sttChoices: string[];
  setSttPicked: Setter<string | null>;
  sttEffective: string | null;
  sttRow: QueueRow | undefined;
  sttIsReady: boolean;
  downloadStt: () => void;
  voiceRow: QueueRow | undefined;
  downloadLocalTts: () => void;
  testLocalTts: () => Promise<void>;
  testSystemVoice: () => void;
  handleContinue: () => void;
  sttMissing: boolean;
}

export default function StepVoice({ profile, onNext, onVoiceChange }: Props) {
  const { t, lang } = useI18n();

  // Restore states from parent profile or global storage
  const [enabled, setEnabled] = useState<boolean>(() => initialEnabled(profile));

  const [engine, setEngine] = useState<TtsEngine>(() => initialEngine(profile));

  // ElevenLabs States
  const [elevenKey, setElevenKey] = useState<string>(() => initialElevenKey(profile));
  const [elevenVoice, setElevenVoice] = useState<string>(() => initialElevenVoice(profile));
  const [elevenVoices, setElevenVoices] = useState<{ id: string; name: string }[]>([]);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [elevenErr, setElevenErr] = useState<string | null>(null);
  const [testingEleven, setTestingEleven] = useState(false);

  // Local Neural States. Three engines (Tony, 30/10): Piper on any computer,
  // Qwen3 (more natural, cloning, Voice Studio) on Windows with an NVIDIA card,
  // Chatterbox (expressive, cloning, 23 languages) on every OS.
  const [localEngine, setLocalEngine] = useState<LocalEngineId>(() => storedLocalEngine());
  /** Whether this machine has an NVIDIA card: null while unknown (shown then, never hidden on a guess). */
  const [hasNvidia, setHasNvidia] = useState<boolean | null>(null);
  const enginesHere = enginesHereOf(hasNvidia);
  const [localReady, setLocalReady] = useState<boolean>(false);
  const [localDlPct, setLocalDlPct] = useState<number | null>(null);
  const [localVoice, setLocalVoice] = useState<string>(() => initialLocalVoice(profile));
  const pickLocalEngine = (e: LocalEngineId) => {
    setLocalEngine(e);
    setLocalVoice(localStorage.getItem(`mnemo:tts_local_voice_${e}`) ?? defaultLocalVoice(e));
    setLocalErr(null);
  };
  const [testingLocal, setTestingLocal] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);

  // System States
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [systemVoice, setSystemVoice] = useState<string>(() => initialSystemVoice(profile));

  // Load browser speechSynthesis voices
  useEffect(() => followSystemVoices(lang, systemVoice, setSystemVoices, setSystemVoice), [lang, systemVoice]);

  // Is the picked local engine on the disk?
  useEffect(() => readLocalStatus(localEngine, setLocalReady), [localEngine]);

  // An NVIDIA card, from the machine's graphics controllers (the list Settings ›
  // Video reads). Not stt.status: it says « no NVIDIA » until the dictation's
  // GPU engine is installed, so a fresh install never saw Qwen3.
  useEffect(() => readNvidia(setHasNvidia), []);

  // ── Action Handlers ─────────────────────────────────────────────────────────

  const loadElevenVoices = async () => {
    if (!elevenKey.trim()) return;
    setLoadingVoices(true);
    setElevenErr(null);
    try {
      const res = await window.mnemo.tts.elevenVoices(elevenKey.trim());
      if (res?.success && res.data) {
        setElevenVoices(res.data);
        if (res.data[0] && !elevenVoice) {
          setElevenVoice(res.data[0].id);
        }
      } else {
        setElevenErr(res?.error ?? t('onboarding.voice.loadFailed'));
      }
    } catch (err) {
      setElevenErr(String(err));
    } finally {
      setLoadingVoices(false);
    }
  };

  const testElevenVoice = async () => {
    if (!elevenKey.trim() || !elevenVoice) return;
    setTestingEleven(true);
    setElevenErr(null);
    try {
      const res = await window.mnemo.tts.elevenSpeak(
        t('onboarding.voice.testPhraseEleven'),
        elevenVoice,
        elevenKey.trim(),
        'eleven_multilingual_v2'
      );
      if (res?.success && res.pcmBase64) {
        playPcmBase64(res.pcmBase64, res.sampleRate ?? 24000, 0.8, () => {});
      } else {
        setElevenErr(res?.error ?? t('onboarding.voice.testFailed'));
      }
    } catch (err) {
      setElevenErr(String(err));
    } finally {
      setTestingEleven(false);
    }
  };

  // The voice engine waits its turn in the onboarding's one download line
  // (models and voices together), shown in the drawer on the right.
  const queue = useModelQueue();

  // Listening (Whisper): Base and Small on any computer, Large v3 Turbo where an
  // NVIDIA card runs the GPU engine. Nothing is picked for the person (Tony,
  // 30/10): the model, its download and its card on the stage come with a pick.
  // Best fit first, as Settings ranks them (rankSttModels): Turbo leads where
  // an NVIDIA card runs it, Small leads elsewhere.
  const sttChoices = hasNvidia
    ? [STT_TURBO, 'Xenova/whisper-small', 'Xenova/whisper-base']
    : ['Xenova/whisper-small', 'Xenova/whisper-base'];
  const [sttPicked, setSttPicked] = useState<string | null>(null);
  const sttEffective = sttPicked;
  const [sttOnDisk, setSttOnDisk] = useState(false);
  useEffect(() => readSttOnDisk(sttEffective, setSttOnDisk), [sttEffective]);
  const sttRow = sttEffective ? queue.find(r => r.id === `stt:${sttEffective}`) : undefined;
  const sttIsReady = sttOnDisk || sttRow?.status === 'ready';
  const downloadStt = () => {
    if (!sttEffective) return;
    const m = STT_MODELS.find(x => x.id === sttEffective);
    enqueueModel({ id: `stt:${sttEffective}`, engine: sttEffective, label: (m?.label ?? sttEffective).replace(' ★', ''), kind: 'stt', sizeLabel: m?.size, gpu: isGpuSidecarModel(sttEffective) });
  };
  useEffect(() => { onVoiceChange?.({ enabled, engine, local: localEngine, stt: sttEffective ?? undefined }); }, [enabled, engine, localEngine, sttEffective]); // eslint-disable-line react-hooks/exhaustive-deps -- told on change only
  const voiceRow = queue.find(r => r.id === `voice:${localEngine}`);
  // The picks not on the disk, for the recap before awakening.
  const planVoice = enabled && engine === 'local' && !localReady;
  useEffect(() => planVoiceDownload(planVoice, localEngine), [planVoice, localEngine]);
  const planStt = enabled && !!sttEffective && !sttOnDisk;
  useEffect(() => planSttDownload(planStt, sttEffective), [planStt, sttEffective]);
  const downloadLocalTts = () => {
    setLocalErr(null);
    const e = LOCAL_TTS_ENGINES.find(x => x.id === localEngine);
    enqueueModel({ id: `voice:${localEngine}`, engine: localEngine, label: e?.name ?? localEngine, kind: 'voice', sizeLabel: e?.size });
  };
  // What the line says about this engine lands in the step's own state.
  useEffect(() => {
    followVoiceRow(voiceRow, t, setLocalReady, setLocalErr, setLocalDlPct);
  }, [voiceRow?.status, voiceRow?.progress, voiceRow?.error]); // eslint-disable-line react-hooks/exhaustive-deps -- t is stable for a render

  const testLocalTts = async () => {
    setTestingLocal(true);
    setLocalErr(null);
    try {
      const res = await window.mnemo.tts.localSpeak(
        localEngine,
        t('onboarding.voice.testPhraseLocal'),
        localVoice
      );
      if (res?.success && res.pcmBase64) {
        playPcmBase64(res.pcmBase64, res.sampleRate ?? 24000, 0.8, () => {});
      } else {
        // A Piper voice being fetched again answers a code with a number in
        // it: worded here like in Settings › Voice, never printed.
        setLocalErr(voiceRepairText(res?.error, t) ?? res?.error ?? t('onboarding.voice.testFailed'));
      }
    } catch (err) {
      setLocalErr(String(err));
    } finally {
      setTestingLocal(false);
    }
  };

  const testSystemVoice = () => {
    const synth = window.speechSynthesis;
    if (!synth || !systemVoice) return;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(
      t('onboarding.voice.testPhraseSystem')
    );
    const found = systemVoices.find(v => v.voiceURI === systemVoice);
    if (found) utterance.voice = found;
    synth.speak(utterance);
  };

  // [DOC-184] The orb's text is not asked here (Tony, 30/10): the orb asks it
  // itself before its first conversation (VoiceAssistant), the moment the
  // voice is really used.
  const handleContinue = () => finish();
  // With the voice on, a listening model is chosen before going on (Tony,
  // 30/10): nothing is picked for the person, so without this the step let
  // them leave with a voice that could not hear.
  const sttMissing = enabled && !sttEffective;

  const finish = () => {
    // Write directly to local storage to set live configurations
    localStorage.setItem('mnemo:tts_enabled', enabled ? 'true' : 'false');
    if (enabled) {
      // The listening model picked; local listening only once it is on its way or on the disk.
      if (sttEffective) {
        writeSttModel(sttEffective);
        if (sttIsReady || sttRow) localStorage.setItem('mnemo:chat_stt_engine', 'local');
      }
      localStorage.setItem('mnemo:tts_engine', engine);
      if (engine === 'elevenlabs') {
        // B5: the key goes to keys.enc, main-side — never to localStorage. A
        // seal that refuses is journalled by main and shown on the voice
        // settings page; onboarding does not block on it.
        void window.mnemo.tts.elevenSetKey(elevenKey.trim());
        localStorage.setItem('mnemo:tts_eleven_voice', elevenVoice);
      } else if (engine === 'local') {
        localStorage.setItem('mnemo:tts_local_engine', localEngine);
        localStorage.setItem(`mnemo:tts_local_voice_${localEngine}`, localVoice);
      } else {
        localStorage.setItem('mnemo:tts_system_voice', systemVoice);
      }
    }

    onNext({
      voiceEnabled: enabled,
      voiceEngine: engine,
      elevenLabsKey: elevenKey,
      elevenLabsVoiceId: elevenVoice,
      localTtsVoiceId: localVoice,
      systemVoiceURI: systemVoice,
    });
  };

  // ── Render Helpers ──────────────────────────────────────────────────────────

  const buttonStyle = (active: boolean) => ({
    flex: 1,
    padding: '11px',
    borderRadius: '8px',
    cursor: 'pointer',
    background: active ? 'var(--nav-btn-active)' : 'transparent',
    border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
    fontSize: '12px',
    fontWeight: active ? 600 : 400,
    transition: 'all 200ms ease-out',
  });

  const c: VoiceCtx = {
    t, enabled, setEnabled, elevenKey, setElevenKey, elevenVoice, setElevenVoice, elevenVoices, loadingVoices, elevenErr, testingEleven, localEngine, enginesHere, localReady, localDlPct, localVoice, setLocalVoice, pickLocalEngine, testingLocal, localErr, systemVoices, systemVoice, setSystemVoice, loadElevenVoices, testElevenVoice, sttChoices, setSttPicked, sttEffective, sttRow, sttIsReady, downloadStt, voiceRow, downloadLocalTts, testLocalTts, testSystemVoice, handleContinue, sttMissing,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      
      {/* Header */}
      <div>
        <p style={{
          fontSize: '10px', fontWeight: 700, letterSpacing: '0.14em',
          textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: '4px',
        }}>
          {t('onboarding.voice.eyebrow')}
        </p>
        <h2 style={{
          fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)',
          letterSpacing: '-0.02em', lineHeight: 1.25, marginBottom: '4px',
        }}>
          {t('onboarding.voice.title')}
        </h2>
        <p style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
          {t('onboarding.voice.subtitle')}
        </p>
      </div>

      {/* What the voice is for, before asking whether to turn it on. */}
      <div data-testid="voice-assistant-pitch" style={{
        padding: '12px 14px', borderRadius: '10px', background: 'var(--bg-surface)',
        border: '1px solid var(--accent)', fontSize: '12px', lineHeight: 1.5, color: 'var(--text-primary)',
      }}>
        {t('onboarding.voice.assistantPitch')}
      </div>

      {/* Main toggle option cards */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
        
        {/* YES Card */}
        {yesCard(c)}

        {/* NO Card */}
        {noCard(c)}

      </div>

      {/* Expanded config parameters if enabled */}
      <AnimatePresence>
        {enabled && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: '16px' }}
          >
            
            {/* Divider line */}
            <div style={{ height: '1px', background: 'var(--border-subtle)' }} />

            {/* Switcher Engine */}
            <div>
              <p style={{ fontSize: '10.5px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 500 }}>
                {t('onboarding.voice.engineLabel')}
              </p>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" onClick={() => setEngine('system')} style={buttonStyle(engine === 'system')}>
                  {t('voice.ttsSystem')}
                </button>
                <button type="button" onClick={() => setEngine('local')} style={buttonStyle(engine === 'local')}>
                  {t('voice.ttsLocal')}
                </button>
                <button type="button" onClick={() => setEngine('elevenlabs')} style={buttonStyle(engine === 'elevenlabs')}>
                  {t('voice.ttsEleven')}
                </button>
              </div>
            </div>

            {/* Moteur: SYSTEM */}
            {engine === 'system' && systemEngineBlock(c)}

            {/* Moteur: LOCAL */}
            {engine === 'local' && localEngineBlock(c)}

            {/* Moteur: ELEVENLABS */}
            {engine === 'elevenlabs' && elevenEngineBlock(c)}

            {/* Listening: which Whisper turns what is said into text, on this machine. */}
            {listeningBlock(c)}

          </motion.div>
        )}
      </AnimatePresence>

      {/* Info Notification Note */}
      <div style={{
        display: 'flex', gap: '10px', padding: '12px 14px',
        background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 4%, transparent)', border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 12%, transparent)',
        borderRadius: '10px', alignItems: 'flex-start',
      }}>
        <div style={{ color: 'var(--accent)', marginTop: '2px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Mic size={14} />
        </div>
        <p style={{
          fontSize: '10.5px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.45,
        }}>
          {t('onboarding.voice.voiceNote')}
        </p>
      </div>

      {sttMissing && (
        <p data-testid="voice-stt-missing" role="status" style={{ margin: 0, fontSize: '11px', color: 'var(--accent-warning-text)', textAlign: 'center' }}>
          {t('onboarding.voiceStt.pickFirst')}
        </p>
      )}

      {/* Continue CTA Button */}
      {continueButton(c)}

    </div>
  );
}

function initialEnabled(profile: Partial<OnboardingProfile>): boolean {
  if (typeof profile.voiceEnabled === 'boolean') return profile.voiceEnabled;
  // On by default: the voice is how the assistant drives the OS. Only an
  // explicit 'false' (a past answer) keeps it silent.
  const stored = localStorage.getItem('mnemo:tts_enabled');
  return stored !== 'false';
}

function initialEngine(profile: Partial<OnboardingProfile>): TtsEngine {
  if (profile.voiceEngine) return profile.voiceEngine;
  const stored = localStorage.getItem('mnemo:tts_engine');
  // The local neural voice by default: it runs on this machine, with no key and nothing to pay.
  return (stored === 'elevenlabs' || stored === 'system' ? stored : 'local') as TtsEngine;
}

function initialElevenKey(profile: Partial<OnboardingProfile>): string {
  if (profile.elevenLabsKey) return profile.elevenLabsKey;
  return localStorage.getItem('mnemo:tts_eleven_key') ?? '';
}

function initialElevenVoice(profile: Partial<OnboardingProfile>): string {
  if (profile.elevenLabsVoiceId) return profile.elevenLabsVoiceId;
  return localStorage.getItem('mnemo:tts_eleven_voice') ?? '';
}

function initialLocalVoice(profile: Partial<OnboardingProfile>): string {
  if (profile.localTtsVoiceId) return profile.localTtsVoiceId;
  // The app's language, never French for everyone (field 2026-10-21).
  const e = storedLocalEngine();
  return localStorage.getItem(`mnemo:tts_local_voice_${e}`) ?? defaultLocalVoice(e);
}

function initialSystemVoice(profile: Partial<OnboardingProfile>): string {
  if (profile.systemVoiceURI) return profile.systemVoiceURI;
  return localStorage.getItem('mnemo:tts_system_voice') ?? '';
}

/** The local engines this machine runs: Piper always, Qwen3 and Chatterbox where they can. */
function enginesHereOf(hasNvidia: boolean | null): LocalEngineId[] {
  const qwen3 = LOCAL_TTS_ENGINES.find(x => x.id === 'qwen3');
  const qwenHere = !!qwen3 && engineRunsHere(qwen3) && hasNvidia !== false;
  const chatterbox = LOCAL_TTS_ENGINES.find(x => x.id === 'chatterbox');
  const chatterboxHere = !!chatterbox?.available && engineRunsHere(chatterbox);
  const enginesHere: LocalEngineId[] = ['piper', ...(qwenHere ? ['qwen3' as const] : []), ...(chatterboxHere ? ['chatterbox' as const] : [])];
  return enginesHere;
}

/** The system's voices, and a first pick in the app's language; returns the effect's cleanup. */
function followSystemVoices(lang: string, systemVoice: string, setSystemVoices: Setter<SpeechSynthesisVoice[]>, setSystemVoice: Setter<string>): (() => void) | undefined {
  const synth = window.speechSynthesis;
  if (!synth) return;
  const update = () => {
    const list = synth.getVoices();
    setSystemVoices(list);
    if (list.length > 0 && !systemVoice) {
      // Prefer French voice if lang is fr, English otherwise
      const pref = list.find(v => v.lang.startsWith(lang === 'fr' ? 'fr' : 'en'));
      setSystemVoice(pref ? pref.voiceURI : (list[0]?.voiceURI || ''));
    }
  };
  update();
  synth.addEventListener?.('voiceschanged', update);
  return () => synth.removeEventListener?.('voiceschanged', update);
}

/** Whether the local engine's voice is on disk; returns the effect's cleanup. */
function readLocalStatus(localEngine: LocalEngineId, setLocalReady: Setter<boolean>): () => void {
  let alive = true;
  (async () => {
    try {
      const res = await window.mnemo.tts.localStatus(localEngine);
      if (alive) setLocalReady(!!res?.data?.ready);
    } catch (err) {
      console.warn(`[StepVoice] ${localEngine} status unreadable:`, err);
      if (alive) setLocalReady(false);
    }
  })();
  return () => { alive = false; };
}

/** Whether this machine has an NVIDIA card; returns the effect's cleanup. */
function readNvidia(setHasNvidia: Setter<boolean | null>): () => void {
  let alive = true;
  Promise.resolve()
    .then(() => window.mnemo?.metrics?.get?.() as Promise<{ gpuInfo?: { controllers?: GpuController[] } } | undefined>)
    .then(m => {
      const list = m?.gpuInfo?.controllers;
      // No list read is an unknown: Qwen3 stays offered rather than hidden on a guess.
      if (alive && Array.isArray(list) && list.length > 0) setHasNvidia(list.some(c => vendorOf(c) === 'nvidia'));
    })
    .catch((err: unknown) => console.warn('[StepVoice] graphics controllers unreadable:', err));
  return () => { alive = false; };
}

/** Whether the listening model picked is on disk; returns the effect's cleanup. */
function readSttOnDisk(sttEffective: string | null, setSttOnDisk: Setter<boolean>): (() => void) | undefined {
  let alive = true;
  if (!sttEffective) { setSttOnDisk(false); return; }
  window.mnemo?.stt?.status?.(sttEffective)
    .then(res => { if (alive) setSttOnDisk(!!res?.data?.localReady); })
    .catch((err: unknown) => console.warn('[StepVoice] listening model status unreadable:', err));
  return () => { alive = false; };
}

/** The voice download planned for the end of onboarding, or none. */
function planVoiceDownload(planVoice: boolean, localEngine: LocalEngineId): void {
  const e = LOCAL_TTS_ENGINES.find(x => x.id === localEngine);
  planDownloads('voice', planVoice ? [{ id: `voice:${localEngine}`, engine: localEngine, label: e?.name ?? localEngine, kind: 'voice', sizeLabel: e?.size }] : []);
}

/** The listening model download planned for the end of onboarding, or none. */
function planSttDownload(planStt: boolean, sttEffective: string | null): void {
  const m = STT_MODELS.find(x => x.id === sttEffective);
  planDownloads('stt', planStt && sttEffective ? [{ id: `stt:${sttEffective}`, engine: sttEffective, label: (m?.label ?? sttEffective).replace(' ★', ''), kind: 'stt', sizeLabel: m?.size, gpu: isGpuSidecarModel(sttEffective) }] : []);
}

/** The voice download's row: ready, failed, or its progress. */
function followVoiceRow(
  voiceRow: QueueRow | undefined, t: T, setLocalReady: Setter<boolean>, setLocalErr: Setter<string | null>,
  setLocalDlPct: Setter<number | null>,
): void {
  if (voiceRow?.status === 'ready') setLocalReady(true);
  if (voiceRow?.status === 'error') setLocalErr(voiceRow.error ?? t('onboarding.voice.downloadFailed'));
  setLocalDlPct(voiceRow?.status === 'downloading' ? Math.round(voiceRow.progress ?? 0) : voiceRow?.status === 'queued' ? 0 : null);
}

/** The local engines this machine runs, one button each. */
function localEnginePicker(c: VoiceCtx): JSX.Element {
  const { localEngine, enginesHere, pickLocalEngine } = c;
  return (
    <div data-testid="voice-local-engines" style={{ display: 'grid', gridTemplateColumns: `repeat(${enginesHere.length}, 1fr)`, gap: '8px' }}>
      {enginesHere.map(e => {
        const on = localEngine === e;
        const meta = LOCAL_TTS_ENGINES.find(x => x.id === e);
        return (
          <button
            key={e}
            type="button"
            data-testid={`voice-engine-${e}`}
            aria-pressed={on}
            onClick={() => pickLocalEngine(e)}
            style={{
              textAlign: 'left', padding: '10px 12px', borderRadius: '8px', cursor: 'pointer',
              background: on ? 'var(--accent-soft)' : 'var(--bg-surface)',
              border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
              display: 'flex', flexDirection: 'column', gap: '3px',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
              <span style={{ fontSize: '12.5px', fontWeight: 650, color: 'var(--text-primary)' }}>{meta?.name ?? e}</span>
              <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{meta?.size}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** The local voice on disk: its voices and a test. */
function localVoiceRow(c: VoiceCtx): JSX.Element {
  const { t, localEngine, localVoice, setLocalVoice, testingLocal, testLocalTts } = c;
  return (
    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
      <select
        value={localVoice}
        onChange={e => setLocalVoice(e.target.value)}
        style={{
          flex: 1, background: 'var(--bg-void, rgba(0,0,0,0.25))',
          border: '1px solid var(--border-subtle)', borderRadius: '8px',
          padding: '9px 12px', color: 'var(--text-primary)',
          fontSize: '12px', outline: 'none', cursor: 'pointer',
        }}
      >
        {LOCAL_TTS_ENGINES.find(x => x.id === localEngine)?.voices.map(v => (
          <option key={v.id} value={v.id}>{v.label}</option>
        ))}
      </select>
      <button
        type="button"
        onClick={testLocalTts}
        disabled={testingLocal}
        style={{
          padding: '9px 14px', borderRadius: '8px', cursor: testingLocal ? 'default' : 'pointer',
          fontSize: '12px', background: 'var(--accent-soft)',
          border: '1px solid var(--accent)', color: 'var(--text-primary)',
          display: 'flex', alignItems: 'center', gap: '6px',
        }}
      >
        {testingLocal && <Loader2 size={13} className="mnemo-spin" />}
        {t('onboarding.voice.testVoiceBtn')}
      </button>
    </div>
  );
}

/** The local voice not on disk yet: what it is, and its download. */
function localDownloadRow(c: VoiceCtx): JSX.Element {
  const { t, localEngine, localDlPct, voiceRow, downloadLocalTts } = c;
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      padding: '12px 14px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
      borderRadius: '8px',
    }}>
      <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
        {localEngine === 'piper' ? t('onboarding.voice.localModelLabel') : LOCAL_TTS_ENGINES.find(x => x.id === localEngine)?.name} <span style={{ opacity: 0.6 }}>· {localEngine === 'piper' ? t('onboarding.voice.localModelSize') : LOCAL_TTS_ENGINES.find(x => x.id === localEngine)?.size}</span>
        {voiceRepo(localEngine) && <span style={{ marginLeft: 8, verticalAlign: 'middle' }}><HuggingFaceLink repo={voiceRepo(localEngine) as string} size={15} withLabel /></span>}
      </span>
      <button
        type="button"
        onClick={downloadLocalTts}
        disabled={localDlPct !== null}
        style={{
          display: 'flex', alignItems: 'center', gap: '6px',
          padding: '7px 12px', borderRadius: '8px', fontSize: '11px',
          background: 'var(--accent-soft)', border: '1px solid var(--accent)',
          color: 'var(--text-primary)', cursor: localDlPct !== null ? 'default' : 'pointer',
        }}
      >
        {localDlPct !== null && <Loader2 size={12} className="mnemo-spin" />}
        {voiceRow?.status === 'queued' ? t('onboarding.queue.waiting') : localDlPct !== null ? `${t('voice.downloading')} ${localDlPct}%` : t('voice.download')}
      </button>
    </div>
  );
}

/** The system voice: its voices and a test. */
function systemEngineBlock(c: VoiceCtx): JSX.Element {
  const { t, systemVoices, systemVoice, setSystemVoice, testSystemVoice } = c;
  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
      style={{ display: 'flex', gap: '8px', alignItems: 'center' }}
    >
      <select
        value={systemVoice}
        onChange={e => setSystemVoice(e.target.value)}
        style={{
          flex: 1, background: 'var(--bg-void, rgba(0,0,0,0.25))',
          border: '1px solid var(--border-subtle)', borderRadius: '8px',
          padding: '9px 12px', color: 'var(--text-primary)',
          fontSize: '12px', outline: 'none', cursor: 'pointer',
        }}
      >
        {systemVoices.map(v => (
          <option key={v.voiceURI} value={v.voiceURI}>
            {v.name} ({v.lang})
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={testSystemVoice}
        disabled={!systemVoice}
        style={{
          padding: '9px 14px', borderRadius: '8px', cursor: 'pointer',
          fontSize: '12px', background: 'var(--accent-soft)',
          border: '1px solid var(--accent)', color: 'var(--text-primary)',
        }}
      >
        {t('onboarding.voice.testVoiceBtn')}
      </button>
    </motion.div>
  );
}

/** The local voice: which engine, then the voice or its download. */
function localEngineBlock(c: VoiceCtx): JSX.Element {
  const { enginesHere, localReady, localErr } = c;
  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
    >
      {/* Which local voice: each engine this machine runs; what it brings is on the stage. */}
      {enginesHere.length > 1 && localEnginePicker(c)}
      {localReady ? localVoiceRow(c) : localDownloadRow(c)}
      {localErr && <div style={{ fontSize: '11px', color: 'rgba(255,90,90,1)' }}>⚠ {localErr}</div>}
    </motion.div>
  );
}

/** ElevenLabs: the key, its voices and a test. */
function elevenEngineBlock(c: VoiceCtx): JSX.Element {
  const { t, elevenKey, setElevenKey, elevenVoice, setElevenVoice, elevenVoices, loadingVoices, elevenErr, testingEleven, loadElevenVoices, testElevenVoice } = c;
  return (
    <motion.div
      initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}
    >
      <input
        type="password"
        value={elevenKey}
        onChange={e => setElevenKey(e.target.value)}
        placeholder={t('voice.elevenKey')}
        style={{
          width: '100%', background: 'var(--bg-void, rgba(0,0,0,0.25))',
          border: '1px solid var(--border-subtle)', borderRadius: '8px',
          padding: '9px 12px', color: 'var(--text-primary)',
          fontSize: '12px', outline: 'none', boxSizing: 'border-box',
        }}
      />

      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <button
          type="button"
          onClick={loadElevenVoices}
          disabled={!elevenKey.trim() || loadingVoices}
          style={{
            display: 'flex', alignItems: 'center', gap: '6px',
            padding: '9px 14px', borderRadius: '8px', fontSize: '11px',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)', opacity: !elevenKey.trim() ? 0.5 : 1,
            cursor: !elevenKey.trim() || loadingVoices ? 'default' : 'pointer',
          }}
        >
          {loadingVoices && <Loader2 size={12} className="mnemo-spin" />}
          {t('onboarding.voice.loadVoicesBtn')}
        </button>

        {elevenVoices.length > 0 && (
          <select
            value={elevenVoice}
            onChange={e => setElevenVoice(e.target.value)}
            style={{
              flex: 1, background: 'var(--bg-void, rgba(0,0,0,0.25))',
              border: '1px solid var(--border-subtle)', borderRadius: '8px',
              padding: '9px 10px', color: 'var(--text-primary)',
              fontSize: '12px', outline: 'none', cursor: 'pointer',
            }}
          >
            {elevenVoices.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        )}

        {elevenVoice && (
          <button
            type="button"
            onClick={testElevenVoice}
            disabled={testingEleven}
            style={{
              display: 'flex', alignItems: 'center', gap: '6px',
              padding: '9px 14px', borderRadius: '8px', fontSize: '12px',
              background: 'var(--accent-soft)', border: '1px solid var(--accent)',
              color: 'var(--text-primary)', cursor: testingEleven ? 'default' : 'pointer',
              flexShrink: 0,
            }}
          >
            {testingEleven && <Loader2 size={13} className="mnemo-spin" />}
            {t('onboarding.voice.testVoiceBtn')}
          </button>
        )}
      </div>

      {elevenErr && <div style={{ fontSize: '11px', color: 'rgba(255,90,90,1)' }}>⚠ {elevenErr}</div>}
    </motion.div>
  );
}

/** Listening: which Whisper turns what is said into text, on this machine. */
function listeningBlock(c: VoiceCtx): JSX.Element {
  const { t, sttChoices, setSttPicked, sttEffective, sttRow, sttIsReady, downloadStt } = c;
  return (
    <div data-testid="voice-stt" style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)', textAlign: 'center' }}>{t('onboarding.voiceStt.title')}</div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${sttChoices.length}, 1fr)`, gap: '8px' }}>
        {sttChoices.map(id => {
          const m = STT_MODELS.find(x => x.id === id);
          const on = sttEffective === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`voice-stt-${id}`}
              aria-pressed={on}
              onClick={() => setSttPicked(cur => (cur === id ? null : id))}
              style={{
                textAlign: 'left', padding: '9px 12px', borderRadius: '8px', cursor: 'pointer',
                background: on ? 'var(--accent-soft)' : 'var(--bg-surface)',
                border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}`,
                display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6,
              }}
            >
              <span style={{ fontSize: '12px', fontWeight: 650, color: 'var(--text-primary)' }}>{m?.label.replace(' ★', '')}</span>
              <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{m?.size}</span>
            </button>
          );
        })}
      </div>
      {sttEffective && <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '8px' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: '11px', color: 'var(--text-muted)' }}>
          {STT_MODELS.find(x => x.id === sttEffective)?.label.replace(' ★', '')}
          {sttRepo(sttEffective) && <HuggingFaceLink repo={sttRepo(sttEffective) as string} size={15} withLabel />}
        </span>
        {sttIsReady ? (
          <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-success-text)' }}>✓ {t('onboarding.queue.ready')}</span>
        ) : (
          <button
            type="button"
            data-testid="voice-stt-download"
            onClick={downloadStt}
            disabled={sttRow?.status === 'queued' || sttRow?.status === 'downloading'}
            style={{ padding: '7px 12px', borderRadius: '8px', fontSize: '11px', background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)', cursor: 'pointer' }}
          >
            {sttRow?.status === 'queued' ? t('onboarding.queue.waiting')
              : sttRow?.status === 'downloading' ? `${t('voice.downloading')} ${Math.round(sttRow.progress ?? 0)}%`
              : t('voice.download')}
          </button>
        )}
      </div>}
      {sttRow?.status === 'error' && <div style={{ fontSize: '11px', color: 'var(--accent-danger-text)' }}>⚠ {sttRow.error ?? t('onboarding.voice.downloadFailed')}</div>}
    </div>
  );
}

/** The card that turns the voice on. */
function yesCard(c: VoiceCtx): JSX.Element {
  const { t, enabled, setEnabled } = c;
  return (
    <button
      onClick={() => setEnabled(true)}
      style={{
        padding: '20px 16px',
        borderRadius: '12px',
        background: enabled ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 6%, transparent)' : 'var(--bg-surface)',
        border: `1.5px solid ${enabled ? 'var(--accent)' : 'var(--border-subtle)'}`,
        cursor: 'pointer',
        textAlign: 'left',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        transition: 'all 200ms ease-out',
        outline: 'none',
      }}
    >
      <div style={{
        width: '32px', height: '32px', borderRadius: '8px',
        background: enabled ? 'var(--accent)' : 'var(--border-subtle)',
        color: enabled ? 'white' : 'var(--text-muted)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '16px', transition: 'all 200ms ease-out',
      }}>
        <Volume2 size={16} />
      </div>
      <div>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '2px' }}>
          {t('onboarding.voice.optYes')}
        </div>
        <div style={{ fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.35 }}>
          {t('onboarding.voice.optYesSub')}
        </div>
      </div>
    </button>
  );
}

/** The card that keeps the step silent. */
function noCard(c: VoiceCtx): JSX.Element {
  const { t, enabled, setEnabled } = c;
  return (
    <button
      onClick={() => setEnabled(false)}
      style={{
        padding: '20px 16px',
        borderRadius: '12px',
        background: !enabled ? 'rgba(255,255,255,0.03)' : 'var(--bg-surface)',
        border: `1.5px solid ${!enabled ? 'var(--text-muted)' : 'var(--border-subtle)'}`,
        cursor: 'pointer',
        textAlign: 'left',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        transition: 'all 200ms ease-out',
        outline: 'none',
      }}
    >
      <div style={{
        width: '32px', height: '32px', borderRadius: '8px',
        background: !enabled ? 'var(--text-muted)' : 'var(--border-subtle)',
        color: 'white',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: '16px', transition: 'all 200ms ease-out',
      }}>
        <VolumeX size={16} />
      </div>
      <div>
        <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '2px' }}>
          {t('onboarding.voice.optNo')}
        </div>
        <div style={{ fontSize: '10px', color: 'var(--text-muted)', lineHeight: 1.35 }}>
          {t('onboarding.voice.optNoSub')}
        </div>
      </div>
    </button>
  );
}

/** The continue button. */
function continueButton(c: VoiceCtx): JSX.Element {
  const { t, handleContinue, sttMissing } = c;
  return (
    <button
      data-testid="voice-continue"
      onClick={handleContinue}
      disabled={sttMissing}
      style={{
        opacity: sttMissing ? 0.45 : 1,
        width: '100%',
        padding: '13px',
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '10px',
        color: 'var(--text-primary)',
        fontSize: '14px',
        fontWeight: 500,
        cursor: sttMissing ? 'not-allowed' : 'pointer',
        transition: 'all 200ms ease-out',
      }}
      onMouseEnter={e => {
        e.currentTarget.style.borderColor = 'var(--accent)';
        e.currentTarget.style.boxShadow = '0 0 10px color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)';
      }}
      onMouseLeave={e => {
        e.currentTarget.style.borderColor = 'var(--border-subtle)';
        e.currentTarget.style.boxShadow = 'none';
      }}
    >
      {t('onboarding.continue')}
    </button>
  );
}
