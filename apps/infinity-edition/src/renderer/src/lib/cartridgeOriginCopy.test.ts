// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Doc 287: the shell runs a cartridge's storage copy before its frame loads,
 * once per cartridge, and waits while another window holds the copy. The
 * pages themselves run in Chromium (tools/security/cartridge-frame-harness,
 * origin-copy proof); here the orchestration.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ensureCartridgeStorage, __resetOriginCopy, COPY_FRAME_STYLE } from './cartridgeOriginCopy';
import { mockMnemo } from '../../../test/setup';
import { cartridgeOrigin } from '../../../shared/plugins/cartridgeOrigin';

const url = (id: string) => `${cartridgeOrigin(id)}/index.html`;

beforeEach(() => {
  __resetOriginCopy();
  mockMnemo.cartridgeOrigin.prepareCopy.mockReset().mockResolvedValue({ success: true, data: { needed: false } });
  mockMnemo.cartridgeOrigin.finishCopy.mockReset().mockResolvedValue({ success: true });
  mockMnemo.logs.note.mockClear();
});

const due = (id: string) => ({
  success: true,
  data: { needed: true, exportUrl: 'mnemo-plugin://app/__origin-copy__/export.html?t=x', importUrl: `${cartridgeOrigin(id)}/__origin-copy__/import.html?t=y`, origin: cartridgeOrigin(id) },
});

describe('ensureCartridgeStorage', () => {
  it('asks main nothing for a dev or hub server URL', async () => {
    await expect(ensureCartridgeStorage('crm', 'http://localhost:5222/index.html')).resolves.toMatchObject({ outcome: 'none', attempts: 0 });
    expect(mockMnemo.cartridgeOrigin.prepareCopy).not.toHaveBeenCalled();
  });

  it('resolves at once when main says no copy is due', async () => {
    await expect(ensureCartridgeStorage('crm', url('crm'))).resolves.toMatchObject({ outcome: 'none', attempts: 0, busyMs: 0 });
    expect(mockMnemo.cartridgeOrigin.prepareCopy).toHaveBeenCalledWith({ pluginId: 'crm' });
    expect(mockMnemo.cartridgeOrigin.finishCopy).not.toHaveBeenCalled();
  });

  it('runs one copy for a cartridge opened twice at once (a widget and a detached window)', async () => {
    await Promise.all([ensureCartridgeStorage('crm', url('crm')), ensureCartridgeStorage('crm', url('crm'))]);
    expect(mockMnemo.cartridgeOrigin.prepareCopy).toHaveBeenCalledTimes(1);
  });

  it('waits while another window holds the copy, then lets the cartridge load', async () => {
    mockMnemo.cartridgeOrigin.prepareCopy
      .mockResolvedValueOnce({ success: true, data: { needed: 'busy' } })
      .mockResolvedValueOnce({ success: true, data: { needed: false } });
    const timing = await ensureCartridgeStorage('crm', url('crm'));
    expect(mockMnemo.cartridgeOrigin.prepareCopy).toHaveBeenCalledTimes(2);
    // The launch line says the wait was another window's copy, not this one.
    expect(timing.busyMs).toBeGreaterThan(0);
    expect(timing.outcome).toBe('none');
  });

  it('stops after 3 failed attempts even if main keeps offering one', async () => {
    vi.useFakeTimers();
    try {
      mockMnemo.cartridgeOrigin.prepareCopy.mockResolvedValue(due('crm'));
      const done = ensureCartridgeStorage('crm', url('crm'));
      await vi.advanceTimersByTimeAsync(3 * 61_000);
      await expect(done).resolves.toMatchObject({ outcome: 'failed', attempts: 3 });
      expect(mockMnemo.cartridgeOrigin.prepareCopy).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a failed copy to main and never rejects: the cartridge loads anyway', async () => {
    vi.useFakeTimers();
    try {
      mockMnemo.cartridgeOrigin.prepareCopy.mockResolvedValueOnce(due('crm'));
      const done = ensureCartridgeStorage('crm', url('crm'));
      // jsdom runs no page: the export never answers, the deadline ends it.
      await vi.advanceTimersByTimeAsync(61_000);
      // The 60 s the export page held count in the line, though it never answered.
      await expect(done).resolves.toMatchObject({ outcome: 'failed', attempts: 1, exportMs: expect.any(Number) });
      expect((await done).exportMs).toBeGreaterThanOrEqual(60_000);
      expect(mockMnemo.cartridgeOrigin.finishCopy).toHaveBeenCalledWith(expect.objectContaining({ pluginId: 'crm', ok: false }));
      // Retried BEFORE the frame loads (doc 287 §4): main was asked again, and said no more.
      expect(mockMnemo.cartridgeOrigin.prepareCopy).toHaveBeenCalledTimes(2);
      // The hidden frames are gone.
      expect(document.querySelectorAll('iframe[aria-hidden="true"]').length).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says error when main never answers, with the 15 s it waited in `ask`', async () => {
    vi.useFakeTimers();
    try {
      mockMnemo.cartridgeOrigin.prepareCopy.mockReturnValueOnce(new Promise(() => {}));
      const done = ensureCartridgeStorage('crm', url('crm'));
      await vi.advanceTimersByTimeAsync(16_000);
      const timing = await done;
      expect(timing.outcome).toBe('error');
      expect(timing.askMs).toBeGreaterThanOrEqual(15_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says busy-timeout when another window keeps the copy past 100 s, and loads anyway', async () => {
    vi.useFakeTimers();
    try {
      mockMnemo.cartridgeOrigin.prepareCopy.mockResolvedValue({ success: true, data: { needed: 'busy' } });
      const done = ensureCartridgeStorage('crm', url('crm'));
      await vi.advanceTimersByTimeAsync(101_000);
      const timing = await done;
      expect(timing.outcome).toBe('busy-timeout');
      expect(timing.busyMs).toBeGreaterThanOrEqual(99_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lays its copy frames out, transparent, never display:none (an IDLE-priority process crawls)', async () => {
    vi.useFakeTimers();
    try {
      mockMnemo.cartridgeOrigin.prepareCopy.mockResolvedValueOnce(due('crm'));
      const done = ensureCartridgeStorage('crm', url('crm'));
      await vi.advanceTimersByTimeAsync(10);
      const frame = document.querySelector<HTMLIFrameElement>('iframe[aria-hidden="true"]');
      expect(frame).not.toBeNull();
      expect(frame!.style.display).not.toBe('none');
      expect(frame!.style.opacity).toBe('0');
      expect(frame!.style.width).toBe('1px');
      expect(frame!.style.pointerEvents).toBe('none');
      expect(COPY_FRAME_STYLE).not.toMatch(/display|visibility/);
      // Its start is dated in the main log, before any page answers.
      expect(mockMnemo.logs.note).toHaveBeenCalledWith(expect.stringMatching(/^\[ORIGIN-COPY\] crm: copy starts \(attempt 1, queued \d+ ms, asked in \d+ ms\)$/));
      await vi.advanceTimersByTimeAsync(61_000);
      await done;
    } finally {
      vi.useRealTimers();
    }
  });
});
