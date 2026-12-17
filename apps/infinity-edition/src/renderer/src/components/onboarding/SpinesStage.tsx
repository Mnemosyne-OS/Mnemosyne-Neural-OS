// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpinesStage — on the stage of the spines step, in the brain's place (Tony,
 * 30/10: explain how the spines work, and the Dream State). Three beats:
 * - at the door: a memory gets a family from what the note declares, its
 *   folder, then its words (docwatch-processors `classifyFileSpine`);
 * - in use: each family has its colour on the neural map and its weight in
 *   what the chat brings up first (core `type-weights.ts`);
 * - at night: the Dream State, on by default, once a day after 10 minutes
 *   without mouse or keyboard and never while the voice holds the card
 *   (dreamHandlers default config, autoDreamGate). Its three legs come from
 *   deepDreamRunner: sort the unsorted, write one summary per topic, link
 *   distant memories.
 * Below, the four groups the dream reads (core DREAM_SPINE_CATEGORIES), with
 * the step's own cards placed in them. Théorème and Rêve sit in none, and
 * the social group has no card: the stage shows what is, nothing more.
 * Last, where the filing pays off: the chat's verified answers (doc 129), a
 * second pass that finds, sentence by sentence, the source that carries it,
 * with an exact quote or a « to check ». Off by default, its own line in the
 * costs, never « true », only « in your sources ».
 *
 * @module components/onboarding/SpinesStage
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { Moon, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { getSpineColor, getStoredColorOverrides } from '../../lib/spineColors';

const LOOP_MS = 7000;

const CSS = `
@keyframes sp-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes sp-fall { 0% { transform: translate(var(--sx), -18px); opacity: 0; } 15% { opacity: 1; } 55%, 100% { transform: translate(var(--ex), 74px); opacity: 1; } }
@keyframes sp-link { from { stroke-dashoffset: 120; } to { stroke-dashoffset: 0; } }
@keyframes sp-moon { 0%, 55% { opacity: 0.15; } 70%, 100% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .sp-anim { animation: none !important; } }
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

/** The three lanes the memories fall into, and the night arcs between them. */
const LANES = ['EPIPHANY', 'SESSION', 'ARCHITECTURE'] as const;
const LANE_X = [60, 150, 240] as const;
const DROPS = [
  { from: 30, lane: 0, delay: 0 }, { from: 170, lane: 2, delay: 0.5 }, { from: 90, lane: 1, delay: 1 },
  { from: 250, lane: 0, delay: 1.5 }, { from: 140, lane: 2, delay: 2 }, { from: 60, lane: 1, delay: 2.5 },
] as const;

function SortMotion({ colors }: { colors: Record<string, string> }) {
  const loop = useLoop();
  return (
    <svg key={loop} data-testid="spines-motion" viewBox="0 0 300 130" style={{ width: '100%', height: 130, display: 'block' }}>
      {LANES.map((id, i) => (
        <rect key={id} x={(LANE_X[i] ?? 0) - 32} y={78} width={64} height={30} rx={8} fill="none" stroke={colors[id]} strokeOpacity={0.7} />
      ))}
      {DROPS.map((d, i) => {
        const end = LANE_X[d.lane] - 10 + (i % 2) * 20;
        return (
          <circle key={i} className="sp-anim" r={5} cx={0} cy={18} fill={colors[LANES[d.lane]]}
            style={{ ['--sx' as string]: `${d.from}px`, ['--ex' as string]: `${end}px`, transform: `translate(${end}px, 74px)`, animation: `sp-fall 1.6s ease-in ${d.delay}s both` } as CSSProperties} />
        );
      })}
      <path className="sp-anim" d="M 60 92 Q 105 40 150 92" fill="none" stroke="var(--accent)" strokeWidth={1.5} strokeDasharray="120" style={{ animation: 'sp-link 0.9s ease-out 4.2s both' }} />
      <path className="sp-anim" d="M 150 92 Q 195 40 240 92" fill="none" stroke="var(--accent)" strokeWidth={1.5} strokeDasharray="120" style={{ animation: 'sp-link 0.9s ease-out 4.8s both' }} />
      <g className="sp-anim" style={{ animation: 'sp-moon 7s linear both' }}>
        <circle cx={278} cy={16} r={8} fill="var(--accent)" opacity={0.85} />
        <circle cx={282} cy={13} r={7} fill="var(--bg-void)" />
      </g>
    </svg>
  );
}

/** The dream's groups (core DREAM_SPINE_CATEGORIES), limited to this step's cards. */
const GROUPS = [
  { id: 'code', cards: ['ARCHITECTURE', 'BUGFIX'] },
  { id: 'ideas', cards: ['EPIPHANY', 'RESONANCE'] },
  { id: 'reflections', cards: ['EMOTION', 'SESSION'] },
  { id: 'social', cards: [] },
] as const;

const BEATS = ['door', 'use', 'night'] as const;
const LEGS = ['leg1', 'leg2', 'leg3'] as const;
const VERIFY_LINES = ['verifyHow', 'verifyRule', 'verifyCost'] as const;

export default function SpinesStage() {
  const { t } = useI18n();
  const tk = (k: string) => t(`onboarding.spinesStage.${k}` as Parameters<typeof t>[0]);
  const [overrides] = useState(() => getStoredColorOverrides());
  const color = (id: string) => overrides[id] || getSpineColor(id);
  const colors = Object.fromEntries(LANES.map(id => [id, color(id)]));

  return (
    <section data-testid="onboarding-spines-stage" style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '48px 44px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <style>{CSS}</style>

      <header className="sp-anim" style={{ animation: 'sp-in 0.45s ease-out both', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: 'var(--accent)' }}>{t('onboarding.visionStage.eyebrow')}</div>
        <h2 style={{ margin: 0, fontSize: 30, fontWeight: 700, letterSpacing: '-0.01em', color: 'var(--text-primary)' }}>{tk('title')}</h2>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.5, maxWidth: 600 }}>{tk('tagline')}</p>
      </header>

      <div style={{ padding: '14px 20px', borderRadius: 16, background: 'linear-gradient(160deg, color-mix(in srgb, var(--accent) 7%, var(--bg-surface)), var(--bg-surface))', border: '1px solid color-mix(in srgb, var(--accent) 22%, var(--border-subtle))' }}>
        <SortMotion colors={colors} />
      </div>

      {/* The life of a family: at the door, in use, at night. */}
      <ol data-testid="spines-beats" style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        {BEATS.map((b, i) => (
          <li key={b} style={{ padding: '12px 14px', borderRadius: 12, background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--accent)' }}>{i + 1} · {tk(`${b}Title`)}</span>
            <span style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>{tk(`${b}Text`)}</span>
          </li>
        ))}
      </ol>

      {/* The Dream State: when it runs, what it does, what it reads. */}
      <div data-testid="spines-dream" style={{ padding: '14px 16px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
          <Moon size={16} style={{ color: 'var(--accent)' }} />{tk('dreamTitle')}
        </div>
        <p style={{ margin: 0, fontSize: 12, lineHeight: 1.55, color: 'var(--text-secondary)' }}>{tk('dreamWhen')}</p>
        <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {LEGS.map(l => (
            <li key={l} style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)' }}>{tk(l)}</li>
          ))}
        </ol>
        <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)' }}>{tk('groupsTitle')}</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
          {GROUPS.map(g => (
            <div key={g.id} data-testid={`spines-group-${g.id}`} style={{ padding: '8px 10px', borderRadius: 10, background: 'var(--bg-void)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-primary)' }}>{tk(`group_${g.id}`)}</span>
              {g.cards.length === 0
                ? <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{tk('socialCards')}</span>
                : g.cards.map(id => (
                  <span key={id} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: 'var(--text-secondary)' }}>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: color(id), flexShrink: 0 }} />
                    {t(`onboarding.spines.types.${id}.label` as Parameters<typeof t>[0])}
                  </span>
                ))}
            </div>
          ))}
        </div>
      </div>

      {/* Where the filing pays off: an answer checked against its sources. */}
      <div data-testid="spines-verify" style={{ padding: '14px 16px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
          <ShieldCheck size={16} style={{ color: 'var(--accent)' }} />{tk('verifyTitle')}
        </div>
        {VERIFY_LINES.map(k => (
          <p key={k} style={{ margin: 0, fontSize: 12, lineHeight: 1.55, color: 'var(--text-secondary)' }}>{tk(k)}</p>
        ))}
        <span style={{ alignSelf: 'flex-start', fontSize: 11, padding: '3px 10px', borderRadius: 999, color: 'var(--accent-warning-text)', border: '1px solid currentColor' }}>
          {t('chat.verifySomeFlagged', { supported: 9, total: 10, flagged: 1 })}
        </span>
      </div>

      <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-muted)' }}>
        {t('onboarding.visionStage.where', { page: t('nav.dream') })}
      </p>
    </section>
  );
}
