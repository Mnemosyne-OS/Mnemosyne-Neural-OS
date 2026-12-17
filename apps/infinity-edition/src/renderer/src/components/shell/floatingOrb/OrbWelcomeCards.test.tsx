// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The welcome cards beside the orb on an empty desktop (doc 31 §14.14, Tony
 * 2026-10-16). Pinned: each channel's answer becomes its verdict, a channel
 * that does not answer says « could not check » (never « none »), the buttons
 * go where the fix is, the column stays inside the screen, and the cards
 * follow the help switch.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { OPEN_HUB_EVENT, takePendingHubTab } from '../../../lib/hubDeepLink';
import { centredBand, firstAppPlace, installedAppCount, FIRST_APP_W, embedVerdict, gestureVerdict, hearingVerdict, keysVerdict, licenseVerdict, welcomeColumnX, WELCOME_CARD_W } from './orbWelcomeModel';
import { OPEN_SETTINGS_EVENT, peekSettingsDeepLink, consumeSettingsDeepLink } from '../../../lib/settingsDeepLink';
import { writeOrbHelpHidden, writeOrbHelpClosed } from './orbHelpStore';
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: vi.fn(async () => null) }));

import OrbWelcomeCards from './OrbWelcomeCards';
import { act } from '@testing-library/react';
import { setDevMode, setDevFlag, DEV_FLAG_NO_INTELLIGENCE, DEV_FLAG_UNLICENSED } from '../../../lib/devMode';

describe('orbWelcomeModel', () => {
  it('reads each channel into its verdict, and an unread one as unknown', () => {
    expect(gestureVerdict({ success: true, data: { enabled: true } })).toBe('on');
    expect(gestureVerdict({ success: true, data: { enabled: false } })).toBe('off');
    expect(gestureVerdict(null)).toBe('unknown');
    expect(gestureVerdict({ success: false })).toBe('unknown');

    expect(licenseVerdict({ address: null }, null)).toBe('no-wallet');
    expect(licenseVerdict({ address: '0xa' }, { success: true, data: { licensed: true } })).toBe('licensed');
    expect(licenseVerdict({ address: '0xa' }, { success: true, data: { licensed: false } })).toBe('unlicensed');
    // « Nobody checked » is not « no licence ».
    expect(licenseVerdict({ address: '0xa' }, { success: true, data: { licensed: false, unverified: true } })).toBe('unknown');
    expect(licenseVerdict(null, null)).toBe('unknown');

    expect(keysVerdict({ providers: ['gemini', 'openai'] })).toEqual({ kind: 'ok', count: 2 });
    expect(keysVerdict({ providers: [], serviceAccountJsonPath: 'C:/sa.json' })).toEqual({ kind: 'ok', count: 1 });
    expect(keysVerdict({ providers: [] })).toEqual({ kind: 'none' });
    expect(keysVerdict({ providers: [], unreadable: 'keychain refused' })).toEqual({ kind: 'locked' });
    expect(keysVerdict(null)).toEqual({ kind: 'unknown' });

    expect(embedVerdict({ embeddingMode: 'local' }, [{ id: 'e5' }], ['e5'])).toBe('ok');
    expect(embedVerdict({ embeddingMode: 'local' }, [{ id: 'other' }], ['e5'])).toBe('missing');
    expect(embedVerdict({ embeddingMode: 'cloud' }, null, ['e5'])).toBe('ok');
    expect(embedVerdict({ embeddingMode: 'local' }, null, ['e5'])).toBe('unknown');

    expect(hearingVerdict({ engine: 'local' })).toBe('ready');
    expect(hearingVerdict({ engine: null })).toBe('none');
    // The channel did not answer: not « no engine ».
    expect(hearingVerdict(null)).toBe('unknown');
  });

  it('puts the column on her right, inside the screen, and centres a band on her middle', () => {
    const free = { x: 0, y: 0, width: 1600, height: 900 };
    const orb = { x: 700, y: 366, width: 168, height: 168 };
    expect(welcomeColumnX(orb, free)).toBe(700 + 168 + 24);
    // Near the right edge: pushed left, never cut.
    expect(welcomeColumnX({ ...orb, x: 1500 }, free) + WELCOME_CARD_W).toBeLessThanOrEqual(1600);
    // [DOC-31 §14.14] « Tu peux centrer ? »: the band is symmetric around her middle, inside the free area.
    const band = centredBand(orb, free);
    expect(band.top + band.height / 2).toBe(366 + 84);
    expect(band.top).toBeGreaterThanOrEqual(0);
    expect(band.top + band.height).toBeLessThanOrEqual(900);
    // [DOC-31 §14.14] « Ajoute ta première app »: under her, centred on her, below her text field.
    const under = firstAppPlace(orb, free);
    expect(under.left + FIRST_APP_W / 2).toBe(700 + 84);
    expect(under.top).toBe(366 + 168 + 64);
    expect(under.top + under.height).toBeLessThanOrEqual(900);
    expect(installedAppCount({ success: true, plugins: [{}, {}] })).toBe(2);
    expect(installedAppCount({ success: false })).toBeNull();
    const high = centredBand({ ...orb, y: 40 }, free);
    expect(high.top + high.height / 2).toBe(40 + 84);
    expect(high.top).toBeGreaterThanOrEqual(0);
  });
});

describe('OrbWelcomeCards', () => {
  const m = window.mnemo as unknown as Record<string, Record<string, unknown>>;
  let pushGesture: ((s: { enabled: boolean }) => void) | null = null;
  beforeEach(() => {
    writeOrbHelpHidden(false);
    writeOrbHelpClosed(false);
    pushGesture = null;
    m.gesture = {
      ...m.gesture,
      get: vi.fn(async () => ({ success: true, data: { enabled: false } })),
      onSettingsChanged: vi.fn((cb: (s: { enabled: boolean }) => void) => { pushGesture = cb; return () => { pushGesture = null; }; }),
    };
    m.wallet = { ...m.wallet, get: vi.fn(async () => ({ address: '0xabc' })) };
    m.license = { ...m.license, getStatus: vi.fn(async () => ({ success: true, data: { licensed: false } })) };
    m.plugins = { ...m.plugins, getInstalled: vi.fn(async () => ({ success: true, plugins: [] })) };
    m.model = {
      ...m.model,
      getCloudKeyStatus: vi.fn(async () => ({ providers: ['gemini'], secure: true })),
      getConfig: vi.fn(async () => ({ embeddingMode: 'local' })),
      getInstalled: vi.fn(async () => { throw new Error('main not up'); }),
    };
  });

  const box = { x: 700, y: 366, width: 168, height: 168 };
  const free = { x: 0, y: 0, width: 1600, height: 900 };

  it('says what each line found, an unreadable one included, and sends each button where the fix is', async () => {
    render(<OrbWelcomeCards box={box} free={free} z={10} />);
    await waitFor(() => expect(screen.getByText('Gestures off.')).toBeTruthy());
    expect(screen.getByText('No licence active on your wallet yet.')).toBeTruthy();
    expect(screen.getByText('API keys saved: 1.')).toBeTruthy();
    // The installed models could not be read: « could not check », never « no model ».
    expect(screen.getByText('Embedding model: could not check.')).toBeTruthy();
    // [DOC-31 §14.14] « On a oublié la conf audio »: she says she cannot hear, and sends to Settings › Voice.
    expect(screen.getByText('I cannot hear you yet: no transcription engine.')).toBeTruthy();
    fireEvent.click(screen.getByText('Set up audio'));
    expect(peekSettingsDeepLink()?.page).toBe('voice');
    consumeSettingsDeepLink();

    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    fireEvent.click(screen.getByText('Turn gestures on'));
    window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
    expect(opened).toHaveBeenCalled();
    expect(peekSettingsDeepLink()).toEqual({ page: 'gestures', tab: 'camera' });
    consumeSettingsDeepLink();

    const wallet = vi.fn();
    window.addEventListener('mnemo:open-wallet', wallet);
    fireEvent.click(screen.getByText('Ask for activation'));
    window.removeEventListener('mnemo:open-wallet', wallet);
    expect(wallet).toHaveBeenCalledTimes(1);
  });

  // [DOC-169 §2.4] The keys button names its tab: without it, Intelligence opens on the remembered one.
  it('with no key saved, the keys button opens Intelligence on the Access tab', async () => {
    m.model = { ...m.model, getCloudKeyStatus: vi.fn(async () => ({ providers: [], secure: true })) };
    render(<OrbWelcomeCards box={box} free={free} z={10} />);
    await waitFor(() => expect(screen.getByText('No API key: Mnemosyne credits or a local model.')).toBeTruthy());
    fireEvent.click(screen.getByText('API keys'));
    expect(peekSettingsDeepLink()).toEqual({ page: 'api', tab: 'keys' });
    consumeSettingsDeepLink();
  });

  // [DOC-31 §14.14] Field 2026-10-16: « pas synchro avec l'icône geste, ni avec les simulations du mode dev ».
  it('follows the gesture button and the dev-mode simulations as they change', async () => {
    render(<OrbWelcomeCards box={box} free={free} z={10} />);
    await waitFor(() => expect(screen.getByText('Gestures off.')).toBeTruthy());
    act(() => { pushGesture?.({ enabled: true }); });
    expect(screen.getByText('Gestures on.')).toBeTruthy();

    act(() => { setDevMode(true); setDevFlag(DEV_FLAG_NO_INTELLIGENCE, true); });
    expect(screen.getByText('No API key: Mnemosyne credits or a local model.')).toBeTruthy();
    act(() => { setDevFlag(DEV_FLAG_NO_INTELLIGENCE, false); });
    expect(screen.getByText('API keys saved: 1.')).toBeTruthy();
    // A flag without dev mode changes nothing.
    act(() => { setDevMode(false); setDevFlag(DEV_FLAG_NO_INTELLIGENCE, true); });
    expect(screen.getByText('API keys saved: 1.')).toBeTruthy();
    act(() => { setDevFlag(DEV_FLAG_NO_INTELLIGENCE, false); });
  });

  it('shows a simulated unlicensed wallet in dev mode', async () => {
    m.license = { ...m.license, getStatus: vi.fn(async () => ({ success: true, data: { licensed: true } })) };
    setDevMode(true); setDevFlag(DEV_FLAG_UNLICENSED, true);
    render(<OrbWelcomeCards box={box} free={free} z={10} />);
    await waitFor(() => expect(screen.getByText('No licence active on your wallet yet.')).toBeTruthy());
    act(() => { setDevFlag(DEV_FLAG_UNLICENSED, false); });
    expect(screen.getByText('Wallet and licence active.')).toBeTruthy();
    setDevMode(false);
  });

  it('invites the first app in two halves, apps and Memory Packs, each to its page of the Hub', async () => {
    render(<OrbWelcomeCards box={box} free={free} z={10} />);
    await waitFor(() => expect(screen.getByText('Add your first app')).toBeTruthy());
    const hub = vi.fn();
    window.addEventListener(OPEN_HUB_EVENT, hub);
    fireEvent.click(screen.getByText('Browse the apps'));
    expect(takePendingHubTab()).toBeNull();
    fireEvent.click(screen.getByText('See the Memory Packs'));
    expect(takePendingHubTab()).toBe('packs');
    window.removeEventListener(OPEN_HUB_EVENT, hub);
    expect(hub).toHaveBeenCalledTimes(2);
  });

  it('says « an app », not « your first », once one is installed', async () => {
    m.plugins = { ...m.plugins, getInstalled: vi.fn(async () => ({ success: true, plugins: [{ id: 'x' }] })) };
    render(<OrbWelcomeCards box={box} free={free} z={10} />);
    await waitFor(() => expect(screen.getByText('Add an app')).toBeTruthy());
  });

  // [DOC-31 §14.14] « Un petit scénario d'apparition, effet whaou »: each card lands in its turn, from its side.
  it('lands the cards one after the other, the column from her right, the first app from below', () => {
    render(<OrbWelcomeCards box={box} free={free} z={10} />);
    const delay = (id: string) => parseInt(screen.getByTestId(id).style.getPropertyValue('--owd'), 10);
    for (const id of ['orb-welcome-audio', 'orb-welcome-voice', 'orb-welcome-setup', 'orb-welcome-first-app']) {
      expect(screen.getByTestId(id).className).toContain('orb-welcome-in');
    }
    expect(delay('orb-welcome-audio')).toBeLessThan(delay('orb-welcome-voice'));
    expect(delay('orb-welcome-voice')).toBeLessThan(delay('orb-welcome-setup'));
    expect(delay('orb-welcome-setup')).toBeLessThan(delay('orb-welcome-first-app'));
    expect(screen.getByTestId('orb-welcome-audio').style.getPropertyValue('--owx')).toBe('28px');
    expect(screen.getByTestId('orb-welcome-first-app').style.getPropertyValue('--owy')).toBe('24px');
  });

  it('follows the help switch, and ✕ closes one card', async () => {
    writeOrbHelpHidden(true);
    const view = render(<OrbWelcomeCards box={box} free={free} z={10} />);
    expect(screen.queryByTestId('orb-welcome')).toBeNull();
    view.unmount();
    writeOrbHelpHidden(false);
    render(<OrbWelcomeCards box={box} free={free} z={10} />);
    expect(screen.getByTestId('orb-welcome-audio')).toBeTruthy();
    fireEvent.click(within(screen.getByTestId('orb-welcome-audio')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('orb-welcome-audio')).toBeNull();
    expect(screen.getByTestId('orb-welcome-voice')).toBeTruthy();
    expect(screen.getByTestId('orb-welcome-setup')).toBeTruthy();
  });
});
