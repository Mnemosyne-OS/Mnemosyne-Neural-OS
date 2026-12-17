// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * clipboard.test.ts — the order matters, and so does telling the truth about it.
 *
 * `navigator.clipboard.writeText` REJECTS whenever this window lacks focus, so
 * a button wired straight to it does nothing and says nothing. Found three
 * times in the field: the gallery's path copy (2026-08-24), then the studio's
 * prompt and the encryption RECOVERY PHRASE (2026-08-28). The host's own
 * clipboard has no focus gate, so it goes first — and this file holds that
 * order, because a regression here is silent by nature.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { copyToClipboard } from './clipboard';
import { mockMnemo } from '../../../test/setup';

function setClipboard(writeText: ((t: string) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, 'clipboard', {
    value: writeText ? { writeText } : undefined,
    configurable: true,
  });
}

// jsdom does not implement document.execCommand, so we define it explicitly
// when a test needs the fallback path.
function setExecCommand(fn: ((cmd: string) => boolean) | undefined) {
  Object.defineProperty(document, 'execCommand', {
    value: fn,
    configurable: true,
    writable: true,
  });
}

/** No host at all — a renderer running outside Electron. */
function withoutHost() {
  mockMnemo.dialog.copyText.mockRejectedValue(new Error('NO_HOST'));
}

afterEach(() => {
  vi.restoreAllMocks();
  setClipboard(undefined);
  setExecCommand(undefined);
  mockMnemo.dialog.copyText.mockReset();
  mockMnemo.dialog.copyText.mockResolvedValue({ success: true });
});

describe('copyToClipboard', () => {
  it('asks the HOST first, and never touches the web API when that works', async () => {
    // The whole point: the host's clipboard has no focus gate, so it cannot
    // fail the way the button failed three times.
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);
    mockMnemo.dialog.copyText.mockResolvedValue({ success: true });

    const ok = await copyToClipboard('hello');
    expect(ok).toBe(true);
    expect(mockMnemo.dialog.copyText).toHaveBeenCalledWith('hello');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('uses the async Clipboard API when there is no host', async () => {
    withoutHost();
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);

    const ok = await copyToClipboard('hello');
    expect(ok).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('does not trust a host that answers without success', async () => {
    // A refusal is not a copy. Reporting one as done is how someone thinks
    // they have their recovery phrase and does not.
    mockMnemo.dialog.copyText.mockResolvedValue({ success: false, error: 'nope' });
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard(writeText);

    const ok = await copyToClipboard('secret');
    expect(ok).toBe(true);
    expect(writeText).toHaveBeenCalledWith('secret');
  });

  it('falls back to execCommand when the host and the async API both fail', async () => {
    withoutHost();
    setClipboard(vi.fn().mockRejectedValue(new Error('Write permission denied')));
    const exec = vi.fn().mockReturnValue(true);
    setExecCommand(exec);

    const ok = await copyToClipboard('secret-key');
    expect(ok).toBe(true);
    expect(exec).toHaveBeenCalledWith('copy');
  });

  it('returns false when every path fails', async () => {
    withoutHost();
    setClipboard(vi.fn().mockRejectedValue(new Error('denied')));
    setExecCommand(vi.fn().mockReturnValue(false));

    const ok = await copyToClipboard('x');
    expect(ok).toBe(false);
  });
});
