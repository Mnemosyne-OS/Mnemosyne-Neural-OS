// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The loading screen of a cartridge window carries the chrono, and it counts.
 * Written as a probe by the verifier pass of 2026-10-20 (mutation M98: the
 * clock unwired from PluginWidget passed every other test). Same mount as
 * PluginWidget.devServer.test.tsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup, screen } from '@testing-library/react';
import { createRef } from 'react';
import { PluginWidget } from './PluginWidget';
import { resetDevServerLeasesForTests } from '../../lib/devServerLease';

beforeEach(() => { vi.useFakeTimers(); resetDevServerLeasesForTests(); });
afterEach(() => { cleanup(); resetDevServerLeasesForTests(); vi.useRealTimers(); });

describe('the loading screen of a cartridge window', () => {
  it('shows the chrono, and it counts', async () => {
    await act(async () => {
      render(
        <PluginWidget
          id={'plugin-@x/gev-main' as never}
          pluginId="@x/gev" pluginName="Globe" widgetName="main"
          entrypointUrl="mnemo-plugin://gev/index.html"
          initialX={0} initialY={0} zIndex={1}
          canvasRef={createRef<HTMLDivElement>()} others={[]}
          onClose={vi.fn()} onFocus={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
        />,
      );
    });
    const clock = screen.getByTestId('plugin-loading-clock');
    expect(clock.textContent).toBe('00:00');
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    expect(screen.getByTestId('plugin-loading-clock').textContent).toBe('00:03');
  });
});
