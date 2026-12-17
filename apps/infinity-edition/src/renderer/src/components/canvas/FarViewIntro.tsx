// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FarViewIntro — the far view explained once, with a moving mouse (doc 31
 * §14.14). Tony, 2026-10-16: « au premier démarrage débloque le canvas et
 * affiche une modale avec la souris qui explique la vue de loin ».
 *
 * Shown on the board when the end of onboarding queued it (farViewIntroStore),
 * or in dev mode with « Revoir l'intro de la vue de loin » on. Says the three
 * gestures that move the view (the wheel on the background, or Ctrl + wheel
 * anywhere; dragging the background; Ctrl + 9 / Ctrl + 0), each with its little
 * SVG animation, and that the board is now without edges. Closed by « Compris »
 * or Escape, never by a click beside it (it would be gone before it was read).
 * Default export only: SpatialCanvas loads it with lazyWithRetry.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/useI18n';
import { DEV_FLAG_FAR_VIEW_INTRO, useDevFlag, useDevMode } from '../../lib/devMode';
import { FAR_VIEW_INTRO_EVENT, doneFarViewIntro, farViewIntroPending } from './farViewIntroStore';

/** Over the board's windows and the orb's cards. */
const Z = 14500;

/** True when the person asked the system for less motion. */
function reducedMotion(): boolean {
  return typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
}

export default function FarViewIntro() {
  const { t } = useI18n();
  const devMode = useDevMode();
  const forced = useDevFlag(DEV_FLAG_FAR_VIEW_INTRO);
  const [pending, setPending] = useState(farViewIntroPending);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const onQueued = () => { setPending(farViewIntroPending()); setDismissed(false); };
    window.addEventListener(FAR_VIEW_INTRO_EVENT, onQueued);
    return () => window.removeEventListener(FAR_VIEW_INTRO_EVENT, onQueued);
  }, []);
  // The dev switch turned on again shows it again.
  useEffect(() => { if (forced) setDismissed(false); }, [forced]);

  const open = !dismissed && (pending || (devMode && forced));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { doneFarViewIntro(); setPending(false); setDismissed(true); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;
  const close = () => { doneFarViewIntro(); setPending(false); setDismissed(true); };
  const still = reducedMotion();

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: Z, background: 'rgba(6,6,10,0.62)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, animation: 'mnemoTipFade 180ms ease' }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('farView.title')}
        data-testid="far-view-intro"
        style={{
          width: 'min(560px, 94vw)', maxHeight: '92vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16,
          padding: '20px 22px', borderRadius: 16, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
          boxShadow: '0 24px 80px rgba(0,0,0,0.5)',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 17, fontWeight: 600, color: 'var(--text-primary)' }}>{t('farView.title')}</span>
          <span style={{ fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>{t('farView.body')}</span>
        </div>

        <BoardZoomPicture still={still} />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Row glyph={<WheelGlyph still={still} />} text={t('farView.wheel')} />
          <Row glyph={<DragGlyph still={still} />} text={t('farView.drag')} />
          <Row glyph={<KeysGlyph />} text={t('farView.keys')} />
        </div>

        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('farView.unlocked')}</span>

        <button
          type="button"
          onClick={close}
          style={{
            alignSelf: 'flex-end', padding: '7px 16px', borderRadius: 9, fontSize: 13, cursor: 'pointer',
            background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)',
          }}
        >
          {t('farView.ok')}
        </button>
      </div>
    </div>,
    document.body,
  );
}

function Row({ glyph, text }: { glyph: ReactNode; text: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <span style={{ flexShrink: 0, width: 34, display: 'flex', justifyContent: 'center', color: 'var(--text-secondary)' }}>{glyph}</span>
      <span style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--text-secondary)' }}>{text}</span>
    </div>
  );
}

/** A mouse whose wheel rolls down, again and again. */
function WheelGlyph({ still }: { still: boolean }) {
  return (
    <svg width={22} height={30} viewBox="0 0 22 30" aria-hidden>
      <rect x={1} y={1} width={20} height={28} rx={10} fill="none" stroke="currentColor" strokeWidth={1.4} />
      <rect x={9.5} y={6} width={3} height={6} rx={1.5} fill="var(--accent-violet, #8b7bff)">
        {!still && <animate attributeName="y" values="5;10;5" dur="1.1s" repeatCount="indefinite" />}
      </rect>
    </svg>
  );
}

/** A pointer that drags the board sideways, again and again. */
function DragGlyph({ still }: { still: boolean }) {
  return (
    <svg width={34} height={24} viewBox="0 0 34 24" aria-hidden>
      <path d="M 4 12 L 30 12 M 8 8 L 4 12 L 8 16 M 26 8 L 30 12 L 26 16" fill="none" stroke="currentColor" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" opacity={0.5} />
      <circle cx={17} cy={12} r={4} fill="var(--accent-violet, #8b7bff)">
        {!still && <animate attributeName="cx" values="11;23;11" dur="1.6s" repeatCount="indefinite" />}
      </circle>
    </svg>
  );
}

/** Two keys: Ctrl and a digit. */
function KeysGlyph() {
  return (
    <svg width={34} height={20} viewBox="0 0 34 20" aria-hidden>
      <rect x={1} y={2} width={19} height={16} rx={3} fill="none" stroke="currentColor" strokeWidth={1.2} />
      <text x={10.5} y={13.5} fontSize={6.5} textAnchor="middle" fill="currentColor">Ctrl</text>
      <rect x={23} y={2} width={10} height={16} rx={3} fill="none" stroke="currentColor" strokeWidth={1.2} />
      <text x={28} y={13.5} fontSize={7} textAnchor="middle" fill="currentColor">9</text>
    </svg>
  );
}

/**
 * The board seen near then far: three windows shrink together while the view
 * steps back, and each one's big glyph shows as its frame gets small, which is
 * what the far view does.
 */
function BoardZoomPicture({ still }: { still: boolean }) {
  const scale = still ? undefined : <animateTransform attributeName="transform" type="scale" values="1;0.55;0.55;1" keyTimes="0;0.4;0.7;1" dur="4s" repeatCount="indefinite" additive="sum" />;
  const glyphIn = still ? undefined : <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.4;0.7;1" dur="4s" repeatCount="indefinite" />;
  const textOut = still ? undefined : <animate attributeName="opacity" values="1;0;0;1" keyTimes="0;0.4;0.7;1" dur="4s" repeatCount="indefinite" />;
  const win = (x: number, y: number, glyph: string) => (
    <g transform={`translate(${x} ${y})`}>
      <rect x={-46} y={-30} width={92} height={60} rx={6} fill="var(--bg-surface)" stroke="var(--border-subtle)" />
      <g opacity={still ? 0 : 1}>
        <rect x={-38} y={-18} width={56} height={4} rx={2} fill="var(--text-muted)" opacity={0.6} />
        <rect x={-38} y={-8} width={70} height={4} rx={2} fill="var(--text-muted)" opacity={0.4} />
        <rect x={-38} y={2} width={48} height={4} rx={2} fill="var(--text-muted)" opacity={0.4} />
        {textOut}
      </g>
      <text x={0} y={10} fontSize={28} textAnchor="middle" opacity={still ? 1 : 0} fill="var(--accent-violet, #8b7bff)">{glyph}{glyphIn}</text>
    </g>
  );
  return (
    <svg viewBox="0 0 360 150" width="100%" height={150} aria-hidden style={{ borderRadius: 12, background: 'var(--voice-stage, rgba(0,0,0,0.25))' }}>
      <g transform="translate(180 75)">
        <g>
          {scale}
          {win(-110, -10, '✎')}
          {win(0, 18, '◷')}
          {win(110, -10, '✓')}
        </g>
      </g>
    </svg>
  );
}
