// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The canvas half of the agent's setup door (doc 155 lot 1): a listed page
 * opens Settings like a click and answers ok; anything else is refused
 * without opening anything.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OPEN_SETTINGS_EVENT, consumeSettingsDeepLink, startAgentSettingsBridge, type AgentSettingsBridge,
} from './settingsDeepLink';

function fakeBridge() {
  let handler: ((req: { requestId: string; page: string }) => void) | null = null;
  const off = vi.fn();
  const bridge: AgentSettingsBridge = {
    onOpenSettings: (cb) => { handler = cb; return off; },
    openSettingsDone: vi.fn(),
  };
  return { bridge, off, send: (page: string) => handler?.({ requestId: 'r1', page }) };
}

afterEach(() => { consumeSettingsDeepLink(); });

describe('startAgentSettingsBridge', () => {
  it('a listed page opens Settings through the same deep link as a click, then answers ok', () => {
    const { bridge, send } = fakeBridge();
    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    startAgentSettingsBridge(bridge);
    send('api');
    expect(opened).toHaveBeenCalledTimes(1);
    expect(consumeSettingsDeepLink()).toEqual({ page: 'api' });
    expect(bridge.openSettingsDone).toHaveBeenCalledWith({ requestId: 'r1', ok: true });
    window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
  });

  it('🚨 Video opens on its Editing tab (an engine install), never on the remembered NVIDIA tab', () => {
    const { bridge, send } = fakeBridge();
    startAgentSettingsBridge(bridge);
    send('video');
    expect(consumeSettingsDeepLink()).toEqual({ page: 'video', tab: 'editing' });
  });

  it('an unlisted page is refused and nothing opens', () => {
    const { bridge, send } = fakeBridge();
    const opened = vi.fn();
    window.addEventListener(OPEN_SETTINGS_EVENT, opened);
    startAgentSettingsBridge(bridge);
    send('developer');
    expect(opened).not.toHaveBeenCalled();
    expect(consumeSettingsDeepLink()).toBeNull();
    expect(bridge.openSettingsDone).toHaveBeenCalledWith({ requestId: 'r1', ok: false, error: 'UNKNOWN_PAGE' });
    window.removeEventListener(OPEN_SETTINGS_EVENT, opened);
  });

  it('returns the unsubscribe, and a preload without the door is a no-op', () => {
    const { bridge, off } = fakeBridge();
    startAgentSettingsBridge(bridge)();
    expect(off).toHaveBeenCalledTimes(1);
    expect(() => startAgentSettingsBridge(undefined)()).not.toThrow();
  });
});
