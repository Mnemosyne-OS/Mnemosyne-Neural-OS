// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PluginWidget.devServer.test.tsx — StrictMode runs the start effect
 * mount → cleanup → mount. The cleanup used to taskkill the server the second
 * mount was about to use (observed 2026-10-07 on mnemo-breach).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import { createRef, StrictMode } from 'react';
import { PluginWidget } from './PluginWidget';
import { resetDevServerLeasesForTests, STOP_GRACE_MS } from '../../lib/devServerLease';

const stop = vi.mocked(window.mnemo.plugins.stopDevServer);
const start = vi.mocked(window.mnemo.plugins.startDevServer);

beforeEach(() => {
  vi.useFakeTimers();
  resetDevServerLeasesForTests();
  stop.mockClear();
  start.mockClear();
});
afterEach(() => {
  cleanup();
  resetDevServerLeasesForTests();
  vi.useRealTimers();
});

async function mount() {
  let unmount = () => {};
  await act(async () => {
    ({ unmount } = render(
      <StrictMode>
        <PluginWidget
          id={'plugin-@x/breach-main' as never}
          pluginId="@x/breach" pluginName="Breach" widgetName="main"
          entrypointUrl="mnemo-plugin://breach/index.html"
          initialX={0} initialY={0} zIndex={1}
          canvasRef={createRef<HTMLDivElement>()} others={[]}
          onClose={vi.fn()} onFocus={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
        />
      </StrictMode>,
    ));
  });
  return unmount;
}

describe('PluginWidget — dev server under StrictMode', () => {
  it('the mount → unmount → mount pass does not stop the running server', async () => {
    await mount();
    expect(start.mock.calls.filter(([id]) => id === '@x/breach').length).toBeGreaterThanOrEqual(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(STOP_GRACE_MS * 3); });
    expect(stop).not.toHaveBeenCalled();
  });

  it('a real close still stops it, after the grace', async () => {
    const unmount = await mount();
    act(() => unmount());
    await act(async () => { await vi.advanceTimersByTimeAsync(STOP_GRACE_MS); });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledWith('@x/breach');
  });
});
