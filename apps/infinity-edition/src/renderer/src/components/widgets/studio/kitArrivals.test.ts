// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * kitArrivals.test.ts — a picture between the folder and the grid (doc 92 §29).
 */
import { describe, it, expect } from 'vitest';
import { foldArrival, isImageName, samePath, settleArrivals, type Arrival } from './kitArrivals';

const VAULT = { workspaceId: 'w1', name: 'visual kit press' };
const evt = (type: string, over: Record<string, string> = {}) => ({
  type, vaultId: 'w1', vaultName: 'visual kit press', fileName: 'logo.png', filePath: 'C:\\kit\\logo.png', ...over,
});

describe('foldArrival', () => {
  it('a picture seen or ingested in THIS vault is arriving, once', () => {
    let list: Arrival[] = [];
    list = foldArrival(list, evt('detected'), VAULT, 1);
    list = foldArrival(list, evt('ingested', { filePath: 'C:/KIT/logo.png' }), VAULT, 2);
    expect(list).toEqual([{ filePath: 'C:\\kit\\logo.png', fileName: 'logo.png', since: 1 }]);
  });

  it('matches the vault by id or by name', () => {
    expect(foldArrival([], evt('ingested', { vaultId: 'other-id' }), VAULT, 1)).toHaveLength(1);
    expect(foldArrival([], evt('ingested', { vaultName: 'x' }), VAULT, 1)).toHaveLength(1);
  });

  it('another vault, a document, or a stranger type changes nothing', () => {
    const list: Arrival[] = [];
    expect(foldArrival(list, evt('ingested', { vaultId: 'w2', vaultName: 'Notes' }), VAULT, 1)).toBe(list);
    expect(foldArrival(list, evt('ingested', { fileName: 'brief.md', filePath: 'C:/kit/brief.md' }), VAULT, 1)).toBe(list);
    expect(foldArrival(list, evt('wave'), VAULT, 1)).toBe(list);
  });

  it('a picture that failed or left stops arriving', () => {
    const list = foldArrival([], evt('detected'), VAULT, 1);
    expect(foldArrival(list, evt('error'), VAULT, 2)).toEqual([]);
    expect(foldArrival(list, evt('deleted'), VAULT, 2)).toEqual([]);
  });
});

describe('settleArrivals', () => {
  it('drops what the grid now shows, slashes and case aside', () => {
    const list = foldArrival([], evt('ingested'), VAULT, 1);
    expect(settleArrivals(list, [null, 'c:/kit/LOGO.png'])).toEqual([]);
  });

  it('keeps the same array when nothing landed', () => {
    const list = foldArrival([], evt('ingested'), VAULT, 1);
    expect(settleArrivals(list, ['C:/kit/other.png'])).toBe(list);
  });
});

describe('helpers', () => {
  it('knows a picture by its extension', () => {
    expect(isImageName('A.JPG')).toBe(true);
    expect(isImageName('notes.md')).toBe(false);
    expect(isImageName('noext')).toBe(false);
  });

  it('compares paths the Windows way', () => {
    expect(samePath('C:\\a\\B.png', 'c:/a/b.png')).toBe(true);
    expect(samePath('C:/a/b.png', 'C:/a/c.png')).toBe(false);
  });
});
