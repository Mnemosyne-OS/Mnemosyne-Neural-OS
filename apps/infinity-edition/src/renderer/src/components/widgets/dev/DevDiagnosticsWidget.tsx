// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState } from 'react';
import { useFarView } from '../../../hooks/useFarView';
import WidgetShell, { type WidgetShellProps } from '../WidgetShell';
import { useI18n } from '../../../i18n/useI18n';
import DevDiagnosticsContent from './DevDiagnosticsContent';
import type { WidgetActivity } from '../../../lib/widgetActivity';

/**
 * As tall as the canvas allows, minus room for the title bar and the dock.
 * Measured rather than fixed: a 720p laptop and a 1440p desktop do not agree on
 * what "full height" means, and a hardcoded 820 would hang off the bottom of the
 * first one. Clamped so it stays usable at both extremes.
 */
const FULL_HEIGHT = Math.min(1000, Math.max(560, Math.round((globalThis.innerHeight || 900) - 130)));

export default function DevDiagnosticsWidget(props: Omit<WidgetShellProps, 'title' | 'icon' | 'children'>) {
  const { t } = useI18n();
  /**
   * The machine's state, lifted out of the body so the FRAME can wear it. This
   * is the one widget whose subject is the machine itself, so its window is
   * telling the truth when it glows: amber at saturation, blue while a local
   * engine works, red when the sampling itself is failing. Starts idle and only
   * ever moves on a real reading — never on "the widget is open".
   */
  const [activity, setActivity] = useState<WidgetActivity>('idle');
  // The window's own answer, handed to the body: one decision per window, not
  // one in the frame and another in what it frames.
  const far = useFarView(props.id);

  return (
    <WidgetShell
      {...props}
      icon="◇"
      title={t('devDiagnostics.title')}
      activity={activity}
      // Its body becomes a readout built for the distance; the shell must not
      // wash its glyph over it.
      hasFarView
      // Opens tall: the panel is a vertical stack (CPU + memory, per-GPU blocks,
      // Mnemosyne's network split, the process list, the status footer) and the
      // old 240px showed roughly the first card — everything below it had to be
      // discovered by scrolling a window that looked complete.
      initW={520}
      initH={FULL_HEIGHT}
      minW={400}
      minH={320}
    >
      <div style={{ display: 'flex', width: '100%', height: '100%', background: 'transparent' }}>
        <DevDiagnosticsContent onActivity={setActivity} far={far} />
      </div>
    </WidgetShell>
  );
}
