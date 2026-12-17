// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DetachedNoteWidget — a single note, in a window of its own on the board.
 *
 * The shell around `notes/DetachedNoteContent`. It carries the note's NAME on
 * its title bar rather than a generic "Note": a board with three detached notes
 * on it is unusable if all three windows are called the same thing, and from a
 * distance the title bar is all there is to tell them apart.
 *
 * Small by default (a note is written, not arranged) and freely resizable, with
 * fullscreen available — writing at length is exactly what this window is for.
 *
 * @module widgets/DetachedNoteWidget
 */
import { useCallback, useState, type RefObject } from 'react';
import WidgetShell from './WidgetShell';
import DetachedNoteContent from './notes/DetachedNoteContent';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import type { WidgetRect } from '../../utils/snapUtils';
import type { WidgetId } from '../canvas/SpatialCanvas';

interface Props {
  id: WidgetId;
  initialX: number;
  initialY: number;
  zIndex: number;
  canvasRef: RefObject<HTMLDivElement | null>;
  others: WidgetRect[];
  onFocus: () => void;
  onClose: () => void;
  onDragEnd: (x: number, y: number) => void;
  onResizeEnd: (w: number, h: number) => void;
  onGuide: (gx: number | null, gy: number | null) => void;
  /** The note this window holds. */
  path: string;
  /**
   * The name the window opens with, carried in the detach request.
   *
   * A window that says "Note" for the half-second the file takes to read, then
   * renames itself, reads as a glitch — the sender already knows the title.
   */
  initialTitle?: string;
}

export default function DetachedNoteWidget({ path, initialTitle, ...props }: Props) {
  const [title, setTitle] = useState(initialTitle ?? path.split('/').pop()?.replace(/\.md$/i, '') ?? '');
  // Stable identity: the content component announces the title from an effect,
  // and an inline callback would make that effect run on every render.
  const onTitle = useCallback((next: string) => setTitle(next), []);

  return (
    <WidgetShell
      {...props}
      icon="✎"
      title={title}
      initW={620}
      initH={520}
      minW={320}
      minH={220}
      canMaximize={true}
      canResize={true}
      // Opaque: this is a page of text, and the canvas texture reading through
      // a paragraph is the one place it cannot be allowed to.
      opaque
    >
      <ErrorBoundary fallbackLabel={title}>
        <DetachedNoteContent path={path} widgetId={props.id} onTitle={onTitle} />
      </ErrorBoundary>
    </WidgetShell>
  );
}
