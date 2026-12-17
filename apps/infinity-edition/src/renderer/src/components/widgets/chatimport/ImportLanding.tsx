// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImportLanding — the moment an import lands in memory (doc 118 §23).
 *
 * One cell per conversation that was written, laid out in time (the oldest on
 * the left). A beam sweeps across once and lights each cell as it passes, the
 * three counters roll up beside it, then the vault's name settles with the
 * sentence that says the memory now holds it. It plays ONCE, because something
 * really happened (style-cartouche §7), and it is still under
 * `prefers-reduced-motion`: the final state at once.
 *
 * A click anywhere returns to the list (style-cartouche §5).
 *
 * @module widgets/chatimport/ImportLanding
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { currentLang, useI18n } from '../../../i18n/useI18n';
import { landingCells, landingSpan, SWEEP_MS } from './landingModel';
import './importLanding.css';

export interface LandedConversation { id: string; turns: number; startedAt: string | null; endedAt: string | null }

const reducedMotion = (): boolean => {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (err) {
    console.warn('[chat-import] could not read the motion preference:', err);
    return false;
  }
};

/** A number that rolls from 0 to `to` over the sweep, then holds. */
function useRolling(to: number, still: boolean): number {
  const [value, setValue] = useState(still ? to : 0);
  useEffect(() => {
    if (still) { setValue(to); return undefined; }
    let raf = 0;
    const start = performance.now();
    // 🪤 The frame's own timestamp is not always on performance.now()'s clock
    // (it counted -11 under jsdom): one clock, read here, clamped.
    const step = () => {
      const k = Math.max(0, Math.min(1, (performance.now() - start) / SWEEP_MS));
      // Linear: the count climbs with the beam, cell by cell.
      setValue(Math.round(to * k));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, still]);
  return value;
}

export default function ImportLanding({ vaultName, conversations, messages, onClose }: {
  vaultName: string;
  conversations: readonly LandedConversation[];
  messages: number;
  onClose: () => void;
}): JSX.Element {
  const { t } = useI18n();
  const still = useMemo(reducedMotion, []);
  const { cells, rows } = useMemo(() => landingCells(conversations), [conversations]);
  const span = useMemo(() => landingSpan(conversations, currentLang()), [conversations]);
  const nConv = useRolling(conversations.length, still);
  const nMsg = useRolling(messages, still);
  const fmt = (n: number) => n.toLocaleString(currentLang());

  return (
    <div
      className={`cil${still ? ' still' : ''}`}
      data-testid="chat-import-landing"
      role="status"
      onClick={onClose}
    >
      <button
        type="button"
        className="cil-close"
        aria-label={t('chatImport.landing.back')}
        title={t('chatImport.landing.back')}
        onClick={(e) => { e.stopPropagation(); onClose(); }}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      </button>

      <div className="cil-field" style={{ '--rows': rows } as CSSProperties} aria-hidden="true">
        {cells.map(c => (
          <span
            key={c.id}
            className={`cil-cell w${c.weight}`}
            style={{ '--d': `${c.delayMs}ms` } as CSSProperties}
          />
        ))}
        <span className="cil-beam" />
      </div>

      <div className="cil-counts">
        <div className="cil-count">
          <strong data-testid="chat-import-landing-conversations">{fmt(nConv)}</strong>
          <span>{t('chatImport.landing.conversations', { n: conversations.length })}</span>
        </div>
        <div className="cil-count">
          <strong data-testid="chat-import-landing-messages">{fmt(nMsg)}</strong>
          <span>{t('chatImport.landing.messages', { n: messages })}</span>
        </div>
        {span ? (
          <div className="cil-count">
            <strong className="cil-span">{span.from === span.to ? span.from : `${span.from} → ${span.to}`}</strong>
            <span>{t('chatImport.landing.span')}</span>
          </div>
        ) : null}
      </div>

      <div className="cil-vault">
        <span className="cil-vault-name">{vaultName}</span>
        <span className="cil-vault-line">{t('chatImport.landing.inMemory')}</span>
      </div>
    </div>
  );
}
