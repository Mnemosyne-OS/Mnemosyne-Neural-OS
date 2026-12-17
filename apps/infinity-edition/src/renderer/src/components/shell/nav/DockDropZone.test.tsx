// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DockDropZone.test.tsx — the drop zone runs ACROSS the rail, whichever way the
 * rail runs.
 *
 * The bug: the zone was `width: 100%` with `flexShrink: 0`, which is right in a
 * column and catastrophic in a row — every zone claimed the full width of the
 * rail and refused to give it back, pushing the dock's buttons clean out of the
 * viewport. A horizontal rail showed an empty bar.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { DockDropZone } from './DockDropZone';

afterEach(() => { cleanup(); });

function zone(orientation: 'vertical' | 'horizontal') {
  const { container } = render(
    <DockDropZone
      index={0}
      orientation={orientation}
      active={false}
      enabled={false}
      onHover={() => {}}
      onLeave={() => {}}
      onDropAt={() => {}}
    />,
  );
  return container.firstElementChild as HTMLElement;
}

describe('DockDropZone', () => {
  it('spans the width of a COLUMN rail', () => {
    const el = zone('vertical');
    expect(el.style.width).toBe('100%');
    expect(el.style.height).toBe('12px');
  });

  it('spans the height of a ROW rail, and takes only its own width', () => {
    const el = zone('horizontal');
    expect(el.style.height).toBe('100%');
    expect(el.style.width).toBe('12px');
  });

  it('overlaps its neighbours along the rail axis, never across it', () => {
    expect(zone('vertical').style.margin).toBe('-4px 0px');
    expect(zone('horizontal').style.margin).toBe('0px -4px');
  });
});
