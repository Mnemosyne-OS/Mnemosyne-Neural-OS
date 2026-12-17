// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsWidget — Settings as a floating, draggable canvas window.
 *
 * Lets the user tweak model / theme / language / shortcuts without leaving the
 * spatial OS. Wraps the shared SettingsContent in the universal WidgetShell.
 */
import { useRef, type RefObject } from 'react';
import WidgetShell from './WidgetShell';
import SettingsContent, { type SettingsLeaveRequest } from '../settings/SettingsContent';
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
  onModeChange?: (mode: 'normal' | 'mini' | 'max') => void;
  onReset?: () => void;
}

export default function SettingsWidget({ onReset, ...props }: Props) {
  const { t } = useI18n();
  // The ✕ is WidgetShell's; the question about unsaved changes is the panel's.
  const leaveRef = useRef<SettingsLeaveRequest | null>(null);
  return (
    <WidgetShell
      {...props}
      icon="⚙"
      title={t('nav.settings')}
      initW={1120}
      // A ceiling to aim for, not a size: `fitOnOpen` clamps it to the canvas
      // height. 2000 meant "as tall as the canvas allows", which on a big screen
      // opened a wall of a panel — and on a zoomed-in plane, one whose bottom
      // fell off the viewport with nothing left to scroll (the content fits the
      // widget; it is the WIDGET that no longer fits the screen). 860 opens a
      // panel that fits anywhere; it is NOT tall enough for the whole section
      // rail (about eight entries sat under the fold, audit SH-02 of
      // 2026-11-14): the rail's list scrolls on its own, with a fade while it
      // goes on, and Reset stays at its foot. Whatever the user resizes it to
      // is what reopens (widgetGeometryStore).
      initH={860}
      minW={460}
      minH={360}
      canMaximize={true}
      canResize={true}
      /* Settings is consulted and closed, not arranged: its FIRST open docks
         right at a height that fits. After that, the size you left it at wins. */
      fitOnOpen
      beforeClose={(proceed) => (leaveRef.current ? leaveRef.current(proceed) : proceed())}
    >
      <SettingsContent onReset={onReset} leaveRequestRef={leaveRef} />
    </WidgetShell>
  );
}
