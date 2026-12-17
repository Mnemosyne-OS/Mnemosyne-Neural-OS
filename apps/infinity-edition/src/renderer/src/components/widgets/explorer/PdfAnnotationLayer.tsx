// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PdfAnnotationLayer — what is drawn and written over ONE page of the PDF reader (doc 248).
 *
 * Laid over the page's picture, the same size. Without a tool it lets every pointer through
 * (the page scrolls and zooms as before). With the pen or the highlighter a stroke follows the
 * pointer and is handed up when the pointer is released; the eraser removes what it passes
 * over; the text tool places a note where the page is clicked and opens it for typing.
 *
 * Coordinates leave this layer as fractions of the page (pdfAnnotations.ts).
 *
 * @module components/widgets/explorer/PdfAnnotationLayer
 */
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  addPoint, HIGHLIGHT_OPACITY, HIGHLIGHT_WIDTH, inkCss, inkPath, newAnnotationId, NOTE_MAX, NOTE_SIZE, PEN_WIDTH,
  type InkColor, type PdfAnnotation, type PdfInk, type PdfNote, type PdfTool,
} from './pdfAnnotations';

/** The eraser's step along its way, a fraction of the page width (under its reach). */
const ERASE_STEP = 0.008;

interface Props {
  page: number;
  /** The page's height / width. */
  ratio: number;
  /** The page's width on screen, in CSS pixels. */
  widthPx: number;
  annotations: readonly PdfAnnotation[];
  tool: PdfTool | null;
  color: InkColor;
  editingId: string | null;
  placeholder: string;
  noteLabel: string;
  onAdd: (a: PdfAnnotation) => void;
  /** `gesture` names one pointer-down to pointer-up sweep: its calls make one « Undo » step. */
  onErase: (page: number, x: number, y: number, gesture: string) => void;
  onNoteText: (id: string, text: string) => void;
  onNoteDone: (id: string) => void;
  onNoteOpen: (id: string) => void;
}

export default function PdfAnnotationLayer({
  page, ratio, widthPx, annotations, tool, color, editingId, placeholder, noteLabel,
  onAdd, onErase, onNoteText, onNoteDone, onNoteOpen,
}: Props) {
  const box = useRef<HTMLDivElement | null>(null);
  const [live, setLive] = useState<PdfInk | null>(null);
  const liveRef = useRef<PdfInk | null>(null);
  /** Where the eraser last was: a fast gesture is erased along its whole way, not at its samples only. */
  const lastErase = useRef<[number, number] | null>(null);
  const gesture = useRef('');
  const eraseTo = (x: number, y: number) => {
    const from = lastErase.current ?? [x, y];
    const steps = Math.max(1, Math.ceil(Math.hypot(x - from[0], (y - from[1]) * ratio) / ERASE_STEP));
    for (let i = 1; i <= steps; i += 1) onErase(page, from[0] + ((x - from[0]) * i) / steps, from[1] + ((y - from[1]) * i) / steps, gesture.current);
    lastErase.current = [x, y];
  };
  const heightPx = widthPx * ratio;

  const at = (e: ReactPointerEvent): [number, number] | null => {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width <= 0 || r.height <= 0) return null;
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!tool || e.button !== 0) return;
    const p = at(e);
    if (!p) return;
    e.preventDefault();
    if (tool === 'text') {
      const note: PdfNote = { id: newAnnotationId(), kind: 'text', page, color, x: p[0], y: p[1], size: NOTE_SIZE, text: '' };
      onAdd(note);
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (err) {
      // An untracked pointer: the stroke still follows while over the page.
      console.warn('[PdfAnnotate] pointer not captured:', err);
    }
    if (tool === 'eraser') {
      lastErase.current = null;
      gesture.current = newAnnotationId();
      eraseTo(p[0], p[1]);
      return;
    }
    const highlight = tool === 'highlight';
    const ink: PdfInk = { id: newAnnotationId(), kind: 'ink', page, color, highlight, width: highlight ? HIGHLIGHT_WIDTH : PEN_WIDTH, points: [p[0], p[1]] };
    liveRef.current = ink;
    setLive(ink);
  };

  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!tool || (e.buttons & 1) === 0) return;
    const p = at(e);
    if (!p) return;
    if (tool === 'eraser') { eraseTo(p[0], p[1]); return; }
    const cur = liveRef.current;
    if (!cur) return;
    const points = addPoint(cur.points, p[0], p[1], ratio);
    if (points === cur.points) return;
    liveRef.current = { ...cur, points };
    setLive(liveRef.current);
  };

  const up = () => {
    lastErase.current = null;
    const cur = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (cur) onAdd(cur);
  };

  const inks = annotations.filter((a): a is PdfInk => a.kind === 'ink');
  const notes = annotations.filter((a): a is PdfNote => a.kind === 'text');
  const drawn = live ? [...inks, live] : inks;

  return (
    <div
      ref={box}
      data-testid={`pdf-layer-${page}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      style={{
        position: 'absolute', inset: 0, touchAction: tool ? 'none' : 'auto',
        pointerEvents: tool ? 'auto' : 'none',
        cursor: tool === 'text' ? 'text' : tool === 'eraser' ? 'cell' : tool ? 'crosshair' : 'default',
      }}
    >
      <svg width="100%" height="100%" viewBox={`0 0 ${widthPx} ${heightPx}`} style={{ position: 'absolute', inset: 0, overflow: 'visible' }} aria-hidden="true">
        {drawn.map((ink) => (
          <path
            key={ink.id}
            d={inkPath(ink, widthPx, heightPx)}
            fill="none"
            stroke={inkCss(ink.color)}
            strokeOpacity={ink.highlight ? HIGHLIGHT_OPACITY : 1}
            strokeWidth={Math.max(1, ink.width * widthPx)}
            strokeLinecap={ink.highlight ? 'butt' : 'round'}
            strokeLinejoin="round"
          />
        ))}
      </svg>
      {notes.map((n) => {
        const fontPx = Math.max(6, n.size * widthPx);
        const common = {
          position: 'absolute' as const, left: `${n.x * 100}%`, top: `${n.y * 100}%`, maxWidth: `${(1 - n.x) * 100}%`,
          fontSize: fontPx, lineHeight: 1.25, color: inkCss(n.color), fontFamily: 'Helvetica, Arial, sans-serif',
        };
        return editingId === n.id ? (
          <textarea
            key={n.id}
            autoFocus
            aria-label={noteLabel}
            placeholder={placeholder}
            defaultValue={n.text}
            maxLength={NOTE_MAX}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => onNoteText(n.id, e.currentTarget.value)}
            onBlur={() => onNoteDone(n.id)}
            onKeyDown={(e) => { if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) e.currentTarget.blur(); }}
            style={{
              ...common, width: `${Math.max(20, (1 - n.x) * 50)}%`, minHeight: fontPx * 1.6, padding: 0, margin: 0, resize: 'both',
              background: 'transparent', border: '1px dashed currentColor', outline: 'none', borderRadius: 2,
            }}
          />
        ) : (
          <div
            key={n.id}
            role="note"
            data-testid="pdf-note"
            onDoubleClick={() => onNoteOpen(n.id)}
            style={{ ...common, whiteSpace: 'pre-wrap', pointerEvents: tool === 'eraser' ? 'none' : 'auto' }}
          >
            {n.text}
          </div>
        );
      })}
    </div>
  );
}
