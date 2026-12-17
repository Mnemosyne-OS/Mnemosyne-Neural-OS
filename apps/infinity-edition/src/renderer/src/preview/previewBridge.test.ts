// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BETA_QUEST_RETIRED_KEY, buildPreviewBridge, needsPreviewBridge, quietFirstRun } from './previewBridge';
import { LICENSE_OFFER_KEY } from '../components/licenseOffer/licenseOfferModel';
import { DAILY_PREFS_KEY } from '../components/widgets/agenda/dailyPrefs';
import { ORB_HELP_HIDDEN_KEY } from '../components/shell/floatingOrb/orbHelpStore';

const browser = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const electron = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) mnemosyne-os/2.4.5 Chrome/130.0.0.0 Electron/33.0.0 Safari/537.36';

describe('needsPreviewBridge', () => {
  it('installs in a plain browser with no bridge', () => {
    expect(needsPreviewBridge({ navigator: { userAgent: browser } })).toBe(true);
  });

  it('leaves the real bridge alone', () => {
    expect(needsPreviewBridge({ mnemo: {}, navigator: { userAgent: browser } })).toBe(false);
  });

  it('never fakes the bridge inside Electron, even when it is missing', () => {
    expect(needsPreviewBridge({ navigator: { userAgent: electron } })).toBe(false);
  });
});

describe('buildPreviewBridge', () => {
  it('answers configured calls from the shared table', async () => {
    const bridge = buildPreviewBridge();
    await expect(bridge.version.get()).resolves.toMatchObject({ platform: 'win32' });
    expect(bridge.todo.onExternalAdd(() => {})).toBeTypeOf('function');
  });

  it('answers an unconfigured call with an IPC refusal', async () => {
    const bridge = buildPreviewBridge();
    await expect(bridge.todo.externalAddDone()).resolves.toEqual({ success: false, error: 'PREVIEW_NO_APP' });
  });

  it('gives every subscription an unsubscribe function', () => {
    const bridge = buildPreviewBridge();
    const missing: string[] = [];
    const walk = (node: Record<string, any>, path: string): void => {
      for (const [key, value] of Object.entries(node)) {
        if (typeof value === 'function' && /^on[A-Z]/.test(key)) {
          if (typeof value(() => {}) !== 'function') missing.push(`${path}.${key}`);
        } else if (value && typeof value === 'object' && !Array.isArray(value)) {
          walk(value, `${path}.${key}`);
        }
      }
    };
    walk(bridge, 'mnemo');
    expect(missing).toEqual([]);
  });

  it('opens on the board, keeps a saved profile, and brings the wizard back on reset', async () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    } as unknown as Storage;
    const bridge = buildPreviewBridge(storage);
    await expect(bridge.profile.has()).resolves.toBe(true);
    await expect(bridge.profile.get()).resolves.toBeNull();
    await bridge.profile.save({ userName: 'Ada' });
    await bridge.profile.save({ language: 'en' });
    await expect(buildPreviewBridge(storage).profile.get()).resolves.toEqual({ userName: 'Ada', language: 'en' });
    await bridge.profile.reset();
    await expect(bridge.profile.has()).resolves.toBe(false);
    await expect(bridge.profile.get()).resolves.toBeNull();
    await bridge.profile.save({ userName: 'Ada' });
    await expect(bridge.profile.has()).resolves.toBe(true);
  });

  it('quiets the first run: licence offer, first steps, My day and the orb cards, and keeps a value already there', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    } as unknown as Storage;
    quietFirstRun(storage);
    expect(store.get(LICENSE_OFFER_KEY)).toBe('retired');
    expect(store.get(BETA_QUEST_RETIRED_KEY)).toBe('1');
    expect(JSON.parse(store.get(DAILY_PREFS_KEY) ?? 'null')).toEqual({ myDayAutoOpen: false });
    expect(store.get(ORB_HELP_HIDDEN_KEY)).toBe('true');
    store.set(LICENSE_OFFER_KEY, 'eligible');
    store.set(DAILY_PREFS_KEY, '{"myDayAutoOpen":true}');
    quietFirstRun(storage);
    expect(store.get(LICENSE_OFFER_KEY)).toBe('eligible');
    expect(store.get(DAILY_PREFS_KEY)).toBe('{"myDayAutoOpen":true}');
  });

  it('has a placeholder wallet, so the Wallet window does not open at launch', async () => {
    await expect(buildPreviewBridge().wallet.get()).resolves.toEqual({ address: `0x${'0'.repeat(40)}` });
  });

  it('presets the key BetaQuestHud really reads', () => {
    const hud = readFileSync(join(__dirname, '../components/beta/BetaQuestHud.tsx'), 'utf8');
    expect(hud).toContain(`const RETIRED_KEY = '${BETA_QUEST_RETIRED_KEY}';`);
  });

  it('builds a fresh bridge each time', () => {
    const a = buildPreviewBridge();
    a.version.get.mockResolvedValue('changed');
    expect(buildPreviewBridge().version.get).not.toBe(a.version.get);
  });
});
