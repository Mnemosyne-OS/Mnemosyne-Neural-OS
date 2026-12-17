// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DockDropZone — thin drop target rendered BETWEEN dock entries (and between
 * folder-popup rows) so items/folders can be drag-reordered.
 *
 * Layout trick: the zone's net layout size equals the visual gap it replaces
 * (`gapSize`), but its hit area is bigger (`hitSize`) thanks to negative margins
 * overlapping the neighbouring buttons. It is inert (pointer-events: none)
 * unless a relevant drag is in progress, so clicks/hovers on button edges are
 * never intercepted.
 *
 * 🪤 The zone runs ACROSS the rail's axis, so it has to know the axis: a
 * vertical zone is `width: 100%`, and left in a horizontal rail each one
 * claimed the full width and refused to shrink — the dock's buttons were pushed
 * clean out of the viewport.
 */

interface DockDropZoneProps {
  /** Insertion slot this zone represents (index in the list before removal). */
  index: number;
  /** True while a drag hovers this zone → show the accent insertion line. */
  active: boolean;
  /** True while a reorderable drag is in progress → zone becomes a live target. */
  enabled: boolean;
  /** Hit-area size in px, across the rail's axis (overlaps neighbours). */
  hitSize?: number;
  /** Net layout size in px (the visual gap between entries). */
  gapSize?: number;
  /** The rail this zone belongs to. Folder popups are always a column. */
  orientation?: 'vertical' | 'horizontal';
  onHover: (index: number) => void;
  onLeave: (index: number) => void;
  onDropAt: (e: React.DragEvent, index: number) => void;
}

export function DockDropZone({
  index, active, enabled, hitSize = 12, gapSize = 4, orientation = 'vertical',
  onHover, onLeave, onDropAt,
}: DockDropZoneProps) {
  const overlap = (hitSize - gapSize) / 2;
  const horizontal = orientation === 'horizontal';
  return (
    <div
      onDragOver={e => {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        onHover(index);
      }}
      onDragLeave={() => onLeave(index)}
      onDrop={e => {
        e.preventDefault();
        e.stopPropagation();
        onDropAt(e, index);
      }}
      style={{
        ...(horizontal
          ? { height: '100%', width: `${hitSize}px`, margin: `0 -${overlap}px` }
          : { width: '100%', height: `${hitSize}px`, margin: `-${overlap}px 0` }),
        pointerEvents: enabled ? 'auto' : 'none',
        position: 'relative', zIndex: enabled ? 1 : 'auto',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <div style={{
        ...(horizontal ? { width: '2px', height: '70%' } : { width: '70%', height: '2px' }),
        borderRadius: '1px',
        background: active ? 'var(--accent)' : 'transparent',
        boxShadow: active ? '0 0 6px var(--accent)' : 'none',
        transition: 'background 120ms ease',
      }} />
    </div>
  );
}
