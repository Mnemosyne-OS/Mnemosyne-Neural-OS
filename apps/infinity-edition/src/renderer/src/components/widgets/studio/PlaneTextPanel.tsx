// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PlaneTextPanel — the type of the text plane you picked.
 *
 * The words themselves are typed ON the plane, where they are read. This panel
 * carries only what cannot be shown there: the size, bold, italic, underline,
 * strike, the alignment, the colour and the face — a built-in one or any
 * family installed on this machine (doc 92 §22).
 */
import { useEffect, useMemo, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Strikethrough, Underline } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import {
  TEXT_FONTS, TEXT_MAX_SIZE, TEXT_MIN_SIZE, systemFamilyOf, systemFontStack, type PlaneText,
} from './planeText';
import { readSystemFonts, type SystemFonts } from './systemFontsCache';

export default function PlaneTextPanel({
  text, onChange, layout = 'column', opacity, onOpacity,
}: {
  text: PlaneText;
  onChange: (next: Partial<PlaneText>) => void;
  /** The plane's opacity in percent, and how to change it (doc 92 §23). Absent = no slider. */
  opacity?: number;
  onOpacity?: (percent: number) => void;
  /**
   * `bar`: one row, for the toolbar that floats over the text on the board
   * (doc 92 §22.1). `column`: the stacked form.
   */
  layout?: 'column' | 'bar';
}) {
  const bar = layout === 'bar';
  const { t } = useI18n();
  const [fonts, setFonts] = useState<SystemFonts>({ phase: 'loading' });
  const [filter, setFilter] = useState('');
  useEffect(() => {
    let alive = true;
    void readSystemFonts().then(r => { if (alive) setFonts(r); });
    return () => { alive = false; };
  }, []);

  const current = systemFamilyOf(text.font);
  const shown = useMemo(function shownImpl() {
    if (fonts.phase !== 'ready') return [];
    const q = filter.trim().toLowerCase();
    const list = q ? fonts.families.filter(f => f.toLowerCase().includes(q)) : fonts.families;
    // The family in use stays in the list, or the select would show another one.
    return current && !list.includes(current) ? [current, ...list] : list;
  }, [fonts, filter, current]);

  const toggles = [
    { key: 'bold', Icon: Bold, on: text.weight === 700, next: { weight: text.weight === 700 ? 400 : 700 } as Partial<PlaneText> },
    { key: 'italic', Icon: Italic, on: !!text.italic, next: { italic: !text.italic } },
    { key: 'underline', Icon: Underline, on: !!text.underline, next: { underline: !text.underline } },
    { key: 'strike', Icon: Strikethrough, on: !!text.strike, next: { strike: !text.strike } },
  ] as const;

  return (
    <div
      data-testid={bar ? 'text-toolbar-body' : undefined}
      style={bar
        ? { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5 }
        : { display: 'flex', flexDirection: 'column', gap: 7 }}
    >
      <label style={bar ? { ...rowStyle, order: 1 } : rowStyle}>
        {!bar && t('imageStudio.text.size')}
        <input
          type="number"
          min={TEXT_MIN_SIZE}
          max={TEXT_MAX_SIZE}
          value={text.size}
          onChange={e => onChange({ size: Number(e.target.value) })}
          aria-label={t('imageStudio.text.size')}
          style={{ ...fieldStyle, width: bar ? 54 : 66 }}
        />
      </label>

      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', ...(bar ? { order: 2 } : {}) }}>
        {toggles.map(({ key, Icon, on, next }) => (
          <button
            key={key}
            type="button"
            data-testid={`text-style-${key}`}
            onClick={() => onChange(next)}
            aria-label={t(`imageStudio.text.${key}`)}
            title={t(`imageStudio.text.${key}`)}
            aria-pressed={on}
            style={{ ...iconStyle, ...(on ? activeStyle : {}) }}
          >
            <Icon size={12} />
          </button>
        ))}
        {([
          ['left', AlignLeft],
          ['center', AlignCenter],
          ['right', AlignRight],
        ] as const).map(([how, Icon]) => (
          <button
            key={how}
            type="button"
            onClick={() => onChange({ align: how })}
            aria-label={t(`imageStudio.text.align.${how}`)}
            aria-pressed={text.align === how}
            style={{ ...iconStyle, ...(text.align === how ? activeStyle : {}) }}
          >
            <Icon size={12} />
          </button>
        ))}
        <input
          type="color"
          value={text.color}
          onChange={e => onChange({ color: e.target.value })}
          aria-label={t('imageStudio.text.color')}
          style={{ ...iconStyle, width: 28, padding: 2, cursor: 'pointer' }}
        />
        {onOpacity && opacity !== undefined && (
          <label title={t('imageStudio.adjOpacity')} style={{ ...rowStyle, gap: 4 }}>
            <input
              type="range"
              min={5}
              max={100}
              value={opacity}
              onChange={e => onOpacity(Number(e.target.value))}
              aria-label={t('imageStudio.adjOpacity')}
              style={{ width: 70 }}
            />
            <span style={{ fontVariantNumeric: 'tabular-nums', minWidth: 30 }}>{opacity}%</span>
          </label>
        )}
      </div>

      {fonts.phase === 'ready' && fonts.families.length > 12 && (
        <input
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder={t('imageStudio.text.fontSearch')}
          aria-label={t('imageStudio.text.fontSearch')}
          style={bar ? { ...fieldStyle, width: 96, order: -2 } : fieldStyle}
        />
      )}
      <select
        value={text.font}
        onChange={e => onChange({ font: e.target.value })}
        aria-label={t('imageStudio.text.typeface')}
        style={{ ...fieldStyle, fontFamily: text.font, ...(bar ? { maxWidth: 170, order: -1 } : {}) }}
      >
        <optgroup label={t('imageStudio.text.fontsBuiltIn')}>
          {TEXT_FONTS.map(f => (
            <option key={f.id} value={f.stack} style={{ fontFamily: f.stack }}>
              {t(`imageStudio.text.font.${f.id}`)}
            </option>
          ))}
        </optgroup>
        {shown.length > 0 && (
          <optgroup label={t('imageStudio.text.fontsSystem', { count: fonts.phase === 'ready' ? fonts.families.length : 0 })}>
            {shown.map(f => (
              <option key={f} value={systemFontStack(f)} style={{ fontFamily: systemFontStack(f) }}>{f}</option>
            ))}
          </optgroup>
        )}
      </select>
      {/* What the list is waiting for, or why it has only the built-in faces. */}
      {!bar && fonts.phase === 'loading' && <p style={noteStyle}>{t('imageStudio.text.fontsLoading')}</p>}
      {fonts.phase === 'failed' && (
        <p style={bar ? { ...noteStyle, order: 3, flexBasis: '100%' } : noteStyle}>{t('imageStudio.text.fontsUnavailable')}</p>
      )}

      {/* Said where the choice is made: this plane has no file, so the tools
          that need one are not going to work on it. */}
      {!bar && <p style={noteStyle}>{t('imageStudio.text.noFile')}</p>}
    </div>
  );
}

const noteStyle: React.CSSProperties = { margin: 0, fontSize: 10, lineHeight: 1.4, color: 'var(--text-muted)' };

const rowStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6,
  fontSize: 10.5, color: 'var(--text-secondary)',
};

const fieldStyle: React.CSSProperties = {
  padding: '4px 6px', borderRadius: 6, fontSize: 11,
  background: 'var(--bg-input)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)',
};

const iconStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  padding: '4px 6px', borderRadius: 6, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)',
};

const activeStyle: React.CSSProperties = {
  border: '1px solid var(--accent-violet, #7c4dff)',
  color: 'var(--accent-violet, #7c4dff)',
};
