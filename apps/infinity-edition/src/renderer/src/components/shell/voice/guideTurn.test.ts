// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * guideTurn — a path's settings gesture: the shell opens the page, the pinned
 * orb (its own window, no Settings in it) says where the page is.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

const shell = vi.hoisted(() => ({ pinned: false }));
vi.mock('../../../lib/shellWindow', () => ({ isFloatingOrbWindow: () => shell.pinned }));

import { actGuide, openGuideSettings } from './guideTurn';
import { consumeSettingsDeepLink, OPEN_SETTINGS_EVENT } from '../../../lib/settingsDeepLink';

const t = (key: string) => key;

afterEach(() => { shell.pinned = false; consumeSettingsDeepLink(); });

describe('openGuideSettings', () => {
  it('asks the shell to open the page on its tab, and lets the path speak', () => {
    const heard = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, heard);
    try {
      expect(openGuideSettings({ page: 'agents', tab: 'connect' }, t)).toBeNull();
      expect(heard).toHaveBeenCalledTimes(1);
      expect(consumeSettingsDeepLink()).toEqual({ page: 'agents', tab: 'connect' });
    } finally {
      window.removeEventListener(OPEN_SETTINGS_EVENT, heard);
    }
  });

  it('in the pinned orb, says where the page is and opens nothing', () => {
    shell.pinned = true;
    const heard = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, heard);
    try {
      expect(openGuideSettings({ page: 'agents', tab: 'connect' }, t)).toBe('guide.settingsInMain');
      expect(heard).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(OPEN_SETTINGS_EVENT, heard);
    }
  });
});

// Doc 207 §11.3: a person's path not approved (or changed since) is said, never shown as a code.
describe('actGuide, a path of the person not approved', () => {
  it('says so and where to approve it again', async () => {
    const run = window.mnemo.doors.run as unknown as ReturnType<typeof vi.fn>;
    run.mockResolvedValueOnce({ success: false, error: 'NOT_APPROVED' });
    const said = await actGuide({ app: '@x/site', at: { locale: 'fr', page: 'soiree', node: 'a', branch: 'yes' } }, 'fr', t);
    expect(said).toBe('guide.notApproved');
  });
});
