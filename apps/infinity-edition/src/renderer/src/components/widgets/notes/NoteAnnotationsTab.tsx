// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteAnnotationsTab — every highlight of the note, and what you said about it.
 *
 * Annotating a long note is only half the gesture: the other half is reading
 * your annotations back without walking the whole text again. This panel is
 * that second half — the passages you marked, grouped nowhere and listed in
 * reading order, filterable by colour, each one a click away from its place in
 * the text.
 *
 * It reads the MARKDOWN, not the rendered editor: what it lists is what the
 * file holds.
 *
 * @module components/widgets/notes/NoteAnnotationsTab
 */
import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { HIGHLIGHT_COLORS, HIGHLIGHT_SWATCH as SWATCH, extractHighlights, type HighlightColor } from './noteHighlights';

/** Remembers "don't ask me again" across sessions — the user's answer, kept. */
const SKIP_CONFIRM_KEY = 'mnemo:notes_annotation_delete_skip_confirm';

interface NoteAnnotationsTabProps {
  /** The note's source. */
  markdown: string;
  /** Scrolls the editor to the n-th highlight of the note (reading order). */
  scrollToHighlight: (index: number, text: string) => void;
  /** Removes the n-th highlight of the note, and the remark with it. */
  removeHighlightAt: (index: number, text: string) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/** Markdown emphasis stripped, so a passage reads as text in a 11px list. */
function plainText(md: string): string {
  return md
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/<[^>]+>/g, '')
    .trim();
}

export default function NoteAnnotationsTab({
  markdown, scrollToHighlight, removeHighlightAt, t,
}: NoteAnnotationsTabProps) {
  const [filter, setFilter] = useState<HighlightColor | null>(null);
  /** The row asking "sure?" right now — the confirmation lives IN the list. */
  const [confirming, setConfirming] = useState<number | null>(null);
  const [skipConfirm, setSkipConfirm] = useState<boolean>(() => {
    try { return localStorage.getItem(SKIP_CONFIRM_KEY) === 'true'; } catch { return false; }
  });

  /** Deleting is not undoable here, so it asks once — until told not to. */
  const requestRemove = (index: number, text: string) => {
    if (skipConfirm) { removeHighlightAt(index, text); return; }
    setConfirming(index);
  };

  const confirmRemove = (index: number, text: string, dontAskAgain: boolean) => {
    if (dontAskAgain) {
      setSkipConfirm(true);
      try { localStorage.setItem(SKIP_CONFIRM_KEY, 'true'); } catch (err) {
        console.warn('[NoteAnnotations] could not persist the confirmation choice:', err);
      }
    }
    setConfirming(null);
    removeHighlightAt(index, text);
  };

  const all = useMemo(() => extractHighlights(markdown), [markdown]);
  const counts = useMemo(() => {
    const byColor = {} as Record<HighlightColor, number>;
    for (const color of HIGHLIGHT_COLORS) byColor[color] = 0;
    for (const h of all) byColor[h.color]++;
    return byColor;
  }, [all]);
  // Rows keep their index in the FULL list even while a colour is filtered in:
  // that index is what identifies the passage in the document, and counting
  // inside the filtered subset pointed at the wrong one.
  const shown = all
    .map((highlight, index) => ({ highlight, index }))
    .filter(({ highlight }) => !filter || highlight.color === filter);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{
        fontSize: '11px', color: 'var(--text-secondary)', fontWeight: 600,
        textTransform: 'uppercase', letterSpacing: '0.05em',
        borderBottom: '1px solid rgba(255,255,255,0.05)',
        paddingBottom: '4px', marginBottom: '4px',
      }}>
        {t('notes.tabAnnotations')}
      </div>

      {/* Colour filter — only the colours actually used, so the row does not
          advertise five buckets over a note that has one. */}
      {all.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap', marginBottom: '4px' }}>
          {HIGHLIGHT_COLORS.filter(c => counts[c] > 0).map(color => {
            const active = filter === color;
            return (
              <button
                key={color}
                onClick={() => setFilter(active ? null : color)}
                title={t(`notes.highlightColors.${color}`)}
                data-annotation-filter={color}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '4px',
                  padding: '2px 6px', borderRadius: '10px', cursor: 'pointer',
                  fontSize: '9px', fontVariantNumeric: 'tabular-nums',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  background: active
                    ? `color-mix(in srgb, ${SWATCH[color]} 26%, transparent)`
                    : 'transparent',
                  border: `1px solid ${active ? SWATCH[color] : 'var(--border-subtle)'}`,
                }}
              >
                <span style={{
                  width: '7px', height: '7px', borderRadius: '50%',
                  background: SWATCH[color], flexShrink: 0,
                }} />
                {counts[color]}
              </button>
            );
          })}
        </div>
      )}

      {all.length === 0 && (
        <span style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
          {t('notes.noAnnotations')}
        </span>
      )}

      {shown.map(({ highlight: h, index }) => (
        <div
          key={`${h.offset}-${index}`}
          data-annotation-entry={index}
          style={{
            display: 'flex', flexDirection: 'column',
            borderRadius: '6px', background: 'var(--bg-void)',
            border: `1px solid ${confirming === index ? 'var(--accent-danger-border, rgba(220,80,80,0.45))' : 'var(--border-subtle)'}`,
          }}
        >
          <div style={{ display: 'flex', gap: '7px', padding: '6px 7px' }}>
            <span style={{
              width: '3px', borderRadius: '2px', flexShrink: 0,
              background: SWATCH[h.color],
            }} />
            <span
              onClick={() => scrollToHighlight(index, plainText(h.text))}
              data-annotation-row={index}
              style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0, cursor: 'pointer' }}
            >
              <span style={{
                fontSize: '11px', lineHeight: 1.45, color: 'var(--text-secondary)',
                display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}>
                {plainText(h.text)}
              </span>
              {h.remark && (
                // The remark is the reason the passage is marked — it reads first
                // in weight, even though it comes second in the row.
                <span style={{
                  fontSize: '11px', lineHeight: 1.45, color: 'var(--text-primary)',
                  whiteSpace: 'pre-wrap',
                }}>
                  {h.remark}
                </span>
              )}
            </span>
            <button
              onClick={() => requestRemove(index, plainText(h.text))}
              title={t('notes.removeAnnotation')}
              aria-label={t('notes.removeAnnotation')}
              data-annotation-delete={index}
              style={{
                alignSelf: 'flex-start', background: 'transparent', border: 'none',
                cursor: 'pointer', color: 'var(--text-muted)', padding: '1px',
                display: 'flex', flexShrink: 0,
              }}
            >
              <X size={11} />
            </button>
          </div>

          {/* The confirmation happens HERE, in the row it is about: a dialog in
              front of the note would hide the very passage being removed. */}
          {confirming === index && (
            <ConfirmStrip
              hasRemark={Boolean(h.remark)}
              onCancel={() => setConfirming(null)}
              onConfirm={dontAskAgain => confirmRemove(index, plainText(h.text), dontAskAgain)}
              t={t}
            />
          )}
        </div>
      ))}
    </div>
  );
}

interface ConfirmStripProps {
  hasRemark: boolean;
  onCancel: () => void;
  onConfirm: (dontAskAgain: boolean) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

/**
 * The "sure?" line inside a row — with the option to stop being asked.
 *
 * Removing an annotation cannot be undone from here, so it asks. Once. The
 * checkbox is the answer to being asked every time, and it is remembered: a
 * confirmation you cannot switch off is a click tax, not a safeguard.
 */
function ConfirmStrip({ hasRemark, onCancel, onConfirm, t }: ConfirmStripProps) {
  const [dontAskAgain, setDontAskAgain] = useState(false);
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: '6px',
      padding: '7px', borderTop: '1px solid var(--border-subtle)',
    }}>
      <span style={{ fontSize: '10.5px', lineHeight: 1.4, color: 'var(--text-secondary)' }}>
        {hasRemark ? t('notes.removeAnnotationAskRemark') : t('notes.removeAnnotationAsk')}
      </span>
      <label style={{
        display: 'flex', alignItems: 'center', gap: '6px',
        fontSize: '10px', color: 'var(--text-muted)', cursor: 'pointer',
      }}>
        <input
          type="checkbox"
          checked={dontAskAgain}
          onChange={e => setDontAskAgain(e.target.checked)}
          data-annotation-dont-ask="1"
          style={{ cursor: 'pointer', width: '12px', height: '12px' }}
        />
        {t('notes.dontAskAgain')}
      </label>
      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
        <button
          onClick={onCancel}
          data-annotation-cancel="1"
          style={{
            background: 'transparent', border: '1px solid var(--border-subtle)',
            borderRadius: '5px', color: 'var(--text-muted)', cursor: 'pointer',
            padding: '3px 9px', fontSize: '10.5px',
          }}
        >{t('notes.remarkCancel')}</button>
        <button
          onClick={() => onConfirm(dontAskAgain)}
          data-annotation-confirm="1"
          style={{
            background: 'var(--accent-danger-bg, rgba(220,80,80,0.12))',
            border: '1px solid var(--accent-danger-border, rgba(220,80,80,0.35))',
            borderRadius: '5px', color: 'var(--accent-danger-text, hsla(0,70%,68%,1))',
            cursor: 'pointer', padding: '3px 9px', fontSize: '10.5px', fontWeight: 600,
          }}
        >{t('notes.removeHighlight')}</button>
      </div>
    </div>
  );
}
