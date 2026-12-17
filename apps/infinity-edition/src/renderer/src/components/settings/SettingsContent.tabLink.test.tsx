// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsContent.tabLink.test.tsx — a tab link travels through the container
 * to the page (doc 169 §2.4).
 *
 * The container and the pages each had their own test and nothing mounted the
 * CABLE: SettingsContent must keep a `{ page, tab }` link pending
 * (linkHasPayload) long enough for the page to mount and read it, and must
 * NOT keep a tab no page reads. Same shape as SettingsContent.rebuildLink,
 * which proved the cable for `rebuildAll`. Promoted from the review's probe.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, waitFor } from '@testing-library/react';
import SettingsContent from './SettingsContent';
import { setLang } from '../../i18n/useI18n';
import { openSettingsAt, consumeSettingsDeepLink, peekSettingsDeepLink } from '../../lib/settingsDeepLink';

const model = () => window.mnemo.model as unknown as Record<'getConfig' | 'saveConfig', ReturnType<typeof vi.fn>>;
const vault = () => window.mnemo.vault as unknown as Record<string, ReturnType<typeof vi.fn>>;
const panel = (prefix: string, id: string) => document.getElementById(`${prefix}-panel-${id}`);
/** The whole container mounts a lazy page: under a loaded run the default 1 s is not enough. */
const MOUNT = { timeout: 5000 };

const NOTES = {
  manifest: {
    id: 'uuid-notes', displayName: 'Notes', type: 'CUSTOM', color: '#8e8e93',
    absolutePath: 'C:/vaults/notes', permissions: { protection: 'NORMAL' }, docWatchTargets: [],
  },
  children: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  consumeSettingsDeepLink();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
  setLang('en');
  model().getConfig.mockResolvedValue({});
  model().saveConfig.mockResolvedValue({ success: true });
  vault().hasWorkspace!.mockResolvedValue(true);
  vault().scanTree!.mockResolvedValue({ success: true, nodes: [NOTES] });
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; consumeSettingsDeepLink(); });

async function mountSettings() {
  await act(async () => { render(<SettingsContent onClose={() => {}} onReset={() => {}} />); });
}

describe('a tab link travels through the container to the page', () => {
  it('from another page: Intelligence opens on the tab the link names, and the link is consumed', async () => {
    await mountSettings();
    // Opened on Profile; the person last used Intelligence on Costs.
    localStorage.setItem('mnemo:api_settings_tab', 'costs');

    await act(async () => { openSettingsAt({ page: 'api', tab: 'memory' }); });

    await waitFor(() => expect(panel('api', 'memory')).not.toBeNull(), MOUNT)
    expect(panel('api', 'memory')).not.toHaveAttribute('hidden');
    expect(panel('api', 'costs')).toHaveAttribute('hidden');
    expect(peekSettingsDeepLink()).toBeNull();
    // The link served that visit only: the remembered tab is still the person's.
    expect(localStorage.getItem('mnemo:api_settings_tab')).toBe('costs');
  });

  it('from another page: Gestures opens on Camera over a remembered Board', async () => {
    await mountSettings();
    localStorage.setItem('mnemo:gesture_settings_tab', 'board');

    await act(async () => { openSettingsAt({ page: 'gestures', tab: 'camera' }); });

    await waitFor(() => expect(panel('gestures', 'camera')).not.toBeNull(), MOUNT)
    expect(panel('gestures', 'camera')).not.toHaveAttribute('hidden');
    expect(panel('gestures', 'board')).toHaveAttribute('hidden');
    expect(peekSettingsDeepLink()).toBeNull();
  });
});

describe('a tab link aimed at a page that reads no tab', () => {
  it('is not kept pending once the page opened (it would steer the next opening of Settings)', async () => {
    await mountSettings();

    await act(async () => { openSettingsAt({ page: 'vaults', tab: 'import' }); });
    await screen.findByRole('tab', { name: 'Vaults' }, MOUNT);
    await act(async () => {});

    expect(peekSettingsDeepLink()).toBeNull();
  });
});
