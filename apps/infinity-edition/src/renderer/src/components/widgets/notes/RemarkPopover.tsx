// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RemarkPopover — the panel of a highlight: its colour, its remark, its removal.
 *
 * It opened as a remark editor only, and that made a highlight a one-way door:
 * clicking one is how you reach it, and the panel offered no way to take it
 * off. Everything you can do to a highlight is here now, because this is where
 * clicking a highlight lands.
 *
 * A remark is a note ABOUT a passage, so it must not live inside the passage:
 * typing it into the text would change the sentence you were commenting on.
 * It rides on the highlight's `data-remark`, and this is where it is written.
 *
 * @module components/widgets/notes/RemarkPopover
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Highlighter, Trash2 } from 'lucide-react';
import { HIGHLIGHT_COLORS, HIGHLIGHT_SWATCH as SWATCH, colorOfMark, decodeAttribute, type HighlightColor } from './noteHighlights';
import { placeOverlay } from './placeOverlay';

interface RemarkPopoverProps {
  /** The highlight being annotated. */
  mark: HTMLElement;
  /** The highlight's own box, in viewport coordinates. */
  anchor: { left: number; top: number; bottom: number };
  /** Read-only when the note is not being edited. */
  readOnly?: boolean;
  /** Called with the new text (empty string removes the remark). */
  onSave: (remark: string) => void;
  /** Recolours this highlight in place. */
  onRecolor: (color: HighlightColor) => void;
  /** Takes the highlight off, keeping the text. */
  onRemoveHighlight: () => void;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function RemarkPopover({
  mark, anchor, readOnly = false, onSave, onRecolor, onRemoveHighlight, onClose, t,
}: RemarkPopoverProps) {
  const currentColor = colorOfMark(mark);
  const [value, setValue] = useState(() => decodeAttribute(mark.getAttribute('data-remark') ?? ''));
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => { areaRef.current?.focus(); }, []);

  // Measured, not estimated: the panel's height depends on its content (a
  // remark of three lines, the colour row, the buttons), and "does it fit
  // below" is a question about the real height. Laid out before paint, so the
  // panel never appears in one place and jumps to another.
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const placed = placeOverlay({
      anchor,
      panel: { width: box.width, height: box.height },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      prefer: 'below',
    });
    setPosition({ left: placed.left, top: placed.top });
  }, [anchor, value]);

  // Escape closes without writing — the same key that cancels every other
  // overlay here, and the only way out that leaves the note untouched.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      onMouseDown={e => e.stopPropagation()}
      ref={boxRef}
      style={{
        position: 'fixed',
        left: position?.left ?? anchor.left,
        top: position?.top ?? anchor.bottom + 6,
        // Hidden for the one frame it takes to measure: a panel that flashes at
        // the wrong place and then moves reads as a glitch.
        visibility: position ? 'visible' : 'hidden',
        zIndex: 400,
        width: '260px', padding: '10px', borderRadius: '10px',
        background: 'var(--bg-panel, #1c1c22)', border: '1px solid var(--border-subtle)',
        boxShadow: '0 8px 28px rgba(0,0,0,0.4)',
        display: 'flex', flexDirection: 'column', gap: '8px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <Highlighter size={11} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
        <span style={{
          flex: 1, fontSize: '9px', letterSpacing: '0.1em', textTransform: 'uppercase',
          color: 'var(--text-muted)',
        }}>
          {t('notes.remarkTitle')}
        </span>
        {!readOnly && (
          // The way OUT of a highlight, at the top of the panel that clicking a
          // highlight opens — it used to have none at all.
          <button
            onClick={onRemoveHighlight}
            title={t('notes.tooltipHighlightClear')}
            data-remark-action="remove-highlight"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '4px',
              background: 'transparent', border: '1px solid var(--border-subtle)',
              borderRadius: '6px', color: 'var(--text-muted)', cursor: 'pointer',
              padding: '3px 7px', fontSize: '10px',
            }}
          >
            {t('notes.removeHighlight')}
          </button>
        )}
      </div>

      {/* Recolour in place — the remark and the text stay where they are. */}
      {!readOnly && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
          {HIGHLIGHT_COLORS.map(color => (
            <button
              key={color}
              onClick={() => onRecolor(color)}
              title={t(`notes.highlightColors.${color}`)}
              data-remark-color={color}
              style={{
                width: '18px', height: '18px', borderRadius: '4px', cursor: 'pointer',
                background: `color-mix(in srgb, ${SWATCH[color]} ${currentColor === color ? 70 : 30}%, transparent)`,
                border: `1px solid ${currentColor === color ? SWATCH[color] : 'var(--border-subtle)'}`,
              }}
            />
          ))}
        </div>
      )}

      {readOnly ? (
        <div style={{ fontSize: '12px', lineHeight: 1.5, color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>
          {value || t('notes.remarkEmpty')}
        </div>
      ) : (
        <textarea
          ref={areaRef}
          value={value}
          onChange={e => setValue(e.target.value)}
          placeholder={t('notes.remarkPlaceholder')}
          rows={3}
          style={{
            width: '100%', boxSizing: 'border-box', resize: 'vertical',
            background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
            borderRadius: '6px', padding: '7px 8px', outline: 'none',
            color: 'var(--text-primary)', fontSize: '12px', lineHeight: 1.5,
            fontFamily: 'inherit',
          }}
        />
      )}

      {!readOnly && (
        <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', alignItems: 'center' }}>
          {mark.hasAttribute('data-remark') && (
            <button
              onClick={() => onSave('')}
              title={t('notes.remarkRemove')}
              style={{
                background: 'transparent', border: '1px solid var(--border-subtle)',
                borderRadius: '6px', color: 'var(--text-muted)', cursor: 'pointer',
                padding: '5px 8px', display: 'flex', alignItems: 'center',
              }}
            >
              <Trash2 size={12} />
            </button>
          )}
          <button
            onClick={onClose}
            style={{
              background: 'transparent', border: '1px solid var(--border-subtle)',
              borderRadius: '6px', color: 'var(--text-muted)', cursor: 'pointer',
              padding: '5px 10px', fontSize: '12px',
            }}
          >{t('notes.remarkCancel')}</button>
          <button
            onClick={() => onSave(value.trim())}
            style={{
              background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 16%, transparent)',
              border: 'none', boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--accent-violet, #7c4dff) 45%, transparent)',
              borderRadius: '6px', color: 'var(--accent-violet, #7c4dff)', cursor: 'pointer',
              padding: '5px 10px', fontSize: '12px', fontWeight: 600,
            }}
          >{t('notes.remarkSave')}</button>
        </div>
      )}
    </div>
  );
}
