// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShellResizeHandles — the eight invisible grab zones around a widget
 * (four 14px corners over four 8px edges) plus the little diagonal glyph that
 * hints at the bottom-right one.
 *
 * Geometry only: each zone does nothing but hand its direction to the shell's
 * resize hook. Each carries `data-resize-dir` for the same reason a widget
 * carries `data-widget-id`: an invisible 8px div has nothing else an outside
 * observer could name it by, and "are the handles there" is a real question —
 * a rolled-up window keeps them only when it has a view of its own to size. The corners sit at zIndex 101 and the edges at 100 so a corner
 * always wins where the two overlap — a diagonal resize is the harder one to
 * hit and must not be stolen by the edge underneath.
 */
import type { ResizeDirection } from './widgetShellInteraction';

export default function WidgetShellResizeHandles({
  onResizeDown,
}: {
  onResizeDown: (e: React.PointerEvent, dir: ResizeDirection) => void;
}) {
  return (
    <>
      {/* Corners */}
      <div
        onPointerDown={(e) => onResizeDown(e, 'nw')}
        data-resize-dir="nw"
        style={{ position: 'absolute', top: 0, left: 0, width: 14, height: 14, cursor: 'nwse-resize', zIndex: 101 }}
      />
      <div
        onPointerDown={(e) => onResizeDown(e, 'ne')}
        data-resize-dir="ne"
        style={{ position: 'absolute', top: 0, right: 0, width: 14, height: 14, cursor: 'nesw-resize', zIndex: 101 }}
      />
      <div
        onPointerDown={(e) => onResizeDown(e, 'sw')}
        data-resize-dir="sw"
        style={{ position: 'absolute', bottom: 0, left: 0, width: 14, height: 14, cursor: 'nesw-resize', zIndex: 101 }}
      />
      <div
        onPointerDown={(e) => onResizeDown(e, 'se')}
        data-resize-dir="se"
        style={{ position: 'absolute', bottom: 0, right: 0, width: 14, height: 14, cursor: 'nwse-resize', zIndex: 101 }}
      />

      {/* Borders */}
      <div
        onPointerDown={(e) => onResizeDown(e, 'n')}
        data-resize-dir="n"
        style={{ position: 'absolute', top: 0, left: 14, right: 14, height: 8, cursor: 'ns-resize', zIndex: 100 }}
      />
      <div
        onPointerDown={(e) => onResizeDown(e, 's')}
        data-resize-dir="s"
        style={{ position: 'absolute', bottom: 0, left: 14, right: 14, height: 8, cursor: 'ns-resize', zIndex: 100 }}
      />
      <div
        onPointerDown={(e) => onResizeDown(e, 'w')}
        data-resize-dir="w"
        style={{ position: 'absolute', top: 14, bottom: 14, left: 0, width: 8, cursor: 'ew-resize', zIndex: 100 }}
      />
      <div
        onPointerDown={(e) => onResizeDown(e, 'e')}
        data-resize-dir="e"
        style={{ position: 'absolute', top: 14, bottom: 14, right: 0, width: 8, cursor: 'ew-resize', zIndex: 100 }}
      />

      {/* ── Resize handle indicator ───────────────────────────────────────── */}
      <div
        style={{
          position: 'absolute', bottom: 0, right: 0,
          width: 20, height: 20, pointerEvents: 'none', zIndex: 10,
          display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end',
          padding: 5,
        }}
      >
        <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
          <path d="M7 1L1 7M7 4L4 7" stroke="var(--border-active)" strokeWidth="1.2" strokeLinecap="round"/>
        </svg>
      </div>
    </>
  );
}
