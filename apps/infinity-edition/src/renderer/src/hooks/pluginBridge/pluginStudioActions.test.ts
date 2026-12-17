// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The consent rule of the studio doors (doc 145 §10.2): what spends or
 * publishes requires a gesture in the cartridge's frame, because a cartridge
 * gets ONE remembered "Authorize" and could otherwise bill in a background
 * loop. Written by the doc 145 verification pass (no test held the rule).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { studioActions } from './pluginStudioActions';

const call = (action: string, payload: Record<string, unknown>, fromFocusedFrame: boolean) =>
  studioActions[action]!.handler({ pluginId: 'app-x', payload, fromFocusedFrame } as never);

beforeEach(() => {
  vi.mocked(window.mnemo.cartridgeStudio.imageGenerate).mockClear();
  vi.mocked(window.mnemo.cartridgeStudio.videoGenerate).mockClear();
  vi.mocked(window.mnemo.site.deploy).mockClear();
  vi.mocked(window.mnemo.site.setToken).mockClear();
  vi.mocked(window.mnemo.site.removeToken).mockClear();
});

describe('studio doors that spend or publish need a gesture in the frame', () => {
  it('image.generate refuses without a gesture and never reaches main', async () => {
    await expect(call('image.generate', { prompt: 'a vase' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    expect(window.mnemo.cartridgeStudio.imageGenerate).not.toHaveBeenCalled();
  });
  it('video.generate refuses without a gesture and never reaches main', async () => {
    await expect(call('video.generate', { prompt: 'grow' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    expect(window.mnemo.cartridgeStudio.videoGenerate).not.toHaveBeenCalled();
  });
  it('site.deploy refuses without a gesture and never reaches main', async () => {
    await expect(call('site.deploy', { siteId: 's1', projectName: 'x' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    expect(window.mnemo.site.deploy).not.toHaveBeenCalled();
  });
  it('with a gesture, the call reaches main with the trusted pluginId, never a route from the payload', async () => {
    await expect(call('image.generate', { prompt: 'a vase', route: 'gemini', appId: 'evil' }, true)).rejects.toThrow('CREDITS_EXHAUSTED');
    const sent = vi.mocked(window.mnemo.cartridgeStudio.imageGenerate).mock.calls[0]![0] as { appId: string; params: Record<string, unknown> };
    expect(sent.appId).toBe('app-x');
    expect(sent.params).not.toHaveProperty('route');
    expect(sent.params).not.toHaveProperty('appId');
  });
  it('the token cannot be replaced or removed from the background either', async () => {
    await expect(call('site.setToken', { token: 'tok' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('site.removeToken', {}, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    expect(window.mnemo.site.setToken).not.toHaveBeenCalled();
    expect(window.mnemo.site.removeToken).not.toHaveBeenCalled();
  });
});

describe('image.removeBackground relays the phrases (doc 189 §5)', () => {
  it('phrases ride to main untouched; none = the payload of before', async () => {
    const rb = vi.mocked(window.mnemo.cartridgeStudio.removeBackground);
    rb.mockClear();
    rb.mockResolvedValue({ success: true, data: { path: '/home/t/cut.png', by: 'phrase', found: 1 } });
    await call('image.removeBackground', { path: '/home/t/scene.png', phrases: ['the ceramic piece'] }, false);
    await call('image.removeBackground', { path: '/home/t/scene.png' }, false);
    expect(rb.mock.calls.map(c => c[0])).toEqual([
      { path: '/home/t/scene.png', phrases: ['the ceramic piece'] },
      { path: '/home/t/scene.png' },
    ]);
  });
});
