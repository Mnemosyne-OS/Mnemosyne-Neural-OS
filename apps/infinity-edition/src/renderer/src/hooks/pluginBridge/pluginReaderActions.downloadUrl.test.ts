// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * `reader.downloadUrl` through the cartridge bridge (doc 284 §12.6 point 8).
 *
 * The host downloads the link for the cartridge. Under the strict mode it
 * judges that link against the manifest of the cartridge that asked, so the
 * bridge must name the caller itself: a cartridge that could choose the id
 * would borrow another one's hosts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readerActions } from './pluginReaderActions';
import type { ActionContext } from './pluginBridgeTypes';

const READER = '@mnemosyne-plugins/reader';
const download = () => vi.mocked(window.mnemo.conversation.downloadDocument);
const run = (payload: unknown) =>
  readerActions['reader.downloadUrl']!.handler({ pluginId: READER, payload } as unknown as ActionContext);

beforeEach(() => {
  download().mockClear();
  download().mockResolvedValue({ success: true, data: { path: 'C:/x/a.pdf', name: 'a.pdf', bytes: 3 } });
});

describe('reader.downloadUrl', () => {
  it('hands the host the link, the file name and the id of the cartridge that asked', async () => {
    await run({ url: ' https://docs.example/a.pdf ', filename: 'a.pdf' });
    expect(download()).toHaveBeenCalledWith('https://docs.example/a.pdf', 'a.pdf', READER);
  });

  it('names the caller to the host, never the id a payload claims', async () => {
    await run({ url: 'https://docs.example/a.pdf', appId: '@mnemosyne-plugins/other', pluginId: '@mnemosyne-plugins/other' });
    expect(download()).toHaveBeenCalledWith('https://docs.example/a.pdf', undefined, READER);
  });

  it('refuses a link that is not http(s) before the host is asked', async () => {
    await expect(run({ url: 'file:///etc/passwd' })).rejects.toThrow(/http\(s\)/);
    expect(download()).not.toHaveBeenCalled();
  });
});
