// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The evening journal's editor (doc 154 lot 6): the proposal composed by code
 * on open, edited by the person, filed in the vault THEY pick (nothing
 * preselected, a sandbox never offered, a MAXIMUM vault marked), written as
 * UTF-8 Markdown through the capture door; closing writes nothing; the model
 * is one click, memory off, its estimate said before. Nothing reaches a real
 * vault or a real model: the bridge is mocked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import JournalDialog from './JournalDialog';
import { resetAgendaStore } from './agendaStore';
import { resetTodoStore } from '../todo/todoStore';
import { resetCockpitForTests } from '../../canvas/cockpit/cockpitStore';
import { readJournalDraft, saveJournalDraft } from './journalDraft';
import { getCockpitState } from '../../canvas/cockpit/cockpitStore';
import { journalCard, publishJournal } from './journalPublish';
import { buildJournal, journalSourceId, JOURNAL_MODEL_MAX_TOKENS } from './journalModel';
import { emptyTodoData } from '../todo/todoShared';
import { mockMnemo } from '../../../../../test/setup';

const DAY = '2026-10-14';

function seed(todo: unknown = emptyTodoData()): void {
  vi.mocked(window.mnemo.vault.getConfig).mockResolvedValue({ rootPath: 'C:/vault' } as never);
  vi.mocked(window.mnemo.dialog.readFile).mockImplementation(async (path: string) => {
    if (path.endsWith('agenda_widget.json')) return { success: true, content: JSON.stringify({ events: [] }) } as never;
    if (path.endsWith('todo_widget.json')) return { success: true, content: JSON.stringify(todo) } as never;
    return { success: false, error: 'File does not exist' } as never;
  });
  mockMnemo.recorder.list.mockResolvedValue({ success: true, data: { sessions: [], active: null, transcribing: null, readiness: {}, live: null } });
  mockMnemo.capture.destinations.mockResolvedValue({ success: true, data: { vaults: [
    { workspaceId: 'w-notes', name: 'NOTES', extensions: ['.md', '.txt'], protection: 'NORMAL', sandbox: false, manifestRead: true },
    { workspaceId: 'w-private', name: 'JOURNAL', extensions: ['.md'], protection: 'MAXIMUM', sandbox: false, manifestRead: true },
    { workspaceId: 'w-box', name: 'MUSE', extensions: ['.md'], protection: 'NORMAL', sandbox: true, manifestRead: true },
    { workspaceId: 'w-img', name: 'PHOTOS', extensions: ['.jpg'], protection: null, sandbox: false, manifestRead: true },
    { workspaceId: 'w-bare', name: 'CARNET', extensions: ['.md'], protection: null, sandbox: false, manifestRead: true },
    { workspaceId: 'w-dark', name: 'SECRET', extensions: ['.md'], protection: null, sandbox: false, manifestRead: false },
  ] } });
}

async function open(onClose = vi.fn()) {
  await act(async () => { render(<JournalDialog day={DAY} onClose={onClose} />); });
  await waitFor(() => expect(screen.getByTestId('journal-text')).toBeTruthy());
  return onClose;
}

beforeEach(() => {
  localStorage.clear();
  resetAgendaStore();
  resetTodoStore();
  resetCockpitForTests();
  vi.clearAllMocks();
});
afterEach(() => { cleanup(); });

describe('JournalDialog', () => {
  it('opens on the proposal composed by code (an empty day = one sentence)', async () => {
    seed();
    await open();
    await waitFor(() => expect((screen.getByTestId('journal-text') as HTMLTextAreaElement).value).toContain('A day with no trace in Mnemosyne.'));
  });

  it('🚨 offers vaults that take .md, never a sandbox, MAXIMUM and unknown marked, an unreadable manifest NEVER, NOTHING preselected', async () => {
    seed();
    await open();
    await waitFor(() => expect(screen.getByTestId('journal-vault')).toBeTruthy());
    const select = screen.getByTestId('journal-vault') as HTMLSelectElement;
    const options = [...select.options].map((o) => [o.value, o.textContent]);
    expect(options).toEqual([['', 'Pick a vault'], ['w-notes', 'NOTES'], ['w-private', 'JOURNAL (protected)'], ['w-bare', 'CARNET (protection unknown)']]);
    expect(select.value).toBe('');
    expect((screen.getByTestId('journal-file') as HTMLButtonElement).disabled).toBe(true);
  });

  it('writes the EDITED text, as UTF-8 Markdown, in the vault picked, and only on the click', async () => {
    seed();
    mockMnemo.capture.toVault.mockResolvedValue({ success: true, data: { saved: 1, failed: [] } });
    await open();
    fireEvent.change(screen.getByTestId('journal-text'), { target: { value: '# Journal\n- été à Paris — café' } });
    // The edit is kept as a draft first: filing must clear it.
    await waitFor(() => expect(readJournalDraft(DAY)).not.toBeNull());
    await waitFor(() => expect(screen.getByTestId('journal-vault')).toBeTruthy());
    fireEvent.change(screen.getByTestId('journal-vault'), { target: { value: 'w-notes' } });
    expect(mockMnemo.capture.toVault).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId('journal-file')); });
    expect(mockMnemo.capture.toVault).toHaveBeenCalledTimes(1);
    const req = mockMnemo.capture.toVault.mock.calls[0]![0] as { workspaceId: string; items: Array<{ bytesBase64: string; suggestedName: string; mime: string }> };
    expect(req.workspaceId).toBe('w-notes');
    expect(req.items[0]!.suggestedName).toBe(`journal-${DAY}.md`);
    expect(req.items[0]!.mime).toBe('text/markdown');
    const bytes = Uint8Array.from(atob(req.items[0]!.bytesBase64), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe('# Journal\n- été à Paris — café');
    await waitFor(() => expect(screen.getByTestId('journal-filed').textContent).toBe('Written in NOTES.'));
    // Filed: the day's draft is gone.
    expect(readJournalDraft(DAY)).toBeNull();
  });

  it('🎭 a write that saved nothing is SAID, never « written »', async () => {
    seed();
    mockMnemo.capture.toVault.mockResolvedValue({ success: true, data: { saved: 0, failed: [{ name: 'journal', error: 'vault does not watch .md files' }] } });
    await open();
    await waitFor(() => expect(screen.getByTestId('journal-vault')).toBeTruthy());
    fireEvent.change(screen.getByTestId('journal-vault'), { target: { value: 'w-notes' } });
    await act(async () => { fireEvent.click(screen.getByTestId('journal-file')); });
    expect(screen.queryByTestId('journal-filed')).toBeNull();
    expect(screen.getByTestId('journal-error').textContent).toBe('Failed: vault does not watch .md files');
  });

  it('🚨 closing writes NOTHING to a vault (✕, Annuler, Escape)', async () => {
    seed();
    const onClose = await open();
    fireEvent.click(screen.getByTestId('journal-cancel'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(mockMnemo.capture.toVault).not.toHaveBeenCalled();
  });

  it('a draft left earlier today comes back first, and the proposal is one click away', async () => {
    seed();
    saveJournalDraft(DAY, 'mon brouillon');
    await open();
    expect((screen.getByTestId('journal-text') as HTMLTextAreaElement).value).toBe('mon brouillon');
    expect(screen.getByTestId('journal-restored')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('journal-recompose')).toBeTruthy());
    fireEvent.click(screen.getByTestId('journal-recompose'));
    expect((screen.getByTestId('journal-text') as HTMLTextAreaElement).value).toContain('A day with no trace in Mnemosyne.');
  });

  it('« Rédiger avec le modèle »: estimate said BEFORE, one call, memory OFF, the text replaced', async () => {
    seed();
    const infer = vi.mocked(window.mnemo.model.infer).mockResolvedValue({ success: true, text: '# Ma journée\nCalme.' } as never);
    await open();
    expect(screen.getByTestId('journal-estimate').textContent).toMatch(/^Estimate: 1 call, \d+ characters/);
    expect(infer).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId('journal-model')); });
    expect(infer).toHaveBeenCalledTimes(1);
    expect(infer.mock.calls[0]![0]).toMatchObject({ disableRAG: true, stream: false });
    await waitFor(() => expect((screen.getByTestId('journal-text') as HTMLTextAreaElement).value).toBe('# Ma journée\nCalme.'));
    await waitFor(() => expect(screen.getByTestId('journal-cost')).toBeTruthy());
    // Nothing filed by the model: the vault is still the person's click.
    expect(mockMnemo.capture.toVault).not.toHaveBeenCalled();
  });

  it('« Rédiger avec le modèle » refused for want of credit shows the packs under the failure; another refusal does not', async () => {
    seed();
    vi.mocked(window.mnemo.model.infer).mockResolvedValueOnce({ success: false, error: 'No Mnemosyne account.', errorCode: 'no_account' } as never);
    await open();
    await act(async () => { fireEvent.click(screen.getByTestId('journal-model')); });
    expect((await screen.findByTestId('journal-error')).textContent).toBe('Failed: No Mnemosyne account.');
    expect(screen.getByTestId('journal-credit-packs')).toBeTruthy();
    cleanup();

    vi.mocked(window.mnemo.model.infer).mockResolvedValueOnce({ success: false, error: 'Key refused.', errorCode: 'CLOUD_AUTH_FAILED' } as never);
    await open();
    await act(async () => { fireEvent.click(screen.getByTestId('journal-model')); });
    expect((await screen.findByTestId('journal-error')).textContent).toBe('Failed: Key refused.');
    expect(screen.queryByTestId('journal-credit-packs')).toBeNull();
  });

  it('🎭 a vault list that could not be read is said, never « no vault »', async () => {
    seed();
    mockMnemo.capture.destinations.mockResolvedValue({ success: false, error: 'BOOM' });
    await open();
    await waitFor(() => expect(screen.getByText('Vault list unreadable.')).toBeTruthy());
  });

  it('⚖️ opening and touching nothing keeps NO draft; an edit is kept', async () => {
    seed();
    await open();
    await new Promise((r) => setTimeout(r, 500));
    expect(readJournalDraft(DAY)).toBeNull();
    fireEvent.change(screen.getByTestId('journal-text'), { target: { value: 'à moi' } });
    await waitFor(() => expect(readJournalDraft(DAY)).toBe('à moi'));
  });

  it('V2 « Repartir de la proposition » forgets the draft (it would come back at the next opening)', async () => {
    seed();
    saveJournalDraft(DAY, 'vieux brouillon');
    await open();
    await waitFor(() => expect(screen.getByTestId('journal-recompose')).toBeTruthy());
    fireEvent.click(screen.getByTestId('journal-recompose'));
    expect(readJournalDraft(DAY)).toBeNull();
  });

  it('🚨 a text typed just before closing is kept (the draft is flushed on the way out)', async () => {
    seed();
    await open();
    fireEvent.change(screen.getByTestId('journal-text'), { target: { value: 'dernière pensée' } });
    cleanup();
    expect(readJournalDraft(DAY)).toBe('dernière pensée');
  });

  it('🚨 while « Écrire » is in flight closing is OFF; a file that lands clears the draft and updates the card even with the editor gone', async () => {
    seed();
    const j = buildJournal({ now: Date.now(), lang: 'fr', agenda: { status: 'ready', data: [] }, todo: { status: 'ready', data: emptyTodoData() }, recordings: { status: 'ready', data: [] }, agents: [] }, (k) => k);
    publishJournal(DAY, journalCard({ ...j, day: DAY }, ['l'], 'proposed', Date.now()));
    let settle: (v: unknown) => void = () => {};
    mockMnemo.capture.toVault.mockImplementation(() => new Promise((r) => { settle = r; }));
    const onClose = await open();
    fireEvent.change(screen.getByTestId('journal-text'), { target: { value: 'ma soirée' } });
    await waitFor(() => expect(readJournalDraft(DAY)).toBe('ma soirée'));
    await waitFor(() => expect(screen.getByTestId('journal-vault')).toBeTruthy());
    fireEvent.change(screen.getByTestId('journal-vault'), { target: { value: 'w-notes' } });
    await act(async () => { fireEvent.click(screen.getByTestId('journal-file')); });
    expect((screen.getByTestId('journal-close') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('journal-cancel') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    cleanup();
    await act(async () => { settle({ success: true, data: { saved: 1, failed: [] } }); });
    expect(readJournalDraft(DAY)).toBeNull();
    expect(getCockpitState().sources[journalSourceId(DAY)]?.cards[0]?.status).toMatch(/NOTES/);
  });

  it('V9 the model gets its ceiling; an answer that REACHED it is not put in the field without a word', async () => {
    seed();
    const infer = vi.mocked(window.mnemo.model.infer).mockResolvedValue({ success: true, text: 'coupé au milieu' } as never);
    mockMnemo.model.getCallLog.mockResolvedValueOnce({ success: true, data: { entries: [{ ts: Date.now() + 60_000, route: 'byok', costUsd: 0.001, tokensOut: JOURNAL_MODEL_MAX_TOKENS }] } });
    await open();
    fireEvent.change(screen.getByTestId('journal-text'), { target: { value: 'le mien' } });
    await act(async () => { fireEvent.click(screen.getByTestId('journal-model')); });
    expect(infer.mock.calls[0]![0]).toMatchObject({ maxTokens: JOURNAL_MODEL_MAX_TOKENS });
    await waitFor(() => expect(screen.getByTestId('journal-cut')).toBeTruthy());
    expect((screen.getByTestId('journal-text') as HTMLTextAreaElement).value).toBe('le mien');
    fireEvent.click(screen.getByTestId('journal-cut-use'));
    expect((screen.getByTestId('journal-text') as HTMLTextAreaElement).value).toBe('coupé au milieu');
  });
});
