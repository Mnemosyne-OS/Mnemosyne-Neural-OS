// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { applyRepoCheck } from './repoUpdates';
import type { AppItem } from './appCatalog';

const card = (over: Partial<AppItem> = {}): AppItem => ({
  id: '@x/hermes', name: '@x/hermes', displayName: 'Hermes', developer: 'local', version: '0.9.1',
  icon: '🧪', description: '', category: 'System', type: 'both', status: 'installed', gitUrl: '',
  local: true, installedVersion: '0.9.1', ...over,
} as AppItem);

const row = (over: Partial<CartridgeUpdateCheck> = {}): CartridgeUpdateCheck => ({
  id: '@x/hermes', installedVersion: '0.9.1', gitUrl: 'https://github.com/x/hermes',
  status: 'update', latestVersion: '0.9.2', ref: 'HEAD', ...over,
});

describe('applyRepoCheck', () => {
  it('an update lights the card with the published version', () => {
    expect(applyRepoCheck(card(), row())).toMatchObject({ updateAvailable: true, version: '0.9.2', installedVersion: '0.9.1' });
  });

  it('unknown, current and a missing row all draw nothing', () => {
    for (const r of [row({ status: 'unknown', latestVersion: undefined, reason: 'NETWORK' }), row({ status: 'current', latestVersion: '0.9.1' }), undefined]) {
      expect(applyRepoCheck(card(), r)).toMatchObject({ updateAvailable: false, version: '0.9.1' });
    }
  });

  it('a row measured against another installed version is stale', () => {
    expect(applyRepoCheck(card({ installedVersion: '0.9.2', version: '0.9.2' }), row()))
      .toMatchObject({ updateAvailable: false, version: '0.9.2' });
  });

  it('a card stamped earlier goes quiet again once its row is gone', () => {
    const lit = applyRepoCheck(card(), row());
    expect(applyRepoCheck(lit, undefined)).toMatchObject({ updateAvailable: false, version: '0.9.1' });
  });
});
