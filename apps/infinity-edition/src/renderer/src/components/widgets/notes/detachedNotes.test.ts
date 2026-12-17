// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * detachedNotes.test.ts — the rule that keeps a detached note from being
 * written by two editors at once, and the handover that keeps the last second
 * of typing.
 *
 * Both failures are silent by nature. Two writers do not throw: they take turns
 * writing whole files, and the paragraph that loses simply is not there any
 * more. A lost handover does not throw either: the window opens with text that
 * looks right and is one debounce old.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  DETACHED_NOTES_EVENT, announceNoteRenamed, detachedNotePaths, detachedWidgetFor,
  registerDetachedNote, releaseDetachedNote, renameDetachedNote, requestDetachNote,
  resetDetachedNotes, stashNoteHandover, takeNoteHandover,
} from './detachedNotes';

const NOTE = { title: 'A', spine: 'BUGFIX', tags: ['x'], markdown: 'body' };

beforeEach(() => resetDetachedNotes());

describe('who holds a note', () => {
  it('answers which window has it, and nothing for a note nobody has', () => {
    registerDetachedNote('/n/a.md', 'note-1');
    expect(detachedWidgetFor('/n/a.md')).toBe('note-1');
    expect(detachedWidgetFor('/n/b.md')).toBeNull();
    expect([...detachedNotePaths()]).toEqual(['/n/a.md']);
  });

  it('lets go only for the window that actually holds it', () => {
    registerDetachedNote('/n/a.md', 'note-1');
    // A window unmounting AFTER another has claimed the same path must not
    // clear the live claim — that would put the two-writer case straight back.
    expect(releaseDetachedNote('/n/a.md', 'note-2')).toBe(false);
    expect(detachedWidgetFor('/n/a.md')).toBe('note-1');
    expect(releaseDetachedNote('/n/a.md', 'note-1')).toBe(true);
    expect(detachedWidgetFor('/n/a.md')).toBeNull();
  });

  it('follows the file when the tree renames it under the window', () => {
    registerDetachedNote('/n/a.md', 'note-1');
    renameDetachedNote('/n/a.md', '/n/b.md', 'note-1');
    expect(detachedWidgetFor('/n/a.md')).toBeNull();
    expect(detachedWidgetFor('/n/b.md')).toBe('note-1');
  });

  it('announces every change, so an open list can re-read', () => {
    const heard = vi.fn();
    window.addEventListener(DETACHED_NOTES_EVENT, heard);
    registerDetachedNote('/n/a.md', 'note-1');
    releaseDetachedNote('/n/a.md', 'note-1');
    window.removeEventListener(DETACHED_NOTES_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('says nothing when a re-registration changes nothing', () => {
    registerDetachedNote('/n/a.md', 'note-1');
    const heard = vi.fn();
    window.addEventListener(DETACHED_NOTES_EVENT, heard);
    registerDetachedNote('/n/a.md', 'note-1');
    window.removeEventListener(DETACHED_NOTES_EVENT, heard);
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('the live handover', () => {
  it('gives the text to the window that asked for it', () => {
    stashNoteHandover('/n/a.md', NOTE);
    expect(takeNoteHandover('/n/a.md', 'note-1')).toEqual(NOTE);
  });

  it('survives being asked TWICE by the same window (StrictMode)', () => {
    // React runs every effect twice in development — mount, unmount, mount. A
    // handover consumed on the first call would send the second mount to the
    // disk, which is the race this exists to remove.
    stashNoteHandover('/n/a.md', NOTE);
    expect(takeNoteHandover('/n/a.md', 'note-1')).toEqual(NOTE);
    expect(takeNoteHandover('/n/a.md', 'note-1')).toEqual(NOTE);
  });

  it('never gives one window the text meant for another', () => {
    stashNoteHandover('/n/a.md', NOTE);
    expect(takeNoteHandover('/n/a.md', 'note-1')).toEqual(NOTE);
    expect(takeNoteHandover('/n/a.md', 'note-2')).toBeNull();
  });

  it('has nothing for a window nobody handed anything to', () => {
    // A restored layout, or a note detached from somewhere with no editor: the
    // window reads the disk, which by then is the truth.
    expect(takeNoteHandover('/n/never.md', 'note-1')).toBeNull();
  });

  it('drops what belonged to windows that are gone, on the next detach', () => {
    stashNoteHandover('/n/a.md', NOTE);
    takeNoteHandover('/n/a.md', 'note-1');
    // note-1 never registered as an owner, so it is not live.
    stashNoteHandover('/n/b.md', NOTE);
    expect(takeNoteHandover('/n/a.md', 'note-1')).toBeNull();
  });

  it('keeps what a LIVE window is still holding', () => {
    registerDetachedNote('/n/a.md', 'note-1');
    stashNoteHandover('/n/a.md', NOTE);
    takeNoteHandover('/n/a.md', 'note-1');
    stashNoteHandover('/n/b.md', NOTE);
    expect(takeNoteHandover('/n/a.md', 'note-1')).toEqual(NOTE);
  });
});

describe('the requests it raises', () => {
  it('carries the path and the name the window opens with', () => {
    const heard = vi.fn();
    window.addEventListener('mnemo:detach-note', heard);
    requestDetachNote('/n/a.md', 'Alpha');
    window.removeEventListener('mnemo:detach-note', heard);
    expect((heard.mock.calls[0]?.[0] as CustomEvent).detail)
      .toEqual({ path: '/n/a.md', title: 'Alpha' });
  });

  it('tells a detached window its file moved', () => {
    const heard = vi.fn();
    window.addEventListener('mnemo:note-renamed', heard);
    announceNoteRenamed('/n/a.md', '/n/b.md');
    window.removeEventListener('mnemo:note-renamed', heard);
    expect((heard.mock.calls[0]?.[0] as CustomEvent).detail)
      .toEqual({ oldPath: '/n/a.md', newPath: '/n/b.md' });
  });
});
