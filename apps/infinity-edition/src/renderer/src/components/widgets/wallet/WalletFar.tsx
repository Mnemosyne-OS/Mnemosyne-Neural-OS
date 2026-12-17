// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WalletFar — the wallet as read from across the board.
 *
 * The full view is an account page: identity, licence, chain address, buttons.
 * None of that survives distance, and none of it is what you glance at a wallet
 * for. From here the question is money, in three parts — what is left, what the
 * last thing cost, what today has cost so far — plus one line saying whether
 * this wallet is licensed at all.
 *
 * ## Why the window frame goes and the cards arrive
 *
 * A window drawn around a readout is a box around a box. But a readout with no
 * frame at all is text lying on the plane, unreadable the moment a sticker
 * passes under it. So the frame moves INWARD: the shell goes transparent
 * (`bareFarView`) and each figure carries its own surface, sized and spaced to
 * be read rather than to fill the window. That is the whole design decision.
 *
 * ## The rules it follows
 *
 * - **8pt grid.** Every gap and padding is 8, 16 or 24, and the gap BETWEEN
 *   cards is at least twice the gap inside one — that ratio is what makes the
 *   grouping legible without drawing lines between them.
 * - **One focal point.** The remaining credit, and nothing else, is display
 *   size. The two costs are a group, in one card, because they are the same
 *   level; splitting them into two cards would claim three focal points.
 * - **Three type levels, no more:** the figure, the row values, the labels.
 * - **The machine voice is monospace.** Money is the machine talking, and
 *   tabular figures stop the number jittering as it changes.
 * - **Tokens only, never a hex.** This canvas has a light and a dark theme and
 *   a user-chosen panel colour; a literal here would be right in one of them.
 *   And never `opacity` on text — it multiplies the token's own alpha and
 *   quietly drops the contrast under the floor.
 *
 * Every figure comes from walletFarFigures, which owns the rule that keeps this
 * honest: an unknown cost renders "—", never 0. At this size that matters more,
 * because a big confident "$0.00" is the number nobody zooms in to verify.
 *
 * @module widgets/wallet/WalletFar
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { figureText, type Figure } from './walletFarFigures';
import { BuyLicenseButton } from './BuyLicenseButton';
import { AddCreditModal } from './AddCreditModal';
import { useCreditPurchaseIntent } from '../../../lib/creditPurchaseIntent';
import { CallHistorySheet } from './CallHistorySheet';
import type { LicenseUiState } from './walletShared';

export interface WalletFarProps {
  remaining: Figure;
  lastCall: Figure;
  today: Figure;
  /** Grant ceiling, for the bar under the remaining figure. null = no grant. */
  grantedUsdMicro: number | null;
  license: LicenseUiState;
  t: (key: string) => string;
}

/** Below this share of the grant the bar stops being reassuring. */
const LOW_CREDIT_PCT = 15;

export default function WalletFar({
  remaining, lastCall, today, grantedUsdMicro, license, t,
}: WalletFarProps) {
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

  /*
   * One unit drives the type, taken from whichever dimension runs out first —
   * the same rule the diagnostics panel uses, so two windows side by side at
   * the same distance read at the same scale. The sub-sizes below are ratio
   * steps off it (×0.62, ×0.34, ×0.24), which is the type scale expressed
   * relatively: a resizable window cannot hold fixed points and stay in its box.
   */
  const unit = Math.max(22, Math.min(76, Math.min(box.h * 0.17, box.w * 0.22) || 52));
  /** The add-credit sheet, opened from the row below. Self-contained. */
  const [addingCredit, setAddingCredit] = useState(false);
  // The chat's « Buy credits » door after a credit refusal (lib/creditPurchaseIntent).
  useCreditPurchaseIntent(() => setAddingCredit(true));
  /** The per-call cost sheet, opened by pressing the costs card. */
  const [showingHistory, setShowingHistory] = useState(false);
  // Stable, so the sheet's Escape listener is not re-armed on every render.
  const closeHistory = useCallback(() => setShowingHistory(false), []);
  /** Spacing stays on the grid: a cramped window steps down, never in between. */
  const pad = unit >= 44 ? 16 : 8;
  const groupGap = pad * 2;

  const left = remaining.kind === 'value' ? remaining.usdMicro : null;
  const pct = left !== null && grantedUsdMicro && grantedUsdMicro > 0
    ? Math.max(0, Math.min(100, (left / grantedUsdMicro) * 100))
    : null;

  return (
    <div ref={rootRef} style={{ ...rootStyle, gap: groupGap, padding: pad }} data-testid="wallet-far">
      <LicenseChip state={license} unit={unit} t={t} />

      {/* ── The one thing worth reading from across the board ─────────────── */}
      <section style={{ ...cardStyle, padding: pad, gap: Math.round(pad / 2), position: 'relative' }}>
        {/* ── Adding credit, as a note stuck on the balance ──────────────────
            Small on purpose. Topping up is a thing you do when you decide to,
            not a call to action competing with the number it sits on — and the
            only control here that should nag is the licence.

            The rotation and the overhang are the whole metaphor: a tag stuck ON
            the card rather than a control cut out of it. It is also this
            widget's one stop-motion signature, which the design language asks
            product UI to keep so the brand survives the move to real software.
            Form carries it, not colour: the tokens that LOOK like a sticky note
            are the warning ones, and spending a caution colour on "+$" would
            teach the eye the wrong thing. */}
        <button
          type="button"
          onClick={() => setAddingCredit(true)}
          title={t('wallet.far.addCredit')}
          aria-label={t('wallet.far.addCredit')}
          style={{
            position: 'absolute',
            top: -Math.round(pad / 2),
            right: -Math.round(pad / 4),
            transform: 'rotate(-4deg)',
            padding: `${Math.round(unit * 0.08)}px ${Math.round(unit * 0.12)}px`,
            borderRadius: 3,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-surface)',
            boxShadow: 'var(--shadow-widget)',
            color: 'var(--text-secondary)',
            fontFamily: 'var(--font-mono, ui-monospace, monospace)',
            fontSize: Math.max(9, Math.round(unit * 0.24)),
            fontWeight: 700,
            lineHeight: 1,
            cursor: 'pointer',
            transition: 'transform var(--duration-fast, 150ms) var(--ease-out, ease), border-color var(--duration-fast, 150ms) var(--ease-out, ease)',
          }}
          onMouseEnter={e => {
            e.currentTarget.style.transform = 'rotate(-1deg)';
            e.currentTarget.style.borderColor = 'var(--border-active)';
          }}
          onMouseLeave={e => {
            e.currentTarget.style.transform = 'rotate(-4deg)';
            e.currentTarget.style.borderColor = 'var(--border-subtle)';
          }}
        >
          +$
        </button>
        <div style={{
          fontFamily: 'var(--font-mono, ui-monospace, monospace)',
          fontSize: unit,
          lineHeight: 1.05,
          fontWeight: 700,
          fontVariantNumeric: 'tabular-nums',
          letterSpacing: '-0.02em',
          color: remaining.kind === 'value' ? 'var(--text-primary)' : 'var(--text-muted)',
        }}>
          {figureText(remaining)}
        </div>
        <div style={{ ...labelStyle, fontSize: Math.max(9, unit * 0.24) }}>
          {t('wallet.far.remaining')}
        </div>
        {/* Never a bar without a grant to measure against: an empty gauge reads
            as "spent", which is the opposite of "does not apply to you". */}
        {pct !== null && (
          <div style={{
            height: 4, borderRadius: 999, marginTop: Math.round(pad / 2),
            background: 'var(--border-subtle)', overflow: 'hidden',
          }}>
            <div style={{
              width: `${pct}%`, height: '100%', borderRadius: 999,
              background: pct < LOW_CREDIT_PCT ? 'var(--accent-error-text)' : 'var(--accent-success-text)',
              transition: 'width var(--duration-normal, 240ms) var(--ease-out, ease)',
            }} />
          </div>
        )}
      </section>

      {/* ── What it is costing. One card: they are the same level ───────────
          Pressing it asks "made of what?", and the sheet answers call by call.
          Still the card (a `section`), acting as a button: role, focus and
          Enter/Space, so the keyboard reaches it like the pointer does. */}
      <section
        role="button"
        tabIndex={0}
        onClick={() => setShowingHistory(true)}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShowingHistory(true); }
        }}
        title={t('wallet.far.openHistory')}
        aria-label={t('wallet.far.openHistory')}
        data-testid="wallet-far-costs"
        style={{
          ...cardStyle, padding: pad, gap: Math.round(pad / 2), cursor: 'pointer',
          transition: 'border-color var(--duration-fast, 150ms) var(--ease-out, ease)',
        }}
        onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--border-active)'; }}
        onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border-subtle)'; }}
      >
        <CostRow label={t('wallet.far.lastCall')} figure={lastCall} unit={unit} />
        <div style={{ height: 1, background: 'var(--border-subtle)' }} />
        <CostRow label={t('wallet.far.today')} figure={today} unit={unit} />
      </section>

      {/* ── The one control allowed to nag ────────────────────────────────
          Full width, and only here: a dashboard someone glances at all day is
          exactly where a missing licence should be mildly irritating. Adding
          credit does NOT get this treatment — it is the note above.

          BuyLicenseButton renders NOTHING when the gate advertises no offer,
          which keeps this honest with no thought here: an offer that does not
          exist must never become a button that leads nowhere. */}
      {license === 'inactive' && (
        <div style={{ flex: '0 0 auto' }}>
          <BuyLicenseButton
            compact
            fontPx={Math.max(9, Math.round(unit * 0.24))}
            // Over the app, not inside this window: the confirmation is taller
            // than the distant wallet and expanding in place pushed it out
            // through its own bottom edge.
            presentation="sheet"
          />
        </div>
      )}

      {addingCredit && <AddCreditModal onClose={() => setAddingCredit(false)} t={t} />}
      {showingHistory && <CallHistorySheet onClose={closeHistory} />}
    </div>
  );
}

/**
 * The licence, in one line.
 *
 * Licensed is a STATUS — a dot and a word, deliberately quiet, because a
 * licence that works is not news. "Checking" says checking: neither verdict is
 * true yet, and claiming one for a second is how a verdict gets misread.
 *
 * Unlicensed says **degraded mode**, and that phrasing is deliberate on two
 * counts. It is meant to itch — "no licence" is a fact about paperwork,
 * "degraded" is a fact about YOUR app, and only the second makes anyone ask
 * what they are missing. And it is TRUE, which is the only reason it is
 * allowed: without a licence `feature.customFaces`, `hub.launch` and
 * `hub.install` refuse (faceHandlers, pluginHandlers). The local voice is free
 * since 2026-10-29 and local OCR since 2026-12-03. The tooltip names the
 * refusals and says the rest works —
 * a scare that overstated itself would be a pressure tactic, and it would be
 * found out the first time someone checked.
 *
 * ⚠️ That sentence is hand-written and the gates are not. Add a gate, update
 * `wallet.far.degradedWhat` — a list that silently falls behind the code is the
 * fabricated value this codebase spends its time hunting, wearing a friendly face.
 */
function LicenseChip({ state, unit, t }: { state: LicenseUiState; unit: number; t: (k: string) => string }) {
  const tone = state === 'active'
    ? { dot: 'var(--accent-success-text)', text: 'var(--text-muted)', border: 'transparent' }
    : state === 'inactive'
      ? { dot: 'var(--accent-warning-text)', text: 'var(--accent-warning-text)', border: 'var(--accent-warning-border)' }
      : { dot: 'var(--text-muted)', text: 'var(--text-muted)', border: 'transparent' };
  const label = state === 'active' ? t('wallet.licenseLifetime')
    : state === 'inactive' ? t('wallet.far.degraded')
      : t('wallet.licenseChecking');

  return (
    <div
      title={state === 'inactive' ? t('wallet.far.degradedWhat') : undefined}
      style={{
      display: 'inline-flex', alignItems: 'center', gap: 8,
      alignSelf: 'flex-start', flex: '0 0 auto',
      padding: state === 'inactive' ? '4px 8px' : 0,
      borderRadius: 8,
      border: `1px solid ${tone.border}`,
      background: state === 'inactive' ? 'var(--accent-warning-bg)' : 'transparent',
    }}>
      <span style={{
        width: 6, height: 6, borderRadius: '50%',
        background: tone.dot, flex: '0 0 auto',
      }} />
      <span style={{ ...labelStyle, color: tone.text, fontSize: Math.max(9, unit * 0.2) }}>
        {label}
      </span>
    </div>
  );
}

function CostRow({ label, figure, unit }: { label: string; figure: Figure; unit: number }) {
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 16 }}>
      <span style={{ ...labelStyle, fontSize: Math.max(9, unit * 0.2) }}>{label}</span>
      <span style={{
        fontFamily: 'var(--font-mono, ui-monospace, monospace)',
        fontSize: Math.max(11, unit * 0.34),
        fontWeight: 600,
        fontVariantNumeric: 'tabular-nums',
        // Muted, not faded: `opacity` here would multiply the token's own alpha
        // and take an already-quiet grey under the contrast floor.
        color: figure.kind === 'value' ? 'var(--text-secondary)' : 'var(--text-muted)',
      }}>
        {figureText(figure)}
      </span>
    </div>
  );
}

const rootStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', justifyContent: 'center',
  width: '100%', height: '100%',
  boxSizing: 'border-box', overflow: 'hidden',
  // Transparent by design: the shell has dropped its own frame, and a second
  // surface here would put the box straight back.
  background: 'transparent',
  fontFamily: 'var(--font-family)',
};

/**
 * The surface each figure sits on. `--bg-panel` carries the user's own panel
 * colour AND its alpha, so the plane still shows through — the card reads as
 * placed on the board rather than cut out of it, and the text keeps a
 * background that does not depend on what happens to be underneath.
 */
const cardStyle: React.CSSProperties = {
  display: 'flex', flexDirection: 'column',
  flex: '0 0 auto',
  background: 'var(--bg-panel)',
  border: '1px solid var(--border-subtle)',
  borderRadius: 8,
  boxShadow: 'var(--shadow-widget)',
};

const labelStyle: React.CSSProperties = {
  fontFamily: 'var(--font-mono, ui-monospace, monospace)',
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
  color: 'var(--text-muted)',
  fontWeight: 600,
  lineHeight: 1.2,
};
