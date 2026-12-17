// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Doc 287: a cartridge's frame loads on its OWN origin, and only after the
 * one-time copy of its old shared storage has ended. A cartridge that read its
 * settings first would find them missing and write fresh ones. Same mount as
 * PluginWidget.loadingClock.test.tsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import { createRef } from 'react';
import { PluginWidget } from './PluginWidget';
import { resetDevServerLeasesForTests } from '../../lib/devServerLease';
import { __resetOriginCopy } from '../../lib/cartridgeOriginCopy';
import { mockMnemo } from '../../../../test/setup';
import { cartridgeOrigin } from '../../../../shared/plugins/cartridgeOrigin';

beforeEach(() => { resetDevServerLeasesForTests(); __resetOriginCopy(); });
afterEach(() => {
  cleanup();
  resetDevServerLeasesForTests();
  mockMnemo.cartridgeOrigin.prepareCopy.mockReset().mockResolvedValue({ success: true, data: { needed: false } });
});

const mount = (entrypointUrl: string) => render(
  <PluginWidget
    id={'plugin-@x/deck-main' as never}
    pluginId="@x/deck" pluginName="Deck" widgetName="main"
    entrypointUrl={entrypointUrl}
    initialX={0} initialY={0} zIndex={1}
    canvasRef={createRef<HTMLDivElement>()} others={[]}
    onClose={vi.fn()} onFocus={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
  />,
);

describe('a cartridge frame and its storage copy', () => {
  it('does not exist until the copy has ended, then loads', async () => {
    let answer: (v: unknown) => void = () => {};
    mockMnemo.cartridgeOrigin.prepareCopy.mockReturnValue(new Promise((r) => { answer = r; }));
    let view!: ReturnType<typeof mount>;
    await act(async () => { view = mount(`${cartridgeOrigin('@x/deck')}/index.html`); });
    expect(view.container.querySelector('iframe[data-mnemo-cartridge]')).toBeNull();
    await act(async () => { answer({ success: true, data: { needed: false } }); });
    expect(view.container.querySelector('iframe[data-mnemo-cartridge]')).not.toBeNull();
  });

  it('moves a window saved under the old shared host onto the cartridge own origin', async () => {
    let view!: ReturnType<typeof mount>;
    await act(async () => { view = mount('mnemo-plugin://app/@x/deck/index.html?widget=main'); });
    const src = view.container.querySelector('iframe[data-mnemo-cartridge]')?.getAttribute('src') ?? '';
    expect(src.startsWith(`${cartridgeOrigin('@x/deck')}/index.html?widget=main`)).toBe(true);
  });
});
