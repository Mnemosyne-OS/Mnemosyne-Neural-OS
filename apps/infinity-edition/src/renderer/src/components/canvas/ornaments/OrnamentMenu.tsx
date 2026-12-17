// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrnamentMenu — the right-click menu of an image ornament: tint, freeze,
 * straighten, remove.
 *
 * It renders through a PORTAL on document.body, and that is not a detail: the
 * ornament lives inside the canvas world plane, which is translated and scaled.
 * A transformed ancestor becomes the containing block of its fixed children, so
 * a menu rendered in place would be positioned relative to the plane and scale
 * with the zoom. The portal takes it out of that subtree; the coordinates below
 * are plain screen pixels.
 *
 * The tint is a flat colour painted over the image's opaque pixels — it
 * replaces them, it does not shade them. The hint under the swatches says so,
 * because on a multicolour sticker the result is a silhouette, not a recolour.
 *
 * 🪤 The root MUST swallow pointerdown. A portal escapes the DOM, not the REACT
 * tree: without this, every press inside the menu bubbled up to the ornament
 * chip, which calls preventDefault() to start its drag — and a preventDefault
 * on pointerdown cancels the compatibility mouse events, so `click` never
 * fired. The whole menu rendered perfectly and did nothing at all.
 */

import type { ReactNode } from 'react';
import { Lock, Unlock, RotateCcw, Trash2, Ban, Scissors, Undo2, FlipHorizontal, FlipVertical, Crop, Aperture, Sticker } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import ContextMenuShell, { menuItemStyle } from '../../ui/ContextMenuShell';

/** The background-removal knobs of an IMAGE ornament (doc 86 §17). Absent for
 *  ornaments without pixels — the entries disappear, like the tint section. */
export interface OrnamentBgControls {
  /** Still-raster source the engine accepts; an animated or vector file shows
   *  the entry disabled WITH the reason, never a silently missing feature. */
  eligible: boolean;
  busy: boolean;
  /** A previous removal is remembered — offer the way back. */
  hasOriginal: boolean;
  onRemove: () => void;
  onRestore: () => void;
  /**
   * The free editing tier (doc 88): crop to the subject, blur the background,
   * outline it like a sticker. Same matte, same wait, same undo — so they sit
   * with the cut rather than in a submenu of their own.
   */
  onEdit: (op: 'crop' | 'blur' | 'outline') => void;
}

/** Mirroring an image ornament. Absent for an ornament with no pixels to
 *  mirror (a clock, a chip) — the entries disappear, like the tint section. */
export interface OrnamentFlipControls {
  x: boolean;
  y: boolean;
  onToggle: (axis: 'x' | 'y') => void;
}

/** Fixed swatches — hex literals, the only thing the store stores (normalizeTint). */
const TINT_SWATCHES = [
  '#ffffff', '#c9c9c9', '#111111', '#e4572e',
  '#f5c518', '#4caf50', '#3b82f6', '#a855f7',
] as const;


const itemStyle = menuItemStyle;

/** Entries an inhabitant adds to its menu: nodes, or nodes built with the menu's close. */
export type MenuExtra = ReactNode | ((close: () => void) => ReactNode);

export default function OrnamentMenu({
  x, y, title, tint, bg, flip, locked, rotated, onToggleLock, onStraighten, onRemove, onClose, extra,
}: {
  x: number;
  y: number;
  title: string;
  /** Absent for an ornament that has no pixels to repaint (a clock, a chip):
   *  the whole tint section disappears rather than offering a dead control. */
  tint?: { value: string | null; onChange: (tint: string | null) => void };
  /** Absent for an ornament that has no background to cut — images only. */
  bg?: OrnamentBgControls;
  /** Absent for an ornament with nothing to mirror — images only. */
  flip?: OrnamentFlipControls;
  locked: boolean;
  rotated: boolean;
  onToggleLock: (locked: boolean) => void;
  onStraighten: () => void;
  onRemove: () => void;
  onClose: () => void;
  /** Entries this inhabitant adds for itself, under the shared ones. A
   *  function receives the menu's close, for entries that act and are done
   *  (a switch that stays open passes plain nodes). */
  extra?: MenuExtra;
}) {
  const { t } = useI18n();
  return (
    <ContextMenuShell x={x} y={y} title={title} onClose={onClose}>

      {tint && (
      <>
      <p style={{ margin: '2px 8px', fontSize: 11, color: 'var(--text-muted)' }}>
        {t('appearance.ornamentTint')}
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '0 8px 2px' }}>
        {TINT_SWATCHES.map(c => (
          <button
            key={c}
            onClick={() => tint.onChange(c)}
            title={c}
            aria-label={c}
            aria-pressed={tint.value === c}
            style={{
              width: 22, height: 22, borderRadius: 6, cursor: 'pointer',
              background: c,
              border: tint.value === c ? '2px solid var(--text-primary)' : '1px solid var(--border-subtle)',
            }}
          />
        ))}
        <label
          title={t('appearance.ornamentTintCustom')}
          style={{
            width: 22, height: 22, borderRadius: 6, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: '1px solid var(--border-subtle)',
            background: 'linear-gradient(135deg,#e4572e,#f5c518,#4caf50,#3b82f6,#a855f7)',
          }}
        >
          <input
            type="color"
            value={tint.value ?? '#ffffff'}
            onChange={e => tint.onChange(e.target.value)}
            aria-label={t('appearance.ornamentTintCustom')}
            style={{ width: 0, height: 0, opacity: 0, border: 'none', padding: 0 }}
          />
        </label>
      </div>

      <button
        role="menuitem"
        onClick={() => tint.onChange(null)}
        disabled={!tint.value}
        style={{ ...itemStyle, opacity: tint.value ? 1 : 0.45, cursor: tint.value ? 'pointer' : 'default' }}
      >
        <Ban size={13} strokeWidth={1.8} />
        {t('appearance.ornamentTintNone')}
      </button>

      <p style={{ margin: '0 8px 4px', fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.35 }}>
        {t('appearance.ornamentTintHint')}
      </p>

      <div style={{ height: 1, background: 'var(--border-subtle)', margin: '2px 6px' }} />
      </>
      )}

      <button role="menuitem" onClick={() => onToggleLock(!locked)} style={itemStyle}>
        {locked ? <Unlock size={13} strokeWidth={1.8} /> : <Lock size={13} strokeWidth={1.8} />}
        {locked ? t('appearance.ornamentUnfreeze') : t('appearance.ornamentFreeze')}
      </button>

      {rotated && (
        <button role="menuitem" onClick={onStraighten} disabled={locked} style={{ ...itemStyle, opacity: locked ? 0.45 : 1, cursor: locked ? 'default' : 'pointer' }}>
          <RotateCcw size={13} strokeWidth={1.8} />
          {t('appearance.ornamentStraighten')}
        </button>
      )}

      {/* Mirroring. Both axes always shown, never only the one you have not used:
          the pair IS the control, and a menu that hides half of itself once you
          press it reads as a bug. `aria-pressed` carries the current state,
          which the glyph alone cannot. */}
      {flip && (
        <>
          <button
            role="menuitem"
            onClick={() => flip.onToggle('x')}
            disabled={locked}
            aria-pressed={flip.x}
            style={{ ...itemStyle, opacity: locked ? 0.45 : 1, cursor: locked ? 'default' : 'pointer' }}
          >
            <FlipHorizontal size={13} strokeWidth={1.8} />
            {t('appearance.ornamentFlipH')}
          </button>
          <button
            role="menuitem"
            onClick={() => flip.onToggle('y')}
            disabled={locked}
            aria-pressed={flip.y}
            style={{ ...itemStyle, opacity: locked ? 0.45 : 1, cursor: locked ? 'default' : 'pointer' }}
          >
            <FlipVertical size={13} strokeWidth={1.8} />
            {t('appearance.ornamentFlipV')}
          </button>
        </>
      )}

      {bg && (
        <button
          role="menuitem"
          onClick={() => { onClose(); bg.onRemove(); }}
          disabled={bg.busy || !bg.eligible}
          title={bg.eligible ? t('appearance.ornamentRemoveBgHint') : t('appearance.ornamentRemoveBgUnsupported')}
          style={{ ...itemStyle, opacity: bg.busy || !bg.eligible ? 0.45 : 1, cursor: bg.busy || !bg.eligible ? 'default' : 'pointer' }}
        >
          <Scissors size={13} strokeWidth={1.8} />
          {bg.busy ? t('appearance.ornamentRemoveBgBusy') : t('appearance.ornamentRemoveBg')}
        </button>
      )}

      {/* Three ops on the matte already paid for. They GENERATE nothing: every
          pixel of the result comes from this image, which is what lets them be
          local, free, and offline. Disabled together with the cut, for the same
          reasons (busy, or a file the engine cannot read). */}
      {bg && ([
        { op: 'crop' as const, icon: <Crop size={13} strokeWidth={1.8} />, label: t('appearance.ornamentCropSubject') },
        { op: 'blur' as const, icon: <Aperture size={13} strokeWidth={1.8} />, label: t('appearance.ornamentBlurBg') },
        { op: 'outline' as const, icon: <Sticker size={13} strokeWidth={1.8} />, label: t('appearance.ornamentOutline') },
      ]).map(({ op, icon, label }) => (
        <button
          key={op}
          role="menuitem"
          onClick={() => { onClose(); bg.onEdit(op); }}
          disabled={bg.busy || !bg.eligible}
          title={bg.eligible ? t('appearance.ornamentEditHint') : t('appearance.ornamentRemoveBgUnsupported')}
          style={{ ...itemStyle, opacity: bg.busy || !bg.eligible ? 0.45 : 1, cursor: bg.busy || !bg.eligible ? 'default' : 'pointer' }}
        >
          {icon}
          {label}
        </button>
      ))}

      {bg?.hasOriginal && (
        <button
          role="menuitem"
          onClick={() => { onClose(); bg.onRestore(); }}
          disabled={bg.busy}
          style={{ ...itemStyle, opacity: bg.busy ? 0.45 : 1, cursor: bg.busy ? 'default' : 'pointer' }}
        >
          <Undo2 size={13} strokeWidth={1.8} />
          {t('appearance.ornamentRestoreBg')}
        </button>
      )}

      <button role="menuitem" onClick={onRemove} style={itemStyle}>
        <Trash2 size={13} strokeWidth={1.8} />
        {t('appearance.ornamentRemove')}
      </button>

      {/* What the inhabitant adds for itself, below the shared entries (a
          cockpit card puts its line switches here). Absent for everyone else. */}
      {extra && (
        <>
          <div style={{ height: 1, background: 'var(--border-subtle)', margin: '3px 0' }} />
          {typeof extra === 'function' ? extra(onClose) : extra}
        </>
      )}
    </ContextMenuShell>
  );
}
