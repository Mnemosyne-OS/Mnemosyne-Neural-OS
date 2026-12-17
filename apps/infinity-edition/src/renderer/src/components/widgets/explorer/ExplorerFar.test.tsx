// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerFar.test.tsx — the explorer seen from afar: the playlist, the film
 * played in place, the note cards (doc 174 §21).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ExplorerFar from './ExplorerFar';
import { mediaUrl, type ExplorerFileRow, type ExplorerKind } from './explorerView';
import { clearNotePreviewCache } from './useNotePreviews';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key);
const row = (name: string, kind: ExplorerKind, mtime = 1): ExplorerFileRow =>
  ({ name, path: `C:\\F\\${name}`, kind, size: 1, mtime, memory: 'none' });

const mount = (files: ExplorerFileRow[], over: Partial<Parameters<typeof ExplorerFar>[0]> = {}) => {
  const props = {
    folderName: 'F', memory: null, total: files.length, files, mediaKey: 'k', video: null, t,
    onOpen: vi.fn(), onPlayAll: vi.fn(), onVideo: vi.fn(), ...over,
  };
  return { ...render(<ExplorerFar {...props} />), props };
};

beforeEach(() => {
  vi.clearAllMocks();
  clearNotePreviewCache();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('ExplorerFar — sounds', () => {
  it('lists the sounds of the folder; a click plays that one, the button plays them all', () => {
    const { props } = mount([row('a.mp3', 'audio'), row('p.jpg', 'image'), row('b.mp3', 'audio')]);
    const list = screen.getByRole('list', { name: 'explorer.far.playlist' });
    expect(list.querySelectorAll('li')).toHaveLength(2);
    fireEvent.click(screen.getByText('b.mp3'));
    expect(props.onOpen).toHaveBeenCalledWith('C:\\F\\b.mp3');
    fireEvent.click(screen.getByText('explorer.far.playAll'));
    expect(props.onPlayAll).toHaveBeenCalledTimes(1);
  });

  it('says when the folder holds more than the page drawn', () => {
    mount([row('a.mp3', 'audio')], { total: 300 });
    expect(screen.getByText(/explorer\.far\.partial/)).toHaveTextContent('{"shown":1,"total":300}');
  });

  it('says nothing of the sort when everything is drawn', () => {
    mount([row('a.mp3', 'audio')]);
    expect(screen.queryByText(/explorer\.far\.partial/)).toBeNull();
  });
});

describe('ExplorerFar — films', () => {
  it('one click on a film plays it here; a picture keeps the double-click', () => {
    const { props } = mount([row('p.jpg', 'image'), row('v.mp4', 'video')]);
    fireEvent.click(screen.getByTitle(/explorer\.far\.playVideo/));
    expect(props.onVideo).toHaveBeenCalledWith('C:\\F\\v.mp4');
    fireEvent.dblClick(screen.getByTitle('p.jpg'));
    expect(props.onOpen).toHaveBeenCalledWith('C:\\F\\p.jpg');
  });

  it('plays the film, the next one at its end, and goes back to the folder on ✕', () => {
    const files = [row('1.mp4', 'video'), row('2.mp4', 'video')];
    const { props } = mount(files, { video: files[0]!.path });
    const video = document.body.querySelector('video')!;
    expect(video.getAttribute('src')).toBe(mediaUrl(files[0]!.path, 'k'));
    fireEvent.ended(video);
    expect(props.onVideo).toHaveBeenCalledWith(files[1]!.path);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.far.videoClose' }));
    expect(props.onVideo).toHaveBeenCalledWith(null);
  });

  it('the last film ends without asking for another', () => {
    const files = [row('1.mp4', 'video'), row('2.mp4', 'video')];
    const { props } = mount(files, { video: files[1]!.path });
    fireEvent.ended(document.body.querySelector('video')!);
    expect(props.onVideo).not.toHaveBeenCalled();
  });

  it('a film the element refuses is said, not shown as a black frame', () => {
    const files = [row('1.mp4', 'video')];
    mount(files, { video: files[0]!.path });
    fireEvent.error(document.body.querySelector('video')!);
    expect(screen.getByRole('status')).toHaveTextContent('explorer.unplayable');
  });
});

describe('ExplorerFar — notes', () => {
  it('a PDF card opens the PDF in its own window; a Word or PowerPoint card goes to onOpen, and neither is read as text', () => {
    const seen: unknown[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener('mnemo:open-file-note', listen);
    try {
      const { props } = mount([row('r.pdf', 'doc'), row('w.docx', 'doc'), row('s.pptx', 'doc')]);
      expect(screen.getByText('PDF')).toBeInTheDocument();
      expect(screen.getByText('WORD')).toBeInTheDocument();
      expect(screen.getByText('PPT')).toBeInTheDocument();
      fireEvent.click(screen.getByTitle('C:\\F\\r.pdf'));
      expect(seen).toEqual([{ path: 'C:\\F\\r.pdf', name: 'r.pdf' }]);
      fireEvent.click(screen.getByTitle('C:\\F\\w.docx'));
      fireEvent.click(screen.getByTitle('C:\\F\\s.pptx'));
      expect(props.onOpen).toHaveBeenCalledTimes(2);
      expect(seen).toHaveLength(1);
      expect(window.mnemo.explorer.readText).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('mnemo:open-file-note', listen);
    }
  });

  it('one click on a note card opens it in a window of its own, not through onOpen', () => {
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValue({ success: true, data: { content: 'x', mtimeMs: 1, size: 1 } });
    const seen: unknown[] = [];
    const listen = (e: Event) => seen.push((e as CustomEvent).detail);
    window.addEventListener('mnemo:open-file-note', listen);
    try {
      const { props } = mount([row('idée.md', 'doc')]);
      fireEvent.click(screen.getByTitle('C:\\F\\idée.md'));
      expect(seen).toEqual([{ path: 'C:\\F\\idée.md', name: 'idée.md' }]);
      expect(props.onOpen).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('mnemo:open-file-note', listen);
    }
  });

  it('a folder of notes shows a card per note with its first lines, header removed', async () => {
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValue({ success: true, data: { content: '---\ntags: [x]\n---\n# Bonjour\r\nla suite', mtimeMs: 1, size: 1 } });
    mount([row('idée.md', 'doc')]);
    expect(screen.getByText('idée')).toBeInTheDocument();
    expect(screen.getByText('explorer.far.noteReading')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Bonjour')).toBeInTheDocument());
    expect(screen.getByText('la suite')).toBeInTheDocument();
    expect(screen.queryByText(/tags/)).toBeNull();
  });

  it('a note that cannot be read says its refusal on its card', async () => {
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValue({ success: false, error: 'NOT_FOUND' });
    mount([row('a.md', 'doc')]);
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
  });

  it('a note already read is not read again while it has not changed', async () => {
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValue({ success: true, data: { content: 'texte', mtimeMs: 1, size: 1 } });
    const first = mount([row('a.md', 'doc')]);
    await waitFor(() => expect(screen.getByText('texte')).toBeInTheDocument());
    first.unmount();
    mount([row('a.md', 'doc')]);
    expect(screen.getByText('texte')).toBeInTheDocument();
    expect(window.mnemo.explorer.readText).toHaveBeenCalledTimes(1);
  });

  it('a note that changed on disk is read again', async () => {
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValue({ success: true, data: { content: 'texte', mtimeMs: 1, size: 1 } });
    const first = mount([row('a.md', 'doc', 1)]);
    await waitFor(() => expect(screen.getByText('texte')).toBeInTheDocument());
    first.unmount();
    mount([row('a.md', 'doc', 2)]);
    await waitFor(() => expect(window.mnemo.explorer.readText).toHaveBeenCalledTimes(2));
  });

  it('a card exists only for the notes on screen: a late read of a folder left behind has none to land on', async () => {
    let resolve!: (v: { success: boolean; data: { content: string; mtimeMs: number; size: number } }) => void;
    vi.mocked(window.mnemo.explorer.readText).mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    vi.mocked(window.mnemo.explorer.readText).mockResolvedValue({ success: true, data: { content: 'neuf', mtimeMs: 1, size: 1 } });
    const { rerender, props } = mount([row('old.md', 'doc')]);
    rerender(<ExplorerFar {...props} files={[row('new.md', 'doc')]} />);
    await waitFor(() => expect(screen.getByText('neuf')).toBeInTheDocument());
    resolve({ success: true, data: { content: 'ancien', mtimeMs: 1, size: 1 } });
    await new Promise(r => setTimeout(r, 0));
    expect(screen.queryByText('ancien')).toBeNull();
  });
});
