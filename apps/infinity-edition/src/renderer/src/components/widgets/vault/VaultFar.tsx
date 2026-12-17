// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultFar — the vault window as read, and USED, from across the board.
 *
 * Up close the Pad is a grid of square tiles with counts, weights, watched
 * folders and a slide-over panel. None of that survives the distance. From over
 * there the window is a switch with three positions (field call 2026-08-29):
 *
 *   1. **which vault is answering** — the big selector, wearing the state;
 *   2. **all of them** — one button back to full attention everywhere;
 *   3. **make a new one** — the act done often enough to deserve the third.
 *
 * ## Why targets and not a list
 *
 * The first cut drew the vaults as rows, and the verdict was immediate: « c'est
 * illisible de loin ». It could not be otherwise — a row that fits ten of
 * itself in the window is 3 screen px tall at 40% zoom. So the window holds
 * three targets and nothing else, with the type scaled off the box: the
 * selector across the top, and the two acts sharing the row under it. Two rows
 * rather than three, because the vertical space is worth more to the thing you
 * READ than to the two you press — and a half-width button is still far bigger
 * than anything the near view has.
 *
 * 🚨 The list of vaults lives in a menu **portalled out of the canvas**, which
 * is what makes it readable: everything inside the plane is painted at the
 * board's zoom, and the portal is not in the plane. Same trick as the create
 * dialog, which is why that button works from out here too.
 *
 * ## What clicking a vault DOES
 *
 * It sets the attention: that vault to 100, every other to 0. It does not open
 * the settings panel — « je le selec et terminé ». The panel is where one vault
 * is configured; this is the switch that decides where an answer comes from.
 *
 * 🚨 The selector NAMES the state rather than assuming it, and the rule for
 * that lives in `vaultFarModel` — a hand-tuned mix is neither "all" nor a solo
 * vault, and claiming one of the two would be the interface lying about the
 * retrieval scope.
 *
 * ## The rules it follows (WalletFar, which this is modelled on)
 *
 * - **The frame moves inward** (`bareFarView`), each control carries its own
 *   surface; **8pt grid**; **tokens only**, never a hex; never `opacity` on
 *   text — it multiplies the token's own alpha and drops the contrast.
 * - A count nobody has measured renders `—`, never `0`.
 *
 * @module widgets/vault/VaultFar
 */
import { memo, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { withAlpha } from '../vaultTileUtils';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import {
  attentionState, countText, orderForFar, selectorLabel,
  type VaultFarItem,
} from './vaultFarModel';

export interface VaultFarProps {
  items: VaultFarItem[];
  /** vaultId → attention (0–100). Missing = 100, the Pad's own default. */
  weights: Record<string, number>;
  /** The tree has not answered yet: say nothing about how many there are. */
  loading: boolean;
  /**
   * Whether there is anywhere to create a vault (a configured workspace).
   * False renders NO button: a control that leads nowhere is worse than none.
   */
  canCreate: boolean;
  onCreate: () => void;
  /** This vault to 100, every other to 0. */
  onSolo: (id: string) => void;
  /** Every vault back to full attention. */
  onAll: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** Menu width in SCREEN px — it is portalled out of the plane, so this is real. */
const MENU_W = 260;
/** Tallest the menu may get, and how far it stays from the screen edges. */
const MENU_MAX_H = 360;
const SCREEN_MARGIN = 12;

function VaultFar({
  items, weights, loading, canCreate, onCreate, onSolo, onAll, t,
}: VaultFarProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pickerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [menuAt, setMenuAt] = useState<{ left: number; top: number } | null>(null);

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
   * the same rule the wallet and the diagnostics panel use, so two windows side
   * by side at the same distance read at the same scale.
   */
  const unit = Math.max(22, Math.min(72, Math.min(box.h * 0.17, box.w * 0.24) || 48));
  const pad = unit >= 40 ? 14 : 8;

  const ordered = orderForFar(items);
  const state = attentionState(ordered, weights);
  const label = selectorLabel(state, ordered, loading);
  const shown = label.kind === 'vault' ? label.vault : null;
  const empty = ordered.length === 0;
  const allActive = state.kind === 'all';

  /** Anchored to the button in SCREEN coordinates: the menu is not in the plane. */
  const placeMenu = useCallback(() => {
    const el = pickerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // Opens under the control, flipped above it when there is no room below —
    // a menu that runs off the bottom of the screen is a menu with no items.
    const below = r.bottom + 6;
    const maxH = Math.min(MENU_MAX_H, window.innerHeight - SCREEN_MARGIN * 2);
    const top = below + maxH > window.innerHeight ? Math.max(SCREEN_MARGIN, r.top - maxH - 6) : below;
    const left = Math.max(SCREEN_MARGIN, Math.min(r.left, window.innerWidth - MENU_W - SCREEN_MARGIN));
    setMenuAt({ left, top });
  }, []);

  const closeMenu = useCallback(() => setMenuAt(null), []);
  useDismissOnOutside(!!menuAt, closeMenu, [menuRef, pickerRef]);

  useEffect(() => {
    if (!menuAt) return;
    // The board can move under an open menu (a camera trip, a wheel): keep it
    // glued to the control rather than leaving it floating where it opened.
    window.addEventListener('resize', placeMenu);
    window.addEventListener('scroll', placeMenu, true);
    return () => {
      window.removeEventListener('resize', placeMenu);
      window.removeEventListener('scroll', placeMenu, true);
    };
  }, [menuAt, placeMenu]);

  const nameSize = Math.max(13, Math.round(unit * 0.5));
  const labelSize = Math.max(9, Math.round(unit * 0.19));
  const actionFont = Math.max(11, Math.round(unit * 0.34));

  return (
    <div ref={rootRef} style={{ ...rootStyle, gap: pad, padding: pad }} data-testid="vault-far">
      {/* ── Which vault is answering ──────────────────────────────────────── */}
      <button
        ref={pickerRef}
        type="button"
        data-testid="vault-far-picker"
        disabled={empty}
        aria-haspopup="listbox"
        aria-expanded={menuAt ? 'true' : 'false'}
        onClick={() => (menuAt ? closeMenu() : placeMenu())}
        style={{
          ...controlStyle,
          flex: '1.2 1 0',
          // Centred: the badge is the thing to read, and content hugging one
          // edge reads as a row in a list from across the board.
          alignItems: 'center', textAlign: 'center',
          position: 'relative',
          gap: Math.round(unit * 0.12),
          padding: pad,
          cursor: empty ? 'default' : 'pointer',
        }}
      >
        <span style={{ ...labelStyle, fontSize: labelSize }}>{t('vaultWidget.ragAttention')}</span>

        {/* ── The badge ──────────────────────────────────────────────────
            The name in full, on the vault's OWN colour: from across the board
            the colour arrives before the reading does, and it is the same one
            its tile and its panel wear — so it identifies the same thing in
            all three places.

            A state ("mixed", "all muted") is not a vault and gets no colour:
            it describes the dial, and dressing it as a place would have the
            board claim somewhere that does not exist. The two cases come from
            `selectorLabel` as different shapes, so this cannot go wrong here. */}
        <span
          data-testid="vault-far-badge"
          style={{
            maxWidth: '100%',
            padding: `${Math.round(unit * 0.12)}px ${Math.round(unit * 0.3)}px`,
            borderRadius: 999,
            background: shown ? withAlpha(shown.accent, 0.16) : 'transparent',
            boxShadow: shown ? `inset 0 0 0 1px ${withAlpha(shown.accent, 0.5)}` : 'none',
            color: shown ? shown.accent : 'var(--text-secondary)',
            fontSize: nameSize, fontWeight: 700, lineHeight: 1.1,
            letterSpacing: '-0.01em',
            // The name IN FULL: it wraps rather than being cut, because a name
            // clipped to three letters is the very thing this badge exists to
            // stop happening.
            overflowWrap: 'anywhere',
          }}
        >
          {label.kind === 'vault' ? label.vault.name : t(label.key)}
        </span>

        {shown && (
          <span
            title={shown.count === null ? t('vaultWidget.far.notCounted') : undefined}
            style={{
              fontFamily: 'var(--font-mono, ui-monospace, monospace)',
              fontVariantNumeric: 'tabular-nums',
              fontSize: Math.max(9, Math.round(unit * 0.22)),
              fontWeight: 600,
              color: 'var(--text-muted)',
            }}
          >
            {countText(shown.count)}
          </span>
        )}

        {/* Out of the flow, so the badge is centred on the CONTROL rather than
            on what is left of it beside the chevron. */}
        {!empty && (
          <span aria-hidden="true" style={{
            position: 'absolute', right: Math.round(pad * 0.6), top: '50%',
            transform: 'translateY(-50%)',
            fontSize: Math.max(10, Math.round(unit * 0.28)),
            lineHeight: 1,
            color: 'var(--text-muted)',
          }}>▾</span>
        )}
      </button>

      {/* ── The two secondary acts, side by side ──────────────────────────
          One row rather than two, so the selector above keeps the height: two
          half-width targets are still far bigger than anything the near view
          has, and the vertical space is worth more to the thing you read. */}
      <div style={{ display: 'flex', flex: '1 1 0', minHeight: 0, gap: pad, width: '100%' }}>
        {/* Carries the state as well as the act: when every vault is already at
            full attention this is what is ON, not a suggestion. */}
        <ActionButton
          testId="vault-far-all"
          onClick={onAll}
          disabled={empty}
          pressed={allActive}
          accented={allActive}
          title={t('vaultWidget.far.all')}
          glyph={allActive ? '◉' : '◎'}
          glyphSize={Math.max(12, Math.round(unit * 0.4))}
          label={t('vaultWidget.far.allShort')}
          fontSize={actionFont}
          pad={pad}
        />

        {/* The dialog it opens is a PORTAL over the app, so it comes up at
            screen size and stays readable however far the board is. */}
        {canCreate && (
          <ActionButton
            testId="vault-far-create"
            onClick={onCreate}
            accented
            title={t('vaultWidget.far.create')}
            glyph="+"
            glyphSize={Math.max(14, Math.round(unit * 0.48))}
            label={t('vaultWidget.far.createShort')}
            fontSize={actionFont}
            pad={pad}
          />
        )}
      </div>

      {/* ── The vaults, at SCREEN size ────────────────────────────────────
          Portalled to the body on purpose: anything rendered inside the plane
          is painted at the board's zoom, and at 40% a menu row is three pixels
          tall. Out here it is the same menu you would get standing next to the
          window. */}
      {menuAt && createPortal(
        <div
          ref={menuRef}
          data-testid="vault-far-menu"
          role="listbox"
          style={{
            position: 'fixed', left: menuAt.left, top: menuAt.top,
            width: MENU_W, maxHeight: Math.min(MENU_MAX_H, window.innerHeight - SCREEN_MARGIN * 2),
            overflowY: 'auto', zIndex: 12000,
            display: 'flex', flexDirection: 'column', gap: 2,
            padding: 8, borderRadius: 10,
            background: 'var(--bg-panel)',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-widget)',
            fontFamily: 'var(--font-family)',
          }}
        >
          {ordered.map(item => (
            <MenuRow
              key={item.id}
              item={item}
              here={shown?.id === item.id}
              onPick={id => { closeMenu(); onSolo(id); }}
              notCountedTitle={t('vaultWidget.far.notCounted')}
            />
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * 🚨 Memoised, and every prop it takes is stable by construction up in
 * VaultWidget (`useMemo` for the items, `useCallback` for the three actions,
 * `t` memoised by useI18n). The Pad polls RAM, per-vault footprints and spine
 * stats on three different cadences, and each poll re-renders the widget —
 * without this, the distance view repainted its badge and its menu on every
 * one of them. Adding a prop here means giving it a stable identity up there,
 * or this memo quietly stops doing anything.
 */
export default memo(VaultFar);

/**
 * One of the two half-width acts. They differ by a glyph, a word and whether
 * they wear the accent; everything else was duplicated twelve lines at a time.
 */
function ActionButton({
  testId, onClick, disabled = false, pressed, accented, title, glyph, glyphSize, label, fontSize, pad,
}: {
  testId: string;
  onClick: () => void;
  disabled?: boolean;
  /** Only for a button that carries a STATE — a plain act has none. */
  pressed?: boolean;
  accented: boolean;
  title: string;
  glyph: string;
  glyphSize: number;
  label: string;
  fontSize: number;
  pad: number;
}): ReactNode {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      title={title}
      style={{
        ...controlStyle,
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        gap: Math.round(pad / 2),
        padding: pad,
        cursor: disabled ? 'default' : 'pointer',
        background: accented
          ? 'color-mix(in srgb, var(--accent-violet) 15%, transparent)'
          : 'var(--bg-panel)',
        boxShadow: accented
          ? 'inset 0 0 0 2px color-mix(in srgb, var(--accent-violet) 45%, transparent)'
          : 'inset 0 0 0 1px var(--border-subtle)',
        color: accented ? 'var(--accent-violet)' : 'var(--text-secondary)',
        fontSize,
        fontWeight: 700,
        lineHeight: 1.1,
      }}
    >
      <span aria-hidden="true" style={{ fontSize: glyphSize, lineHeight: 1 }}>{glyph}</span>
      <span style={labelClip}>{label}</span>
    </button>
  );
}

/** One vault in the screen-size menu, wearing the colour of the badge it sets. */
function MenuRow({
  item, here, onPick, notCountedTitle,
}: {
  item: VaultFarItem;
  here: boolean;
  onPick: (id: string) => void;
  notCountedTitle: string;
}): ReactNode {
  return (
    <button
      type="button"
      role="option"
      aria-selected={here}
      data-testid={`vault-far-option-${item.id}`}
      onClick={() => onPick(item.id)}
      style={{
        display: 'flex', alignItems: 'center', gap: 8,
        padding: '8px 10px', borderRadius: 8,
        background: here ? withAlpha(item.accent, 0.14) : 'transparent',
        border: 'none', cursor: 'pointer', textAlign: 'left',
        fontFamily: 'inherit',
      }}
    >
      {/* The colour of the badge this row will produce — the menu entry and the
          state it sets are one thing. */}
      <span aria-hidden="true" style={{
        width: 8, height: 8, borderRadius: '50%', flex: '0 0 auto',
        background: item.accent,
        boxShadow: here ? `0 0 0 3px ${withAlpha(item.accent, 0.25)}` : 'none',
      }} />
      <span style={{
        flex: 1, minWidth: 0,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        fontSize: 13, fontWeight: here ? 700 : 500,
        color: here ? item.accent : 'var(--text-primary)',
      }}>
        {item.name}
      </span>
      <span
        title={item.count === null ? notCountedTitle : undefined}
        style={{
          flex: '0 0 auto',
          fontFamily: 'var(--font-mono, ui-monospace, monospace)',
          fontVariantNumeric: 'tabular-nums',
          fontSize: 11, fontWeight: 600,
          color: item.count === null ? 'var(--text-muted)' : 'var(--text-secondary)',
        }}
      >
        {countText(item.count)}
      </span>
    </button>
  );
}

const rootStyle: CSSProperties = {
  display: 'flex', flexDirection: 'column', justifyContent: 'center',
  width: '100%', height: '100%',
  boxSizing: 'border-box', overflow: 'hidden',
  // Transparent by design: the shell has dropped its own frame, and a second
  // surface here would put the box straight back.
  background: 'transparent',
  fontFamily: 'var(--font-family)',
};

/**
 * Each control carries its own surface and grows with the window.
 *
 * `flex: 1` on all of them, so the targets share the height instead of sitting
 * as small shapes in the middle of it — the whole point of the redraw after
 * « c'est illisible de loin ».
 */
const controlStyle: CSSProperties = {
  display: 'flex', flexDirection: 'column', justifyContent: 'center',
  alignItems: 'flex-start', gap: 2,
  flex: '1 1 0', minHeight: 0, width: '100%',
  boxSizing: 'border-box',
  background: 'var(--bg-panel)',
  border: 'none',
  boxShadow: 'inset 0 0 0 1px var(--border-subtle)',
  borderRadius: 10,
  fontFamily: 'var(--font-family)',
};

/**
 * A half-width button's word. It shortens with an ellipsis rather than pushing
 * its glyph out of the button — a label that overflows takes the icon with it.
 */
const labelClip: CSSProperties = {
  minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
};

const labelStyle: CSSProperties = {
  fontFamily: 'var(--font-mono, ui-monospace, monospace)',
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
  color: 'var(--text-muted)',
  fontWeight: 600,
  lineHeight: 1.2,
};
