// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralMapWidget — uses WidgetShell for all window management.
 */
import type { RefObject } from 'react';
import WidgetShell from './WidgetShell';
import NeuralGraph from '../neural/NeuralGraph';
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

export default function NeuralMapWidget(props: Props) {
  const { t } = useI18n();
  return (
    <WidgetShell
      {...props}
      icon="◈"
      title={t('neural.widgetTitle')}
      initW={820}
      initH={600}
      minW={480}
      minH={360}
      canMaximize={true}
      canResize={true}
      // From across the board the map is its memories as dots alone, and its
      // loops stop (neural/NeuralFar, doc 59 §6.14). Framed: a cloud of dots
      // with no frame would be paint lying on the plane.
      hasFarView
    >
      {/* The id: the distance is asked about THIS window, and a press from
          afar brings the camera to it. */}
      <NeuralGraph widgetId={props.id} />
    </WidgetShell>
  );
}
