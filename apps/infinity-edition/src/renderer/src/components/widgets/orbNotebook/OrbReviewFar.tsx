// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbReviewFar — the voice-command review read from across the board
 * (doc 207 §11.8, doc 59 §6).
 *
 * Up close the window is a list to label. From afar it answers one question,
 * live: what happened to the sentence just said to the orb. The last turn is
 * large (the sentence, what the orb did, what the model read and whether the
 * sentence joined the list); the few before it sit under it, one line each.
 *
 * The feed is lib/orbReviewLive, filled by the orb as it routes; the model's
 * verdict lands on its turn when main answers. App theme only (skill
 * style-cartouche §0). One unit drives every size, like the logs far view.
 */
import { useEffect, useRef, useState } from 'react';
import { liveTurns, subscribeLiveTurns, type LiveTurn } from '../../../lib/orbReviewLive';
import { orbWords, reviewWords, type LiveT as T } from './orbNotebookModel';

/** Tone of the model's phrase: the accent when listed, muted otherwise, danger on a failure. */
function reviewColor(turn: LiveTurn): string {
  const r = turn.review;
  if (r?.state === 'read' && r.flagged) return 'var(--accent-obsidian-text)';
  if (r?.state === 'failed') return 'var(--accent-danger-text)';
  return 'var(--text-secondary)';
}

export default function OrbReviewFar({ enabled, needsDownload = false, threshold, t }: {
  /** null until main's status has answered. */
  enabled: boolean | null;
  /** On, but no model installed to read with (orbNotebookModel `needsDownload`): never shown as a green « on ». */
  needsDownload?: boolean;
  /** The listing threshold, 0-1. */
  threshold: number;
  t: T;
}) {
  const [turns, setTurns] = useState<readonly LiveTurn[]>(liveTurns);
  useEffect(() => subscribeLiveTurns(() => setTurns(liveTurns())), []);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const unit = Math.max(22, Math.min(80, Math.min(box.h * 0.12, box.w * 0.06) || 48));
  const pct = Math.round(threshold * 100);
  const [last, ...earlier] = turns;

  return (
    <div ref={rootRef} style={{ ...rootStyle, gap: unit * 0.35 }} data-testid="orb-review-far">
      <span style={{
        ...labelStyle, fontSize: Math.max(10, unit * 0.26),
        color: needsDownload ? 'var(--accent-warning-text)' : enabled ? 'var(--accent-success-text)' : 'var(--text-muted)',
      }}>
        {enabled === null ? '—' : needsDownload ? t('orbNotebook.live.needsDownload') : enabled ? t('orbNotebook.on') : t('orbNotebook.off')}
      </span>

      {!last && (
        <p style={{ margin: 0, fontSize: Math.max(12, unit * 0.36), color: 'var(--text-secondary)', lineHeight: 1.35 }}>
          {t('orbNotebook.live.waiting')}
        </p>
      )}

      {last && (
        <div style={{ ...cardStyle, padding: unit * 0.35, gap: unit * 0.16 }} data-testid="orb-review-far-last">
          <span style={{ ...labelStyle, fontSize: Math.max(10, unit * 0.22) }}>
            {t('orbNotebook.live.latest')} · {new Date(last.at).toLocaleTimeString()}
          </span>
          <span style={{
            fontSize: Math.max(14, unit * 0.62), lineHeight: 1.25, fontWeight: 600, color: 'var(--text-primary)',
            display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-word',
          }}>
            {t('orbNotebook.quoted', { text: last.text })}
          </span>
          <span style={{ fontSize: Math.max(12, unit * 0.36), color: 'var(--text-secondary)' }}>
            {t('orbNotebook.live.orb', { what: orbWords(last, t) })}
          </span>
          {last.review?.state === 'read' && (
            <span style={{ fontSize: Math.max(12, unit * 0.36), color: 'var(--text-secondary)' }}>
              {t('orbNotebook.live.model', { kind: t(`orbNotebook.kind.${last.review.kind}`), pct: Math.round(last.review.confidence * 100), ms: last.review.ms })}
            </span>
          )}
          {last.review && (
            <span style={{ fontSize: Math.max(12, unit * 0.4), fontWeight: 600, color: reviewColor(last) }}>
              {reviewWords(last, t, pct)}
            </span>
          )}
        </div>
      )}

      {earlier.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: unit * 0.14, minHeight: 0 }}>
          <span style={{ ...labelStyle, fontSize: Math.max(10, unit * 0.2) }}>{t('orbNotebook.live.earlier')}</span>
          {earlier.map((turn) => (
            <div key={turn.id} style={{ display: 'flex', gap: unit * 0.2, alignItems: 'baseline', minWidth: 0, fontSize: Math.max(11, unit * 0.28) }}>
              <span style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                {new Date(turn.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
              <span style={{ color: 'var(--text-primary)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {t('orbNotebook.quoted', { text: turn.text })}
              </span>
              <span style={{ color: reviewColor(turn), flexShrink: 0, maxWidth: '45%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {reviewWords(turn, t, pct) ?? orbWords(turn, t)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const rootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', justifyContent: 'flex-start',
  flex: 1, minHeight: 0, height: '100%', padding: '16px', overflow: 'hidden',
};

const cardStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', flexShrink: 0,
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 12,
};

const labelStyle: React.CSSProperties = {
  color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em',
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 0,
};
