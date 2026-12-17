// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChatImportWidget.test — the SEAM, not the pieces.
 *
 * `importModel` is pinned on its own. What is exercised here is what the window
 * SAYS about main's actual answer, and the three properties that cannot be
 * tested anywhere else: a refusal reaches the screen, an unproven connector is
 * declared as one, and nothing can be imported into nowhere.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, fireEvent, within } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('./WidgetShell', () => ({
  default: ({ children, title }: { children: ReactNode; title: string }) => (
    <div data-testid="shell" data-title={title}>{children}</div>
  ),
}));

import ChatImportWidget from './ChatImportWidget';
import { offerChatImportPath } from './chatimport/exportHandoff';

const props = {
  id: 'chat-import' as never, initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};

const api = () => window.mnemo.chatImport as unknown as Record<
  'inspect' | 'bursts' | 'ingest', ReturnType<typeof vi.fn>
>;
const dialog = () => window.mnemo.dialog as unknown as Record<'selectFile', ReturnType<typeof vi.fn>>;
const capture = () => window.mnemo.capture as unknown as Record<'destinations', ReturnType<typeof vi.fn>>;

const turn = (speaker: string, text: string, role: 'self' | 'peer' = 'peer') => ({
  speaker, role, text, at: '2026-08-15T16:55:00', media: null, mediaOnly: false,
  forwardedFrom: null, links: [] as string[],
});

const inspected = (over: Record<string, unknown> = {}) => ({
  success: true,
  data: {
    fileName: 'result.json',
    bytes: 4096,
    connectorId: 'telegram-desktop-json',
    sourceLabel: 'Telegram (Desktop export, result.json)',
    platform: 'Telegram',
    mark: { label: 'TG', tint: '#2aabee' },
    verified: false,
    note: null,
    records: null,
    totals: {
      conversations: 1, turns: 2, skipped: 1, abandoned: 0, seen: 3, accountedFor: 3,
      skippedBy: [{ reason: 'call', count: 1 }],
    },
    conversations: [{
      id: '444', name: 'Bo Lindgren', kind: 'personal_chat',
      participants: ['Ada', 'Bo Lindgren'], self: 'Ada',
      turns: 2, bursts: 1,
      startedAt: '2026-08-15T16:55:00', endedAt: '2026-08-15T17:10:00',
      seen: 3, accountedFor: 3, abandoned: 0, skipped: [{ reason: 'call', count: 1 }],
    }],
    preview: {
      total: 1, offset: 0,
      bursts: [{
        day: '2026-08-15', startedAt: '2026-08-15T16:55:00', endedAt: '2026-08-15T17:10:00',
        turns: [turn('Ada', 'the venue is booked', 'self'), turn('Bo Lindgren', 'look at this one')],
      }],
    },
    ...over,
  },
});

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  dialog().selectFile.mockResolvedValue('C:/exports/result.json');
  // No first name unless a test sets one: `clearAllMocks` keeps a resolved
  // value, and « Tony » set by one test leaked into the next (seen on main).
  vi.mocked(window.mnemo.profile.get).mockResolvedValue(null as never);
  // The overview opens folded for a new person (doc 118 §21); most tests read
  // it, so they start from a person who opened it.
  localStorage.setItem('mnemo:chat-import:scan-folded', '0');
  capture().destinations.mockResolvedValue({
    success: true,
    // The platform's own vault already exists: the assisted import reuses it.
    // « Agent Memory » is listed FIRST on purpose: it must never be the one chosen.
    data: { vaults: [
      { workspaceId: 'ws-agents', name: 'Agent Memory', extensions: ['.md'] },
      { workspaceId: 'ws-conv', name: 'Conversations Telegram', extensions: ['.md'], sandbox: true, path: 'C:/vaults/conversations-telegram' },
    ] },
  });
  api().inspect.mockResolvedValue(inspected());
  api().ingest.mockResolvedValue({
    success: true,
    data: { written: 2, bursts: 3, turns: 40, dir: 'C:/v/telegram', failed: [], missing: [], capped: false, conversations: 1 },
  });
});

const openFile = async () => {
  render(<ChatImportWidget {...props} />);
  fireEvent.click(screen.getByText('Choose an export'));
  await waitFor(() => expect(api().inspect).toHaveBeenCalled());
};

describe('ChatImportWidget — before anything is picked', () => {
  it('writes nothing and asks for a file', async () => {
    render(<ChatImportWidget {...props} />);
    // The vault list is the only thing it fetches on its own; awaiting it keeps
    // the assertion below from racing that state update.
    await waitFor(() => expect(capture().destinations).toHaveBeenCalled());
    expect(api().inspect).not.toHaveBeenCalled();
    expect(api().ingest).not.toHaveBeenCalled();
    expect(screen.getByText('Choose an export')).toBeTruthy();
  });

  // ⛔ Only a vault whose watcher accepts markdown can turn these files into
  // memory. Offering one that cannot means a refusal AFTER the person chose.
  it('offers only the vaults that watch markdown, even in expert mode', async () => {
    capture().destinations.mockResolvedValue({
      success: true,
      data: { vaults: [{ workspaceId: 'pdfs', name: 'Papers', extensions: ['.pdf'] }] },
    });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-dest-new')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-dest-expert'));
    const options = [...(screen.getByTestId('chat-import-dest-select') as HTMLSelectElement).options].map(o => o.textContent);
    expect(options.join('|')).not.toContain('Papers');
  });
});

describe('ChatImportWidget — where the import lands (doc 118 §19)', () => {
  const vault = () => window.mnemo.vault as unknown as Record<'getConfig' | 'create' | 'setDocWatch' | 'promoteProvisional' | 'delete', ReturnType<typeof vi.fn>>;

  it('🚨 with no platform vault, it CREATES « Conversations Telegram », provisional, and never uses Agent Memory', async () => {
    const agents = { workspaceId: 'ws-agents', name: 'Agent Memory', extensions: ['.md'] };
    const created = { workspaceId: 'ws-new', name: 'Conversations Telegram', extensions: ['.md'], sandbox: true, path: 'C:/vaults/ct' };
    capture().destinations
      .mockResolvedValueOnce({ success: true, data: { vaults: [agents] } })
      .mockResolvedValue({ success: true, data: { vaults: [agents, created] } });
    vault().getConfig.mockResolvedValue({ rootPath: 'C:/vaults' });
    vault().create.mockResolvedValue({ success: true, manifest: { absolutePath: 'C:/vaults/ct', id: 'v-ct', displayName: 'Conversations Telegram' } });
    vault().setDocWatch.mockResolvedValue({ success: true });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-dest-name').textContent).toBe('Conversations Telegram'));
    expect(screen.getByTestId('chat-import-dest-new')).toBeTruthy();
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(api().ingest).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 'ws-new' })));
    expect(vault().create).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Conversations Telegram', provisional: true }));
    expect(api().ingest).not.toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 'ws-agents' }));
  });

  it('expert: nothing pre-selected, so nothing imports until the person chooses', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-dest-expert')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-dest-expert'));
    expect((screen.getByTestId('chat-import-dest-select') as HTMLSelectElement).value).toBe('');
    expect((screen.getByTestId('chat-import-run') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId('chat-import-dest-select'), { target: { value: 'ws-agents' } });
    fireEvent.click(screen.getByTestId('chat-import-run'));
    // The person's own explicit choice is honoured, whatever it is.
    await waitFor(() => expect(api().ingest).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 'ws-agents' })));
  });

  it('a provisional vault is kept for good on the SECOND click only', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(screen.getByTestId('chat-import-provisional')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-keep-vault'));
    expect(vault().promoteProvisional).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('chat-import-keep-vault'));
    await waitFor(() => expect(vault().promoteProvisional).toHaveBeenCalledWith('C:/vaults/conversations-telegram'));
    await waitFor(() => expect(screen.getByTestId('chat-import-landed-note').textContent).toContain('now part of the memory'));
  });

  it('🚨 dropping deletes the vault AND its files, on the second click only, and says it', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(screen.getByTestId('chat-import-drop-vault')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-drop-vault'));
    expect(vault().delete).not.toHaveBeenCalled();
    expect(screen.getByTestId('chat-import-drop-vault').textContent).toContain('files deleted');
    fireEvent.click(screen.getByTestId('chat-import-drop-vault'));
    await waitFor(() => expect(vault().delete).toHaveBeenCalledWith({ path: 'C:/vaults/conversations-telegram', deleteDocs: true }));
    await waitFor(() => expect(screen.getByTestId('chat-import-landed-note').textContent).toContain('were deleted'));
  });

  it('a vault that is NOT provisional is never offered to be dropped', async () => {
    capture().destinations.mockResolvedValue({
      success: true, data: { vaults: [{ workspaceId: 'ws-conv', name: 'Conversations Telegram', extensions: ['.md'], sandbox: false, path: 'C:/v/ct' }] },
    });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(screen.getByTestId('chat-import-done')).toBeTruthy());
    expect(screen.queryByTestId('chat-import-drop-vault')).toBeNull();
  });
});

describe('ChatImportWidget — what it says about the file', () => {
  it('names the source and wears its badge', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chatimport-mark').textContent).toBe('TG'));
    expect(screen.getByTestId('chatimport-mark').style.background).toContain('42, 171, 238');
  });

  // 🚨 The property the whole window's credibility rests on: this connector has
  // never been run over a real export, and saying so is not optional.
  it('declares a connector nobody has proven', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-unverified')).toBeTruthy());
  });

  it('stops declaring it once the connector is measured', async () => {
    api().inspect.mockResolvedValue(inspected({ verified: true }));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-reader')).toBeTruthy());
    expect(screen.queryByTestId('chat-import-unverified')).toBeNull();
  });

  it('shows the conversation, by who said it', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-reader')).toBeTruthy());
    expect(screen.getByText('the venue is booked')).toBeTruthy();
    expect(screen.getByText('look at this one')).toBeTruthy();
  });

  // 🎭 The accounting line is the honesty of the whole import: a reader that
  // cannot account per conversation must not print a clean 0 of 0.
  // Field 2026-11-19 (« 32 non gardés · les 10 enregistrements sont tous rendus,
  // c'est incompréhensible »): the accounting line is said only when something
  // is MISSING; balanced and unmeasured say nothing, the scan already shows why.
  it('says nothing about the accounting when nothing is missing, and warns when something is', async () => {
    api().inspect.mockResolvedValue(inspected({
      totals: { conversations: 1, turns: 2, skipped: 0, abandoned: 0, seen: null, accountedFor: null },
    }));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-scan')).toBeTruthy());
    expect(screen.queryByTestId('chat-import-short')).toBeNull();
    expect(screen.queryByText(/counts per file|accounted for/)).toBeNull();
    cleanup();
    api().inspect.mockResolvedValue(inspected({
      totals: { conversations: 1, turns: 2, skipped: 0, abandoned: 0, seen: 10, accountedFor: 7, skippedBy: [] },
    }));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-short').textContent).toContain('7 of 10'));
  });
});

describe('ChatImportWidget — the refusals reach the screen', () => {
  it('turns a refusal code into a sentence', async () => {
    api().inspect.mockResolvedValue({ success: false, error: 'TOO_LARGE' });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-error').textContent)
      .toContain('larger than this window can read'));
  });

  // A code nobody wrote a sentence for still has to be readable, or a report
  // about it is useless.
  it('prints a code it has no sentence for beside the generic line', async () => {
    api().inspect.mockResolvedValue({ success: false, error: 'EPERM' });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-error').textContent).toContain('EPERM'));
  });

  it('keeps nothing from a file it could not read', async () => {
    api().inspect.mockResolvedValue({ success: false, error: 'UNKNOWN_FORMAT' });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-error')).toBeTruthy());
    expect(screen.queryByTestId('chat-import-run')).toBeNull();
  });
});

describe('ChatImportWidget — zip, drop and gap (doc 118 §14)', () => {
  /** A native drop with OS files, as Electron delivers it (the zone listens natively). */
  const dropFiles = (el: HTMLElement, paths: string[]) => {
    const files = paths.map(p => Object.assign(new File(['x'], p.split('/').pop()!), { path: p }));
    const dataTransfer = { files, types: ['Files'], dropEffect: 'none' };
    for (const type of ['dragenter', 'drop']) {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'dataTransfer', { value: dataTransfer });
      el.dispatchEvent(ev);
    }
  };

  it('offers a zip in the picker', async () => {
    await openFile();
    expect(dialog().selectFile.mock.calls[0]![0][0].extensions).toContain('zip');
  });

  it('says how many files were read out of a zip', async () => {
    api().inspect.mockResolvedValue(inspected({ members: ['conversations-000.json', 'conversations-001.json'] }));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-members').textContent).toContain('2 file(s) read from the zip'));
  });

  it('🚨 a file dropped on the window is read, and a second one is SAID to be left', async () => {
    render(<ChatImportWidget {...props} />);
    await waitFor(() => expect(capture().destinations).toHaveBeenCalled());
    dropFiles(screen.getByTestId('chat-import-body'), ['C:/Downloads/export.zip', 'C:/Downloads/other.zip']);
    await waitFor(() => expect(api().inspect).toHaveBeenCalledWith({ path: 'C:/Downloads/export.zip', gapMinutes: 30 }));
    await waitFor(() => expect(screen.getByTestId('chat-import-dropped-extra').textContent).toContain('1 more file'));
    expect(dialog().selectFile).not.toHaveBeenCalled();
  });

  it('a new gap re-counts the same file, and the import carries it', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-gap')).toBeTruthy());
    fireEvent.click(screen.getByText('3 h'));
    await waitFor(() => expect(api().inspect).toHaveBeenLastCalledWith({ path: 'C:/exports/result.json', gapMinutes: 180 }));
    await waitFor(() => expect(screen.getByText('3 h').getAttribute('aria-pressed')).toBe('true'));
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(api().ingest).toHaveBeenCalledWith(expect.objectContaining({ gapMinutes: 180 })));
  });

  it('🚨 a new gap keeps the person\'s ticks: an unticked conversation stays unticked', async () => {
    const conv = (id: string, name: string) => ({
      id, name, kind: null, participants: [], self: null, turns: 2, bursts: 1,
      startedAt: '2026-08-15T16:55:00', endedAt: '2026-08-15T17:10:00', seen: null, accountedFor: null, abandoned: 0, skipped: [],
    });
    api().inspect.mockResolvedValue(inspected({ conversations: [conv('a', 'Alpha'), conv('b', 'Beta')], preview: null }));
    await openFile();
    await waitFor(() => expect(screen.getByText('Beta')).toBeTruthy());
    const boxes = screen.getAllByRole('checkbox') as HTMLInputElement[];
    fireEvent.click(boxes[1]!);
    await waitFor(() => expect((screen.getAllByRole('checkbox')[1] as HTMLInputElement).checked).toBe(false));
    fireEvent.click(screen.getByText('1 h'));
    await waitFor(() => expect(api().inspect).toHaveBeenLastCalledWith({ path: 'C:/exports/result.json', gapMinutes: 60 }));
    await waitFor(() => expect(screen.getByText('1 h').getAttribute('aria-pressed')).toBe('true'));
    expect((screen.getAllByRole('checkbox')[1] as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(api().ingest).toHaveBeenCalledWith(expect.objectContaining({ conversationIds: ['a'], gapMinutes: 60 })));
  });

  it('🚨 sessions re-stitched at a new pause keep an unticked EXCHANGE out (doc 118 §21)', async () => {
    const session = (id: string, name: string, exchanges: string[]) => ({
      id, exchanges, name, kind: null, participants: [], self: null, turns: exchanges.length * 2, bursts: 1,
      startedAt: '2026-08-15T16:55:00', endedAt: '2026-08-15T17:10:00', seen: null, accountedFor: null, abandoned: 0, skipped: [],
    });
    // At 30 min: three sessions. At 3 h: x1+x2 join, x3 stays alone.
    api().inspect.mockResolvedValue(inspected({
      note: 'turnsOnly', preview: null,
      conversations: [session('session-x1', 'One', ['x1']), session('session-x2', 'Two', ['x2']), session('session-x3', 'Three', ['x3'])],
    }));
    await openFile();
    await waitFor(() => expect(screen.getByText('Three')).toBeTruthy());
    fireEvent.click(screen.getAllByRole('checkbox')[1]!); // untick "Two"
    await waitFor(() => expect((screen.getAllByRole('checkbox')[1] as HTMLInputElement).checked).toBe(false));
    api().inspect.mockResolvedValue(inspected({
      note: 'turnsOnly', preview: null,
      conversations: [session('session-x1', 'One', ['x1', 'x2']), session('session-x3', 'Three', ['x3'])],
    }));
    fireEvent.click(screen.getByText('3 h'));
    await waitFor(() => expect(screen.getByText('3 h').getAttribute('aria-pressed')).toBe('true'));
    fireEvent.click(screen.getByTestId('chat-import-run'));
    // The session holding the unticked x2 stays out; the untouched one stays in.
    await waitFor(() => expect(api().ingest).toHaveBeenCalledWith(expect.objectContaining({ conversationIds: ['session-x3'], gapMinutes: 180 })));
  });

  it('a cut answer offers its whole text, and only that burst is asked again (doc 118 §22)', async () => {
    const cutTurn = { ...turn('Gemini', 'start of a long answer…'), cut: true };
    api().inspect.mockResolvedValue(inspected({
      preview: { total: 1, offset: 0, bursts: [{ day: '2026-08-15', startedAt: '2026-08-15T16:55:00', endedAt: '2026-08-15T17:10:00', turns: [turn('Ada', 'go', 'self'), cutTurn] }] },
    }));
    api().bursts.mockResolvedValue({ success: true, data: { total: 1, offset: 0, bursts: [{
      day: '2026-08-15', startedAt: '2026-08-15T16:55:00', endedAt: '2026-08-15T17:10:00',
      turns: [turn('Ada', 'go', 'self'), { ...turn('Gemini', 'start of a long answer and ITS WHOLE END'), cut: false }],
    }] } });
    await openFile();
    fireEvent.click(await screen.findByTestId('chat-import-show-full'));
    await waitFor(() => expect(screen.getByText(/ITS WHOLE END/)).toBeTruthy());
    expect(api().bursts).toHaveBeenCalledWith(expect.objectContaining({ offset: 0, limit: 1, fullText: true }));
    expect(screen.queryByTestId('chat-import-show-full')).toBeNull();
  });

  it('reading in large hides the list, and brings it back', async () => {
    await openFile();
    const wide = await screen.findByTestId('chat-import-wide');
    const grid = screen.getByTestId('chat-import-list').parentElement!;
    expect(grid.className).not.toContain('wide');
    fireEvent.click(wide);
    expect(grid.className).toContain('wide');
    expect(wide.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(wide);
    expect(grid.className).not.toContain('wide');
  });

  it('a later pick clears the "files left" line of an earlier drop', async () => {
    render(<ChatImportWidget {...props} />);
    await waitFor(() => expect(capture().destinations).toHaveBeenCalled());
    dropFiles(screen.getByTestId('chat-import-body'), ['C:/a.zip', 'C:/b.zip']);
    await waitFor(() => expect(screen.getByTestId('chat-import-dropped-extra')).toBeTruthy());
    fireEvent.click(screen.getByText('Choose an export'));
    await waitFor(() => expect(screen.queryByTestId('chat-import-dropped-extra')).toBeNull());
  });

  it('🚨 a drop WHILE a file is read is refused by the window in words, not passed to the board', async () => {
    let finish: (v: unknown) => void = () => {};
    api().inspect.mockReturnValueOnce(new Promise(r => { finish = r; }));
    render(<ChatImportWidget {...props} />);
    await waitFor(() => expect(capture().destinations).toHaveBeenCalled());
    const body = screen.getByTestId('chat-import-body');
    dropFiles(body, ['C:/first.zip']);
    await waitFor(() => expect(api().inspect).toHaveBeenCalledTimes(1));
    dropFiles(body, ['C:/second.zip']);
    await waitFor(() => expect(screen.getByTestId('chat-import-error').textContent).toContain('already being read'));
    expect(api().inspect).toHaveBeenCalledTimes(1);
    finish(inspected());
    // Once the read is over, the refusal no longer stands.
    await waitFor(() => expect(screen.queryByTestId('chat-import-error')).toBeNull());
  });

  it('a dropped item with no file on disk is said, and an older file report is not left beside it', async () => {
    render(<ChatImportWidget {...props} />);
    await waitFor(() => expect(capture().destinations).toHaveBeenCalled());
    const ev = new Event('drop', { bubbles: true, cancelable: true });
    const enter = new Event('dragenter', { bubbles: true, cancelable: true });
    const dt = { files: [new File(['x'], 'pasted.png')], types: ['Files'], dropEffect: 'none' };
    Object.defineProperty(enter, 'dataTransfer', { value: dt });
    Object.defineProperty(ev, 'dataTransfer', { value: dt });
    screen.getByTestId('chat-import-body').dispatchEvent(enter);
    screen.getByTestId('chat-import-body').dispatchEvent(ev);
    await waitFor(() => expect(screen.getByTestId('chat-import-error').textContent).toContain('no file on this computer'));
    expect(screen.queryByTestId('chat-import-copy-report')).toBeNull();
  });

  it('every read of a conversation carries the pause: opening, the next page, and a new gap', async () => {
    const conv = (id: string, name: string) => ({
      id, name, kind: null, participants: [], self: null, turns: 2, bursts: 1,
      startedAt: '2026-08-15T16:55:00', endedAt: '2026-08-15T17:10:00', seen: null, accountedFor: null, abandoned: 0, skipped: [],
    });
    api().inspect.mockResolvedValue(inspected({ conversations: [conv('a', 'Alpha'), conv('b', 'Beta')], preview: null }));
    api().bursts.mockResolvedValue({ success: true, data: { total: 20, offset: 0, bursts: [{ day: '2026-08-15', startedAt: null, endedAt: null, turns: [turn('Ada', 'hi', 'self')] }] } });
    await openFile();
    await waitFor(() => expect(screen.getByText('Beta')).toBeTruthy());
    fireEvent.click(screen.getByText('Beta'));
    await waitFor(() => expect(api().bursts).toHaveBeenLastCalledWith(expect.objectContaining({ conversationId: 'b', gapMinutes: 30 })));
    fireEvent.click(screen.getByText('1 h'));
    // The open conversation is read again at the new pause, and stays open.
    await waitFor(() => expect(api().bursts).toHaveBeenLastCalledWith(expect.objectContaining({ conversationId: 'b', gapMinutes: 60 })));
    await waitFor(() => expect(screen.getByText(/more bursts/)).toBeTruthy());
    fireEvent.click(screen.getByText(/more bursts/));
    await waitFor(() => expect(api().bursts).toHaveBeenLastCalledWith(expect.objectContaining({ conversationId: 'b', gapMinutes: 60, offset: 1 })));
  });

  it('conversations kept at another pause are said, with that pause', async () => {
    api().ingest.mockResolvedValue({
      success: true,
      data: { written: 0, bursts: 0, turns: 0, dir: 'C:/v', failed: [], missing: [], capped: false, conversations: 1, gapConflicts: [{ name: 'Bo', gapMinutes: 10 }] },
    });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(screen.getByTestId('chat-import-gap-conflicts').textContent).toContain('pause of 10 min'));
  });

  it('a zip with nothing inside has its own sentence', async () => {
    api().inspect.mockResolvedValue({ success: false, error: 'EMPTY_ZIP' });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-error').textContent).toContain('no conversation export'));
  });
});

describe('ChatImportWidget — the list beside the reader (doc 118 §18)', () => {
  const conv = (id: string, name: string, turns = 2) => ({
    id, name, kind: null, participants: [], self: 'User', turns, bursts: 1,
    startedAt: '2026-09-17T10:00:00', endedAt: '2026-09-17T10:20:00', seen: null, accountedFor: null, abandoned: 0, skipped: [],
  });
  const page = (who: string, text: string) => ({
    success: true,
    data: { total: 1, offset: 0, bursts: [{ day: '2026-09-17', startedAt: null, endedAt: null, turns: [turn('User', 'my question', 'self'), turn(who, text)] }] },
  });

  it('🚨 the first conversation opens at once, with the person NAMED and the model on the other side', async () => {
    vi.mocked(window.mnemo.profile.get).mockResolvedValue({ userName: 'Tony' } as never);
    api().inspect.mockResolvedValue(inspected({ conversations: [conv('a', 'Alpha'), conv('b', 'Beta')], preview: null }));
    api().bursts.mockResolvedValue(page('Gemini', 'an answer'));
    await openFile();
    await waitFor(() => expect(api().bursts).toHaveBeenCalledWith(expect.objectContaining({ conversationId: 'a' })));
    await waitFor(() => expect(screen.getAllByTestId('chat-import-turn')).toHaveLength(2));
    const [mine, theirs] = screen.getAllByTestId('chat-import-turn');
    expect(mine!.getAttribute('data-role')).toBe('self');
    expect(mine!.textContent).toContain('Tony');
    expect(mine!.textContent).not.toContain('User');
    expect(theirs!.textContent).toContain('Gemini');
  });

  it('a model\'s markdown is rendered: a table is a table, not a wall of pipes', async () => {
    api().inspect.mockResolvedValue(inspected({ conversations: [conv('a', 'Alpha')], preview: null }));
    api().bursts.mockResolvedValue(page('Gemini', '**Budget**\n\n| Poste | Mensuel |\n| :--- | ---: |\n| Électricité | 150 |\n| Internet | 80 |'));
    await openFile();
    await waitFor(() => expect(screen.getAllByTestId('chat-import-turn')).toHaveLength(2));
    const theirs = screen.getAllByTestId('chat-import-turn')[1]!;
    expect(theirs.querySelector('table')).toBeTruthy();
    expect(theirs.querySelectorAll('tbody tr, tr').length).toBeGreaterThanOrEqual(2);
    expect(theirs.querySelector('strong')?.textContent).toBe('Budget');
    expect(theirs.textContent).not.toContain('| :---');
  });

  it('a person who never opened the overview gets the list first: it starts folded', async () => {
    localStorage.removeItem('mnemo:chat-import:scan-folded');
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    expect(screen.queryByTestId('chat-import-scan')).toBeNull();
    fireEvent.click(screen.getByTestId('chat-import-scan-fold'));
    expect(screen.getByTestId('chat-import-scan')).toBeTruthy();
    expect(localStorage.getItem('mnemo:chat-import:scan-folded')).toBe('0');
  });

  it('the overview folds away, and stays folded for the next file', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-scan')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-scan-fold'));
    expect(screen.queryByTestId('chat-import-scan')).toBeNull();
    expect(localStorage.getItem('mnemo:chat-import:scan-folded')).toBe('1');
    cleanup();
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    expect(screen.queryByTestId('chat-import-scan')).toBeNull();
    localStorage.removeItem('mnemo:chat-import:scan-folded');
  });

  it('the conversation being read can be unticked from the reader itself', async () => {
    api().inspect.mockResolvedValue(inspected({ conversations: [conv('a', 'Alpha'), conv('b', 'Beta')], preview: null }));
    api().bursts.mockResolvedValue(page('Gemini', 'x'));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-keep-open')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-keep-open'));
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(api().ingest).toHaveBeenCalledWith(expect.objectContaining({ conversationIds: ['b'] })));
  });

  it('each row says its day once and its number of messages, never "bursts"', async () => {
    api().inspect.mockResolvedValue(inspected({ conversations: [conv('a', 'Alpha', 4)], preview: null }));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-list').textContent).toContain('2026-09-17 · 4 messages'));
    expect(screen.getByTestId('chat-import-list').textContent).not.toMatch(/burst|→/);
  });
});

describe('ChatImportWidget — an export dropped on the BOARD (doc 118 §16)', () => {
  it('a window opened by the drop reads the dropped file at once, without the picker', async () => {
    offerChatImportPath('C:/Downloads/takeout.zip');
    render(<ChatImportWidget {...props} />);
    await waitFor(() => expect(api().inspect).toHaveBeenCalledWith({ path: 'C:/Downloads/takeout.zip', gapMinutes: 30 }));
    expect(dialog().selectFile).not.toHaveBeenCalled();
  });

  it('a window already open reads the next file dropped on the board', async () => {
    render(<ChatImportWidget {...props} />);
    await waitFor(() => expect(capture().destinations).toHaveBeenCalled());
    offerChatImportPath('C:/Downloads/second.zip');
    await waitFor(() => expect(api().inspect).toHaveBeenCalledWith({ path: 'C:/Downloads/second.zip', gapMinutes: 30 }));
  });
});

describe('ChatImportWidget — the scan says what it could not draw', () => {
  it('a square stands for several conversations past 240, older months are counted, and a group shows "+N more"', async () => {
    const convs = Array.from({ length: 300 }, (_, i) => ({
      id: `c${i}`, name: `C${i}`, kind: null, participants: [], self: null, turns: 2, bursts: 1,
      // 50 months: past the 36 drawn
      startedAt: `${2022 + Math.floor((i % 50) / 12)}-${String((i % 12) + 1).padStart(2, '0')}-10T10:00:00`,
      endedAt: null, seen: null, accountedFor: null, abandoned: 0, skipped: [],
    }));
    api().inspect.mockResolvedValue(inspected({
      conversations: convs, preview: null,
      speakers: Array.from({ length: 9 }, (_, i) => ({ name: `P${i}`, role: i ? 'peer' : 'self', count: 10 - i })),
    }));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-scan')).toBeTruthy());
    expect(screen.getByTestId('chat-import-scan').textContent).toContain('1 square = 2 conversations');
    expect(screen.getByTestId('chat-import-scan-time').textContent).toMatch(/\+\d+ older/);
    expect(screen.getByTestId('chat-import-scan-more-speakers').textContent).toBe('+3 more');
  });
});

describe('ChatImportWidget — the scan', () => {
  const report = { report: 'mnemosyne-chat-import-shape/1', paths: [{ path: '[].mapping', kinds: { object: 2 } }] };

  it('shows who is kept, in what share, and what was set aside in words', async () => {
    api().inspect.mockResolvedValue(inspected({
      speakers: [{ name: 'User', role: 'self', count: 3 }, { name: 'ChatGPT', role: 'peer', count: 1 }],
      totals: {
        conversations: 1, turns: 4, skipped: 3, abandoned: 2, seen: null, accountedFor: null,
        skippedBy: [{ reason: 'tool-call', count: 2 }, { reason: 'brand-new', count: 1 }],
      },
      report,
    }));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-scan')).toBeTruthy());
    const kept = screen.getByTestId('chat-import-scan-kept').textContent ?? '';
    // The archive's `User` is never shown: the person reads their own name,
    // here « You » since this test sets no first name (doc 118 §18).
    expect(kept).toContain('You');
    expect(kept).not.toMatch(/\bUser\b/);
    expect(kept).toContain('75 %');
    const aside = screen.getByTestId('chat-import-scan-aside').textContent ?? '';
    expect(aside).toContain('Notes the model sent to its tools');
    expect(aside).toContain('Regenerated replies');
    // 🎭 a reason with no words is the reader's own code, never a guessed sentence
    expect(aside).toContain('brand-new');
  });

  it('copies the shape report, and only the report', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    api().inspect.mockResolvedValue(inspected({ speakers: [], report }));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-copy-report')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-copy-report'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(JSON.stringify(report, null, 2)));
    await waitFor(() => expect(screen.getByText('Report copied')).toBeTruthy());
  });

  it('🚨 a file it cannot read still offers its report, the moment the person can help', async () => {
    api().inspect.mockResolvedValue({ success: false, error: 'UNKNOWN_FORMAT', data: { report } });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-copy-report')).toBeTruthy());
  });

  it('a refusal with no report offers no button', async () => {
    api().inspect.mockResolvedValue({ success: false, error: 'TOO_LARGE' });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-error')).toBeTruthy());
    expect(screen.queryByTestId('chat-import-copy-report')).toBeNull();
  });
});

describe('ChatImportWidget — importing', () => {
  it('sends the conversations that are ticked, into the chosen vault', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(api().ingest).toHaveBeenCalledWith({
      path: 'C:/exports/result.json', workspaceId: 'ws-conv', conversationIds: ['444'], gapMinutes: 30,
    }));
  });

  // The empty list means EVERYTHING in main's contract, which is the wrong
  // default for a button somebody can press by accident.
  it('cannot be pressed with nothing ticked', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    // The list's own box (the reader carries a second one for the same conversation).
    fireEvent.click(within(screen.getByTestId('chat-import-list')).getByRole('checkbox'));
    expect((screen.getByTestId('chat-import-run') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('chat-import-run'));
    expect(api().ingest).not.toHaveBeenCalled();
  });

  it('reports what landed', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(screen.getByTestId('chat-import-done').textContent).toContain('2 files written'));
  });

  it('a landed import takes the middle band with its counts, and a click anywhere brings the list back (doc 118 §23)', async () => {
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-run'));
    const view = await screen.findByTestId('chat-import-landing');
    expect(screen.queryByTestId('chat-import-list')).toBeNull();
    // The counters roll up to main's own numbers: one conversation, 40 messages.
    await waitFor(() => expect(screen.getByTestId('chat-import-landing-messages').textContent).toBe('40'), { timeout: 4000 });
    expect(screen.getByTestId('chat-import-landing-conversations').textContent).toBe('1');
    expect(view.textContent).toContain('is now part of the memory');
    fireEvent.click(view);
    expect(screen.queryByTestId('chat-import-landing')).toBeNull();
    expect(screen.getByTestId('chat-import-list')).toBeTruthy();
  });

  it('nothing written, no landing: the list stays', async () => {
    api().ingest.mockResolvedValue({ success: true, data: { written: 0, bursts: 0, turns: 0, dir: 'C:/v', failed: [], missing: [], capped: false, conversations: 1, gapConflicts: [] } });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => expect(screen.getByTestId('chat-import-done')).toBeTruthy());
    expect(screen.queryByTestId('chat-import-landing')).toBeNull();
  });

  // 🎭 "Nothing was written" is a real outcome and must not read as a success.
  it('says so when nothing was written', async () => {
    api().ingest.mockResolvedValue({
      success: true,
      data: { written: 0, bursts: 0, turns: 0, dir: '', failed: [], missing: ['ghost'], capped: false, conversations: 0 },
    });
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-run')).toBeTruthy());
    fireEvent.click(screen.getByTestId('chat-import-run'));
    await waitFor(() => {
      const line = screen.getByTestId('chat-import-done').textContent ?? '';
      expect(line).toContain('Nothing was written');
      expect(line).toContain('were not found');
    });
  });
});

describe('ChatImportWidget — a main that never answers', () => {
  // Rule 9 (conventions pass, 2026-09-25): without a ceiling the button stayed
  // busy forever and nothing was said.
  it('reading an export that never comes back ends in a visible error', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      api().inspect.mockReturnValue(new Promise(() => {}));
      render(<ChatImportWidget {...props} />);
      fireEvent.click(screen.getByText('Choose an export'));
      await waitFor(() => expect(api().inspect).toHaveBeenCalled());
      // The read waits longer than main's worker deadline (5 min), then says so.
      await vi.advanceTimersByTimeAsync(330_001);
      await waitFor(() => expect(screen.getByTestId('chat-import-error').textContent).toContain('IPC_TIMEOUT'));
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ChatImportWidget — what was left out, and WHY', () => {
  // Verifier pass, 2026-09-25 (doc 118 §3.1, §7): the reasons and the
  // abandoned branches travelled to the renderer and were read nowhere.
  it('says why each skipped line was skipped', async () => {
    api().inspect.mockResolvedValue(inspected({
      totals: {
        conversations: 1, turns: 2, skipped: 12, abandoned: 0, seen: 14, accountedFor: 14,
        skippedBy: [{ reason: 'no-prefix', count: 10 }, { reason: 'empty', count: 2 }],
      },
    }));
    await openFile();
    // The reasons now live in the scan's "set aside" card, each in words, with its count.
    await waitFor(() => expect(screen.getByTestId('chat-import-scan-aside')).toBeTruthy());
    const aside = screen.getByTestId('chat-import-scan-aside').textContent ?? '';
    expect(aside).toMatch(/Rows that are not a prompt\s*10/);
    expect(aside).toMatch(/Empty messages\s*2/);
  });

  it('counts the regenerated replies it set aside (in the scan), and says nothing when there are none', async () => {
    api().inspect.mockResolvedValue(inspected({
      totals: { conversations: 1, turns: 2, skipped: 0, abandoned: 3, seen: null, accountedFor: null, skippedBy: [] },
    }));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-scan-aside').textContent).toMatch(/Regenerated replies\s*3/));
    cleanup();
    api().inspect.mockResolvedValue(inspected({ totals: { conversations: 1, turns: 2, skipped: 0, abandoned: 0, seen: 3, accountedFor: 3, skippedBy: [] } }));
    await openFile();
    await waitFor(() => expect(screen.getByTestId('chat-import-scan-aside')).toBeTruthy());
    expect(screen.getByTestId('chat-import-scan-aside').textContent).not.toMatch(/Regenerated/);
  });
});
