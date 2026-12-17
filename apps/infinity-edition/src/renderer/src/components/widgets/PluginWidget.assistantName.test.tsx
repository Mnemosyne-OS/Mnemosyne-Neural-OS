// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The board host tells the open cartridge the assistant's given name as one
 * more MNEMO_CONFIG_UPDATE, once the profile was READ (doc 159 §13.2). Written
 * as a probe by the cold verifier of 2026-10-21: nothing asserted the message.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { createRef } from 'react';

const name = vi.hoisted(() => ({ read: 'Irina' as string | null }));
vi.mock('../../hooks/useAssistantName', () => ({ useAssistantName: () => name.read ?? 'Mnemosyne', useAssistantNameRead: () => name.read, DEFAULT_ASSISTANT_NAME: 'Mnemosyne', forgetAssistantName: () => {} }));
vi.mock('../../lib/cartridgeUpdateNotice', () => ({ getCartridgeNotice: vi.fn().mockResolvedValue({}) }));

import { PluginWidget } from './PluginWidget';
import { resetDevServerLeasesForTests } from '../../lib/devServerLease';

afterEach(() => { cleanup(); resetDevServerLeasesForTests(); name.read = 'Irina'; });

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

describe('PluginWidget — the assistant\'s given name (verification probe)', () => {
  it('posts the name the person gave their assistant once the cartridge has loaded', async () => {
    const post = await mountAndLoad();
    expect(post).toHaveBeenCalledWith({ type: 'MNEMO_CONFIG_UPDATE', assistantName: 'Irina' }, expect.anything());
  });

  it('sends nothing before the profile was read (never the default first)', async () => {
    name.read = null;
    const post = await mountAndLoad();
    expect(post.mock.calls.some(([m]) => 'assistantName' in (m as object))).toBe(false);
  });
});
