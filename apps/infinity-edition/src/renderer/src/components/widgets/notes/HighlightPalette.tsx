// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HighlightPalette — the colour row, wherever it is asked for.
 *
 * One button used to paint one yellow. A palette is not decoration here: the
 * colour IS the annotation ("read", "to check", "I disagree"), which is what
 * makes a second pass over a long note possible at all.
 *
 * Two placements, one component: a dropdown under the toolbar's highlighter,
 * and a bubble that follows the selection. The second is how anyone actually
 * highlights — you select the words, and the colours are THERE. Behind a grey
 * pen among twenty grey pens, the feature might as well not exist.
 *
 * @module components/widgets/notes/HighlightPalette
 */
import type React from 'react';
import { Eraser, MessageSquarePlus } from 'lucide-react';
import { HIGHLIGHT_COLORS, HIGHLIGHT_SWATCH as SWATCH, type HighlightColor } from './noteHighlights';

interface HighlightPaletteProps {
  onPick: (color: HighlightColor) => void;
  onClear: () => void;
  onRemark: () => void;
  /** Where to sit: under the toolbar button, or floating at the selection. */
  placement?: React.CSSProperties;
  t: (key: string, params?: Record<string, string | number>) => string;
}

const DROPDOWN_PLACEMENT: React.CSSProperties = { position: 'absolute', top: '100%', left: 0, marginTop: '4px' };

export default function HighlightPalette({
  onPick, onClear, onRemark, placement = DROPDOWN_PLACEMENT, t,
}: HighlightPaletteProps) {
  return (
    <div
      // mousedown must not reach the document, or the editor loses the selection
      // this palette exists to paint.
      onMouseDown={e => e.preventDefault()}
      style={{
        ...placement,
        zIndex: 200,
        display: 'flex', alignItems: 'center', gap: '4px', padding: '5px 6px',
        background: 'var(--bg-panel, #1c1c22)', border: '1px solid var(--border-subtle)',
        borderRadius: '8px', boxShadow: '0 6px 20px rgba(0,0,0,0.35)',
      }}
    >
      {HIGHLIGHT_COLORS.map(color => (
        <button
          key={color}
          onMouseDown={() => onPick(color)}
          title={t(`notes.highlightColors.${color}`)}
          aria-label={t(`notes.highlightColors.${color}`)}
          data-highlight-color={color}
          style={{
            width: '18px', height: '18px', borderRadius: '4px', cursor: 'pointer',
            background: `color-mix(in srgb, ${SWATCH[color]} 55%, transparent)`,
            border: `1px solid ${SWATCH[color]}`,
          }}
        />
      ))}
      <span style={{ width: '1px', height: '16px', background: 'var(--border-subtle)', margin: '0 2px' }} />
      <button onMouseDown={onRemark} className="toolbar-btn" title={t('notes.tooltipRemark')} data-highlight-action="remark">
        <MessageSquarePlus size={14} />
      </button>
      <button onMouseDown={onClear} className="toolbar-btn" title={t('notes.tooltipHighlightClear')} data-highlight-action="clear">
        <Eraser size={14} />
      </button>
    </div>
  );
}
