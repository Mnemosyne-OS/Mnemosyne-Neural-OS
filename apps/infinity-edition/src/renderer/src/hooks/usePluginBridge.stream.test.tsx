// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * usePluginBridge.stream.test.tsx — the host side of the streaming primitive.
 *
 * A MNEMO_PLUGIN_REQUEST marked `stream: true` runs the same whitelisted action
 * under the same spoof + permission gate, but emits CHUNK* then DONE (or a single
 * ERROR). MNEMO_PLUGIN_CANCEL aborts exactly one in-flight stream. These pin the
 * host contract the SDK stream() half depends on.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, cleanup, waitFor } from '@testing-library/react';
import { usePluginBridge } from './usePluginBridge';
import { mockMnemo } from '../../../test/setup';

const PLUGIN = '@mnemosyne-plugins/mnemo-hermes';

function makeIframe(): { current: HTMLIFrameElement } {
  const el = document.createElement('iframe');
  el.src = 'http://localhost:5207/index.html';
  document.body.appendChild(el);
  return { current: el };
}

/** The origin of the frame `makeIframe` builds: what its own document posts from. */
const CARTRIDGE_ORIGIN = 'http://localhost:5207';

/** Fire a postMessage AS IF it came from the real cartridge iframe. */
function fromCartridge(win: Window, data: Record<string, unknown>, origin = CARTRIDGE_ORIGIN): void {
  window.dispatchEvent(new MessageEvent('message', { data, source: win, origin }));
}

/** Messages the host posted back into the iframe, of one type. */
function posted(spy: { mock: { calls: unknown[][] } }, type: string): Array<Record<string, unknown>> {
  return spy.mock.calls.map((c) => c[0] as Record<string, unknown>).filter((m) => m.type === type);
}

beforeEach(() => {
  vi.clearAllMocks();
  // hermes:control granted for this cartridge.
  mockMnemo.plugins.verifyPermission.mockResolvedValue({ success: true, isAuthorized: true });
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('usePluginBridge — streaming path', () => {
  it('runs a streaming action, emitting CHUNK then DONE', async () => {
    // Wire the hermes.chatStream action's main-side mocks: onChatChunk hands us
    // the callback; chatStream feeds one delta (keyed by the action's streamId)
    // then resolves the turn.
    let chunkCb: ((p: { streamId: string; delta: string }) => void) | null = null;
    mockMnemo.hermes.onChatChunk.mockImplementation((cb: (p: { streamId: string; delta: string }) => void) => {
      chunkCb = cb;
      return () => { chunkCb = null; };
    });
    mockMnemo.hermes.chatStream.mockImplementation(async (req: { streamId: string }) => {
      chunkCb?.({ streamId: req.streamId, delta: 'Hello' });
      return { success: true, data: { reply: 'Hello' } };
    });

    const ref = makeIframe();
    const win = ref.current.contentWindow as Window;
    const post = vi.spyOn(win, 'postMessage').mockImplementation(() => {});
    renderHook(() => usePluginBridge(PLUGIN, ref, false));

    fromCartridge(win, {
      type: 'MNEMO_PLUGIN_REQUEST',
      pluginId: PLUGIN,
      messageId: 'm1',
      action: 'hermes.chatStream',
      payload: { messages: [{ role: 'user', content: 'hi' }] },
      stream: true,
    });

    await waitFor(() => expect(posted(post, 'MNEMO_PLUGIN_DONE')).toHaveLength(1));
    const chunks = posted(post, 'MNEMO_PLUGIN_CHUNK');
    expect(chunks).toEqual([{ type: 'MNEMO_PLUGIN_CHUNK', messageId: 'm1', chunk: 'Hello' }]);
    expect(posted(post, 'MNEMO_PLUGIN_DONE')[0]).toEqual({
      type: 'MNEMO_PLUGIN_DONE', messageId: 'm1', data: { reply: 'Hello' },
    });
    // Never sends a REPLY on the streaming path.
    expect(posted(post, 'MNEMO_PLUGIN_REPLY')).toHaveLength(0);
  });

  it('an upstream failure arrives as MNEMO_PLUGIN_ERROR, not a truncated DONE', async () => {
    mockMnemo.hermes.onChatChunk.mockReturnValue(() => {});
    mockMnemo.hermes.chatStream.mockResolvedValue({ success: false, error: 'GATEWAY_NOT_RUNNING' });

    const ref = makeIframe();
    const win = ref.current.contentWindow as Window;
    const post = vi.spyOn(win, 'postMessage').mockImplementation(() => {});
    renderHook(() => usePluginBridge(PLUGIN, ref, false));

    fromCartridge(win, {
      type: 'MNEMO_PLUGIN_REQUEST', pluginId: PLUGIN, messageId: 'm2',
      action: 'hermes.chatStream', payload: { messages: [{ role: 'user', content: 'hi' }] }, stream: true,
    });

    await waitFor(() => expect(posted(post, 'MNEMO_PLUGIN_ERROR')).toHaveLength(1));
    expect(posted(post, 'MNEMO_PLUGIN_ERROR')[0]).toMatchObject({ messageId: 'm2', error: 'GATEWAY_NOT_RUNNING' });
    expect(posted(post, 'MNEMO_PLUGIN_DONE')).toHaveLength(0);
  });

  it('an unknown streaming action → ERROR (no handler)', async () => {
    const ref = makeIframe();
    const win = ref.current.contentWindow as Window;
    const post = vi.spyOn(win, 'postMessage').mockImplementation(() => {});
    renderHook(() => usePluginBridge(PLUGIN, ref, false));

    fromCartridge(win, {
      type: 'MNEMO_PLUGIN_REQUEST', pluginId: PLUGIN, messageId: 'm3',
      action: 'does.not.exist', payload: {}, stream: true,
    });

    await waitFor(() => expect(posted(post, 'MNEMO_PLUGIN_ERROR')).toHaveLength(1));
    expect(posted(post, 'MNEMO_PLUGIN_ERROR')[0]).toMatchObject({ messageId: 'm3' });
  });

  it('a denied permission → ERROR, and the action never runs', async () => {
    mockMnemo.plugins.verifyPermission.mockResolvedValue({ success: true, isAuthorized: false });
    const ref = makeIframe();
    const win = ref.current.contentWindow as Window;
    const post = vi.spyOn(win, 'postMessage').mockImplementation(() => {});
    renderHook(() => usePluginBridge(PLUGIN, ref, false));

    fromCartridge(win, {
      type: 'MNEMO_PLUGIN_REQUEST', pluginId: PLUGIN, messageId: 'm4',
      action: 'hermes.chatStream', payload: { messages: [{ role: 'user', content: 'hi' }] }, stream: true,
    });

    await waitFor(() => expect(posted(post, 'MNEMO_PLUGIN_ERROR')).toHaveLength(1));
    expect(posted(post, 'MNEMO_PLUGIN_ERROR')[0]).toMatchObject({ messageId: 'm4' });
    expect(mockMnemo.hermes.chatStream).not.toHaveBeenCalled();
  });

  it('MNEMO_PLUGIN_CANCEL aborts the in-flight stream (host tells main to stop)', async () => {
    let chunkCb: ((p: { streamId: string; delta: string }) => void) | null = null;
    mockMnemo.hermes.onChatChunk.mockImplementation((cb: (p: { streamId: string; delta: string }) => void) => {
      chunkCb = cb; return () => { chunkCb = null; };
    });
    // A turn that never resolves on its own — only a cancel can end it.
    mockMnemo.hermes.chatStream.mockReturnValue(new Promise(() => {}));

    const ref = makeIframe();
    const win = ref.current.contentWindow as Window;
    vi.spyOn(win, 'postMessage').mockImplementation(() => {});
    renderHook(() => usePluginBridge(PLUGIN, ref, false));

    fromCartridge(win, {
      type: 'MNEMO_PLUGIN_REQUEST', pluginId: PLUGIN, messageId: 'm5',
      action: 'hermes.chatStream', payload: { messages: [{ role: 'user', content: 'hi' }] }, stream: true,
    });
    await waitFor(() => expect(mockMnemo.hermes.chatStream).toHaveBeenCalled());

    fromCartridge(win, { type: 'MNEMO_PLUGIN_CANCEL', pluginId: PLUGIN, messageId: 'm5' });

    // The action's abort hook reaches main-side cancellation.
    await waitFor(() => expect(mockMnemo.hermes.chatStreamCancel).toHaveBeenCalledTimes(1));
    void chunkCb; // referenced to keep the wiring explicit
  });

  it('aborts every in-flight stream and removes its message listener on unmount', async () => {
    mockMnemo.hermes.onChatChunk.mockReturnValue(() => {});
    // A turn that never resolves on its own — only the unmount abort can end it.
    mockMnemo.hermes.chatStream.mockReturnValue(new Promise(() => {}));

    const ref = makeIframe();
    const win = ref.current.contentWindow as Window;
    vi.spyOn(win, 'postMessage').mockImplementation(() => {});
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    const { unmount } = renderHook(() => usePluginBridge(PLUGIN, ref, false));

    fromCartridge(win, {
      type: 'MNEMO_PLUGIN_REQUEST', pluginId: PLUGIN, messageId: 'm7',
      action: 'hermes.chatStream', payload: { messages: [{ role: 'user', content: 'hi' }] }, stream: true,
    });
    await waitFor(() => expect(mockMnemo.hermes.chatStream).toHaveBeenCalled());

    unmount();

    // A widget closing mid-stream must not leave the upstream SSE reader running.
    expect(mockMnemo.hermes.chatStreamCancel).toHaveBeenCalledTimes(1);
    expect(removeSpy).toHaveBeenCalledWith('message', expect.any(Function));
    removeSpy.mockRestore();
  });

  it('a stream request arriving after unmount reaches no handler (listener is gone)', async () => {
    const ref = makeIframe();
    const win = ref.current.contentWindow as Window;
    const post = vi.spyOn(win, 'postMessage').mockImplementation(() => {});
    const { unmount } = renderHook(() => usePluginBridge(PLUGIN, ref, false));

    unmount();
    fromCartridge(win, {
      type: 'MNEMO_PLUGIN_REQUEST', pluginId: PLUGIN, messageId: 'm8',
      action: 'hermes.chatStream', payload: {}, stream: true,
    });

    await new Promise((r) => setTimeout(r, 20));
    expect(post).not.toHaveBeenCalled();
    expect(mockMnemo.hermes.chatStream).not.toHaveBeenCalled();
  });

  it('ignores a streaming request whose source is not the real iframe (spoof)', async () => {
    const ref = makeIframe();
    const win = ref.current.contentWindow as Window;
    const post = vi.spyOn(win, 'postMessage').mockImplementation(() => {});
    renderHook(() => usePluginBridge(PLUGIN, ref, false));

    const evil = document.createElement('iframe');
    document.body.appendChild(evil);
    fromCartridge(evil.contentWindow as Window, {
      type: 'MNEMO_PLUGIN_REQUEST', pluginId: PLUGIN, messageId: 'm6',
      action: 'hermes.chatStream', payload: {}, stream: true,
    });

    // Give any (wrongly-scheduled) async work a chance, then assert silence.
    await new Promise((r) => setTimeout(r, 20));
    expect(post).not.toHaveBeenCalled();
    expect(mockMnemo.hermes.chatStream).not.toHaveBeenCalled();
  });

  // Pentest 2026-12, C-06: the frame's window survives a navigation, so a site
  // the cartridge navigated to (a link followed inside it) posts with the SAME
  // source. Measured in Electron: such a message passed the source check.
  it('ignores a request from the real frame once it shows another site (origin check)', async () => {
    const ref = makeIframe();
    const win = ref.current.contentWindow as Window;
    const post = vi.spyOn(win, 'postMessage').mockImplementation(() => {});
    renderHook(() => usePluginBridge(PLUGIN, ref, false));

    fromCartridge(win, {
      type: 'MNEMO_PLUGIN_REQUEST', pluginId: PLUGIN, messageId: 'm9',
      action: 'hermes.chatStream', payload: { messages: [{ role: 'user', content: 'hi' }] }, stream: true,
    }, 'https://attacker.example');

    await new Promise((r) => setTimeout(r, 20));
    expect(post).not.toHaveBeenCalled();
    expect(mockMnemo.plugins.verifyPermission).not.toHaveBeenCalled();
    expect(mockMnemo.hermes.chatStream).not.toHaveBeenCalled();
  });
});
