// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesFarWiring.test — the Notes window actually swapping to its distance
 * layout, and the presses on it reaching real behaviour.
 *
 * `NotesFar.test.tsx` checks the drawing and `notesFarModel.test.ts` the rules.
 * What can only be checked with the whole app mounted is the WIRING, and it is
 * where the two expensive mistakes live:
 *
 *   - the near view must be HIDDEN, not unmounted — swapping it out would drop
 *     every open tab and re-crawl the tree on each camera trip;
 *   - the camera must land on the window that has the note, which for a
 *     detached one is not this window at all.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import NotesAppContent from '../NotesAppContent';
import { setCanvasZoom, WIDGET_FOCUS_EVENT } from '../../canvas/canvasPan';
import { registerDetachedNote, resetDetachedNotes } from './detachedNotes';

const NOTES_DIR = 'C:/ws/notes';
// Local noon on a fixed day, and Date pinned to it in beforeEach. With a real
// clock the six notes (up to 10 min before T0) fell on YESTERDAY's bar for any
// run between midnight and ten past — CI went red at 00:0x UTC on 2026-09-24.
const T0 = new Date(2026, 8, 15, 12, 0, 0).getTime();

/** Six notes, minutes apart, so the rail has one more than it can show. */
const FILES = [
  { name: 'oldest.md', mtime: T0 - 600_000 },
  { name: 'e.md', mtime: T0 - 500_000 },
  { name: 'd.md', mtime: T0 - 400_000 },
  { name: 'c.md', mtime: T0 - 300_000 },
  { name: 'b.md', mtime: T0 - 200_000 },
  { name: 'newest.md', mtime: T0 - 100_000 },
];

function mountFakeFs() {
  window.mnemo.dialog.readDir = vi.fn(async (path: string) => {
    if (path !== NOTES_DIR) return { success: false, error: `ENOENT: ${path}` };
    return {
      success: true,
      files: FILES.map(f => ({
        name: f.name, path: `${NOTES_DIR}/${f.name}`, isDirectory: false,
        mtime: f.mtime, ctime: f.mtime, sizeBytes: 10,
      })),
    };
  }) as typeof window.mnemo.dialog.readDir;
  window.mnemo.dialog.readFile = vi.fn(async (path: string) => ({
    success: true, content: `---\ntitle: ${path.split('/').pop()}\n---\n\nbody`,
  })) as typeof window.mnemo.dialog.readFile;
  window.mnemo.dialog.mkdir = vi.fn(async () => ({ success: true })) as typeof window.mnemo.dialog.mkdir;
}

/** Every focus request the canvas would have acted on. */
function listenForCamera(): { ids: string[]; stop: () => void } {
  const ids: string[] = [];
  const on = (e: Event) => { ids.push((e as CustomEvent).detail?.id); };
  window.addEventListener(WIDGET_FOCUS_EVENT, on);
  return { ids, stop: () => window.removeEventListener(WIDGET_FOCUS_EVENT, on) };
}

beforeEach(() => {
  // Only Date: the timers stay real, so findBy/waitFor keep polling.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  vi.clearAllMocks();
  localStorage.clear();
  resetDetachedNotes();
  mountFakeFs();
  window.mnemo.vault.getConfig = vi.fn().mockResolvedValue({ rootPath: 'C:/ws' });
  window.mnemo.docwatch.onEvent = vi.fn().mockReturnValue(() => {});
  // Far enough that every panel on the board is texture (LOD_FAR_ENTER = 0.7).
  setCanvasZoom(0.3);
});

afterEach(() => {
  cleanup();
  setCanvasZoom(1);
  resetDetachedNotes();
  vi.useRealTimers();
});

async function mountFar() {
  const view = render(<NotesAppContent widgetId="notes" />);
  await screen.findByTestId('notes-far');
  await screen.findByTestId('notes-far-hero');
  await waitFor(() => expect(screen.getAllByTestId('notes-far-recent-item').length).toBeGreaterThan(0));
  // 🚨 The rail appearing is NOT the mount settling. The names come from
  // `readDir`; the TITLES come from a second pass that reads every note, one
  // `readFile` each, and nothing on screen changes when it finishes. A test
  // that clears the spy before that pass lands then reads the crawl's tail as
  // its own subject — six calls where it expected none, the fifth of them the
  // very path it forbids. Reproduced on `main` on 2026-09-04, twice, on a
  // release gate that demands zero red.
  await waitFor(() => {
    const asked = new Set(vi.mocked(window.mnemo.dialog.readFile).mock.calls.map(c => c[0]));
    for (const f of FILES) expect(asked.has(`${NOTES_DIR}/${f.name}`)).toBe(true);
  }, { timeout: 8000 });
  return view;
}

describe('the Notes window at a distance', () => {
  it('puts the newest on the hero and the ones before it on the rail', async () => {
    await mountFar();
    expect(screen.getByTestId('notes-far-hero')).toHaveTextContent('newest.md');
    const names = screen.getAllByTestId('notes-far-recent-item')
      .map(el => el.querySelector('span')?.textContent);
    // The hero is never repeated in the rail, and the rail stops at four.
    expect(names).toEqual(['b.md', 'c.md', 'd.md', 'e.md']);
  });

  it('counts the tree it walked, and dates it to today', async () => {
    // 🔌 The count is computed up in NotesAppContent: without this the pulse
    // could be a component nothing ever reaches (registered is not reachable).
    await mountFar();
    expect(screen.getByTestId('notes-far-census')).toHaveTextContent('6');
    const bars = screen.getAllByTestId('notes-far-pulse-day');
    // All six were written minutes ago, so they are all on today's bar — the
    // last one, the strip running oldest to newest.
    expect(bars[bars.length - 1]?.dataset.count).toBe('6');
  });

  it('KEEPS the near view mounted, only hidden', async () => {
    const { container } = await mountFar();
    // Unmounting it would drop the open tabs and re-crawl the whole tree every
    // time the board pulls away and comes back.
    const near = container.querySelector('div[style*="display: none"]');
    expect(near).not.toBeNull();
    expect(near?.textContent ?? '').toContain('newest');
  });

  it('is not drawn at all without a place on the board (the standalone host)', () => {
    // No widget id means no board, no camera, and nothing to be at a distance
    // from — the far layout must not appear in the OS window.
    render(<NotesAppContent isStandalone />);
    expect(screen.queryByTestId('notes-far')).toBeNull();
  });
});

describe('pressing a note from out there', () => {
  it('opens it AND brings the camera to this window', async () => {
    await mountFar();
    // Cleared AFTER the title crawl has been waited for, so what follows is the
    // press and nothing else. Without both halves this assertion passes on the
    // crawl's own read and would survive the press doing nothing at all.
    vi.mocked(window.mnemo.dialog.readFile).mockClear();

    const camera = listenForCamera();
    fireEvent.click(screen.getByTestId('notes-far-hero'));
    await waitFor(() => expect(camera.ids).toEqual(['notes']));
    camera.stop();
    // The tab is real: the note was read off the fake disk.
    await waitFor(() => expect(window.mnemo.dialog.readFile)
      .toHaveBeenCalledWith(`${NOTES_DIR}/newest.md`));
  });

  it('flies to the OTHER window when the note is out on its own', async () => {
    await mountFar();
    // The background backlink scan (useNotesGraphData.scanAllBacklinks) reads
    // every file on mount, this one included, and mountFar() does not wait for
    // it. Clearing the spy before that scan's own read of newest.md lands
    // would let it show up AFTER the clear under load, indistinguishable from
    // a re-read caused by the click below (the flake this test used to have).
    await waitFor(() => expect(window.mnemo.dialog.readFile)
      .toHaveBeenCalledWith(`${NOTES_DIR}/newest.md`));
    registerDetachedNote(`${NOTES_DIR}/newest.md`, 'note-42');
    vi.mocked(window.mnemo.dialog.readFile).mockClear();

    const camera = listenForCamera();
    fireEvent.click(screen.getByTestId('notes-far-hero'));
    await waitFor(() => expect(camera.ids).toEqual(['note-42']));
    camera.stop();

    // 🚨 No second editor on that file — and no trip back here, which would
    // have left the note the human just pressed off screen.
    expect(window.mnemo.dialog.readFile).not.toHaveBeenCalledWith(`${NOTES_DIR}/newest.md`);
  });

  it('marks a note that is out on its own as already open', async () => {
    registerDetachedNote(`${NOTES_DIR}/newest.md`, 'note-42');
    await mountFar();
    await waitFor(() => expect(
      screen.getByTestId('notes-far-hero').dataset.noteOpen,
    ).toBe('true'));
  });
});
