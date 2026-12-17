// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NotesWidget — Wraps the NotesAppContent inside the drag-and-resize canvas WidgetShell.
 */
import type { RefObject } from 'react';
import WidgetShell from './WidgetShell';
import NotesAppContent from './NotesAppContent';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { useI18n } from '../../i18n/useI18n';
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
}

export default function NotesWidget(props: Props) {
  const { t } = useI18n();
  return (
    <WidgetShell
      {...props}
      icon="✎"
      title={t('notes.widgetTitle')}
      initW={960}
      initH={700}
      minW={400}
      minH={300}
      canMaximize={true}
      canResize={true}
      // From across the board the tree, the tabs and the editor are all a few
      // pixels tall. The window becomes the note it is on plus the five most
      // recently written — see notes/NotesFar.
      hasFarView
      // And it drops its frame with them: the badge and each button carry their
      // own surface, so nothing is left lying on the plane.
      bareFarView
    >
      <ErrorBoundary fallbackLabel="Sovereign Notes">
        {/* The id, not just the props spread: the distance layout has to ask
            whether THIS window is the one being looked at, and name it when it
            asks the camera to come. */}
        <NotesAppContent isStandalone={false} widgetId={props.id} />
      </ErrorBoundary>
    </WidgetShell>
  );
}
