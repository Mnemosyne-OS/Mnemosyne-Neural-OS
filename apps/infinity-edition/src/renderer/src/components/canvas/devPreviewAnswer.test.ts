// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * What the board answers to an agent's preview request (doc 131 lot 0b).
 */
import { describe, it, expect, vi } from 'vitest';
import { answerDevPreview, parseDevPreviewRequest, type DevPreviewDeps } from './devPreviewAnswer';

const deps = (over: Partial<DevPreviewDeps> = {}): DevPreviewDeps => ({
  launch: vi.fn(async () => ({ success: true })),
  reload: vi.fn(),
  isOpen: () => false,
  desktopName: () => 'Dev',
  ...over,
});

describe('answerDevPreview', () => {
  it('open: launches on the active board and names it', async () => {
    const d = deps();
    expect(await answerDevPreview({ requestId: 'r', pluginId: 'crm', action: 'open' }, d)).toEqual({ requestId: 'r', ok: true, desktop: 'Dev', wasOpen: false });
    expect(d.launch).toHaveBeenCalledWith('crm');
  });

  it('open: the answer names the board ACTUALLY active, never an assumed « Dev »', async () => {
    const d = deps({ desktopName: () => 'Perso' });
    expect(await answerDevPreview({ requestId: 'r', pluginId: 'crm', action: 'open' }, d)).toMatchObject({ ok: true, desktop: 'Perso' });
  });

  it('reload: only a window that is OPEN; otherwise NOT_OPEN and nothing reloaded', async () => {
    const closed = deps();
    expect(await answerDevPreview({ requestId: 'r', pluginId: 'crm', action: 'reload' }, closed)).toMatchObject({ ok: false, error: expect.stringMatching(/^NOT_OPEN/) });
    expect(closed.reload).not.toHaveBeenCalled();
    const open = deps({ isOpen: () => true });
    expect(await answerDevPreview({ requestId: 'r', pluginId: 'crm', action: 'reload' }, open)).toMatchObject({ ok: true, wasOpen: true });
    expect(open.reload).toHaveBeenCalledWith('crm');
  });

  it('a failed or throwing launch is an answer, never a silence', async () => {
    expect(await answerDevPreview({ requestId: 'r', pluginId: 'crm', action: 'open' }, deps({ launch: async () => ({ success: false, error: 'NOT_INSTALLED' }) })))
      .toMatchObject({ ok: false, error: 'NOT_INSTALLED' });
    expect(await answerDevPreview({ requestId: 'r', pluginId: 'crm', action: 'open' }, deps({ launch: async () => { throw new Error('boom'); } })))
      .toMatchObject({ ok: false, error: 'LAUNCH_FAILED: boom' });
  });

  it('parses only well-formed requests', () => {
    expect(parseDevPreviewRequest({ requestId: 'r', pluginId: 'x', action: 'open' })).toEqual({ requestId: 'r', pluginId: 'x', action: 'open' });
    expect(parseDevPreviewRequest({ requestId: 'r', pluginId: 'x', action: 'rm' })).toBeNull();
    expect(parseDevPreviewRequest({ requestId: 'r', pluginId: '', action: 'open' })).toBeNull();
    expect(parseDevPreviewRequest(null)).toBeNull();
  });
});
