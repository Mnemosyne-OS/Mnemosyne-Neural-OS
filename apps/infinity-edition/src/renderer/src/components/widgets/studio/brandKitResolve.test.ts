// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * brandKitResolve.test.ts — a reference that cannot be read STOPS the call.
 *
 * The failure this file exists for is the invisible one. If a logo has moved
 * and the studio simply skips it, the model draws a fine picture with the rest
 * of the charter, the human is billed, and nothing on screen says a piece is
 * missing. So a resolution either produces every picture or throws, naming the
 * file that broke.
 */
import { describe, it, expect, vi } from 'vitest';
import { resolveKitRefs, KitResolveError } from './brandKitResolve';

const PICKS = [
  { filePath: 'C:\\v\\logo.png', name: 'logo.png' },
  { filePath: 'C:\\v\\colors.png', name: 'colors.png' },
];

describe('reading a kit', () => {
  it('names the file that broke, not the model', async () => {
    const read = vi.fn().mockResolvedValue({ success: false, error: 'ENOENT' });
    // The human fixes a kit by knowing WHICH picture moved.
    await expect(resolveKitRefs(PICKS, read)).rejects.toMatchObject({
      filePath: 'C:\\v\\logo.png',
      code: 'ENOENT',
    });
  });

  it('refuses the WHOLE call at the first failure, and reads no further', async () => {
    const read = vi.fn().mockResolvedValue({ success: false, error: 'ENOENT' });
    await expect(resolveKitRefs(PICKS, read)).rejects.toBeInstanceOf(KitResolveError);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('turns a thrown reader into the same named refusal', async () => {
    const read = vi.fn().mockRejectedValue(new Error('IPC_DEAD'));
    await expect(resolveKitRefs(PICKS, read)).rejects.toMatchObject({ code: 'IPC_DEAD' });
  });

  it('says nothing and reads nothing for an empty kit', async () => {
    const read = vi.fn();
    await expect(resolveKitRefs([], read)).resolves.toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it('asks for each picture by its own path, in the kit order', async () => {
    const read = vi.fn().mockResolvedValue({ success: false, error: 'X' });
    await expect(resolveKitRefs(PICKS, read)).rejects.toThrow();
    expect(read).toHaveBeenCalledWith('C:\\v\\logo.png');
  });
});
