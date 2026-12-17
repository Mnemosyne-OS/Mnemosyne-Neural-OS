// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { agentKeepRuleRun, agentKeepRules, agentKeepDestinations } from './agentKeepBridge';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('agentKeepBridge deadlines (rule 9)', () => {
  it('a rule pass that never answers comes back as TIMEOUT, not as a hang', async () => {
    vi.useFakeTimers();
    vi.spyOn(window.mnemo.cockpit, 'keepRuleRun').mockReturnValue(new Promise(() => {}));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = agentKeepRuleRun();
    await vi.advanceTimersByTimeAsync(300_000);
    await expect(res).resolves.toEqual({ success: false, error: 'Error: TIMEOUT' });
  });

  it('the rule list gives up after 15 s', async () => {
    vi.useFakeTimers();
    vi.spyOn(window.mnemo.cockpit, 'keepRules').mockReturnValue(new Promise(() => {}));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = agentKeepRules();
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(res).resolves.toEqual({ success: false, error: 'Error: TIMEOUT' });
  });

  it('keeps only the vaults that take Markdown', async () => {
    vi.spyOn(window.mnemo.capture, 'destinations').mockResolvedValue({
      success: true,
      data: { vaults: [
        { workspaceId: 'W/b', name: 'B', extensions: ['.MD'] },
        { workspaceId: 'W/img', name: 'Images', extensions: ['.png'] },
        { workspaceId: 'W/a', name: 'A', extensions: ['.md', '.pdf'] },
      ] },
    });
    await expect(agentKeepDestinations()).resolves.toEqual({
      success: true, vaults: [{ workspaceId: 'W/a', name: 'A' }, { workspaceId: 'W/b', name: 'B' }],
    });
  });
});
