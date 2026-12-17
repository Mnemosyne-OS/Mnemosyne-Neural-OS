// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * social.fetch through the cartridge bridge (doc 284 §10 line 4).
 *
 * The host answers a timer with the background watch's read of a feed, and a
 * person's click with a read made now. The bridge is where `fresh` could be
 * dropped on the way, and the refusal's retry time is in the error message
 * because the bridge hands a cartridge the message only.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';

const run = (payload: unknown) =>
  cartridgeActions['social.fetch']!.handler({ pluginId: '@mnemosyne-plugins/pheme', payload });

const fetchMock = vi.mocked(window.mnemo.social.fetch);

beforeEach(() => {
  fetchMock.mockClear();
  fetchMock.mockResolvedValue({ success: true, data: { status: 200, body: '<feed/>' } });
});

describe('social.fetch', () => {
  it('carries a person\'s click to the host as fresh', async () => {
    await run({ url: 'https://www.reddit.com/user/x/.rss', fresh: true });
    expect(fetchMock).toHaveBeenCalledWith({ url: 'https://www.reddit.com/user/x/.rss', fresh: true, appId: '@mnemosyne-plugins/pheme' });
  });

  it('sends no fresh flag for a timer, so the host may share the watch read', async () => {
    await run({ url: 'https://www.reddit.com/user/x/.rss' });
    expect(fetchMock).toHaveBeenCalledWith({ url: 'https://www.reddit.com/user/x/.rss', appId: '@mnemosyne-plugins/pheme' });
  });

  it('names the caller to the host, never the id a payload claims (doc 284 §12.6)', async () => {
    // The strict mode judges the address against the manifest of this id:
    // a cartridge that could choose it would borrow another one's hosts.
    await run({ url: 'https://www.reddit.com/user/x/.rss', appId: '@mnemosyne-plugins/other' });
    expect(fetchMock).toHaveBeenCalledWith({ url: 'https://www.reddit.com/user/x/.rss', appId: '@mnemosyne-plugins/pheme' });
  });

  it('passes the host refusal through whole, retry time included', async () => {
    fetchMock.mockResolvedValue({ success: false, error: 'HTTP_429 RETRY_AT=1764669600000' });
    await expect(run({ url: 'https://www.reddit.com/user/x/.rss' })).rejects.toThrow('HTTP_429 RETRY_AT=1764669600000');
  });
});
