// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaStore.reload.test.ts — two reads in flight at once.
 *
 * `reloadAgenda` drops the in-flight handle on purpose, so its own read is
 * not deduplicated into the one already running. That is correct and it is
 * also what puts two reads on the wire — and the store publishes whatever
 * answers LAST. Pressing reload during a slow boot read would then show the
 * file as it was BEFORE the reload, which is the one thing that button
 * exists not to do.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { loadAgenda, reloadAgenda, readAgenda, readAgendaState, resetAgendaStore } from './agendaStore';

const mnemo = () => window.mnemo as unknown as {
  vault: { getConfig: ReturnType<typeof vi.fn> };
  dialog: { readFile: ReturnType<typeof vi.fn>; writeFile: ReturnType<typeof vi.fn> };
};

function agenda(title: string): { success: true; content: string } {
  return { success: true, content: JSON.stringify({ events: [{ id: 'e1', title, startAt: 1000 }] }) };
}

beforeEach(() => {
  resetAgendaStore();
  vi.clearAllMocks();
  mnemo().vault.getConfig.mockResolvedValue({ rootPath: 'C:/memory' });
  mnemo().dialog.writeFile.mockResolvedValue({ success: true });
});

afterEach(() => resetAgendaStore());

describe('reloadAgenda while a read is already running', () => {
  it('shows the reload\'s answer, even when the older read finishes after it', async () => {
    let releaseOld: (v: unknown) => void = () => {};
    const old = new Promise(resolve => { releaseOld = resolve; });

    mnemo().dialog.readFile
      .mockImplementationOnce(async () => { await old; return agenda('STALE'); })
      .mockImplementationOnce(async () => agenda('FRESH'));

    const first = loadAgenda();
    const second = reloadAgenda();
    await second;
    expect(readAgenda().events[0]?.title).toBe('FRESH');

    // Now the slow one answers. It must not speak.
    releaseOld(null);
    await first;
    expect(readAgenda().events[0]?.title).toBe('FRESH');
    expect(readAgendaState().status).toBe('ready');
  });

  it('a superseded read cannot drag the widget back into "loading" either', async () => {
    let releaseOld: (v: unknown) => void = () => {};
    const old = new Promise(resolve => { releaseOld = resolve; });
    mnemo().dialog.readFile
      .mockImplementationOnce(async () => { await old; return { success: false, error: 'ENOENT' }; })
      .mockImplementationOnce(async () => agenda('FRESH'));

    const first = loadAgenda();
    await reloadAgenda();
    releaseOld(null);
    await first;
    // The older read fell into the "absent file, create it" branch; letting
    // it publish would have replaced the file just read with an empty one.
    expect(readAgenda().events[0]?.title).toBe('FRESH');
  });

  it('the superseded read does not free the slot the newer one is using', async () => {
    let releaseOld: (v: unknown) => void = () => {};
    const old = new Promise(resolve => { releaseOld = resolve; });
    let releaseNew: (v: unknown) => void = () => {};
    const fresh = new Promise(resolve => { releaseNew = resolve; });

    mnemo().dialog.readFile
      .mockImplementationOnce(async () => { await old; return agenda('STALE'); })
      .mockImplementationOnce(async () => { await fresh; return agenda('FRESH'); });

    const first = loadAgenda();
    const second = reloadAgenda();
    releaseOld(null);
    await first;

    // Still one read outstanding: a caller now must JOIN it, never start a third.
    void loadAgenda();
    expect(mnemo().dialog.readFile).toHaveBeenCalledTimes(2);

    releaseNew(null);
    await second;
    expect(readAgenda().events[0]?.title).toBe('FRESH');
  });
});
