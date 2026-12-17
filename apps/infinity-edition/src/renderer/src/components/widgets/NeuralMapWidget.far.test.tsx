// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NeuralMapWidget — the cable of its far view (doc 59 §6.14). Without the id
 * the map never knows it is far (NeuralGraph goes far only with one), and
 * without `hasFarView` the shell paints its own glyph over the dots. Either
 * cut, the feature dies with every other test still green.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';

const shellProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));
vi.mock('./WidgetShell', () => ({
  default: (p: { children: ReactNode } & Record<string, unknown>) => {
    shellProps.last = p;
    return <div data-testid="shell">{p.children}</div>;
  },
}));
const graphProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));
vi.mock('../neural/NeuralGraph', () => ({
  default: (p: Record<string, unknown>) => {
    graphProps.last = p;
    return null;
  },
}));

import NeuralMapWidget from './NeuralMapWidget';

const props = {
  id: 'neural-map-7', initialX: 0, initialY: 0, zIndex: 1, canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
} as unknown as Parameters<typeof NeuralMapWidget>[0];

describe('NeuralMapWidget — far view cable', () => {
  it('hands the map its window id, and tells the shell the map draws its own far view, framed', () => {
    render(<NeuralMapWidget {...props} />);
    expect(graphProps.last?.widgetId).toBe('neural-map-7');
    expect(shellProps.last?.hasFarView).toBe(true);
    expect(shellProps.last?.bareFarView).toBeFalsy();
  });
});
