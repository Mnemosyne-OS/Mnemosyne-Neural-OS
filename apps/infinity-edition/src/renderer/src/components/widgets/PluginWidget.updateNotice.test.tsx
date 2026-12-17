// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PluginWidget.updateNotice — the open cartridge receives its version and the
 * host's update answer as one more MNEMO_CONFIG_UPDATE (doc 142 §4.1).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createRef } from 'react';

const notice = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../lib/cartridgeUpdateNotice', () => ({ getCartridgeNotice: notice.get }));

import { PluginWidget } from './PluginWidget';
import { resetDevServerLeasesForTests } from '../../lib/devServerLease';

afterEach(() => { cleanup(); resetDevServerLeasesForTests(); notice.get.mockReset(); });

async function mountAndLoad(): Promise<ReturnType<typeof vi.fn>> {
  vi.mocked(window.mnemo.plugins.startDevServer).mockResolvedValue({ success: true } as never);
  let container!: HTMLElement;
  await act(async () => {
    ({ container } = render(
      <PluginWidget
        id={'plugin-@x/demo-main' as never}
        pluginId="@x/demo" pluginName="Demo" widgetName="main"
        entrypointUrl="mnemo-plugin://demo/index.html"
        initialX={0} initialY={0} zIndex={1}
        canvasRef={createRef<HTMLDivElement>()} others={[]}
        onClose={vi.fn()} onFocus={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()}
      />,
    ));
  });
  const iframe = container.querySelector('iframe')!;
  const post = vi.fn();
  Object.defineProperty(iframe.contentWindow!, 'postMessage', { value: post, configurable: true });
  await act(async () => { iframe.dispatchEvent(new Event('load')); await new Promise((r) => setTimeout(r, 10)); });
  return post;
}

describe('PluginWidget — the update notice', () => {
  it('posts version and update for THIS cartridge once it has loaded', async () => {
    notice.get.mockResolvedValue({ version: '0.2.4', update: { state: 'newer', latestVersion: '0.3.0', checkedAt: 'x' } });
    const post = await mountAndLoad();
    expect(notice.get).toHaveBeenCalledWith('@x/demo');
    expect(post).toHaveBeenCalledWith(
      { type: 'MNEMO_CONFIG_UPDATE', version: '0.2.4', update: { state: 'newer', latestVersion: '0.3.0', checkedAt: 'x' } },
      expect.anything(),
    );
  });

  it('posts nothing when the host knows nothing about the cartridge', async () => {
    notice.get.mockResolvedValue({});
    const post = await mountAndLoad();
    expect(post.mock.calls.some(([m]) => (m as { version?: unknown; update?: unknown }).version !== undefined || (m as { update?: unknown }).update !== undefined)).toBe(false);
  });
});
