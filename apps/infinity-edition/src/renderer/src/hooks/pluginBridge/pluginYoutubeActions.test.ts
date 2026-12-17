// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The YouTube doors of a cartridge (doc 151): what changes a credential or
 * puts something online needs a click in the frame; reads and searches do not
 * (that is what a voice reaches); the scopes are fixed by the bridge.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetYoutubeSpacingForTests, connectCode, youtubeActions } from './pluginYoutubeActions';

const call = (action: string, payload: Record<string, unknown>, fromFocusedFrame: boolean, pluginId = 'app-yt') =>
  youtubeActions[action]!.handler({ pluginId, payload, fromFocusedFrame } as never);

beforeEach(() => {
  __resetYoutubeSpacingForTests();
  for (const fn of Object.values(window.mnemo.youtube)) vi.mocked(fn).mockClear();
  for (const fn of Object.values(window.mnemo.google)) vi.mocked(fn).mockClear();
});

describe('what puts something online or changes a credential needs a gesture in the frame', () => {
  it.each([
    ['youtube.reply', { threadId: 'T1', text: 'merci' }, 'reply'],
    ['youtube.upload', { fileId: 'f', title: 'Film', madeForKids: false }, 'upload'],
    ['youtube.pickVideo', {}, 'pickVideo'],
    ['youtube.setKey', { key: 'AIza' }, 'setKey'],
    ['youtube.removeKey', {}, 'removeKey'],
  ] as const)('%s refuses from the background and never reaches main', async (action, payload, door) => {
    await expect(call(action, payload, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    expect(window.mnemo.youtube[door]).not.toHaveBeenCalled();
  });

  it('the sign-in cannot be started, replaced or dropped from the background', async () => {
    await expect(call('youtube.connect', {}, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('youtube.setClient', { id: 'i', secret: 's' }, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    await expect(call('youtube.disconnect', {}, false)).rejects.toThrow('NOT_FROM_A_GESTURE');
    expect(window.mnemo.google.connect).not.toHaveBeenCalled();
    expect(window.mnemo.google.setClient).not.toHaveBeenCalled();
    expect(window.mnemo.google.disconnect).not.toHaveBeenCalled();
  });

  it('a disconnect names YouTube\'s connection, so the Agenda\'s stays (2026-12-02)', async () => {
    vi.mocked(window.mnemo.google.disconnect).mockResolvedValueOnce({ success: true, data: { connected: false, hasClient: true } });
    await call('youtube.disconnect', {}, true);
    expect(window.mnemo.google.disconnect).toHaveBeenCalledWith({ services: ['youtube'] });
  });

  it('a connect asks for YouTube ONLY, whatever the cartridge sends', async () => {
    vi.mocked(window.mnemo.google.connect).mockResolvedValueOnce({ success: true, data: { connected: true, hasClient: true } });
    await call('youtube.connect', { services: ['gmail', 'calendar'] }, true);
    expect(window.mnemo.google.connect).toHaveBeenCalledWith({ services: ['youtube'] });
  });

  it('an upload goes with the trusted pluginId, never one from the payload', async () => {
    await expect(call('youtube.upload', { pluginId: 'evil', fileId: 'f', title: 'T', madeForKids: true }, true)).rejects.toThrow('UNKNOWN_FILE');
    expect(vi.mocked(window.mnemo.youtube.upload).mock.calls[0]![0]).toMatchObject({ pluginId: 'app-yt', fileId: 'f', madeForKids: true });
  });
});

describe('reads and searches are reachable by voice (no gesture), spaced', () => {
  it('a search needs no gesture, and a second one too soon is refused', async () => {
    await expect(call('youtube.search', { query: 'jazz', live: true }, false)).rejects.toThrow('KEY_MISSING');
    expect(window.mnemo.youtube.search).toHaveBeenCalledWith({ query: 'jazz', live: true });
    await expect(call('youtube.search', { query: 'rock' }, false)).rejects.toThrow('TOO_SOON');
    // Another cartridge is not slowed by this one.
    await expect(call('youtube.search', { query: 'rock' }, false, 'other')).rejects.toThrow('KEY_MISSING');
    await expect(call('youtube.search', { query: ' ' }, false, 'third')).rejects.toThrow('EMPTY_QUERY');
  });

  it('the channel reads answer without a gesture', async () => {
    await expect(call('youtube.comments', {}, false)).rejects.toThrow('NO_CLIENT');
    expect(window.mnemo.youtube.comments).toHaveBeenCalled();
  });

  it('the connector words become the codes the cartridge has sentences for', () => {
    expect(connectCode('GOOGLE_NO_CLIENT')).toBe('NO_CLIENT');
    expect(connectCode('GOOGLE_CONSENT_ACCESS_DENIED')).toBe('CONSENT_REFUSED');
    expect(connectCode('GOOGLE_CONSENT_TIMEOUT')).toBe('CONSENT_TIMEOUT');
    expect(connectCode('invalid_client: Unauthorized')).toBe('CONNECT_FAILED');
  });
});
