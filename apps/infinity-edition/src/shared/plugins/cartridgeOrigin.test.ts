// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Doc 287 (pentest 2026-12 C-01): one origin per installed cartridge, the
 * same host computed in main and in the renderer.
 */
import { describe, it, expect } from 'vitest';
import { cartridgeHost, cartridgeOrigin, isProtocolCartridgeUrl, LEGACY_HOST, toCartridgeOriginUrl } from './cartridgeOrigin';

const IDS = ['@mnemosyne-plugins/partner-console', '@mnemosyne-plugins/mnemo-crm', '@scratch/deck', '123', 'UPPER/Case', '@a/b-c', '@a-b/c', `@x/${'y'.repeat(120)}`];

describe('cartridgeHost', () => {
  it('is a lower-case DNS label that starts with a letter and is never the old shared host', () => {
    for (const id of IDS) {
      const host = cartridgeHost(id);
      expect(host, id).toMatch(/^[a-z][a-z0-9-]*[a-z0-9]$/);
      expect(host.length, id).toBeLessThanOrEqual(63);
      expect(host, id).not.toBe(LEGACY_HOST);
      // A host of digits only is read as an IP address by Chromium.
      expect(host, id).not.toMatch(/^[0-9.]+$/);
    }
  });

  it('gives two ids that slug alike two different hosts', () => {
    expect(cartridgeHost('@a/b-c')).not.toBe(cartridgeHost('@a-b/c'));
    expect(cartridgeHost('Deck')).not.toBe(cartridgeHost('deck'));
    expect(new Set(IDS.map(cartridgeHost)).size).toBe(IDS.length);
  });

  it('is stable: the same id always gives the same host (storage lives under it)', () => {
    expect(cartridgeHost('@mnemosyne-plugins/partner-console')).toBe('mnemosyne-plugins--partner-console-cd85d072');
  });
});

describe('toCartridgeOriginUrl', () => {
  it('moves a URL saved under the old shared host to the cartridge own host, query kept', () => {
    expect(toCartridgeOriginUrl('mnemo-plugin://app/@scratch/deck/index.html?widget=w1', '@scratch/deck'))
      .toBe(`${cartridgeOrigin('@scratch/deck')}/index.html?widget=w1`);
  });

  it('leaves a dev-server URL, an already moved one and another cartridge\'s URL alone', () => {
    expect(toCartridgeOriginUrl('http://localhost:5222/index.html', 'crm')).toBe('http://localhost:5222/index.html');
    const moved = `${cartridgeOrigin('crm')}/index.html`;
    expect(toCartridgeOriginUrl(moved, 'crm')).toBe(moved);
    expect(toCartridgeOriginUrl('mnemo-plugin://app/other/index.html', 'crm')).toBe('mnemo-plugin://app/other/index.html');
  });

  it('tells protocol URLs from dev and hub server URLs', () => {
    expect(isProtocolCartridgeUrl(`${cartridgeOrigin('crm')}/index.html`)).toBe(true);
    expect(isProtocolCartridgeUrl('http://127.0.0.1:41000/index.html')).toBe(false);
  });
});
