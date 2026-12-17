// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VoiceStage — on the stage of « La voix », in the brain's place (Tony, 30/10):
 * the voice picked on the left, shown on the right. It follows the step: the
 * family (system, local, ElevenLabs) and, for a local voice, the engine.
 *
 * Laid out as a showcase: the engine's name and one line, its facts as chips,
 * a motion that shows what it does, then what it can and cannot do.
 * - Piper: ready-made voices, one per language, each lighting in turn.
 * - Qwen3-TTS: Voice Studio, a description that becomes three takes, one kept
 *   and sent to the avatar (Describe, Listen, Keep).
 * - Chatterbox: expressivity, the same sentence spoken from neutral to
 *   expressive as the slider moves.
 * - System and ElevenLabs: their voice, plainly.
 * Cloning is shown for the engines that clone. On a loop; still under
 * prefers-reduced-motion.
 *
 * « Garder silencieux » turns the stage quiet: the waves die down and the voice
 * is shown locked, with where it comes back (MutedStage).
 *
 * Facts from the engines' own table (LOCAL_TTS_ENGINES), never claimed for an
 * engine this machine cannot run.
 *
 * @module components/onboarding/VoiceStage
 */
import { useEffect, useState } from 'react';
import { Brain, Check, Ear, Lock, Mic, UserRound, X } from 'lucide-react';
import { LEARN_AFTER } from '../shell/voice/transcriptLearn';
import { STT_MODELS, isGpuSidecarModel } from '../widgets/chat/sttModels';
import HuggingFaceLink from './HuggingFaceLink';
import { sttRepo, voiceRepo } from './modelSources';
import { useI18n } from '../../i18n/useI18n';
import { LOCAL_TTS_ENGINES } from '../widgets/chat/localTtsEngines';
import { canDesignVoices } from '../widgets/avatarStudio/madeVoice';

type Family = 'system' | 'elevenlabs' | 'local';
type Local = 'piper' | 'qwen3' | 'chatterbox';

const LOOP_MS = 7000;
const BARS = 26;
/** A voice's bar heights: fixed per voice, so each reads as its own. */
const barHeight = (voice: number, i: number) => 0.25 + 0.75 * Math.abs(Math.sin((i + 1) * (0.7 + voice * 0.37)));

const CSS = `
@keyframes vs-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes vs-bar { 0%, 100% { transform: scaleY(0.35); } 50% { transform: scaleY(1); } }
@keyframes vs-type { from { width: 0; } to { width: 72%; } }
@keyframes vs-kept { to { border-color: var(--accent-success-text); box-shadow: 0 0 16px color-mix(in srgb, var(--accent-success-text) 40%, transparent); } }
@keyframes vs-dim { to { opacity: 0.3; } }
@keyframes vs-flow { 0% { left: 0; opacity: 0; } 15% { opacity: 1; } 100% { left: calc(100% - 10px); opacity: 0; } }
@keyframes vs-glow { 0%, 100% { box-shadow: 0 0 0 0 transparent; } 50% { box-shadow: 0 0 20px 2px color-mix(in srgb, var(--accent-success-text) 50%, transparent); } }
@keyframes vs-turn { 0%, 30% { opacity: 0.25; } 40%, 60% { opacity: 1; } 70%, 100% { opacity: 0.25; } }
@keyframes vs-knob { 0%, 10% { left: 0%; } 80%, 100% { left: calc(100% - 14px); } }
@keyframes vs-amp { 0%, 10% { transform: scaleY(0.35); } 80%, 100% { transform: scaleY(1.25); } }
@keyframes vs-hush { 0% { transform: scaleY(1); opacity: 1; } 70% { transform: scaleY(0.06); opacity: 1; } 100% { transform: scaleY(0.06); opacity: 0.35; } }
@keyframes vs-step { 0%, 100% { color: var(--text-muted); } 50% { color: var(--text-primary); } }
.vs-bar { transform-origin: center; animation: vs-bar 0.9s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { .vs-anim, .vs-bar { animation: none !important; } }
`;

/** Restarts its children every loop, so their timed animations play again. */
function useLoop(): number {
  const [loop, setLoop] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setLoop(n => n + 1), LOOP_MS);
    return () => clearInterval(timer);
  }, []);
  return loop;
}

const lane = { position: 'relative', display: 'flex', alignItems: 'center', gap: 3, height: 30, padding: '0 10px', borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--bg-void)' } as const;
function Wave({ voice, color, bars = BARS, h = 20 }: { voice: number; color: string; bars?: number; h?: number }) {
  return (
    <>
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} className="vs-bar" style={{ flex: 1, height: `${Math.round(barHeight(voice, i) * h)}px`, borderRadius: 1, background: color, animationDelay: `${(i % 7) * 0.08}s` }} />
      ))}
    </>
  );
}

/** Piper: one ready voice per language, lit in turn. */
function PiperMotion() {
  const loop = useLoop();
  return (
    <div key={loop} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {['FR', 'ES', 'EN'].map((l, i) => (
        <div key={l} className="vs-anim" style={{ ...lane, animation: `vs-in 0.4s ease-out ${i * 0.2}s both` }}>
          <span style={{ width: 26, fontSize: 10.5, fontWeight: 700, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>{l}</span>
          <div className="vs-anim" style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 3, height: '100%', animation: `vs-turn ${LOOP_MS / 1000}s ease-in-out ${i * (LOOP_MS / 3000)}s infinite both` }}>
            <Wave voice={i} color="var(--accent)" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Qwen3 / Voice Studio: describe, three takes, one kept and sent to the avatar. */
function StudioMotion() {
  const { t } = useI18n();
  const loop = useLoop();
  return (
    <div key={loop} data-testid="voice-studio-motion" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 14, fontSize: 10, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase' }}>
        {(['stepDescribe', 'stepListen', 'stepKeep'] as const).map((k, i) => (
          <span key={k} className="vs-anim" style={{ animation: `vs-step 1.4s ease-in-out ${[0.2, 1.6, 3.6][i]}s both` }}>
            {i + 1}. {t(`onboarding.voiceStage.${k}` as Parameters<typeof t>[0])}
          </span>
        ))}
      </div>
      <div style={{ ...lane, height: 26 }}>
        <div className="vs-anim" style={{ height: 4, borderRadius: 2, background: 'var(--text-muted)', animation: 'vs-type 1s steps(18) 0.2s both' }} />
      </div>
      {[0, 1, 2].map(take => (
        <div key={take} className="vs-anim" style={{ ...lane, animation: `vs-in 0.4s ease-out ${1.3 + take * 0.35}s both, ${take === 1 ? 'vs-kept' : 'vs-dim'} 0.5s ease-out 3.6s forwards` }}>
          <Wave voice={take} color={take === 1 ? 'var(--accent)' : 'var(--text-muted)'} />
        </div>
      ))}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, height: 38 }}>
        <div style={{ position: 'relative', flex: 1, height: 2, background: 'var(--border-subtle)', borderRadius: 1 }}>
          <span className="vs-anim" style={{ position: 'absolute', top: -4, width: 10, height: 10, borderRadius: '50%', background: 'var(--accent-success-text)', animation: 'vs-flow 1.1s ease-in 4.2s both' }} />
        </div>
        <span className="vs-anim" style={{ width: 38, height: 38, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid var(--accent-success-text)', color: 'var(--accent-success-text)', animation: 'vs-glow 1s ease-in-out 5.2s 2' }}>
          <UserRound size={18} />
        </span>
      </div>
    </div>
  );
}

/** Chatterbox: the same sentence from neutral to expressive as the slider moves. */
function ExpressMotion() {
  const { t } = useI18n();
  const loop = useLoop();
  return (
    <div key={loop} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ ...lane, height: 64 }}>
        <div className="vs-anim" style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 3, height: '100%', transformOrigin: 'center', animation: `vs-amp ${LOOP_MS / 1000}s ease-in-out both` }}>
          <Wave voice={4} color="var(--accent)" h={36} bars={34} />
        </div>
      </div>
      <div style={{ position: 'relative', height: 14 }}>
        <div style={{ position: 'absolute', top: 6, left: 0, right: 0, height: 2, borderRadius: 1, background: 'linear-gradient(90deg, var(--border-subtle), var(--accent))' }} />
        <span className="vs-anim" style={{ position: 'absolute', top: 0, width: 14, height: 14, borderRadius: '50%', background: 'var(--accent)', boxShadow: '0 0 10px color-mix(in srgb, var(--accent) 60%, transparent)', animation: `vs-knob ${LOOP_MS / 1000}s ease-in-out both` }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, color: 'var(--text-muted)' }}>
        <span>{t('onboarding.voiceStage.exprNeutral')}</span><span>{t('onboarding.voiceStage.exprExpressive')}</span>
      </div>
    </div>
  );
}

/** System and ElevenLabs: a voice speaking, plainly. */
function PlainMotion() {
  return (
    <div style={{ ...lane, height: 56 }}>
      <Wave voice={2} color="var(--accent)" h={32} bars={34} />
    </div>
  );
}

/** Cloning: a recording that fills, its light blinking. */
function CloneMotion() {
  return (
    <div aria-hidden data-testid="voice-clone-motion" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span className="vs-anim" style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent-danger-text)', animation: 'vs-turn 1.2s ease-in-out infinite' }} />
      <div style={{ ...lane, flex: 1, height: 24 }}>
        <Wave voice={3} color="var(--accent)" bars={40} h={14} />
      </div>
      <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>15-60 s</span>
    </div>
  );
}

/** The pills' colours: what it is (violet), what it brings (green), its reach (blue), what it needs (amber). */
type Tone = 'neutral' | 'violet' | 'green' | 'blue' | 'amber';
const TONES: Record<Tone, string> = {
  neutral: 'var(--text-secondary)',
  violet: 'var(--accent-violet)',
  green: 'var(--accent-success-text)',
  blue: 'var(--accent-info-text)',
  amber: 'var(--accent-warning-text)',
};
/**
 * Each local engine's advantages, as locale keys under onboarding.voiceEngines
 * (facts of LOCAL_TTS_ENGINES and doc 31 §13). `mcpVoice`: the MCP tool
 * mnemosyne_voice_speak renders a script to a WAV with the cloning engines,
 * offline, for a video timeline (packages/mnemosyne-mcp).
 */
const ENGINE_PILLS: Record<Local, ReadonlyArray<{ key: string; tone: Tone }>> = {
  piper: [{ key: 'piperAny', tone: 'green' }, { key: 'piperLight', tone: 'green' }, { key: 'piperLangs', tone: 'blue' }],
  qwen3: [{ key: 'qwenNatural', tone: 'violet' }, { key: 'qwenClone', tone: 'green' }, { key: 'qwenStudio', tone: 'green' }, { key: 'mcpVoice', tone: 'green' }, { key: 'qwenLangs', tone: 'blue' }, { key: 'qwenGpu', tone: 'amber' }, { key: 'qwenVram', tone: 'amber' }],
  chatterbox: [{ key: 'cbExpressive', tone: 'violet' }, { key: 'cbClone', tone: 'green' }, { key: 'mcpVoice', tone: 'green' }, { key: 'cbLangs', tone: 'blue' }, { key: 'cbOs', tone: 'blue' }, { key: 'cbGpu', tone: 'amber' }],
};

/**
 * Local learning in motion (transcriptLearn): a misheard word, said again right
 * after, becomes a correction; at LEARN_AFTER times it is applied by itself.
 * The example is the app's own (voice.sttCorrHint): a name, not a sentence.
 */
function LearnMotion() {
  const loop = useLoop();
  const chip = { fontSize: 12, fontWeight: 650, padding: '5px 12px', borderRadius: 999, fontFamily: 'var(--font-mono)' } as const;
  return (
    <div key={loop} aria-hidden data-testid="voice-learn-motion" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <span className="vs-anim" style={{ ...chip, color: 'var(--accent-danger-text)', border: '1px solid color-mix(in srgb, var(--accent-danger-text) 40%, transparent)', textDecoration: 'line-through', animation: 'vs-in 0.4s ease-out 0.2s both' }}>Némozine</span>
      <span className="vs-anim" style={{ color: 'var(--text-muted)', animation: 'vs-in 0.4s ease-out 0.8s both' }}>→</span>
      <span className="vs-anim" style={{ ...chip, color: 'var(--accent-success-text)', border: '1px solid color-mix(in srgb, var(--accent-success-text) 40%, transparent)', animation: `vs-in 0.4s ease-out 1.2s both, vs-glow 1s ease-in-out ${1.6 + LEARN_AFTER * 0.9}s 1` }}>Mnemosyne</span>
      <span style={{ display: 'inline-flex', gap: 5, marginLeft: 4 }}>
        {Array.from({ length: LEARN_AFTER }, (_, i) => (
          <span key={i} className="vs-anim" style={{ width: 9, height: 9, borderRadius: '50%', background: 'var(--accent-success-text)', animation: `vs-in 0.3s ease-out ${1.6 + i * 0.9}s both` }} />
        ))}
      </span>
    </div>
  );
}

/** The three listening models compared: what each one trades (doc 40 §10: the large ones run in the GPU engine). */
const STT_COMPARE: ReadonlyArray<{ id: string; key: string; gpu: boolean }> = [
  { id: 'Xenova/whisper-base', key: 'cmpBase', gpu: false },
  { id: 'Xenova/whisper-small', key: 'cmpSmall', gpu: false },
  { id: 'faster-whisper-large-v3-turbo', key: 'cmpTurbo', gpu: true },
];

/** What each voice can and cannot do, said as facts. */
const CAPS: Record<Family | Local, { clone: boolean; studio: boolean; offline: boolean; noGpu: boolean }> = {
  piper: { clone: false, studio: false, offline: true, noGpu: true },
  qwen3: { clone: true, studio: true, offline: true, noGpu: false },
  chatterbox: { clone: true, studio: false, offline: true, noGpu: false },
  system: { clone: false, studio: false, offline: true, noGpu: true },
  elevenlabs: { clone: false, studio: false, offline: false, noGpu: true },
  local: { clone: false, studio: false, offline: true, noGpu: true },
};

/**
 * « Garder silencieux »: the stage falls quiet (Tony, 30/10). The waves die down
 * to a flat line, then the lock comes in: the voice is locked, and says where it
 * comes back.
 */
function MutedStage() {
  const { t } = useI18n();
  return (
    <section data-testid="onboarding-voice-stage-muted" style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', padding: '48px 44px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22, textAlign: 'center' }}>
      <style>{CSS}</style>
      {/* The voice goes quiet: bars collapse to a line, then the line fades. */}
      <div aria-hidden style={{ ...lane, width: 'min(420px, 90%)', height: 56, justifyContent: 'center' }}>
        {Array.from({ length: 34 }, (_, i) => (
          <span key={i} className="vs-anim" style={{ flex: 1, height: `${Math.round(barHeight(2, i) * 32)}px`, borderRadius: 1, background: 'var(--text-muted)', transformOrigin: 'center', animation: `vs-hush 0.9s cubic-bezier(0.5, 0, 0.75, 0) ${(Math.abs(17 - i) * 0.02).toFixed(2)}s both` }} />
        ))}
      </div>
      <span className="vs-anim" style={{ width: 72, height: 72, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-primary)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', animation: 'vs-in 0.5s ease-out 1s both' }}>
        <Lock size={28} />
      </span>
      <div className="vs-anim" style={{ display: 'flex', flexDirection: 'column', gap: 8, animation: 'vs-in 0.5s ease-out 1.2s both' }}>
        <h2 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: 'var(--text-primary)' }}>{t('onboarding.voiceStage.mutedTitle')}</h2>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5, maxWidth: 440 }}>{t('onboarding.voiceStage.mutedBody')}</p>
      </div>
    </section>
  );
}

export default function VoiceStage({ engine = 'local', local = 'piper', muted = false, stt }: { engine?: Family; local?: Local; muted?: boolean; stt?: string }) {
  const { t } = useI18n();
  if (muted) return <MutedStage />;
  const id: Family | Local = engine === 'local' ? local : engine;
  const meta = engine === 'local' ? LOCAL_TTS_ENGINES.find(e => e.id === local) : undefined;
  const caps = CAPS[id];
  const name = meta?.name ?? (engine === 'system' ? t('onboarding.voiceStage.nameSystem') : 'ElevenLabs');
  const tagline = t(`onboarding.voiceStage.tagline_${id}` as Parameters<typeof t>[0]);
  // The engine's advantages as coloured pills, its size first. Languages are
  // counted from the registry, the one number the tiles and the stage share.
  const n = meta?.voices.length ?? 0;
  const pills: Array<{ text: string; tone: Tone }> = [
    ...(meta?.size ? [{ text: meta.size, tone: 'neutral' as const }] : []),
    ...(engine === 'local' ? ENGINE_PILLS[local].map(p => ({ text: t(`onboarding.voiceEngines.${p.key}` as Parameters<typeof t>[0], { n }), tone: p.tone })) : []),
  ];
  const studioHere = canDesignVoices();
  const cloners = LOCAL_TTS_ENGINES.filter(e => e.available && e.canClone).map(e => e.name).join(', ');

  return (
    <section data-testid="onboarding-voice-stage" style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '48px 44px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <style>{CSS}</style>

      {/* Listening first, where the eye lands (Tony, 30/10): the model picked, what it is and needs, and the three compared. */}
      {stt && (() => {
        const m = STT_MODELS.find(x => x.id === stt);
        const gpu = isGpuSidecarModel(stt);
        return (
          <div data-testid="voice-stage-stt" className="vs-anim" style={{ animation: 'vs-in 0.45s ease-out both', padding: '18px 22px', borderRadius: 16, background: 'linear-gradient(160deg, color-mix(in srgb, var(--accent) 9%, var(--bg-surface)), var(--bg-surface))', border: '1px solid color-mix(in srgb, var(--accent) 35%, var(--border-subtle))', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
              <Ear size={15} style={{ color: 'var(--accent)' }} />{t('onboarding.voiceStt.stageTitle')} · {(m?.label ?? stt).replace(' ★', '')}
              {sttRepo(stt) && <span style={{ marginLeft: 'auto' }}><HuggingFaceLink repo={sttRepo(stt) as string} size={16} withLabel /></span>}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[
                ...(m?.size ? [{ text: m.size, tone: 'neutral' as const }] : []),
                { text: t('onboarding.voiceStt.pillLocal'), tone: 'green' as const },
                ...(gpu ? [{ text: t('onboarding.voiceStt.pillGpu'), tone: 'amber' as const }] : [{ text: t('onboarding.voiceStt.pillCpu'), tone: 'blue' as const }]),
              ].map(p => (
                <span key={p.text} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, padding: '4px 11px', borderRadius: 999, color: TONES[p.tone], border: `1px solid color-mix(in srgb, ${TONES[p.tone]} 40%, transparent)`, background: `color-mix(in srgb, ${TONES[p.tone]} 10%, transparent)` }}>
                  <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: TONES[p.tone] }} />{p.text}
                </span>
              ))}
            </div>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>{t('onboarding.voiceStt.stageBody')}</p>
            {/* The three side by side: what each one trades, the one picked lit. */}
            <div data-testid="voice-stage-stt-compare" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
              {STT_COMPARE.map(c => {
                const on = c.id === stt;
                const label = (STT_MODELS.find(x => x.id === c.id)?.label ?? c.id).replace(' \u2605', '');
                return (
                  <div key={c.id} style={{ padding: '10px 12px', borderRadius: 10, display: 'flex', flexDirection: 'column', gap: 4, background: on ? 'color-mix(in srgb, var(--accent) 12%, var(--bg-void))' : 'var(--bg-void)', border: `1px solid ${on ? 'var(--accent)' : 'var(--border-subtle)'}` }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>{label}</span>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.45 }}>{t(`onboarding.voiceStt.${c.key}` as Parameters<typeof t>[0])}</span>
                    <span style={{ fontSize: 10.5, color: c.gpu ? 'var(--accent-warning-text)' : 'var(--accent-info-text)' }}>{t(c.gpu ? 'onboarding.voiceStt.needGpu' : 'onboarding.voiceStt.needAny')}</span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}


      {/* The engine picked: name, one line, its facts. Keyed so a new pick arrives. */}
      <header key={id} className="vs-anim" style={{ animation: 'vs-in 0.45s ease-out both', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--accent)' }}>{t('onboarding.voiceStage.eyebrow')}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <h2 data-testid="voice-stage-name" style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--text-primary)' }}>{name}</h2>
          {engine === 'local' && voiceRepo(local) && <HuggingFaceLink repo={voiceRepo(local) as string} size={18} withLabel />}
        </div>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5, maxWidth: 560 }}>{tagline}</p>
        {pills.length > 0 && (
          <div data-testid="voice-stage-pills" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
            {pills.map(p => (
              <span key={p.text} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 600, padding: '4px 11px', borderRadius: 999, color: TONES[p.tone], border: `1px solid color-mix(in srgb, ${TONES[p.tone]} 40%, transparent)`, background: `color-mix(in srgb, ${TONES[p.tone]} 10%, transparent)` }}>
                <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: TONES[p.tone] }} />{p.text}
              </span>
            ))}
          </div>
        )}
      </header>

      {/* What it does, in motion. */}
      <div key={`m-${id}`} className="vs-anim" style={{ animation: 'vs-in 0.45s ease-out 0.1s both', padding: '20px 22px', borderRadius: 16, background: 'linear-gradient(160deg, color-mix(in srgb, var(--accent) 7%, var(--bg-surface)), var(--bg-surface))', border: '1px solid color-mix(in srgb, var(--accent) 22%, var(--border-subtle))' }}>
        {id === 'piper' ? <PiperMotion />
          : id === 'qwen3' ? <StudioMotion />
          : id === 'chatterbox' ? <ExpressMotion />
          : <PlainMotion />}
        {id === 'qwen3' && (
          <p style={{ margin: '14px 0 0', fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {t('onboarding.voiceStage.studioBody')}{' '}
            <span style={{ color: studioHere ? 'var(--accent-success-text)' : 'var(--text-muted)' }}>
              {t(studioHere ? 'onboarding.voiceStage.studioHere' : 'onboarding.voiceStage.studioNotHere')}
            </span>
          </p>
        )}
      </div>

      {/* Cloning, for the engines that clone. */}
      {caps.clone && (
        <div data-testid="voice-stage-clone" style={{ padding: '16px 20px', borderRadius: 14, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
            <Mic size={15} style={{ color: 'var(--accent)' }} />{t('onboarding.voiceStage.cloneTitle')}
          </div>
          <CloneMotion />
          <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            {t('onboarding.voiceStage.cloneBody', { engines: cloners })} {t('onboarding.voiceStage.clonePrivate')}
          </p>
        </div>
      )}

      {/* Local learning: true whatever the voice, it is the listening that learns. */}
      <div data-testid="voice-stage-learn" style={{ padding: '16px 20px', borderRadius: 14, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
          <Brain size={15} style={{ color: 'var(--accent)' }} />{t('onboarding.voiceStage.learnTitle')}
        </div>
        <LearnMotion />
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          {t('onboarding.voiceStage.learnBody', { need: LEARN_AFTER })}
        </p>
      </div>

      {/* What it can and cannot do. */}
      <div data-testid="voice-stage-caps" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        {(['clone', 'studio', 'offline', 'noGpu'] as const).map(k => {
          const yes = caps[k];
          return (
            <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', borderRadius: 10, fontSize: 12, color: yes ? 'var(--text-primary)' : 'var(--text-muted)', background: yes ? 'color-mix(in srgb, var(--accent-success-text) 8%, var(--bg-surface))' : 'var(--bg-surface)', border: `1px solid ${yes ? 'color-mix(in srgb, var(--accent-success-text) 35%, transparent)' : 'var(--border-subtle)'}` }}>
              {yes ? <Check size={14} style={{ color: 'var(--accent-success-text)', flexShrink: 0 }} /> : <X size={14} style={{ flexShrink: 0 }} />}
              {t(`onboarding.voiceStage.cap_${k}` as Parameters<typeof t>[0])}
            </div>
          );
        })}
      </div>
    </section>
  );
}
