// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RecorderWidget.folders.test — the folder gestures end to end in the widget
 * (doc 112 §18 / §18.1), on a library shaped like a real one: one import in a
 * folder, two two-track recordings outside it.
 *
 * Started as the cold verification's probe: what the first folder tests never
 * gave the widget — main's failure answers (PARTIAL, a refused create, a
 * refused move), a drag that carries a selection, a drop between two SEARCH
 * tiles, the 820 px threshold itself, a drop in the sidebar's gaps, a wide
 * EMPTY library, and the folder that vanishes while it is open.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor, act, fireEvent, createEvent } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('./WidgetShell', () => ({
  default: ({ children, title }: { children: ReactNode; title: string }) => (
    <div data-testid="shell" data-title={title}>{children}</div>
  ),
}));
vi.mock('./recorder/dualCapture', () => ({ startDualCapture: vi.fn() }));

import RecorderWidget from './RecorderWidget';
import BatchGroup from './recorder/BatchGroup';
import type { UseRecorder } from './recorder/useRecorder';

const props = {
  id: 'recorder' as never, initialX: 0, initialY: 0, zIndex: 1,
  canvasRef: { current: null }, others: [],
  onFocus: vi.fn(), onClose: vi.fn(), onDragEnd: vi.fn(), onResizeEnd: vi.fn(), onGuide: vi.fn(),
};
type Channel = 'capabilities' | 'list' | 'folders' | 'delete';
const api = () => window.mnemo.recorder as unknown as Record<Channel, ReturnType<typeof vi.fn>>;

// ── A library shaped like a real one ─────────────────────────────────────────
const ROOT = 'C:/rec';
const BATCHES = [{ id: '9949b19e', createdAt: '2026-10-23T23:49:28.706Z', name: 'Interviews' }];
const SESSIONS = [
  {
    id: 'cba38d', startedAt: '2026-10-23T22:37:58.339Z', endedAt: '2026-10-23T22:37:58.339Z', systemAudio: false,
    tracks: { solo: { file: 'audio.wav', bytes: 4372524, durationMs: 136640 } },
    label: 'Interview 1', imported: { name: 'interview 1.m4a' }, batch: '9949b19e',
    dir: `${ROOT}/2026-10-23_1837-cba38d`, transcript: true,
  },
  {
    id: '3bf9f1', startedAt: '2026-09-18T03:44:51.342Z', endedAt: '2026-09-18T03:44:58.196Z', systemAudio: true,
    tracks: { me: { file: 'me.wav', bytes: 172076, durationMs: 5376 }, them: { file: 'them.wav', bytes: 172076, durationMs: 5376 } },
    dir: `${ROOT}/2026-09-17_2344-3bf9f1`, transcript: true,
  },
  {
    id: '9a14e6', startedAt: '2026-09-17T21:40:12.179Z', endedAt: '2026-09-17T22:10:05.462Z', systemAudio: true,
    tracks: { me: { file: 'me.wav', bytes: 57311276, durationMs: 1790976 }, them: { file: 'them.wav', bytes: 57311276, durationMs: 1790976 } },
    dir: `${ROOT}/2026-09-17_1740-9a14e6`, transcript: true,
  },
];

const listWith = (sessions: unknown[], batches: unknown[] = BATCHES) => api().list.mockResolvedValue({
  success: true,
  data: {
    active: null, transcribing: null, readiness: { engineReady: true, models: ['faster-whisper-large-v3-turbo'] }, live: null,
    sessions, batches, batchesUnreadable: false, queue: null,
  },
});
const DT = () => ({ effectAllowed: '', dropEffect: '', setData: vi.fn(), getData: vi.fn(), types: [] as string[] });
const dragOnto = async (source: HTMLElement, target: HTMLElement) => {
  const dt = DT();
  fireEvent.dragStart(source, { dataTransfer: dt });
  for (const type of ['dragOver', 'drop'] as const) {
    const ev = createEvent[type](target, { dataTransfer: DT() } as unknown as EventInit);
    await act(async () => { fireEvent(target, ev); });
  }
  return dt;
};
const moves = () => api().folders.mock.calls.map(c => c[0]).filter((r: { op: string }) => r.op === 'move');

let width: { mockRestore: () => void } | null = null;
const wide = (px: number) => { width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(px); };

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  api().capabilities.mockResolvedValue({ success: true, data: { systemAudio: true, platform: 'win32', dir: ROOT } });
  api().folders.mockResolvedValue({ success: true, data: { results: [], filed: 0, fileFailed: [], released: 0, failed: [] } });
});
afterEach(() => { width?.mockRestore(); width = null; });

describe('P1 — the library, narrow list', () => {
  it('the Interviews folder holds its one import, the two September recordings stay outside', async () => {
    listWith(SESSIONS);
    render(<RecorderWidget {...props} />);
    const card = await screen.findByTestId('batch-9949b19e');
    expect(card.textContent).toContain('Interviews');
    expect(card.querySelector('[data-testid="session-cba38d"]')).toBeTruthy();
    const meta = screen.getByTestId('batch-meta-9949b19e').textContent!;
    expect(meta).toContain('1/1');
    expect(meta).not.toMatch(/fichier|files/i);
    expect(meta).toContain('2:1');
    // Loose rows, outside the card.
    expect(card.querySelector('[data-testid="session-9a14e6"]')).toBeNull();
    expect(screen.getByTestId('session-9a14e6')).toBeTruthy();
    expect(screen.getByTestId('session-3bf9f1')).toBeTruthy();
    // Everything transcribed: no greyed « transcribe » button on the folder (§18.1).
    expect(screen.queryByTestId('batch-transcribe-9949b19e')).toBeNull();
    // The folder's own delete door is there, and so is « free the space » (1 transcribed file with audio).
    expect(screen.getByTestId('batch-delete-9949b19e')).toBeTruthy();
    expect(screen.getByTestId('batch-free-9949b19e')).toBeTruthy();
  });

  it('a two-track September recording dragged onto the Interviews card asks main for that move only', async () => {
    listWith(SESSIONS);
    render(<RecorderWidget {...props} />);
    const row = await screen.findByTestId('session-9a14e6');
    const dt = await dragOnto(row, screen.getByTestId('batch-9949b19e'));
    expect(moves()).toEqual([{ op: 'move', ids: ['9a14e6'], folderId: '9949b19e' }]);
    // 🚨 R10: the payload type is the house MIME, never text/plain.
    expect(dt.setData).toHaveBeenCalledWith('application/x-mnemo-recording', '9a14e6');
  });

  it('a search for « interview » narrows to the folder member and says its folder on the row', async () => {
    listWith(SESSIONS);
    render(<RecorderWidget {...props} />);
    fireEvent.change(await screen.findByTestId('library-search'), { target: { value: 'interview' } });
    expect(screen.getByTestId('folder-of-cba38d').textContent).toContain('Interviews');
    expect(screen.queryByTestId('session-9a14e6')).toBeNull();
  });
});

describe('P2 — the library, wide (1400 px)', () => {
  beforeEach(() => wide(1400));

  it('sidebar: Bibliothèque 2, Interviews 1; grid: one folder tile and two loose tiles with their facts', async () => {
    listWith(SESSIONS);
    render(<RecorderWidget {...props} />);
    expect(await screen.findByTestId('library-tiles')).toBeTruthy();
    expect(screen.getByTestId('side-__root__').textContent).toMatch(/2$/);
    expect(screen.getByTestId('side-9949b19e').textContent).toMatch(/Interviews.*1$/);
    expect(screen.getByTestId('folder-tile-9949b19e').textContent).toContain('1/1');
    const big = screen.getByTestId('session-9a14e6');
    expect(big).toHaveClass('rec-tile');
    const facts = big.querySelector('.rec-tile-facts')!.textContent!;
    expect(facts).toContain('29:5');
    expect(facts).toMatch(/109\.\d MB/);
    // The state line says two tracks and a transcript; the member is NOT in the library grid.
    expect(big.textContent).toMatch(/pistes|tracks|Zwei|pistas|faixas|дорожк|轨/i);
    expect(screen.queryByTestId('session-cba38d')).toBeNull();
    // A transcribed tile carries no Transcribe button (§18.1).
    expect(screen.queryByTestId('tile-transcribe-9a14e6')).toBeNull();
  });

  it('a search in the wide view is a flat grid where the member says its folder', async () => {
    listWith(SESSIONS);
    render(<RecorderWidget {...props} />);
    fireEvent.change(await screen.findByTestId('library-search'), { target: { value: 'interview' } });
    expect(screen.getByTestId('folder-of-cba38d').textContent).toContain('Interviews');
  });

  it('🚨 R12 (wide): a drop between two SEARCH tiles never takes a recording out of its folder', async () => {
    listWith([
      { ...SESSIONS[0] },
      { ...SESSIONS[1], label: 'Interviews suite', batch: '9949b19e' },
    ]);
    render(<RecorderWidget {...props} />);
    fireEvent.change(await screen.findByTestId('library-search'), { target: { value: 'interview' } });
    await dragOnto(screen.getByTestId('session-cba38d'), screen.getByTestId('session-3bf9f1'));
    expect(moves()).toEqual([]);
  });

  it('the sidebar’s own padding (not an entry) must not take a recording out of its folder', async () => {
    listWith(SESSIONS);
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('folder-tile-9949b19e'));
    const nav = screen.getByTestId('library-tiles').querySelector('nav')!;
    await dragOnto(screen.getByTestId('session-cba38d'), nav);
    // Sister rule of the search pane: a miss is not « outside folders ».
    expect(moves()).toEqual([]);
  });

  it('a wide EMPTY library still offers « New folder » (the narrow list does)', async () => {
    listWith([], []);
    render(<RecorderWidget {...props} />);
    await screen.findByTestId('library-empty');
    expect(screen.queryByTestId('folder-create')).toBeTruthy();
  });

  it('the folder open in the wide view goes back to the library once it is gone', async () => {
    listWith(SESSIONS);
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('folder-tile-9949b19e'));
    expect(screen.getByTestId('pane-9949b19e')).toBeTruthy();
    // Main now answers without the folder (deleted from another window): the list is read again.
    listWith(SESSIONS.map(s => ({ ...s, batch: undefined })), []);
    const del = screen.getByTestId('batch-delete-9949b19e');
    fireEvent.click(del);
    await act(async () => { fireEvent.click(del); });
    await waitFor(() => expect(screen.queryByTestId('pane-9949b19e')).toBeNull());
    expect(screen.getByTestId('session-cba38d')).toBeTruthy();
  });
});

describe('P3 — the threshold is 820 px of library width', () => {
  it('820 px draws tiles, 819 px keeps the list', async () => {
    wide(820);
    listWith(SESSIONS);
    render(<RecorderWidget {...props} />);
    expect(await screen.findByTestId('library-tiles')).toBeTruthy();
    cleanup(); width?.mockRestore();
    wide(819);
    render(<RecorderWidget {...props} />);
    expect(await screen.findByTestId('library-list')).toBeTruthy();
    expect(screen.queryByTestId('library-tiles')).toBeNull();
  });
});

describe('P4 — what main can answer and the widget must say', () => {
  it('R11: dragging a SELECTED recording carries the whole selection', async () => {
    listWith(SESSIONS);
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('select-toggle'));
    fireEvent.click(screen.getByTestId('select-9a14e6'));
    fireEvent.click(screen.getByTestId('select-3bf9f1'));
    await dragOnto(screen.getByTestId('session-9a14e6'), screen.getByTestId('batch-9949b19e'));
    expect(moves()).toEqual([{ op: 'move', ids: expect.arrayContaining(['9a14e6', '3bf9f1']), folderId: '9949b19e' }]);
    expect(moves()[0].ids).toHaveLength(2);
  });

  it('🚨 R7: a PARTIAL deletion says how many could not leave, and why', async () => {
    listWith(SESSIONS);
    api().folders.mockResolvedValueOnce({
      success: false, error: 'PARTIAL',
      data: { released: 0, failed: [{ id: 'cba38d', ok: false, error: 'IS_RECORDING' }] },
    });
    render(<RecorderWidget {...props} />);
    const del = await screen.findByTestId('batch-delete-9949b19e');
    fireEvent.click(del);
    await act(async () => { fireEvent.click(del); });
    const notice = await screen.findByTestId('library-notice');
    expect(notice.textContent).toContain('1');
    expect(notice.textContent).toContain('IS_RECORDING');
    expect(notice.textContent).toMatch(/gardé|kept/i);
  });

  it('🚨 R4: a folder main could not create is said, with main’s reason', async () => {
    listWith(SESSIONS);
    api().folders.mockResolvedValueOnce({ success: false, error: 'BATCHES_UNREADABLE' });
    render(<RecorderWidget {...props} />);
    fireEvent.click(await screen.findByTestId('folder-create'));
    const input = screen.getByTestId('folder-create-input');
    fireEvent.change(input, { target: { value: 'Série 2' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    const notice = await screen.findByTestId('library-notice');
    expect(notice.textContent).toContain('BATCHES_UNREADABLE');
  });

  it('a move main refused as a whole is said, with main’s reason', async () => {
    listWith(SESSIONS);
    api().folders.mockResolvedValueOnce({ success: false, error: 'NOT_FOUND' });
    render(<RecorderWidget {...props} />);
    await dragOnto(await screen.findByTestId('session-9a14e6'), screen.getByTestId('batch-9949b19e'));
    const notice = await screen.findByTestId('library-notice');
    expect(notice.textContent).toContain('NOT_FOUND');
  });

  it('🚨 R6: the filing done on the way into a vault folder is said with its count', async () => {
    listWith(SESSIONS, [{ ...BATCHES[0], vault: { workspaceId: 'w1', name: 'Notes' } }]);
    api().folders.mockResolvedValueOnce({
      success: true, data: { results: [{ id: '9a14e6', ok: true }], filed: 1, fileFailed: [] },
    });
    render(<RecorderWidget {...props} />);
    await dragOnto(await screen.findByTestId('session-9a14e6'), screen.getByTestId('batch-9949b19e'));
    const notice = await screen.findByTestId('library-notice');
    expect(notice.textContent).toMatch(/coffre|vault/i);
    expect(notice.textContent).toContain('1');
  });
});

describe('P5 — the folder card’s armed deletion lapses', () => {
  it('an armed « delete folder » falls back after 5 s', () => {
    vi.useFakeTimers();
    try {
      const onDelete = vi.fn();
      const r = { readiness: { engineReady: true, models: ['m'] }, queue: null, refresh: vi.fn(async () => {}) } as unknown as UseRecorder;
      render(<BatchGroup batch={BATCHES[0] as RecorderBatch} sessions={[]} r={r} renderRow={() => null} onDeleteAudio={vi.fn()} onDelete={onDelete} />);
      const del = screen.getByTestId('batch-delete-9949b19e');
      fireEvent.click(del);
      act(() => { vi.advanceTimersByTime(6_000); });
      fireEvent.click(del);
      expect(onDelete).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the recording in flight cannot be dragged', () => {
  it('its row is not draggable: main would refuse the move anyway', async () => {
    api().list.mockResolvedValue({
      success: true,
      data: {
        active: { id: '3bf9f1', dir: `${ROOT}/2026-09-17_2344-3bf9f1`, startedAt: SESSIONS[1]!.startedAt, systemAudio: true },
        transcribing: null, readiness: { engineReady: true, models: ['faster-whisper-large-v3-turbo'] }, live: null,
        sessions: SESSIONS, batches: BATCHES, batchesUnreadable: false, queue: null,
      },
    });
    render(<RecorderWidget {...props} />);
    expect(await screen.findByTestId('session-3bf9f1')).toHaveAttribute('draggable', 'false');
    expect(screen.getByTestId('session-9a14e6')).toHaveAttribute('draggable', 'true');
  });
});
