// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbHelpStore — « ne plus afficher » for the orb's help card, and the app its
 * example names (doc 159 §8): one this machine HAS, never a hand-written name.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { exampleAppName, readOrbHelpHidden, readOrbHelpPlace, writeOrbHelpHidden, writeOrbHelpPlace } from './orbHelpStore';
import { recordLaunch } from '../../widgets/launchApp';

const getInstalled = () => window.mnemo.plugins.getInstalled as unknown as ReturnType<typeof vi.fn>;
const rows = (...apps: Array<[string, string]>) => ({
  success: true,
  plugins: apps.map(([id, displayName]) => ({ id, manifest: { displayName } })),
});

beforeEach(() => {
  localStorage.removeItem('mnemo:orb_help_hidden');
  localStorage.removeItem('mnemo:hub_launch_counts');
});
afterEach(() => { getInstalled().mockResolvedValue({ success: true, plugins: [] }); });

describe('orbHelpStore — the choice', () => {
  it('shown unless the person said never: absent and garbage read as shown', () => {
    expect(readOrbHelpHidden()).toBe(false);
    localStorage.setItem('mnemo:orb_help_hidden', 'yes');
    expect(readOrbHelpHidden()).toBe(false);
    expect(writeOrbHelpHidden(true)).toBe(true);
    expect(readOrbHelpHidden()).toBe(true);
    writeOrbHelpHidden(false);
    expect(readOrbHelpHidden()).toBe(false);
  });
});

describe('orbHelpStore — where the card was left (doc 159 §12)', () => {
  beforeEach(() => localStorage.removeItem('mnemo:orb_help_place'));

  it('absent, garbage or a non-number reads as no place: the card goes beside her', () => {
    expect(readOrbHelpPlace()).toBeNull();
    for (const raw of ['{', '"x"', '{"x":"10","y":20}', '{"x":10}', '{"x":null,"y":5}', 'null']) {
      localStorage.setItem('mnemo:orb_help_place', raw);
      expect(readOrbHelpPlace()).toBeNull();
    }
  });

  it('a written place reads back, and null forgets it', () => {
    expect(writeOrbHelpPlace({ x: 408, y: 468 })).toBe(true);
    expect(readOrbHelpPlace()).toEqual({ x: 408, y: 468 });
    writeOrbHelpPlace(null);
    expect(readOrbHelpPlace()).toBeNull();
    expect(localStorage.getItem('mnemo:orb_help_place')).toBeNull();
  });
});

describe('exampleAppName', () => {
  // The card's French sentence, as OrbHelpCard builds it from voice.help.openApp.
  const ask = () => exampleAppName('fr', name => `Ouvre ${name}`);

  it('the most launched app this machine has', async () => {
    getInstalled().mockResolvedValue(rows(['mnemo-atlas', 'Atlas'], ['mnemo-clio', 'MnemoClio'], ['ariadne', 'Ariadne']));
    recordLaunch('mnemo-clio');
    recordLaunch('mnemo-clio');
    recordLaunch('mnemo-atlas');
    expect(await ask()).toBe('MnemoClio');
  });

  it('a launched app that is no longer installed is skipped for the NEXT most launched, not the first by name', async () => {
    getInstalled().mockResolvedValue(rows(['mnemo-atlas', 'Atlas'], ['ariadne', 'Ariadne']));
    recordLaunch('gone-app');
    recordLaunch('gone-app');
    recordLaunch('mnemo-atlas');
    expect(await ask()).toBe('Atlas');
  });

  it('nothing launched yet: the first by name', async () => {
    getInstalled().mockResolvedValue(rows(['mnemo-clio', 'MnemoClio'], ['mnemo-atlas', 'Atlas'], ['ariadne', 'Ariadne']));
    expect(await ask()).toBe('Ariadne');
  });

  // The rule: a card never names an app whose own sentence opens another window.
  // « Brain » is such a name today: the one-word alias « brain » is the Neural
  // Map's, and a ONE-word cartridge name does not take a built-in's alias.
  it('never a name whose sentence the router sends to another window (« Ouvre Brain » opens the Neural Map)', async () => {
    getInstalled().mockResolvedValue(rows(['brain', 'Brain'], ['mnemo-atlas', 'Atlas']));
    recordLaunch('brain');
    recordLaunch('brain');
    expect(await ask()).toBe('Atlas');
    getInstalled().mockResolvedValue(rows(['brain', 'Brain']));
    expect(await ask()).toBeNull();
  });

  // It used to be « Memory Explorer »: the alias « memory » was read before the
  // cartridges and « Ouvre Memory Explorer » opened the Neural Map. The router
  // now lets a cartridge's whole multi-word name win, so the name IS citable.
  it('a multi-word name that contains an alias is cited, since the router opens it (2026-10-15)', async () => {
    getInstalled().mockResolvedValue(rows(['memory-explorer', 'Memory Explorer'], ['mnemo-atlas', 'Atlas']));
    recordLaunch('memory-explorer');
    recordLaunch('memory-explorer');
    expect(await ask()).toBe('Memory Explorer');
  });

  it('no app installed, or a list that cannot be read: no example, never a made-up name', async () => {
    getInstalled().mockResolvedValue({ success: true, plugins: [] });
    expect(await ask()).toBeNull();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    getInstalled().mockResolvedValue({ success: false, error: 'boom' });
    expect(await ask()).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
