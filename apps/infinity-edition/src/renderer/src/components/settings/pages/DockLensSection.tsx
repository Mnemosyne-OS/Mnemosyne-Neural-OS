// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DockLensSection — Settings › Appearance › Style, under the icon packs in the
 * Icons card: how the menu's icons react under the pointer (doc 59 §8.1) and
 * where they sit along the rail (§8.3). It moved there from the Board tab on
 * 2026-11-17: it is about the icons, so it sits with the icons.
 *
 * Three motions (none, magnify, elastic), two effects on top (blur, halo),
 * three alignments (start, centre, end), and a strip of real menu buttons
 * under them to try the choice on: the same NavButton, the same lens and the
 * same spacers as the rail, so what is hovered here is what the rail will do.
 */
import {
  AlignHorizontalJustifyCenter, AlignHorizontalJustifyEnd, AlignHorizontalJustifyStart,
  AlignVerticalJustifyCenter, AlignVerticalJustifyEnd, AlignVerticalJustifyStart, type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import {
  DOCK_ALIGNS, DOCK_LENS_MOTIONS, setDockLensPrefs, useDockLensPrefs, useReducedMotion,
  type DockAlign, type DockLensMotion,
} from '../../shell/nav/dockLensPrefs';
import { dockSpacerStyles } from '../../shell/nav/dockAlign';
import { isVerticalNav, useNavSide } from '../../../theme/useNavSide';
import { useDockLens } from '../../shell/nav/useDockLens';
import { LENS_RAIL_BAND_PX } from '../../shell/nav/dockLens';
import { NavButton } from '../../shell/nav/NavButton';
import { DEFAULT_DOCK_CONFIG, type DockItem } from '../../../lib/dockConfig';
import { renderItemIcon, useIconPack } from '../../../theme/iconPacks';
import { ChosenMark } from './appearance/ChosenMark';
import { CHOSEN_BORDER, CHOSEN_FILL } from './appearance/chosenStyle';

const MOTION_KEYS: Record<DockLensMotion, string> = {
  off: 'appearance.dockLensOff',
  smooth: 'appearance.dockLensSmooth',
  elastic: 'appearance.dockLensElastic',
};

/**
 * The alignment chips, an icon each (style-cartouche §3), the word in the
 * tooltip. A rail docked on a side is a column: its start is the top, and the
 * chips say so.
 */
const ALIGN_CHIPS: Record<'row' | 'column', Record<DockAlign, { Icon: LucideIcon; labelKey: string }>> = {
  row: {
    start: { Icon: AlignHorizontalJustifyStart, labelKey: 'appearance.dockAlignLeft' },
    center: { Icon: AlignHorizontalJustifyCenter, labelKey: 'appearance.dockAlignCenter' },
    end: { Icon: AlignHorizontalJustifyEnd, labelKey: 'appearance.dockAlignRight' },
  },
  column: {
    start: { Icon: AlignVerticalJustifyStart, labelKey: 'appearance.dockAlignTop' },
    center: { Icon: AlignVerticalJustifyCenter, labelKey: 'appearance.dockAlignCenter' },
    end: { Icon: AlignVerticalJustifyEnd, labelKey: 'appearance.dockAlignBottom' },
  },
};

const rowLabel: React.CSSProperties = { fontSize: 12, color: 'var(--text-secondary)' };
/** Effect and position side by side: the effect group takes the room it needs, the position the rest. */
const GROUPS: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: '12px 32px', alignItems: 'flex-start' };
const GROUP: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 };
const CHIP_ROW: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 };
/** A hairline between the motions and the effects laid on top of them. */
const CHIP_DIVIDER: React.CSSProperties = { width: 1, height: 20, background: 'var(--border-subtle)', margin: '0 2px' };

const EFFECTS = [
  { id: 'blur', labelKey: 'appearance.dockLensBlur' },
  { id: 'halo', labelKey: 'appearance.dockLensHalo' },
] as const;

/** The first icons of the default menu: enough for the swell to read as a wave. */
const PREVIEW_ITEMS: DockItem[] = DEFAULT_DOCK_CONFIG.entries
  .flatMap(e => (e.kind === 'item' ? [e.item] : []))
  .slice(0, 9);

const noop = (): void => {};

/** The strip's border, on each of its two long sides. */
const PREVIEW_BORDER_PX = 1;

function chipStyle(active: boolean, disabled = false): React.CSSProperties {
  return {
    display: 'inline-flex', alignItems: 'center', gap: 6,
    padding: '6px 12px', borderRadius: 8, fontSize: 12,
    cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1,
    background: active ? CHOSEN_FILL : 'var(--bg-surface)',
    border: `1px solid ${active ? CHOSEN_BORDER : 'var(--border-subtle)'}`,
    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
  };
}

/** The card's content: motion, effects, alignment, and the strip to try them on. */
export default function DockLensSection() {
  const { t } = useI18n();
  const { pack } = useIconPack();
  const { side } = useNavSide();
  const alignChips = ALIGN_CHIPS[isVerticalNav(side) ? 'column' : 'row'];
  const prefs = useDockLensPrefs();
  // The strip is a short row of its own, so it centres on itself (offset 0).
  const spacers = dockSpacerStyles(prefs.align, 0);
  const reducedMotion = useReducedMotion();
  const off = prefs.motion === 'off';
  const lens = useDockLens({
    vertical: false,
    enabled: !off && !reducedMotion,
    motion: prefs.motion === 'elastic' ? 'elastic' : 'smooth',
    blur: prefs.blur,
    halo: prefs.halo,
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* The two choices side by side where the card is wide, stacked on a
          narrow one: one line of chips each, the card's width used (field
          2026-11-17: four short rows left half the card empty). */}
      <div data-testid="dock-lens-groups" style={GROUPS}>
      <div style={GROUP}>
      <div style={rowLabel}>{t('appearance.dockLensTitle')}</div>
      <div style={CHIP_ROW}>
      <div role="radiogroup" aria-label={t('appearance.dockLensTitle')} style={CHIP_ROW}>
        {DOCK_LENS_MOTIONS.map(m => {
          const active = prefs.motion === m;
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`dock-lens-motion-${m}`}
              onClick={() => setDockLensPrefs({ motion: m })}
              style={chipStyle(active)}
            >
              {active && <ChosenMark inline />}
              {t(MOTION_KEYS[m] as Parameters<typeof t>[0])}
            </button>
          );
        })}
      </div>

      <div aria-hidden style={CHIP_DIVIDER} />
      <div style={CHIP_ROW}>
        {EFFECTS.map(effect => {
          const active = prefs[effect.id] && !off;
          return (
            <button
              key={effect.id}
              type="button"
              aria-pressed={active}
              disabled={off}
              data-testid={`dock-lens-effect-${effect.id}`}
              onClick={() => setDockLensPrefs({ [effect.id]: !prefs[effect.id] })}
              style={chipStyle(active, off)}
            >
              {active && <ChosenMark inline />}
              {t(effect.labelKey)}
            </button>
          );
        })}
      </div>
      </div>
      </div>

      <div style={GROUP}>
      <div style={rowLabel}>{t('appearance.dockAlignTitle')}</div>
      <div role="radiogroup" aria-label={t('appearance.dockAlignTitle')} style={CHIP_ROW}>
        {DOCK_ALIGNS.map(a => {
          const active = prefs.align === a;
          const { Icon, labelKey } = alignChips[a];
          const label = t(labelKey as Parameters<typeof t>[0]);
          return (
            <button
              key={a}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={label}
              title={label}
              data-testid={`dock-align-${a}`}
              onClick={() => setDockLensPrefs({ align: a })}
              style={chipStyle(active)}
            >
              {active && <ChosenMark inline />}
              <Icon size={16} />
            </button>
          );
        })}
      </div>
      </div>
      </div>

      {/* The rail in miniature: same height, same buttons, same lens, same spacers. */}
      <div
        ref={lens.ref}
        role="group"
        aria-label={t('appearance.dockLensPreview')}
        data-testid="dock-lens-preview"
        onPointerMove={lens.onPointerMove}
        onPointerLeave={lens.onPointerLeave}
        style={{
          display: 'flex', alignItems: 'center', gap: 4,
          // The rail's own band inside the two border lines: a 52 px strip
          // left 50 inside them, and the elastic swell was cut there.
          height: LENS_RAIL_BAND_PX + 2 * PREVIEW_BORDER_PX, padding: '0 12px', maxWidth: '100%', overflow: 'hidden',
          background: 'var(--nav-bg)', borderWidth: PREVIEW_BORDER_PX, borderStyle: 'solid', borderColor: 'var(--border-subtle)', borderRadius: 10,
        }}
      >
        {/* A slot that never shrinks: a narrow card (375 px) would otherwise
            squeeze the 36 px buttons, as a short side rail does. The strip
            cuts what does not fit instead. */}
        {spacers.lead && <div aria-hidden style={spacers.lead} />}
        {PREVIEW_ITEMS.map(item => (
          <div key={item.id} style={{ display: 'flex', flexShrink: 0 }}>
            <NavButton
              icon={renderItemIcon(item, pack)}
              label={item.label}
              isActive={false}
              onClick={noop}
              lens
              // A row, wherever the rail is docked: a bubble opening sideways
              // would cover the next icons. And these do nothing: no Tab stop.
              tooltipSide="auto-y"
              tabIndex={-1}
            />
          </div>
        ))}
        {spacers.trail && <div aria-hidden style={spacers.trail} />}
      </div>
    </div>
  );
}
