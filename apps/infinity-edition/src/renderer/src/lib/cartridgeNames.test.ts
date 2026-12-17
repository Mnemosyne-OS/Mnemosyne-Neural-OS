// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cartridgeTitle, namesFromManifest, refreshCartridgeNames } from './cartridgeNames';

const manifest = { name: '@mnemosyne-plugins/artisan-studio', displayName: 'Vitrine Studio', widgets: [{ id: 'artisan-studio-main', name: 'Vitrine Studio', icon: '🏺' }] };
const stored = { id: 'plugin-@mnemosyne-plugins/artisan-studio-artisan-studio-main', isPlugin: true, pluginId: '@mnemosyne-plugins/artisan-studio', pluginName: 'Atelier Studio', widgetName: 'Atelier Studio', pluginIcon: '🏺', x: 0 };

describe('a cartridge window named as the installed cartridge says', () => {
  it('takes the renamed cartridge’s name on a window saved before the rename', () => {
    const [w] = refreshCartridgeNames([stored], [{ id: stored.pluginId, manifest }]);
    expect(w).toMatchObject({ pluginName: 'Vitrine Studio', widgetName: 'Vitrine Studio', x: 0 });
  });

  it('answers the same board when nothing changed, and keeps the stored name when the cartridge is not installed or its manifest says nothing', () => {
    const fresh = { ...stored, pluginName: 'Vitrine Studio', widgetName: 'Vitrine Studio' };
    const board = [fresh];
    expect(refreshCartridgeNames(board, [{ id: stored.pluginId, manifest }])).toBe(board);
    const other = [stored];
    expect(refreshCartridgeNames(other, [])).toBe(other);
    expect(refreshCartridgeNames(other, [{ id: stored.pluginId, manifest: { widgets: [] } }])).toBe(other);
    expect(namesFromManifest({ displayName: '  ', name: 'x', widgets: [{ id: 'w', name: '' }] }, 'w')).toEqual({ pluginName: 'x' });
  });

  it('says the name once when the cartridge and its window share it', () => {
    expect(cartridgeTitle('Vitrine Studio', 'Vitrine Studio')).toBe('Vitrine Studio');
    expect(cartridgeTitle('MnemoClio', 'Carte')).toBe('[MnemoClio] Carte');
  });
});
