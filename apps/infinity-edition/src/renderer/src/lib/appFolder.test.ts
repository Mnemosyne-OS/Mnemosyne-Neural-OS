// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { appFolderName, appFolderPath } from './appFolder';

describe('appFolder — each app\'s own folder, next to the vault root (doc 177 §12)', () => {
  it('sits next to the vault root, never inside it', () => {
    expect(appFolderPath('C:\\Users\\ada\\Documents\\INFINITY', 'MnemoBudget')).toBe('C:\\Users\\ada\\Documents\\Mnemosyne Apps\\MnemoBudget');
    expect(appFolderPath('/home/a/Documents/Vault/', 'MnemoBudget')).toBe('/home/a/Documents/Mnemosyne Apps/MnemoBudget');
  });

  it('no vault root, or a vault root at a drive root: null, never a guess', () => {
    expect(appFolderPath(null, 'X')).toBeNull();
    expect(appFolderPath('', 'X')).toBeNull();
    expect(appFolderPath('C:\\Vault', 'X')).toBeNull();
    expect(appFolderPath('/Vault', 'X')).toBeNull();
  });

  it('the folder is named after the app, cleaned; else the id\'s last part', () => {
    expect(appFolderName('MnemoBudget', '@mnemosyne-plugins/mnemo-budget')).toBe('MnemoBudget');
    expect(appFolderName('A/B: "c"?', 'x')).toBe('A B c');
    expect(appFolderName('..', '@mnemosyne-plugins/mnemo-budget')).toBe('mnemo-budget');
    expect(appFolderName(undefined, '@mnemosyne-plugins/mnemo-budget')).toBe('mnemo-budget');
    expect(appFolderName('', '///')).toBe('app');
  });

  it('a name can never climb out of Mnemosyne Apps', () => {
    const name = appFolderName('..\\..\\Windows', 'x');
    expect(name).not.toMatch(/[\\/]/);
    expect(appFolderPath('C:\\Users\\a\\Documents\\V', name)).toBe('C:\\Users\\a\\Documents\\Mnemosyne Apps\\Windows');
  });
});
