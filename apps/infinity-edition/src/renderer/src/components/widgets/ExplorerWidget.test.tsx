// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerWidget.test.tsx — the explorer window, wired (doc 174 lots 1-4).
 *
 * Every piece has its own suite; this one mounts the WINDOW so the seams are
 * exercised: which folder it opens, what it asks main for when the person
 * types or switches layout, and that a reply for a folder already left never
 * lands on screen.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

vi.mock('./WidgetShell', () => ({
  default: ({ children, headerActions }: { children: React.ReactNode; headerActions?: React.ReactNode }) => (
    <div data-testid="shell">{headerActions}{children}</div>
  ),
}));
// The distance, set per test: the far view's seams are wired here (§21).
const view = vi.hoisted(() => ({ far: false }));
vi.mock('../../hooks/useFarView', () => ({ useFarView: () => view.far }));
// Keys, not English: the assertions name the string they mean. ONE function
// for the whole file, like the real hook's memoized `t`: a new one per render
// would re-create every callback that lists it and re-list the folder forever.
vi.mock('../../i18n/useI18n', () => {
  const t = (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k);
  return { useI18n: () => ({ t, lang: 'en' }) };
});

import ExplorerWidget from './ExplorerWidget';
import { OPEN_VIDEONOTE_EVENT, takeVideoNoteSource } from '../../lib/videoNoteDeepLink';

const shell = {
  id: 'explorer', x: 0, y: 0, width: 1180, height: 760, zIndex: 1,
  onClose: vi.fn(), onFocus: vi.fn(), onMove: vi.fn(), onResize: vi.fn(),
} as unknown as React.ComponentProps<typeof ExplorerWidget>;

type ListReq = Parameters<Window['mnemo']['explorer']['list']>[0];

const listingOf = (path: string, names: string[], over: Record<string, unknown> = {}) => ({
  success: true,
  data: {
    path, name: path.split('\\').pop() as string, memory: 'mem' as const, vaultName: 'PHOTOS', vaultId: 'w1', watchedRoot: false,
    parent: null, overlapping: 1, chatReadable: true,
    files: names.map((n, i) => ({
      name: n, path: `${path}\\${n}`, kind: n.endsWith('.mp4') ? 'video' as const : n.endsWith('.mp3') ? 'audio' as const : n.endsWith('.md') || n.endsWith('.pdf') ? 'doc' as const : 'image' as const,
      size: 100 + i, mtime: new Date(2024 - i, 2, 1).getTime(), memory: 'mem' as const,
    })),
    folders: path === 'C:\\P' ? [{ name: 'Sub', path: 'C:\\P\\Sub', memory: 'mem' as const }] : [],
    total: names.length,
    counts: { all: names.length, image: names.length, video: 0, audio: 0, doc: 0, other: 0 },
    years: [{ year: 2024, count: 1 }, { year: 2023, count: 1 }],
    statFailed: 0,
    ...over,
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  view.far = false;
  vi.mocked(window.mnemo.explorer.places).mockResolvedValue({
    success: true,
    data: {
      watched: [
        { path: 'C:\\P', name: 'P', vaultId: 'w1', vaultName: 'PHOTOS' },
        { path: 'C:\\Q', name: 'Q', vaultId: 'w1', vaultName: 'PHOTOS' },
      ],
      declared: [], excluded: [],
      vaults: [{ workspaceId: 'w1', name: 'PHOTOS', workspacePath: 'C:\\vaults\\photos', private: false }],
      placesReadable: true, imageIngest: true, defaultExtensions: ['.jpg'],
    },
  });
  vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) => listingOf(req.path, ['a.jpg', 'b.jpg']));
});

describe('ExplorerWidget', () => {
  it('a note opens INSIDE, in the editor panel, never in the program of the OS', async () => {
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) => listingOf(req.path, ['idea.md']));
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValue({ success: true, data: { content: '# Idea\n', mtimeMs: 1, size: 7 } });
    render(<ExplorerWidget {...shell} />);
    fireEvent.doubleClick(await screen.findByRole('button', { name: 'idea.md' }));
    expect(await screen.findByRole('region', { name: 'idea.md' })).toBeInTheDocument();
    await waitFor(() => expect(window.mnemo.explorer.readText).toHaveBeenCalledWith({ path: 'C:\\P\\idea.md' }));
    expect(window.mnemo.explorer.openFile).not.toHaveBeenCalled();
  });

  it('a PDF opens INSIDE too, drawn by main, never in the program of the OS', async () => {
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) => listingOf(req.path, ['book.pdf']));
    vi.mocked(window.mnemo.explorer.pdfInfo).mockResolvedValue({ success: true, data: { pages: 1 } });
    render(<ExplorerWidget {...shell} />);
    fireEvent.doubleClick(await screen.findByRole('button', { name: 'book.pdf' }));
    expect(await screen.findByRole('region', { name: 'book.pdf' })).toBeInTheDocument();
    await waitFor(() => expect(window.mnemo.explorer.pdfInfo).toHaveBeenCalledWith({ path: 'C:\\P\\book.pdf' }));
    expect(window.mnemo.explorer.openFile).not.toHaveBeenCalled();
  });

  it('a click on a sound plays it in the bar, then lists the sounds of its folder behind it', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) =>
      listingOf(req.path, ['a.mp3', 'b.mp3'], { counts: { all: 2, image: 0, video: 0, audio: 2, doc: 0, other: 0 } }));
    render(<ExplorerWidget {...shell} />);
    fireEvent.click(await screen.findByRole('button', { name: 'b.mp3' }));
    expect(await screen.findByRole('region', { name: 'explorer.player.label' })).toHaveTextContent('b.mp3');
    await waitFor(() => expect(window.mnemo.explorer.list).toHaveBeenCalledWith(expect.objectContaining({ path: 'C:\\P', kind: 'audio' })));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    // A sound never opens the full view.
    fireEvent.doubleClick(screen.getByRole('button', { name: 'b.mp3' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('from afar the playing music becomes the deck, on the SAME audio element', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) =>
      listingOf(req.path, ['a.mp3', 'b.mp3'], { counts: { all: 2, image: 0, video: 0, audio: 2, doc: 0, other: 0 } }));
    const { rerender } = render(<ExplorerWidget {...shell} />);
    fireEvent.click(await screen.findByRole('button', { name: 'b.mp3' }));
    await screen.findByRole('region', { name: 'explorer.player.label' });
    const audio = document.body.querySelector('audio');
    const loads = vi.mocked(HTMLMediaElement.prototype.play).mock.calls.length;
    view.far = true;
    rerender(<ExplorerWidget {...shell} />);
    expect(document.body.querySelector('[data-far-deck]')).not.toBeNull();
    // The folder's far view is under the deck, hidden, never drawn beside it.
    expect(screen.getByText('explorer.far.playAll')).not.toBeVisible();
    expect(document.body.querySelector('audio')).toBe(audio);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(loads);
    view.far = false;
    rerender(<ExplorerWidget {...shell} />);
    expect(document.body.querySelector('[data-far-deck]')).toBeNull();
    expect(document.body.querySelector('audio')).toBe(audio);
  });

  it('from afar a folder of sounds is a playlist, and a row starts the deck', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) =>
      listingOf(req.path, ['a.mp3', 'b.mp3'], { counts: { all: 2, image: 0, video: 0, audio: 2, doc: 0, other: 0 } }));
    view.far = true;
    render(<ExplorerWidget {...shell} />);
    fireEvent.click(await screen.findByText('a.mp3'));
    await waitFor(() => expect(document.body.querySelector('[data-far-deck]')).not.toBeNull());
    expect(window.mnemo.explorer.list).toHaveBeenCalledWith(expect.objectContaining({ path: 'C:\\P', kind: 'audio' }));
  });

  it('a film started from afar pauses the music and takes the view', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) =>
      listingOf(req.path, ['a.mp3', 'v.mp4']));
    const { rerender } = render(<ExplorerWidget {...shell} />);
    fireEvent.click(await screen.findByRole('button', { name: 'a.mp3' }));
    await screen.findByRole('region', { name: 'explorer.player.label' });
    view.far = true;
    rerender(<ExplorerWidget {...shell} />);
    // The deck is the view while music plays; its folder button shows the folder, music going on.
    fireEvent.click(screen.getByRole('button', { name: 'explorer.far.showFolder' }));
    expect(document.body.querySelector('[data-far-deck]')).toBeNull();
    pause.mockClear();
    fireEvent.click(await screen.findByTitle(/explorer\.far\.playVideo/));
    expect(document.body.querySelector('video')).not.toBeNull();
    expect(pause).toHaveBeenCalled();
    // Back to the player: the film leaves, the deck returns on the queue it had.
    fireEvent.click(screen.getByRole('button', { name: 'explorer.far.showDeck' }));
    expect(document.body.querySelector('video')).toBeNull();
    expect(document.body.querySelector('[data-far-deck]')).not.toBeNull();
  });

  /** A film opened up close: the full view (the preview needs a measured width jsdom has not). */
  const openFilm = async (name: string) => {
    fireEvent.doubleClick(screen.getByRole('button', { name }));
    const dialog = await screen.findByRole('dialog');
    return dialog.querySelector('video') as HTMLVideoElement;
  };

  it('a film started up close pauses the music', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) =>
      listingOf(req.path, ['a.mp3', 'v.mp4']));
    render(<ExplorerWidget {...shell} />);
    fireEvent.click(await screen.findByRole('button', { name: 'a.mp3' }));
    await screen.findByRole('region', { name: 'explorer.player.label' });
    const audio = document.body.querySelector('audio') as HTMLAudioElement;
    const film = await openFilm('v.mp4');
    pause.mockClear();
    fireEvent.play(film);
    expect(pause.mock.contexts).toContain(audio);
  });

  it('a film playing up close goes on from afar where it was, the music waiting in a strip above it', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) =>
      listingOf(req.path, ['a.mp3', 'v.mp4']));
    const { rerender } = render(<ExplorerWidget {...shell} />);
    fireEvent.click(await screen.findByRole('button', { name: 'a.mp3' }));
    await screen.findByRole('region', { name: 'explorer.player.label' });
    const near = await openFilm('v.mp4');
    fireEvent.play(near);
    Object.defineProperty(near, 'currentTime', { value: 12, configurable: true });
    Object.defineProperty(near, 'paused', { value: false, configurable: true });
    fireEvent.timeUpdate(near);

    view.far = true;
    rerender(<ExplorerWidget {...shell} />);
    // The full view leaves: ONE film plays, the far one.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const films = document.body.querySelectorAll('video');
    expect(films).toHaveLength(1);
    const far = films[0] as HTMLVideoElement;
    expect(far.autoplay).toBe(true);
    let seekTo = 0;
    Object.defineProperty(far, 'currentTime', { get: () => seekTo, set: (s: number) => { seekTo = s; }, configurable: true });
    fireEvent.loadedMetadata(far);
    expect(seekTo).toBe(12);
    // The music: a strip above the film, never the deck.
    const strip = document.body.querySelector('[data-far-mini]') as HTMLElement;
    expect(strip).not.toBeNull();
    expect(document.body.querySelector('[data-far-deck]')).toBeNull();
    // Above by `order`, never by moving the player: the <audio> must not remount.
    expect((strip.parentElement as HTMLElement).style.order).toBe('-1');
    // The music started again: the film waits.
    fireEvent.play(far);
    pause.mockClear();
    fireEvent.play(document.body.querySelector('audio') as HTMLAudioElement);
    expect(pause.mock.contexts).toContain(far);
  });

  it('a film opened but never played does not follow the camera', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) =>
      listingOf(req.path, ['v.mp4', 'w.mp4']));
    const { rerender } = render(<ExplorerWidget {...shell} />);
    await screen.findByRole('button', { name: 'v.mp4' });
    await openFilm('v.mp4');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    view.far = true;
    rerender(<ExplorerWidget {...shell} />);
    expect(document.body.querySelector('video')).toBeNull();
  });

  it('opens the first watched folder and draws its files and sub-folders', async () => {
    render(<ExplorerWidget {...shell} />);
    expect(await screen.findByRole('button', { name: 'a.jpg' })).toBeInTheDocument();
    expect(screen.getByText('Sub')).toBeInTheDocument();
    expect(window.mnemo.explorer.list).toHaveBeenCalledWith(expect.objectContaining({ path: 'C:\\P', offset: 0, sort: 'name', kind: 'all', q: '' }));
  });

  it('sends the name search to MAIN (the whole folder) and asks « Montre-moi » in the folder\'s vault', async () => {
    render(<ExplorerWidget {...shell} />);
    await screen.findByRole('button', { name: 'a.jpg' });
    fireEvent.change(screen.getAllByRole('textbox')[0]!, { target: { value: 'vase' } });
    await waitFor(() => expect(window.mnemo.explorer.list).toHaveBeenCalledWith(expect.objectContaining({ path: 'C:\\P', q: 'vase' })), { timeout: 2000 });
    await waitFor(() => expect(window.mnemo.theia.explorerSearch).toHaveBeenCalledWith({ query: 'vase', workspaceIds: ['w1'] }));
  });

  it('the timeline asks main for dates newest first, whatever sort the other layouts keep', async () => {
    render(<ExplorerWidget {...shell} />);
    await screen.findByRole('button', { name: 'a.jpg' });
    fireEvent.click(screen.getByRole('button', { name: 'explorer.layoutTimeline' }));
    await waitFor(() => expect(window.mnemo.explorer.list).toHaveBeenCalledWith(expect.objectContaining({ sort: 'date' })));
    expect(await screen.findByRole('navigation', { name: 'explorer.years' })).toBeInTheDocument();
  });

  it('a reply for the folder already left never lands on screen', async () => {
    let releaseFirst: (() => void) | null = null;
    let calls = 0;
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) => {
      calls += 1;
      if (calls === 1) {
        await new Promise<void>(r => { releaseFirst = r; });
        return listingOf(req.path, ['stale.jpg']);
      }
      return listingOf(req.path, ['fresh.jpg']);
    });
    render(<ExplorerWidget {...shell} />);
    await waitFor(() => expect(releaseFirst).not.toBeNull());
    // Leave for the other place before the first folder answered.
    fireEvent.click(await screen.findByRole('button', { name: /^Q/ }));
    expect(await screen.findByRole('button', { name: 'fresh.jpg' })).toBeInTheDocument();
    await act(async () => { releaseFirst?.(); await Promise.resolve(); });
    expect(screen.queryByRole('button', { name: 'stale.jpg' })).toBeNull();
    expect(screen.getByRole('button', { name: 'fresh.jpg' })).toBeInTheDocument();
  });

  it('a folder that is gone keeps its place for the drive that comes back; a refusal forgets it', async () => {
    localStorage.setItem('mnemo:explorer-last-path', 'C:\\Q');
    vi.mocked(window.mnemo.explorer.list).mockResolvedValue({ success: false, error: 'NOT_FOUND' });
    const { unmount } = render(<ExplorerWidget {...shell} />);
    expect(await screen.findByText('explorer.error.NOT_FOUND')).toBeInTheDocument();
    expect(localStorage.getItem('mnemo:explorer-last-path')).toBe('C:\\Q');
    unmount();
    vi.mocked(window.mnemo.explorer.list).mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' });
    render(<ExplorerWidget {...shell} />);
    expect(await screen.findByText('explorer.error.OUTSIDE_PLACES')).toBeInTheDocument();
    expect(localStorage.getItem('mnemo:explorer-last-path')).toBeNull();
  });

  it('says which refusal a folder met instead of an empty wall', async () => {
    vi.mocked(window.mnemo.explorer.list).mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' });
    render(<ExplorerWidget {...shell} />);
    expect(await screen.findByText('explorer.error.OUTSIDE_PLACES')).toBeInTheDocument();
  });
});

// Doc 245 §11.1: a right-click on a Markdown note offers « Make a video », which
// hands the note to the VideoNote window; any other file keeps no menu.
describe('ExplorerWidget — Make a video', () => {
  it('a right-click on a note opens VideoNote with that note as the source', async () => {
    vi.mocked(window.mnemo.explorer.list).mockImplementation(async (req: ListReq) => listingOf(req.path, ['idea.md', 'a.jpg']));
    const opened = vi.fn();
    window.addEventListener(OPEN_VIDEONOTE_EVENT, opened);
    try {
      render(<ExplorerWidget {...shell} />);
      fireEvent.contextMenu(await screen.findByRole('button', { name: 'idea.md' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'videoNote.explorerMenu' }));
      expect(opened).toHaveBeenCalledTimes(1);
      expect(takeVideoNoteSource()).toEqual({ kind: 'note', path: 'C:\\P\\idea.md' });
      expect(screen.queryByRole('menu')).toBeNull();

      fireEvent.contextMenu(screen.getByRole('button', { name: 'a.jpg' }));
      expect(screen.queryByRole('menu')).toBeNull();
    } finally {
      window.removeEventListener(OPEN_VIDEONOTE_EVENT, opened);
    }
  });
});
