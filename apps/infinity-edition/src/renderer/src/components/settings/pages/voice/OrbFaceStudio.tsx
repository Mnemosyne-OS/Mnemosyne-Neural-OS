// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbFaceStudio — the orb customization POPUP, kept as its own widget so it can
 * grow independently. Two SEPARATE families: the expressive face (its gallery +
 * fine controls, free to keep gaining expressions) and the abstract living orbs
 * (a different thing on purpose). Each family remembers its own full-screen
 * size. Tomorrow: more models, and faces created/imported via MnemoHub.
 * Above both families: the light BEHIND the orb (OrbAura), shared by them, with
 * a preview that speaks on its own so the effect is judged without talking.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronLeft, X } from 'lucide-react';
import {
  useOrbFace, ORB_FACE_PRESETS, FACE_PRESET_IDS, ORB_PRESET_IDS, matchPreset,
  ORB_SCALE_MIN, ORB_SCALE_MAX, ORB_AURA_IDS, type OrbEyeStyle, type OrbAuraId, type OrbFaceConfig, type OrbLook,
} from '../../../shell/voice/orbFaceConfig';
import { OrbFace } from '../../../shell/voice/OrbFace';
import { OrbSkin } from '../../../shell/voice/OrbSkin';
import OrbAura from '../../../shell/voice/OrbAura';
import type { OrbMood } from '../../../shell/voice/voiceMood';
import { Toggle } from './voiceShared';
import { useOrbPin, type OrbPinMode } from '../../../shell/floatingOrb/useOrbPin';
import { OrbDevNotice } from '../../../shell/voice/OrbCardNotes';

/** Where the orb can be pinned, in the order offered (doc 156). */
const PIN_MODES: OrbPinMode[] = ['none', 'screen', 'desktop'];
const PIN_LABEL: Record<OrbPinMode, string> = { none: 'voice.floatOrb.modeNone', screen: 'voice.floatOrb.modeScreen', desktop: 'voice.floatOrb.toggle' };
const PIN_SUB: Record<Exclude<OrbPinMode, 'none'>, string> = { screen: 'voice.floatOrb.modeScreenSub', desktop: 'voice.floatOrb.toggleSub' };

const PREVIEW_MOODS: OrbMood[] = ['neutral', 'happy', 'neutral', 'negative'];
const EYE_STYLES: OrbEyeStyle[] = ['sparkle', 'round', 'dot'];
const ACCENT = '#8b7bff';
/** The assistant overlay's own backdrop: the aura is light, judged on the dark it lives on. */
const STAGE_BG = 'var(--voice-stage)';

function chip(active: boolean): CSSProperties {
  return {
    padding: '6px 12px', borderRadius: 8, cursor: 'pointer', fontSize: 12, textTransform: 'capitalize',
    background: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
    border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
  };
}

/** 2026-11-14 (voix-texte-10px): the same title values as `sectionLabel`, no more 10 px grey capitals. */
const groupLabel: CSSProperties = {
  fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 10,
};

/** A gallery tile's width: seven fit across the studio, so a family stays on one or two rows. */
const TILE_W = 96;

/** The space between the studio's blocks: tighter on a short screen. */
const STACK_GAP = 'clamp(8px, 1.6vh, 18px)';

/** A centred row of tiles that wraps, so a short family sits in the middle, not on the left. */
const tileRow: CSSProperties = { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 };

/** A gallery thumbnail of one aura: a warmed-up still frame around a stand-in orb. */
function AuraThumb({ id }: { id: OrbAuraId }) {
  return (
    <span style={{ position: 'relative', display: 'block', width: 84, height: 58, borderRadius: 10, overflow: 'hidden', background: STAGE_BG }}>
      <OrbAura skin={id} phase="speaking" color={ACCENT} still fallbackRadius={11} />
      <span style={{ position: 'absolute', left: '50%', top: '50%', width: 22, height: 22, marginLeft: -11, marginTop: -11, borderRadius: '50%', background: '#0d0a17', border: '1px solid rgba(255,255,255,0.12)', boxShadow: `0 0 10px ${ACCENT}66` }} />
    </span>
  );
}

function PresetTile({ active, onPick, thumb, name }: { active: boolean; onPick: () => void; thumb: ReactNode; name: string }) {
  return (
    <button onClick={onPick} style={{
      width: TILE_W, boxSizing: 'border-box',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '10px 6px', borderRadius: 12, cursor: 'pointer',
      background: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
      border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
    }}>
      {thumb}
      <span style={{ fontSize: 11, color: active ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{name}</span>
    </button>
  );
}

export function OrbFaceStudio({ open, onClose, t }: { open: boolean; onClose: () => void; t: (key: string) => string }) {
  const { face, setFace } = useOrbFace();
  const [demoMood, setDemoMood] = useState<OrbMood>('neutral');
  const [auraDemo, setAuraDemo] = useState(true);
  const pin = useOrbPin();

  useEffect(() => {
    if (!open) return;
    let i = 0;
    const id = window.setInterval(() => { i = (i + 1) % PREVIEW_MOODS.length; setDemoMood(PREVIEW_MOODS[i] ?? 'neutral'); }, 2500);
    return () => clearInterval(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const preset = matchPreset(face);
  const abstract = face.skin !== 'face';
  const fullActive = abstract ? face.orbFull : face.faceFull;
  const scalePct = Math.round((abstract ? face.orbScale : face.faceScale) * 100);
  const setScalePct = (pct: number) => {
    const v = pct / 100;
    setFace(abstract ? { ...face, orbScale: v } : { ...face, faceScale: v });
  };
  const toggleFull = () => {
    setFace(abstract ? { ...face, orbFull: !face.orbFull } : { ...face, faceFull: !face.faceFull });
  };

  return createPortal(
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 14000, background: 'rgba(6,6,10,0.66)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, animation: 'mnemoTipFade 140ms ease' }}>
      {/* [DOC-31 §14.14] Field 2026-10-16 (Tony): « sans scroll », then « c'est
          fouillis, recentre tout et mets en secondaire ». One centred column
          with what one comes here for (her preview, her look, the light behind
          her), every other setting folded under « More settings ». */}
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(800px, 94vw)', maxHeight: '94vh', display: 'flex', flexDirection: 'column', background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: 16, boxShadow: '0 24px 80px rgba(0,0,0,0.5)' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 20px', borderBottom: '1px solid var(--border-subtle)', flexShrink: 0 }}>
          <span style={{ fontSize: 15, color: 'var(--text-primary)' }}>{t('voice.faceStudioTitle')}</span>
          <button onClick={onClose} aria-label={t('settings.close')} style={{ display: 'flex', padding: 6, borderRadius: 8, cursor: 'pointer', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}><X size={15} /></button>
        </div>

        {/* Heights follow the screen: at 150 % scaling a laptop gives the app ~700 px, and the studio must fit there whole. */}
        <div data-testid="orb-studio-body" style={{ display: 'flex', flexDirection: 'column', gap: STACK_GAP, padding: 'clamp(10px, 1.6vh, 16px) 24px clamp(12px, 2vh, 20px)', overflowY: 'auto', minHeight: 0 }}>
          <OrbDevNotice t={t} />
          {/* Live preview — the face cycles moods; an abstract orb just lives. */}
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', height: 'clamp(110px, 24vh, 240px)', flexShrink: 0, borderRadius: 14, overflow: 'hidden', background: STAGE_BG }}>
            <OrbAura skin={face.aura} phase="idle" color={ACCENT} demo={auraDemo} />
            <div data-orb-anchor style={{ position: 'relative', width: 132, height: 132, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: `0 0 44px ${ACCENT}44` }}>
              {face.skin !== 'face'
                ? <OrbSkin skin={face.skin} size={128} phase="idle" color={ACCENT} />
                : <OrbFace size={128} phase="idle" color={ACCENT} listening={false} error={false} mood={demoMood} config={face} />}
            </div>
          </div>

          {/* Her look and her light, or — once « More settings » is pressed — every other setting in their place. */}
          <MoreSettings label={t('voice.faceMoreSettings')} backLabel={t('voice.faceBack')} main={<>
          {/* Her look: the two families behind one switch, one gallery at a time. */}
          <LookPicker face={face} preset={preset} onPick={cfg => setFace({ ...face, ...cfg })} t={t} />

          {/* Behind the orb — shared by both families. */}
          <section style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <p style={{ ...groupLabel, marginBottom: 0 }}>{t('voice.faceFamilyAura')}</p>
            <div style={tileRow}>
              {ORB_AURA_IDS.map(id => (
                <PresetTile key={id} active={face.aura === id} onPick={() => setFace({ ...face, aura: id })}
                  name={t(`voice.faceAura.${id}`) || id}
                  thumb={<AuraThumb id={id} />} />
              ))}
            </div>
          </section>
          </>}>
            {/* Everything else: size, full screen, the light's options, where she is pinned, the face's fine controls. */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14, alignItems: 'start' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {/* Full-screen size — one memory per family (orbs default bigger).
                    The full-screen option supersedes the slider, which goes dormant. */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{t('voice.faceSize')}</span>
                  <input
                    type="range" min={ORB_SCALE_MIN * 100} max={ORB_SCALE_MAX * 100} step={5} value={scalePct}
                    onChange={e => setScalePct(Number(e.target.value))} disabled={fullActive}
                    style={{ flex: 1, accentColor: 'var(--accent-violet, #7c4dff)', cursor: fullActive ? 'default' : 'pointer', opacity: fullActive ? 0.35 : 1 }}
                  />
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'monospace', width: 42, textAlign: 'right' }}>{fullActive ? '—' : `${scalePct}%`}</span>
                </div>
                <Toggle label={t('voice.faceFull')} sub={t('voice.faceFullSub')} on={fullActive} onToggle={toggleFull} />
                {face.aura !== 'none' && (
                  <>
                    <Toggle label={t('voice.faceAuraDemo')} sub={t('voice.faceAuraDemoSub')} on={auraDemo} onToggle={() => setAuraDemo(v => !v)} />
                    <Toggle label={t('voice.faceAuraRest')} sub={t('voice.faceAuraRestSub')} on={face.auraAtRest} onToggle={() => setFace({ ...face, auraAtRest: !face.auraAtRest })} />
                  </>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                {/* Pin the orb — on Mnemosyne's screen, or out of Mnemosyne above every app (doc 156).
                    One choice: both show an orb of their own. Off until main has said where she is. */}
                <div>
                  <p style={groupLabel}>{t('voice.floatOrb.pinGroup')}</p>
                  <div role="radiogroup" aria-label={t('voice.floatOrb.pinGroup')} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {PIN_MODES.map(m => (
                      <button
                        key={m}
                        role="radio"
                        aria-checked={pin.mode === m}
                        // « Off » never waits for main: putting the orb away must always work.
                        disabled={pin.mode === null && m !== 'none'}
                        onClick={() => pin.choose(m)}
                        style={{ ...chip(pin.mode === m), textTransform: 'none', opacity: pin.mode === null && m !== 'none' ? 0.45 : 1 }}
                      >
                        {t(PIN_LABEL[m])}
                      </button>
                    ))}
                  </div>
                  {pin.unreadable && (
                    <p role="status" style={{ fontSize: 11, color: 'var(--accent-warning-text)', margin: '8px 0 0' }}>{t('voice.floatOrb.stateUnreadable')}</p>
                  )}
                  {pin.mode !== null && pin.mode !== 'none' && (
                    <p style={{ fontSize: 11, color: 'var(--text-muted)', margin: '8px 0 0' }}>{t(PIN_SUB[pin.mode])}</p>
                  )}
                </div>

                {/* Fine controls — face knobs only; an abstract orb has nothing to tweak. */}
                {face.skin === 'face' && (
                  <div>
                    <p style={groupLabel}>{t('voice.faceFineTune')}</p>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('voice.faceEyesLabel')}</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {EYE_STYLES.map(s => (
                          <button key={s} style={chip(face.eyes === s)} onClick={() => setFace({ ...face, eyes: s })}>{t(`voice.faceEyes.${s}`) || s}</button>
                        ))}
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <Toggle label={t('voice.faceVolume')} sub={t('voice.faceVolumeSub')} on={face.volume} onToggle={() => setFace({ ...face, volume: !face.volume })} />
                      <Toggle label={t('voice.faceBrows')} sub={t('voice.faceBrowsSub')} on={face.brows} onToggle={() => setFace({ ...face, brows: !face.brows })} />
                      <Toggle label={t('voice.faceCheeks')} sub={t('voice.faceCheeksSub')} on={face.cheeks} onToggle={() => setFace({ ...face, cheeks: !face.cheeks })} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </MoreSettings>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Her look: « Face » and « Abstract orbs » behind one switch, so one centred
 * gallery shows at a time. It opens on the family of the look in use.
 */
function LookPicker({ face, preset, onPick, t }: { face: OrbFaceConfig; preset: string; onPick: (cfg: OrbLook) => void; t: (key: string) => string }) {
  const [family, setFamily] = useState<'face' | 'orb'>(face.skin === 'face' ? 'face' : 'orb');
  const ids = family === 'face' ? FACE_PRESET_IDS : ORB_PRESET_IDS;
  return (
    <section style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
      <div role="tablist" aria-label={t('voice.faceStudioTitle')} style={{ display: 'flex', gap: 4, padding: 3, borderRadius: 10, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>
        {(['face', 'orb'] as const).map(f => (
          <button key={f} role="tab" aria-selected={family === f} onClick={() => setFamily(f)} style={{
            padding: '5px 14px', borderRadius: 7, cursor: 'pointer', fontSize: 12, border: 'none',
            background: family === f ? 'var(--accent-soft)' : 'transparent',
            color: family === f ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}>
            {t(f === 'face' ? 'voice.faceFamilyFace' : 'voice.faceFamilyOrbs')}
          </button>
        ))}
      </div>
      <div role="tabpanel" style={tileRow}>
        {ids.map(id => {
          const cfg = ORB_FACE_PRESETS[id];
          if (!cfg) return null;
          return (
            <PresetTile key={id} active={preset === id} onPick={() => onPick(cfg)}
              name={t(`voice.facePreset.${id}`) || id}
              thumb={cfg.skin === 'face'
                ? <OrbFace size={58} phase="idle" color={ACCENT} listening={false} error={false} mood="neutral" config={{ ...face, ...cfg }} />
                : <OrbSkin skin={cfg.skin} size={58} phase="idle" color={ACCENT} still />} />
          );
        })}
        {/* Future: more models + create/import via MnemoHub */}
        {family === 'orb' && (
          <div style={{ width: TILE_W, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '10px 6px', borderRadius: 12, border: '1px dashed var(--border-subtle)', color: 'var(--text-muted)', textAlign: 'center', boxSizing: 'border-box' }}>
            <span style={{ fontSize: 22, lineHeight: 1 }}>＋</span>
            <span style={{ fontSize: 10 }}>{t('voice.faceMnemohubSoon')}</span>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * The secondary settings take the galleries' PLACE rather than unfolding under
 * them, so the studio never grows past the screen; « Back » brings her look
 * and her light back.
 */
function MoreSettings({ label, backLabel, main, children }: { label: string; backLabel: string; main: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const button: CSSProperties = {
    alignSelf: 'center', display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, cursor: 'pointer',
    fontSize: 12, background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
  };
  if (open) {
    return (
      <>
        <button onClick={() => setOpen(false)} style={button}><ChevronLeft size={14} />{backLabel}</button>
        {children}
      </>
    );
  }
  return (
    <>
      {main}
      <button onClick={() => setOpen(true)} aria-expanded={false} style={button}>{label}<ChevronDown size={14} /></button>
    </>
  );
}
