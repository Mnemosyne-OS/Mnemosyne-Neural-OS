// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * agendaBridge.test.ts — an agent's plan goes through the store, waits for
 * the first read, and comes back as the store's own verdict. Mirrors
 * todoBridge.test.ts.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { answerExternalAdd } from './agendaBridge';
import { resetAgendaStore, readAgendaState, loadAgenda } from './agendaStore';
import { emptyAgendaData } from './agendaShared';
import { MAX_PLAN_EVENTS } from './agendaPlan';
import { readArrivals, resetArrivals } from '../todo/todoArrivalStore';

function fileOnDisk(data: unknown) {
  (window.mnemo.vault.getConfig as ReturnType<typeof vi.fn>).mockResolvedValue({ rootPath: 'C:/vault' });
  (window.mnemo.dialog.readFile as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true, content: JSON.stringify(data) });
  (window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true });
}

beforeEach(() => {
  resetAgendaStore();
  resetArrivals();
  vi.clearAllMocks();
});

describe('answerExternalAdd', () => {
  it('waits for the first read, then files the events and answers with the store verdict', async () => {
    fileOnDisk(emptyAgendaData());
    expect(readAgendaState().status).toBe('idle');
    const res = await answerExternalAdd({
      requestId: 'r1',
      events: [{ title: 'Dentist', start: '2026-09-10T14:00:00' }],
      source: 'mcp',
    });
    expect(res).toMatchObject({ requestId: 'r1', ok: true, added: 1 });
    expect(window.mnemo.dialog.writeFile).toHaveBeenCalledTimes(1);
    const written = JSON.parse((window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mock.calls[0]![1]);
    expect(written.events[0].title).toBe('Dentist');
    expect(readAgendaState().status).toBe('ready');
  });

  it('refuses an empty plan — nothing written', async () => {
    fileOnDisk(emptyAgendaData());
    await loadAgenda();
    const res = await answerExternalAdd({ requestId: 'r2', events: [{ title: '', start: '' }], source: 'mcp' });
    expect(res).toMatchObject({ requestId: 'r2', ok: false, error: 'EMPTY_PLAN' });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('answers WRITE_FAILED, never ok, when the disk refuses', async () => {
    fileOnDisk(emptyAgendaData());
    await loadAgenda();
    (window.mnemo.dialog.writeFile as ReturnType<typeof vi.fn>).mockResolvedValue({ success: false, error: 'EACCES' });
    const res = await answerExternalAdd({
      requestId: 'r3', events: [{ title: 'a', start: '2026-09-10T14:00:00' }], source: 'mcp',
    });
    expect(res).toMatchObject({ requestId: 'r3', ok: false, error: 'WRITE_FAILED' });
  });

  // G3: the answer says what it refused, not only the log. An agent that sent
  // two events and reads `added: 1` must not have to guess where the other went.
  it('carries the refused count in the answer, next to what landed', async () => {
    fileOnDisk(emptyAgendaData());
    await loadAgenda();
    const res = await answerExternalAdd({
      requestId: 'r4',
      events: [{ title: 'Dentist', start: '2026-09-10T14:00:00' }, { title: 'No date', start: 'not-a-date' }],
      source: 'mcp',
    });
    expect(res).toMatchObject({ requestId: 'r4', ok: true, added: 1, skipped: 1, truncated: 0 });
  });

  it('carries the count cut by the per-call cap, and a refusal carries both counts too', async () => {
    fileOnDisk(emptyAgendaData());
    await loadAgenda();
    const many = Array.from({ length: MAX_PLAN_EVENTS + 3 }, (_, i) => ({ title: `e${i}`, start: '2026-09-10T14:00:00' }));
    const res = await answerExternalAdd({ requestId: 'r5', events: many, source: 'mcp' });
    expect(res).toMatchObject({ ok: true, added: MAX_PLAN_EVENTS, skipped: 0, truncated: 3 });

    const refused = await answerExternalAdd({
      requestId: 'r6', events: [{ title: 'x', start: 'not-a-date' }, { title: 'y', start: 'nope' }], source: 'mcp',
    });
    expect(refused).toMatchObject({ ok: false, error: 'EMPTY_PLAN', skipped: 2, truncated: 0 });
  });
});

/**
 * 🚨 THE SEAM, not the pieces. Filing an appointment announced NOTHING until
 * 2026-09-11 — `agendaBridge` pushed no notice at all, so an agent could put a
 * whole afternoon in the human's week with the shell silent. Measured by
 * filing one through the MCP and watching nothing happen.
 *
 * These go through the real store and the real plan rather than a mocked
 * outcome, because the first version of the wiring READ A FIELD THE CALLER DID
 * NOT FORWARD: `importAgendaPlan` returned no `filed`, the notice threw, and a
 * bridge that throws answers the agent WRITE_FAILED for a write that had just
 * succeeded. A mocked outcome would have carried whatever shape the test
 * invented and proven nothing.
 */
describe('answerExternalAdd — the shell is told', () => {
  it('names the appointments it filed, on the card', async () => {
    fileOnDisk(emptyAgendaData());
    const res = await answerExternalAdd({
      requestId: 'a1',
      events: [
        { title: 'Dentist', start: '2026-09-10T14:00:00' },
        { title: 'Holiday', start: '2026-09-12T00:00:00', allDay: true },
      ],
      source: 'mnemosyne-mcp',
      sourceName: 'Mnemosyne OS MCP',
    });
    expect(res).toMatchObject({ ok: true, added: 2 });

    const [card] = readArrivals();
    expect(card).toMatchObject({ kind: 'agendaFiled', source: 'mnemosyne-mcp', added: 2 });
    expect(card?.items?.map(i => i.label)).toEqual(['Dentist', 'Holiday']);
    // The all-day flag travels, so the card does not print a midnight nobody set.
    expect(card?.items?.[1]?.allDay).toBe(true);
  });

  it('says nothing when the plan was refused', async () => {
    fileOnDisk(emptyAgendaData());
    await loadAgenda();
    const res = await answerExternalAdd({ requestId: 'a2', events: [{ title: '', start: '' }], source: 'mnemosyne-mcp' });
    expect(res).toMatchObject({ ok: false });
    expect(readArrivals()).toHaveLength(0);
  });

  it('names only what LANDED, never what was refused', async () => {
    fileOnDisk(emptyAgendaData());
    const res = await answerExternalAdd({
      requestId: 'a3',
      events: [
        { title: 'Kept', start: '2026-09-10T14:00:00' },
        { title: 'Refused', start: 'not a date' },
      ],
      source: 'mnemosyne-mcp',
    });
    expect(res).toMatchObject({ ok: true, added: 1, skipped: 1 });
    expect(readArrivals()[0]?.items?.map(i => i.label)).toEqual(['Kept']);
  });
});
