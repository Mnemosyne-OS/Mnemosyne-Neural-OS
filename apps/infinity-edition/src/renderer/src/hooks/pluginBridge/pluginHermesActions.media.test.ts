// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The three doors a reply's cards go through (doc 123, 2026-09-23): an image
 * by path, a document's head, a file opened by the OS. Each refuses by NAME
 * and never hands back a broken thing as if it were the thing.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { hermesActions, mediaPath } from './pluginHermesActions';

const call = (action: string, payload: unknown) =>
  hermesActions[action]!.handler({ pluginId: 'test', payload });

describe('mediaPath', () => {
  it('takes a trimmed string and refuses a climb, an empty one, or a non-string', () => {
    expect(mediaPath({ path: '  C:\\a\\b.png ' })).toBe('C:\\a\\b.png');
    expect(() => mediaPath({ path: 'C:\\a\\..\\b.png' })).toThrow('INVALID_PATH');
    expect(() => mediaPath({ path: '/x/../y.md' })).toThrow('INVALID_PATH');
    expect(() => mediaPath({ path: '' })).toThrow('MISSING_PATH');
    expect(() => mediaPath({ path: 42 })).toThrow('MISSING_PATH');
    expect(() => mediaPath(null)).toThrow('MISSING_PATH');
  });
});

describe('hermes.readMedia / readDocument / openPath', () => {
  const readFile = vi.fn();
  const openFileExternal = vi.fn();
  beforeEach(() => {
    readFile.mockReset();
    openFileExternal.mockReset();
    (window as unknown as { mnemo: unknown }).mnemo = { dialog: { readFile, openFileExternal } };
  });

  it('readMedia returns the data URL of an image and names it', async () => {
    readFile.mockResolvedValue({ success: true, content: 'data:image/png;base64,AAAA' });
    await expect(call('hermes.readMedia', { path: 'C:\\out\\cat.png' })).resolves.toEqual({
      path: 'C:\\out\\cat.png', name: 'cat.png', dataUrl: 'data:image/png;base64,AAAA',
    });
    expect(readFile).toHaveBeenCalledWith('C:\\out\\cat.png');
  });

  it('readMedia refuses a non-image by name and never reads it', async () => {
    await expect(call('hermes.readMedia', { path: '/tmp/report.pdf' })).rejects.toThrow('NOT_AN_IMAGE: .pdf');
    expect(readFile).not.toHaveBeenCalled();
  });

  it('readMedia carries the host\'s own refusal (outside home, missing file)', async () => {
    readFile.mockResolvedValue({ success: false, error: 'Access denied: path outside user home directory' });
    await expect(call('hermes.readMedia', { path: '/etc/x.png' })).rejects.toThrow('outside user home');
  });

  it('readMedia refuses a picture too big for a glance, by size', async () => {
    readFile.mockResolvedValue({ success: true, content: 'x'.repeat(13 * 1024 * 1024) });
    await expect(call('hermes.readMedia', { path: '/a/b.jpg' })).rejects.toThrow(/^TOO_LARGE: 13 MB/);
  });

  it('readDocument returns a text head with the truncation said, and null text for a binary document', async () => {
    readFile.mockResolvedValue({ success: true, content: 'y'.repeat(20_500) });
    const r = await call('hermes.readDocument', { path: '/n/notes.md' }) as { text: string; truncated: boolean; name: string };
    expect(r.text).toHaveLength(20_000);
    expect(r.truncated).toBe(true);
    expect(r.name).toBe('notes.md');
    readFile.mockClear();
    await expect(call('hermes.readDocument', { path: '/n/plan.pdf' })).resolves.toEqual({ path: '/n/plan.pdf', name: 'plan.pdf', text: null, truncated: false });
    expect(readFile).not.toHaveBeenCalled();
    await expect(call('hermes.readDocument', { path: '/n/x.exe' })).rejects.toThrow('NOT_A_DOCUMENT: .exe');
  });

  it('openPath goes through the OS default-application door and carries its refusal', async () => {
    openFileExternal.mockResolvedValue({ success: true });
    await expect(call('hermes.openPath', { path: '/n/plan.pdf' })).resolves.toEqual({ opened: true });
    openFileExternal.mockResolvedValue({ success: false, error: 'Extension .exe not allowed for OS open' });
    await expect(call('hermes.openPath', { path: '/n/x.exe' })).rejects.toThrow('not allowed');
  });

  it('the three doors sit behind hermes:control', () => {
    for (const a of ['hermes.readMedia', 'hermes.readDocument', 'hermes.openPath']) {
      expect(hermesActions[a]!.permission).toBe('hermes:control');
    }
  });
});
