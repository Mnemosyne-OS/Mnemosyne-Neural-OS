// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbFace — the whole voice-orb face in ONE SVG, driven by the personalization
 * config (orbFace.ts). Consolidates what were OrbEyes + OrbMouth so eyebrows,
 * cheeks and the sphere volume can be positioned relative to the eyes/mouth.
 *
 * Preserves every behaviour: natural blinking, listening widen, the drowsy
 * DOWNWARD gaze + impatient sway while the model wakes up, sample-accurate
 * lip-sync (getTtsLevel) while speaking, the living drifting smile at rest, and
 * the mood reactions (happy grin + "^_^" eyes, concerned frown).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { getTtsLevel } from '../../widgets/chat/useTextToSpeech';
import type { OrbMood } from './voiceMood';
import type { OrbFaceConfig, OrbEyeStyle } from './orbFaceConfig';

type Phase = 'greeting' | 'listening' | 'thinking' | 'speaking' | 'idle' | 'loading';

// Mouths, absolute coords in the 120×120 viewBox (all `M a Q c b` so mood/idle
// switches MORPH on the same <path>). Control BELOW the ends = smile, ABOVE = frown.
const REST_SMILES = [
  'M 49,83 Q 60,94 71,83',   // gentle smile
  'M 47,82 Q 60,99 73,82',   // wide, happy
  'M 51,84 Q 60,87 69,84',   // neutral — barely curved, calm/pensive
  'M 48,85 Q 59,91 72,79',   // oblique smirk — one corner lifted
  'M 50,84 Q 60,93 70,84',   // content
];
const BIG_GRIN = 'M 44,81 Q 60,102 76,81';
const NEG_MOUTHS = ['M 49,88 Q 60,77 71,88', 'M 50,87 Q 60,79 70,87', 'M 49,89 Q 60,80 69,86'];

const EYE_L = 46, EYE_R = 74, EYE_CY = 57, BROW_CY = 40;

// Per-style eye geometry.
const EYE_GEO: Record<OrbEyeStyle, { rx: number; ry: number; ring: number }> = {
  sparkle: { rx: 9.2, ry: 12, ring: 2 },
  round:   { rx: 6.6, ry: 8.8, ring: 0 },
  dot:     { rx: 4.6, ry: 6, ring: 0 },
};

export function OrbFace({ phase, color, listening, error, impatient = false, mood = 'neutral', config, size = 150 }: {
  phase: Phase; color: string; listening: boolean; error: boolean; impatient?: boolean; mood?: OrbMood; config: OrbFaceConfig; size?: number;
}) {
  const uid = useId().replace(/:/g, '');
  const mouthRef = useRef<SVGEllipseElement>(null);
  const [blink, setBlink] = useState(false);
  const [sway, setSway] = useState(0);
  const [smile, setSmile] = useState(0);
  const speaking = phase === 'speaking';
  const loading = phase === 'loading';

  // Natural blink.
  useEffect(() => {
    let timer: number;
    const schedule = () => {
      timer = window.setTimeout(() => {
        setBlink(true);
        window.setTimeout(() => setBlink(false), 110);
        schedule();
      }, 2600 + Math.random() * 3800);
    };
    schedule();
    return () => clearTimeout(timer);
  }, []);

  // Impatient gaze drift while the wake-up drags on.
  useEffect(() => {
    if (!impatient) { setSway(0); return; }
    const seq = [1, 0, -1, 0];
    let i = 0;
    const id = window.setInterval(() => { i = (i + 1) % seq.length; setSway(seq[i] ?? 0); }, 820);
    return () => clearInterval(id);
  }, [impatient]);

  // Living smile: drift the resting mouth expression when at rest.
  useEffect(() => {
    if (speaking || loading || mood !== 'neutral') return;
    let timer: number;
    const schedule = () => {
      timer = window.setTimeout(() => {
        setSmile(cur => { let n = cur; while (n === cur) n = Math.floor(Math.random() * REST_SMILES.length); return n; });
        schedule();
      }, 3500 + Math.random() * 3500);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [speaking, loading, mood]);

  // Lip-sync: open the mouth ellipse with the live TTS loudness while speaking.
  useEffect(() => {
    const el = mouthRef.current;
    if (!el || !speaking) return;
    let raf = 0, t = 0;
    const loop = () => {
      const lvl = getTtsLevel();
      t += 0.35;
      const open = lvl > 0.02 ? lvl : (0.28 + 0.18 * Math.sin(t)) * 0.6;
      el.setAttribute('ry', String(2 + Math.min(1, open) * 7));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [speaking]);

  const flat = phase === 'thinking' || blink;
  const happy = mood === 'happy' && !flat && !loading;
  const g = EYE_GEO[config.eyes];
  const ryWide = listening && !flat && !loading ? g.ry + 1.4 : g.ry;

  // ── Eyes ──────────────────────────────────────────────────────────────────
  const renderEye = (cx: number) => {
    if (flat) return <rect x={cx - 7} y={loading ? 58.5 : 55.5} width={14} height={3.2} rx={1.6} fill={color} />;
    if (loading) return ( // drowsy downward gaze
      <g style={{ transition: 'all 160ms ease' }}>
        <ellipse cx={cx} cy={60} rx={g.rx * 0.92} ry={g.ry * 0.72} fill={color} />
        <circle cx={cx} cy={62.4} r={1.7} fill="#fff" opacity={0.9} />
      </g>
    );
    if (happy) return <path d={`M ${cx - 7},60 Q ${cx},51.5 ${cx + 7},60`} fill="none" stroke={color} strokeWidth={3.4} strokeLinecap="round" style={{ transition: 'all 160ms ease' }} />;
    return (
      <g style={{ transition: 'all 140ms ease' }}>
        {g.ring > 0 && <ellipse cx={cx} cy={EYE_CY} rx={g.rx + g.ring} ry={ryWide + g.ring} fill="#0c0a16" />}
        <ellipse cx={cx} cy={EYE_CY} rx={g.rx} ry={ryWide} fill={color} />
        <circle cx={cx + g.rx * 0.34} cy={EYE_CY - ryWide * 0.4} r={config.eyes === 'sparkle' ? 3.1 : config.eyes === 'round' ? 2.2 : 1.4} fill="#fff" opacity={0.94} />
        {config.eyes === 'sparkle' && <circle cx={cx - g.rx * 0.28} cy={EYE_CY + ryWide * 0.34} r={1.5} fill="#fff" opacity={0.6} />}
      </g>
    );
  };

  // ── Eyebrows (mood-tilted) ──────────────────────────────────────────────────
  const brow = (cx: number, inner: 1 | -1) => {
    // inner = +1 when the eye's inner side is to the right (left eye), -1 for right eye.
    if (mood === 'negative') {
      const d = `M ${cx - 8},${BROW_CY - 1} Q ${cx},${BROW_CY + 1.5} ${cx + 8},${BROW_CY + 3.5}`;
      return <path d={inner === 1 ? d : `M ${cx - 8},${BROW_CY + 3.5} Q ${cx},${BROW_CY + 1.5} ${cx + 8},${BROW_CY - 1}`} fill="none" stroke={color} strokeWidth={2.6} strokeLinecap="round" opacity={0.85} style={{ transition: 'all 200ms ease' }} />;
    }
    const lift = mood === 'happy' ? 3 : 0;
    return <path d={`M ${cx - 8},${BROW_CY + 2 - lift} Q ${cx},${BROW_CY - lift} ${cx + 8},${BROW_CY + 2 - lift}`} fill="none" stroke={color} strokeWidth={2.6} strokeLinecap="round" opacity={0.55} style={{ transition: 'all 200ms ease' }} />;
  };

  // ── Mouth ──────────────────────────────────────────────────────────────────
  const restMouth = mood === 'happy' ? BIG_GRIN
    : mood === 'negative' ? (NEG_MOUTHS[smile % NEG_MOUTHS.length] ?? NEG_MOUTHS[0] ?? BIG_GRIN)
    : (REST_SMILES[smile] ?? REST_SMILES[0] ?? BIG_GRIN);

  return (
    <svg width={size} height={size} viewBox="0 0 120 120" style={{ overflow: 'visible' }} aria-hidden>
      {config.volume && (
        <defs>
          <radialGradient id={`og${uid}`} cx="44%" cy="30%" r="52%">
            <stop offset="0%" stopColor={color} stopOpacity={0.24} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </radialGradient>
        </defs>
      )}

      {/* Sphere body */}
      <circle cx={60} cy={60} r={52} fill="#0d0a17" style={{ transition: 'fill 300ms' }} />
      {config.volume
        ? (
          <>
            <circle cx={60} cy={60} r={52} fill={`url(#og${uid})`} />
            <path d="M 22,86 Q 60,108 98,86" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" opacity={0.32} />
          </>
        )
        : <circle cx={60} cy={60} r={52} fill={color} opacity={0.06} />}

      <g style={{ transformOrigin: '60px 60px', transform: [error ? 'rotate(-3deg)' : '', sway ? `translateX(${sway * 4}px)` : ''].filter(Boolean).join(' ') || 'none', transition: 'transform 600ms ease-in-out', filter: `drop-shadow(0 0 6px ${color})` }}>
        {config.brows && !flat && !loading && <>{brow(EYE_L, 1)}{brow(EYE_R, -1)}</>}
        {renderEye(EYE_L)}
        {renderEye(EYE_R)}
      </g>

      {config.cheeks && !loading && (
        <g style={{ transition: 'opacity 250ms ease' }} opacity={happy ? 0.36 : 0.18}>
          <ellipse cx={40} cy={73} rx={8} ry={4.4} fill="#ff92c2" />
          <ellipse cx={80} cy={73} rx={8} ry={4.4} fill="#ff92c2" />
        </g>
      )}

      <g style={{ filter: `drop-shadow(0 0 4px ${color})` }}>
        {speaking
          ? <ellipse ref={mouthRef} cx={60} cy={84} rx={9} ry={3} fill={color} style={{ transition: 'ry 55ms linear' }} />
          : loading
            ? (impatient
                ? <path d="M 51,85 Q 60,79 69,85" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" style={{ transition: 'all 300ms ease' }} />
                : <rect x={53} y={85} width={14} height={2.8} rx={1.4} fill={color} style={{ transition: 'all 300ms ease' }} />)
            : <path d={restMouth} fill="none" stroke={color} strokeWidth={3.4} strokeLinecap="round" style={{ transition: 'd 600ms ease' }} />}
      </g>
    </svg>
  );
}
