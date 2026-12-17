// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaStore.test.ts — the two refusals that protect the file, mirroring
 * todoStore's own tests (same guards, same reasons).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { loadAgenda, reloadAgenda, mutateAgenda, readAgenda, readAgendaState, resetAgendaStore } from './agendaStore';
import { emptyAgendaData, type AgendaData } from './agendaShared';

const mnemo = () => window.mnemo as unknown as {
  vault: { getConfig: ReturnType<typeof vi.fn> };
  dialog: { readFile: ReturnType<typeof vi.fn>; writeFile: ReturnType<typeof vi.fn> };
};

function file(data: unknown): { success: true; content: string } {
  return { success: true, content: JSON.stringify(data) };
}

const SAMPLE: AgendaData = {
  events: [{ id: 'e1', title: 'Standup', startAt: 1_700_000_000_000 }],
};

beforeEach(() => {
  resetAgendaStore();
  vi.clearAllMocks();
  mnemo().vault.getConfig.mockResolvedValue({ rootPath: 'C:/memory' });
  mnemo().dialog.readFile.mockResolvedValue(file(SAMPLE));
  mnemo().dialog.writeFile.mockResolvedValue({ success: true });
});

afterEach(() => resetAgendaStore());

describe('loadAgenda', () => {
  it('reads the file next to the vault root', async () => {
    await loadAgenda();
    expect(mnemo().dialog.readFile).toHaveBeenCalledWith('C:/memory/agenda_widget.json');
    expect(readAgendaState().status).toBe('ready');
    expect(readAgenda().events).toHaveLength(1);
  });

  it('reports "no workspace" instead of an empty calendar', async () => {
    mnemo().vault.getConfig.mockResolvedValue(null);
    await loadAgenda();
    expect(readAgendaState().status).toBe('noVault');
    expect(mnemo().dialog.readFile).not.toHaveBeenCalled();
  });

  it('creates an empty file on the first run', async () => {
    // The exact sentence `dialog:readFile` answers for a missing file.
    mnemo().dialog.readFile.mockResolvedValue({ success: false, error: 'File does not exist' });
    await loadAgenda();
    expect(mnemo().dialog.writeFile).toHaveBeenCalledTimes(1);
    expect(readAgendaState().status).toBe('ready');
  });

  // 🚨 A file that EXISTS and cannot be read is not a first run. Every
  // non-success used to take the first-run branch, which wrote an empty
  // calendar over a locked (EBUSY) or protected (EPERM) file full of events.
  it('does NOT overwrite a file it could not read — a locked file is an error, not a first run', async () => {
    mnemo().dialog.readFile.mockResolvedValue({ success: false, error: 'Error: EBUSY: resource busy or locked' });
    await loadAgenda();
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
    expect(readAgendaState().status).toBe('error');
    expect(readAgendaState().error).toContain('EBUSY');
    // And nothing can be written on top of it afterwards either.
    expect(await mutateAgenda(d => ({ ...d, events: [] }))).toBe(false);
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });

  it('leaves a file it cannot parse ALONE and says so', async () => {
    mnemo().dialog.readFile.mockResolvedValue({ success: true, content: '{ not json' });
    await loadAgenda();
    expect(readAgendaState().status).toBe('error');
    expect(readAgendaState().error).toBe('PARSE');
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });

  it('leaves a file that is not an agenda file ALONE and says so', async () => {
    mnemo().dialog.readFile.mockResolvedValue(file({ chapters: ['a novel'] }));
    await loadAgenda();
    expect(readAgendaState().status).toBe('error');
    expect(readAgendaState().error).toBe('SHAPE');
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });

  it('shares one read between concurrent callers', async () => {
    await Promise.all([loadAgenda(), loadAgenda(), loadAgenda()]);
    expect(mnemo().dialog.readFile).toHaveBeenCalledTimes(1);
  });

  it('reloadAgenda goes back to disk', async () => {
    await loadAgenda();
    await reloadAgenda();
    expect(mnemo().dialog.readFile).toHaveBeenCalledTimes(2);
  });
});

describe('mutateAgenda', () => {
  it('REFUSES before the file has been read, and writes nothing', async () => {
    const ok = await mutateAgenda(() => emptyAgendaData());
    expect(ok).toBe(false);
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });

  it('writes the new value and reports saved', async () => {
    await loadAgenda();
    const ok = await mutateAgenda(d => ({
      events: [...d.events, { id: 'e2', title: 'Dentist', startAt: 1_700_100_000_000 }],
    }));
    expect(ok).toBe(true);
    expect(mnemo().dialog.writeFile).toHaveBeenCalledTimes(1);
    expect(readAgenda().events).toHaveLength(2);
    expect(readAgendaState().save).toBe('saved');
  });

  it('writes nothing when the change is a no-op', async () => {
    await loadAgenda();
    const ok = await mutateAgenda(d => d);
    expect(ok).toBe(false);
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });

  it('keeps what was written when the write fails, and flags the error', async () => {
    await loadAgenda();
    mnemo().dialog.writeFile.mockResolvedValue({ success: false, error: 'EACCES' });
    const ok = await mutateAgenda(d => ({
      events: [...d.events, { id: 'e2', title: 'Dentist', startAt: 1_700_100_000_000 }],
    }));
    expect(ok).toBe(false);
    expect(readAgenda().events).toHaveLength(2);
    expect(readAgendaState().save).toBe('error');
  });
});
