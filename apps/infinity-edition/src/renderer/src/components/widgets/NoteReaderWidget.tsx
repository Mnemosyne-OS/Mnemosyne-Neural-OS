// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteReaderWidget — a note you are reading, not a note you are writing.
 *
 * The shell around `notes/NoteReader`. It is the sibling of
 * DetachedNoteWidget and deliberately not the same window: that one is an
 * editor that saves, this one never writes. Following a `.md` link from a chat
 * reply or a captured page opens this; opening the Notes application is a
 * separate, deliberate act, offered by one button inside.
 *
 * Smaller than the editor, because reading a reference is a shorter visit than
 * writing one, and still resizable and maximisable — some notes are long.
 *
 * @module widgets/NoteReaderWidget
 */
import { type RefObject } from 'react';
import WidgetShell from './WidgetShell';
import NoteReader from './notes/NoteReader';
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
  /** The note this window shows. */
  path: string;
  /**
   * The name the window opens with, when the sender already knew it. Without
   * it the file name stands in — never a generic "Note", because a board with
   * three of these on it is unusable if they are all called the same thing.
   */
  initialTitle?: string;
}

export default function NoteReaderWidget({ path, initialTitle, ...props }: Props) {
  const title = initialTitle || path.split(/[\\/]/).pop()?.replace(/\.mdx?$/i, '') || 'Note';

  return (
    <WidgetShell
      {...props}
      icon="📖"
      title={title}
      initW={560}
      initH={480}
      minW={300}
      minH={200}
      canMaximize={true}
      canResize={true}
      // Opaque for the same reason as the editor: this is a page of text, and
      // the canvas texture reading through a paragraph is the one place it
      // cannot be allowed to.
      opaque
    >
      <ErrorBoundary fallbackLabel={title}>
        <NoteReader path={path} initialTitle={initialTitle} />
      </ErrorBoundary>
    </WidgetShell>
  );
}
