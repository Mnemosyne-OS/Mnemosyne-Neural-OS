// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * chatOpsLog.test.ts — the line reaches the journal, and a bridge that is not
 * there says so.
 *
 * This file exists because of a field trial that could not be diagnosed: the
 * lines were all in the renderer's console, which reaches no journal and no
 * file. A helper that silently did nothing would have produced the same silence
 * a second time, for a different reason.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { opsLog, resetOpsLogWarning } from './chatOpsLog';

const note = vi.fn();

beforeEach(() => {
  note.mockReset();
  resetOpsLogWarning();
  vi.restoreAllMocks();
  (window as unknown as { mnemo: unknown }).mnemo = { logs: { note } };
});

describe('opsLog', () => {
  it('sends the line to the journal, tagged', () => {
    opsLog('2 change(s) proposed');
    expect(note).toHaveBeenCalledWith('[CHAT-OPS] 2 change(s) proposed');
  });

  it('keeps the console line as well, for the DevTools it is read in while working', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    opsLog('hello');
    expect(info).toHaveBeenCalledWith('[CHAT-OPS] hello');
  });

  it('🎭 says out loud when the bridge is missing, instead of dropping the line', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    (window as unknown as { mnemo: unknown }).mnemo = {};
    opsLog('hello');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('NOT reaching the app journal');
  });

  it('says it once per session, not once per turn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    (window as unknown as { mnemo: unknown }).mnemo = {};
    opsLog('a'); opsLog('b'); opsLog('c');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a journal that throws is reported, and never takes the turn down with it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    note.mockImplementation(() => { throw new Error('ipc gone'); });
    expect(() => opsLog('hello')).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('survives a preload that never installed window.mnemo at all', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    delete (window as unknown as { mnemo?: unknown }).mnemo;
    expect(() => opsLog('hello')).not.toThrow();
  });
});
