// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, expect, it, vi } from 'vitest';
import { cartridgeActions } from './pluginCartridgeActions';
import { OPEN_SETTINGS_EVENT, consumeSettingsDeepLink } from '../../lib/settingsDeepLink';
import type { ActionContext } from './pluginBridgeTypes';

const run = (payload: unknown, fromFocusedFrame: boolean) =>
  cartridgeActions['settings.open']!.handler({ pluginId: 'artisan-studio', payload, fromFocusedFrame } as unknown as ActionContext);

describe('settings.open (a cartridge points at an install)', () => {
  it('opens Settings on Images from a click in the frame', () => {
    const heard = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, heard);
    expect(run({ page: 'theia' }, true)).toEqual({ page: 'theia' });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(consumeSettingsDeepLink()).toEqual({ page: 'theia' });
    window.removeEventListener(OPEN_SETTINGS_EVENT, heard);
  });

  it('🚨 lands on the Editing tab of Video, where ffmpeg is installed, not on the remembered tab', () => {
    expect(run({ page: 'video' }, true)).toEqual({ page: 'video' });
    expect(consumeSettingsDeepLink()).toEqual({ page: 'video', tab: 'editing' });
  });

  it('refuses without a click, and refuses any page outside the short list', () => {
    expect(() => run({ page: 'theia' }, false)).toThrow('NOT_FROM_A_GESTURE');
    for (const page of ['api', 'vaults', 'developer', undefined]) {
      expect(() => run({ page }, true)).toThrow('UNKNOWN_SETTINGS_PAGE');
    }
    expect(consumeSettingsDeepLink()).toBeNull();
  });
});
