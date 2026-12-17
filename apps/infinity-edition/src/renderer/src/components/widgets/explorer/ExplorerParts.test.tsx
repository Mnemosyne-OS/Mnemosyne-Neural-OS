// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerParts.test.tsx — the explorer's smaller surfaces (doc 174 §13):
 * the places column, the preview and the full view.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ExplorerSidebar from './ExplorerSidebar';
import ExplorerAppButtons from './ExplorerAppButtons';
import ExplorerPreview from './ExplorerPreview';
import ExplorerLightbox from './ExplorerLightbox';
import type { ExplorerPlaces } from './explorerTypes';
import type { ExplorerFileRow } from './explorerView';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key}:${JSON.stringify(params)}` : key);

const file = (name: string, kind: ExplorerFileRow['kind']): ExplorerFileRow => ({
  name, path: `C:\\P\\${name}`, kind, size: 2048, mtime: new Date(2025, 4, 2).getTime(), memory: 'none',
});

describe('ExplorerSidebar', () => {
  it('a declared place turned « never » shows ONCE, as the removable place', () => {
    const places: ExplorerPlaces = {
      watched: [], vaults: [], placesReadable: true, imageIngest: true, defaultExtensions: [],
      declared: [{ path: 'C:\\Films', name: 'Films', memory: 'excluded', exists: true }],
      excluded: [{ path: 'C:\\Films', name: 'Films', vaultName: null }],
    };
    render(<ExplorerSidebar places={places} current={null} busy={false} t={t} onOpen={vi.fn()} onAdd={vi.fn()} onRemove={vi.fn()} />);
    expect(screen.getAllByTitle('C:\\Films')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'explorer.removePlace' })).toBeInTheDocument();
  });

  it('a folder two vaults watch shows ONCE, naming both vaults, with no duplicate-key warning', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const places: ExplorerPlaces = {
        watched: [
          { path: 'C:\\Docs\\architecture', name: 'architecture', vaultId: 'a', vaultName: 'NOTES' },
          { path: 'c:\\docs\\architecture', name: 'architecture', vaultId: 'b', vaultName: 'CODE' },
        ],
        vaults: [], placesReadable: true, imageIngest: true, defaultExtensions: [], declared: [],
        excluded: [
          { path: 'C:\\Films', name: 'Films', vaultName: 'NOTES' },
          { path: 'C:\\Films', name: 'Films', vaultName: 'CODE' },
        ],
      };
      render(<ExplorerSidebar places={places} current={null} busy={false} t={t} onOpen={vi.fn()} onAdd={vi.fn()} onRemove={vi.fn()} />);
      expect(screen.getAllByTitle('C:\\Docs\\architecture')).toHaveLength(1);
      // Both rows, the watched one and the excluded one, name both vaults.
      expect(screen.getAllByText('NOTES · CODE', { selector: 'span' })).toHaveLength(2);
      expect(screen.getAllByTitle('C:\\Films')).toHaveLength(1);
      expect(screen.getByRole('button', { name: /explorer\.groupMem/ })).toHaveTextContent('1');
      expect(error.mock.calls.some(c => String(c[0]).includes('same key'))).toBe(false);
    } finally {
      error.mockRestore();
    }
  });

  it('a group folds on its title, keeps the open folder, and the fold is remembered', () => {
    localStorage.clear();
    const places: ExplorerPlaces = {
      watched: [
        { path: 'C:\\A', name: 'A', vaultId: 'w', vaultName: 'V' },
        { path: 'C:\\B', name: 'B', vaultId: 'w', vaultName: 'V' },
      ],
      vaults: [], placesReadable: true, imageIngest: true, defaultExtensions: [], declared: [], excluded: [],
    };
    const props = { places, current: 'C:\\B', busy: false, t, onOpen: vi.fn(), onAdd: vi.fn(), onRemove: vi.fn() };
    const { unmount } = render(<ExplorerSidebar {...props} />);
    const memTitle = screen.getByRole('button', { name: /explorer\.groupMem/ });
    expect(memTitle).toHaveAttribute('aria-expanded', 'true');
    expect(memTitle).toHaveTextContent('2');
    fireEvent.click(memTitle);
    expect(memTitle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTitle('C:\\A')).toBeNull();
    expect(screen.getByTitle('C:\\B')).toBeInTheDocument();
    unmount();
    render(<ExplorerSidebar {...props} current={null} />);
    expect(screen.getByRole('button', { name: /explorer\.groupMem/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTitle('C:\\B')).toBeNull();
  });
});

describe('ExplorerPreview', () => {
  const props = { chosenCount: 1, chosenImages: 1, mediaKey: 'k', lang: 'en', t, onFullscreen: vi.fn(), onSendToChat: vi.fn(), playing: false, onPlay: vi.fn() };

  it('offers « send to chat » only where the chat can read the picture', () => {
    const { rerender } = render(<ExplorerPreview {...props} file={file('a.jpg', 'image')} canSendToChat />);
    expect(screen.getByText('explorer.sendToChat')).toBeInTheDocument();
    rerender(<ExplorerPreview {...props} file={file('a.jpg', 'image')} canSendToChat={false} />);
    expect(screen.queryByText('explorer.sendToChat')).toBeNull();
  });

  it('prints — for what the element has not measured yet', () => {
    render(<ExplorerPreview {...props} file={file('clip.mp4', 'video')} canSendToChat />);
    expect(screen.getByText('explorer.dimensions').nextSibling).toHaveTextContent('—');
    expect(screen.getByText('explorer.duration').nextSibling).toHaveTextContent('—');
  });

  it('a sound has no player of its own: « play » sends it to the music bar', () => {
    const onPlay = vi.fn();
    const { rerender } = render(<ExplorerPreview {...props} onPlay={onPlay} file={file('song.mp3', 'audio')} canSendToChat />);
    expect(document.body.querySelector('audio')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'explorer.player.play' }));
    expect(onPlay).toHaveBeenCalledTimes(1);
    rerender(<ExplorerPreview {...props} playing onPlay={onPlay} file={file('song.mp3', 'audio')} canSendToChat />);
    expect(screen.getByRole('button', { name: 'explorer.player.nowPlaying' })).toBeDisabled();
  });
});

describe('ExplorerLightbox', () => {
  const base = { mediaKey: 'k', t, canSendToChat: true, onIndex: vi.fn(), onOpenWith: vi.fn(), onSendToChat: vi.fn() };

  it('a click anywhere closes, the picture included; the controls keep their click', () => {
    const onClose = vi.fn();
    render(<ExplorerLightbox {...base} items={[file('a.jpg', 'image'), file('b.jpg', 'image')]} index={0} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'explorer.next' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(base.onIndex).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByAltText('a.jpg'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a film keeps its own click (its controls are inside it), the black around closes', () => {
    const onClose = vi.fn();
    const { container } = render(<ExplorerLightbox {...base} items={[file('clip.mp4', 'video')]} index={0} onClose={onClose} />);
    const video = document.body.querySelector('video')!;
    fireEvent.click(video);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(container).toBeTruthy();
  });

  it('a film Chromium cannot play says so instead of a silent black player', () => {
    render(<ExplorerLightbox {...base} items={[file('old.wmv', 'video')]} index={0} onClose={vi.fn()} />);
    fireEvent.error(document.body.querySelector('video')!);
    expect(screen.getByText('explorer.unplayable')).toBeInTheDocument();
    expect(document.body.querySelector('video')).toBeNull();
  });

  it('a focused player keeps the arrows (it seeks); otherwise they move through the folder', () => {
    const onIndex = vi.fn();
    render(<ExplorerLightbox {...base} onIndex={onIndex} items={[file('a.mp4', 'video'), file('b.mp4', 'video')]} index={0} onClose={vi.fn()} />);
    const video = document.body.querySelector('video')!;
    video.tabIndex = 0;
    video.focus();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onIndex).not.toHaveBeenCalled();
    video.blur();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(onIndex).toHaveBeenCalledWith(1);
  });

  it('offers « send to chat » only where the chat can read the picture', () => {
    render(<ExplorerLightbox {...base} canSendToChat={false} items={[file('a.jpg', 'image')]} index={0} onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'explorer.sendToChat' })).toBeNull();
  });
});

describe('ExplorerAppButtons', () => {
  it('draws one button per program main offers, opens it there, and says a refusal', async () => {
    vi.mocked(window.mnemo.explorer.noteApps).mockResolvedValueOnce({ success: true, data: { apps: [{ id: 'obsidian', name: 'Obsidian' }] } });
    vi.mocked(window.mnemo.explorer.openInApp).mockResolvedValueOnce({ success: false, error: 'APP_NOT_OFFERED' });
    const onError = vi.fn();
    render(<ExplorerAppButtons path="C:/V/a.md" t={t} onError={onError} />);
    const button = await screen.findByRole('button', { name: /explorer\.openIn/ });
    expect(button).toHaveTextContent('Obsidian');
    fireEvent.click(button);
    await waitFor(() => expect(window.mnemo.explorer.openInApp).toHaveBeenCalledWith({ path: 'C:/V/a.md', app: 'obsidian' }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith('explorer.error.APP_NOT_OFFERED'));
  });

  it('draws nothing when main offers nothing', async () => {
    vi.mocked(window.mnemo.explorer.noteApps).mockResolvedValueOnce({ success: true, data: { apps: [] } });
    const { container } = render(<ExplorerAppButtons path="C:/x.md" t={t} onError={vi.fn()} />);
    await waitFor(() => expect(window.mnemo.explorer.noteApps).toHaveBeenCalled());
    expect(container.querySelector('button')).toBeNull();
  });
});
