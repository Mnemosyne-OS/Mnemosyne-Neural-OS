// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LinkIconField.test.tsx — the drop zone, and what it owes each kind of drop.
 *
 * 🪤 THE FIRST VERSION OF THIS FILE TESTED THE WRONG THING, and passed. It
 * dropped fake `{ name, path }` objects and asserted the field took the path —
 * pinning, in a green test, exactly the assumption that broke the feature on
 * screen: an image dragged out of a WEB PAGE has no path, because it was never
 * on this disk (field 2026-09-15: « ça a fonctionné une fois et apres non »).
 * The fakes could not have revealed it; real `File` objects have no `path`
 * either, which is the point. It now drops real Files and real URL payloads.
 *
 * 🚨 The drop is dispatched NATIVELY, exactly as the canvas does it, because a
 * React `onDrop` would never have fired in the product either (doc 96 §10.1). A
 * test using `fireEvent.drop` would pass against code that is dead on the plane.
 *
 * 🎭 Three refusals, three sentences: nothing usable in the drop / provably not
 * an image / the write failed (carrying main's own reason).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup, screen, act } from '@testing-library/react';
import LinkIconField from './LinkIconField';
import { mockMnemo } from '../../../../../test/setup';

const LS_KEY = 'mnemo_canvas_ornaments';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('mnemo_lang', 'en');
  localStorage.removeItem(LS_KEY);
  mockMnemo.stickers.fileThumb.mockResolvedValue({ success: true, data: 'data:image/png;base64,TT' });
  mockMnemo.theia.removeBackground.mockResolvedValue({ success: true, data: { path: 'C:/cut/logo.png' } });
  mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AA' });
  mockMnemo.dialog.selectFile.mockResolvedValue(null);
  mockMnemo.capture.toStickers.mockResolvedValue({
    success: true, data: { saved: [{ path: 'C:/mnemo/stickers/dropped.png' }], failed: [] },
  });
});

afterEach(cleanup);

/** The zone, found by the line it announces itself with. */
function zone(): HTMLElement {
  return screen.getByRole('button', {
    name: /Drop an image|Drop another image|Icon unreadable|Saving the image|Reading the image/,
  });
}

function dispatch(el: HTMLElement, types: string[], payload: {
  files?: File[];
  data?: Record<string, string>;
}) {
  const event = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types,
      files: payload.files ?? [],
      getData: (t: string) => payload.data?.[t] ?? '',
    },
    configurable: true,
  });
  el.dispatchEvent(event);
}

/**
 * 🪤 `FileReader` resolves on a MACROTASK in jsdom, and the field then awaits an
 * IPC promise behind it. Flushing microtasks only left each drop still in flight
 * when the next test started — every later assertion was reading the PREVIOUS
 * test's call. Ticks, not `Promise.resolve()`.
 */
async function flush(ticks = 6) {
  for (let i = 0; i < ticks; i += 1) {
    await act(async () => { await new Promise(r => { setTimeout(r, 0); }); });
  }
}

/** A drop of real File objects — which, like the real thing, have NO path. */
async function dropFiles(el: HTMLElement, files: File[]) {
  await act(async () => { dispatch(el, ['Files'], { files }); });
  await flush();
}

/** A drop of an image dragged out of a web page: a URL and nothing else. */
async function dropUrl(el: HTMLElement, url: string) {
  await act(async () => {
    dispatch(el, ['text/uri-list', 'text/plain'], { data: { 'text/uri-list': url } });
  });
  await flush();
}

const png = (name = 'logo.png') => new File(['x'], name, { type: 'image/png' });

describe('LinkIconField — an image from the disk', () => {
  it('sends the BYTES, never a path, and takes the file main wrote', async () => {
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    await dropFiles(zone(), [png()]);

    const sent = mockMnemo.capture.toStickers.mock.calls[0]?.[0];
    expect(sent.items[0].bytesBase64).toBeTruthy();
    expect(sent.items[0]).not.toHaveProperty('path');
    expect(onChange).toHaveBeenCalledWith({ path: 'C:/mnemo/stickers/dropped.png', origPath: null });
  });

  it('takes the FIRST of several — there is one badge, and no second slot', async () => {
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    await dropFiles(zone(), [png('a.png'), png('b.png')]);
    expect(mockMnemo.capture.toStickers.mock.calls[0]?.[0].items).toHaveLength(1);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe('LinkIconField — an image from a web page', () => {
  it('🚨 accepts a drop that carries ONLY a URL — the case that was broken', async () => {
    // Chromium hands no file for most in-page image drags. The first version
    // demanded File.path and refused the whole gesture.
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    await dropUrl(zone(), 'https://example.com/logo.png');

    expect(mockMnemo.capture.toStickers).toHaveBeenCalledWith({
      items: [{ url: 'https://example.com/logo.png', hint: 'image' }],
    });
    expect(onChange).toHaveBeenCalledWith({ path: 'C:/mnemo/stickers/dropped.png', origPath: null });
  });

  it('🎭 a URL with no extension goes THROUGH — main reads the bytes, we do not guess', async () => {
    // Most image URLs on the web carry no extension. Refusing them from the
    // name alone would refuse the majority of this gesture.
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    await dropUrl(zone(), 'https://cdn.example.com/i/8f3a21');
    expect(mockMnemo.capture.toStickers).toHaveBeenCalled();
  });

  it('prefers the FILE when the drag carries both', async () => {
    // A web drag often has both; the file needs no second fetch, no referrer,
    // and cannot 403 on a hotlink.
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    await act(async () => {
      dispatch(zone(), ['Files', 'text/uri-list'], {
        files: [png()],
        data: { 'text/uri-list': 'https://example.com/logo.png' },
      });
    });
    await flush();
    const sent = mockMnemo.capture.toStickers.mock.calls[0]?.[0];
    expect(sent.items[0].bytesBase64).toBeTruthy();
    expect(sent.items[0].url).toBeUndefined();
  });
});

describe('LinkIconField — the refusals', () => {
  it('🎭 says so when the drop held no image at all', async () => {
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    await act(async () => {
      dispatch(zone(), ['text/plain'], { data: { 'text/plain': 'just some words' } });
    });
    await flush();
    expect(onChange).not.toHaveBeenCalled();
    expect(mockMnemo.capture.toStickers).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('no image in that drop');
  });

  it('🎭 refuses what it can PROVE is not an image, without a round trip', async () => {
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    await dropFiles(zone(), [new File(['x'], 'brief.pdf', { type: 'application/pdf' })]);
    expect(mockMnemo.capture.toStickers).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('not an image');
  });

  it('🚨 the declared MIME outranks the name — a renamed PDF is still a PDF', async () => {
    // Survived the first mutation pass: `brief.pdf` was caught by its extension
    // alone, so dropping the mime branch changed nothing. This is the case that
    // needs it, and it is the common one for a file saved out of a browser.
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    await dropFiles(zone(), [new File(['x'], 'photo.png', { type: 'application/pdf' })]);
    expect(mockMnemo.capture.toStickers).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('not an image');
  });

  it('🎭 and a file with NO declared type is an unknown — it goes through', async () => {
    // The authority on what bytes are is main, which reads them.
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    await dropFiles(zone(), [new File(['x'], 'screenshot', { type: '' })]);
    expect(mockMnemo.capture.toStickers).toHaveBeenCalled();
  });

  it('🎭 carries main’s OWN reason when the write fails', async () => {
    // "that file is not an image" and "the disk is full" are not the same next
    // step, so the code rides along with the sentence.
    mockMnemo.capture.toStickers.mockResolvedValue({
      success: true, data: { saved: [], failed: [{ name: 'logo.png', error: 'ENOSPC' }] },
    });
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    await dropFiles(zone(), [png()]);
    expect(onChange).not.toHaveBeenCalled();
    const alert = screen.getByRole('alert').textContent ?? '';
    expect(alert).toContain('could not be saved');
    expect(alert).toContain('ENOSPC');
  });

  it('reports a bridge that throws rather than going quiet (rule 7)', async () => {
    mockMnemo.capture.toStickers.mockRejectedValue(new Error('no bridge'));
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    await dropFiles(zone(), [png()]);
    expect(screen.getByRole('alert').textContent).toContain('no bridge');
  });

  it('a good drop clears a refusal that was on screen', async () => {
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    await dropFiles(zone(), [new File(['x'], 'brief.pdf', { type: 'application/pdf' })]);
    expect(screen.getByRole('alert')).toBeTruthy();
    await dropFiles(zone(), [png()]);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('LinkIconField — browsing for one', () => {
  it('takes the picker’s path AS IS — that file already has a home', async () => {
    mockMnemo.dialog.selectFile.mockResolvedValue('C:/pics/aws.svg');
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    await act(async () => { fireEvent.click(zone()); });
    await flush(2);
    expect(onChange).toHaveBeenCalledWith({ path: 'C:/pics/aws.svg', origPath: null });
    // No copy: a browsed icon lives where it lives, like every pinned sticker.
    expect(mockMnemo.capture.toStickers).not.toHaveBeenCalled();
  });

  it('a cancelled picker changes nothing and complains about nothing', async () => {
    mockMnemo.dialog.selectFile.mockResolvedValue(null);
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    await act(async () => { fireEvent.click(zone()); });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a picker that FAILS says so (rule 7 — never a silent catch)', async () => {
    mockMnemo.dialog.selectFile.mockRejectedValue(new Error('no dialog'));
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    await act(async () => { fireEvent.click(zone()); });
    await flush(2);
    expect(screen.getByRole('alert').textContent).toContain('could not be opened');
  });
});

describe('LinkIconField — what it shows', () => {
  it('previews the icon it has', async () => {
    const { container } = render(<LinkIconField value="C:/pics/r.png" onChange={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,AA');
  });

  it('🎭 says an icon is UNREADABLE rather than looking like no icon at all', async () => {
    mockMnemo.stickers.imageData.mockResolvedValue({ success: false, error: 'ENOENT' });
    render(<LinkIconField value="C:/pics/gone.png" onChange={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText('Icon unreadable')).toBeTruthy();
  });

  it('asks the reader for nothing when there is no icon', () => {
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    expect(mockMnemo.stickers.imageData).not.toHaveBeenCalled();
  });

  it('offers a REMOVAL only when there is something to remove', async () => {
    const { rerender } = render(<LinkIconField value={null} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Remove the icon' })).toBeNull();
    rerender(<LinkIconField value="C:/pics/r.png" onChange={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole('button', { name: 'Remove the icon' })).toBeTruthy();
  });

  it('removing hands back null — the monogram is a complete answer', async () => {
    const onChange = vi.fn();
    render(<LinkIconField value="C:/pics/r.png" onChange={onChange} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Remove the icon' }));
    expect(onChange).toHaveBeenCalledWith({ path: null, origPath: null });
  });
});

describe('LinkIconField — a drop it cannot name still SPEAKS', () => {
  it('🚨 an unrecognised payload gets a sentence, never silence', async () => {
    // The second field report (« marche pas ») had nothing on screen to report,
    // because the zone refused the payload before onDrop ever ran. A control
    // with no observable effect reads as a dead control.
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    await act(async () => {
      dispatch(zone(), ['application/x-something-else'], {});
    });
    await flush();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});

describe('LinkIconField — taking one off the board', () => {
  function board(paths: string[]) {
    localStorage.setItem(LS_KEY, JSON.stringify({
      stickers: paths.map((path, i) => ({ id: `s${i}`, path })),
    }));
  }

  it('offers nothing when the board holds no image — an empty grid is not an offer', () => {
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Take one from the board' })).toBeNull();
  });

  it('🚨 picks an image ALREADY on the plane — no OS, no network, no drag', async () => {
    // « c'est pareil que envoyer une image sur le canvas »: this is the route
    // that works when a drag does not.
    board(['C:/pics/on-board.png']);
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take one from the board' }));
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getAllByRole('button', { name: 'Take one from the board' })[1]!);
    expect(onChange).toHaveBeenCalledWith({ path: 'C:/pics/on-board.png', origPath: null });
    expect(mockMnemo.capture.toStickers).not.toHaveBeenCalled();
  });

  it('reads the board through the THUMBNAIL channel, not the full bytes', async () => {
    board(['C:/pics/on-board.png']);
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take one from the board' }));
    await act(async () => { await Promise.resolve(); });
    expect(mockMnemo.stickers.fileThumb).toHaveBeenCalledWith('C:/pics/on-board.png');
  });

  it('🎭 COUNTS what the strip is not showing', async () => {
    board(Array.from({ length: 15 }, (_, i) => `C:/pics/${i}.png`));
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take one from the board' }));
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByText('and 3 more on the board')).toBeTruthy();
    // 🪤 The count alone survived a mutant that removed the slice: a strip of
    // fifteen cells under a line saying "and 3 more" is the screen contradicting
    // itself. The cells are what the cap is about.
    // One toggle button + BOARD_STRIP_MAX cells, all sharing the same label.
    expect(screen.getAllByRole('button', { name: 'Take one from the board' })).toHaveLength(13);
  });

  it('shows each image once, however many chips point at it', async () => {
    board(['C:/pics/same.png', 'C:/pics/same.png', 'C:/pics/other.png']);
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Take one from the board' }));
    await act(async () => { await Promise.resolve(); });
    // One toggle + two cells.
    expect(screen.getAllByRole('button', { name: 'Take one from the board' })).toHaveLength(3);
  });
});

describe('LinkIconField — the background cut', () => {
  it('cuts, and REMEMBERS the file it showed before', async () => {
    const onChange = vi.fn();
    render(<LinkIconField value="C:/pics/logo.png" onChange={onChange} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Remove the background' }));
    await flush(2);
    expect(mockMnemo.theia.removeBackground).toHaveBeenCalledWith('C:/pics/logo.png');
    expect(onChange).toHaveBeenCalledWith({ path: 'C:/cut/logo.png', origPath: 'C:/pics/logo.png' });
  });

  it('🚨 offers the way BACK once there is a cut, and not the cut again', async () => {
    render(<LinkIconField value="C:/cut/logo.png" origValue="C:/pics/logo.png" onChange={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole('button', { name: 'Put the background back' })).toBeTruthy();
    // A second cut would chain onto the cut and lose the real original.
    expect(screen.queryByRole('button', { name: 'Remove the background' })).toBeNull();
  });

  it('restoring puts the ORIGINAL back and forgets the cut', async () => {
    const onChange = vi.fn();
    render(<LinkIconField value="C:/cut/logo.png" origValue="C:/pics/logo.png" onChange={onChange} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Put the background back' }));
    expect(onChange).toHaveBeenCalledWith({ path: 'C:/pics/logo.png', origPath: null });
  });

  it('🎭 is absent for a file the engine cannot matte — never a button that fails', async () => {
    // A vector or an animation is not a still raster; the handler refuses it.
    render(<LinkIconField value="C:/pics/logo.svg" onChange={vi.fn()} />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByRole('button', { name: 'Remove the background' })).toBeNull();
  });

  it('is absent when there is no icon at all', () => {
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Remove the background' })).toBeNull();
  });

  it('🎭 a failed cut SAYS so, with the engine’s own reason', async () => {
    mockMnemo.theia.removeBackground.mockResolvedValue({ success: false, error: 'ENGINE_MISSING' });
    const onChange = vi.fn();
    render(<LinkIconField value="C:/pics/logo.png" onChange={onChange} />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole('button', { name: 'Remove the background' }));
    await flush(2);
    expect(onChange).not.toHaveBeenCalled();
    const alert = screen.getByRole('alert').textContent ?? '';
    expect(alert).toContain('could not be removed');
    expect(alert).toContain('ENGINE_MISSING');
  });

  it('🚨 a NEW picture forgets the old cut history', async () => {
    // The remembered original belonged to the file that just went away.
    const onChange = vi.fn();
    render(<LinkIconField value="C:/cut/logo.png" origValue="C:/pics/logo.png" onChange={onChange} />);
    await act(async () => { await Promise.resolve(); });
    await dropFiles(zone(), [png()]);
    expect(onChange).toHaveBeenCalledWith({ path: 'C:/mnemo/stickers/dropped.png', origPath: null });
  });
});

describe('LinkIconField — a drop that never comes back', () => {
  /**
   * 🚨 THE THIRD FIELD REPORT (« tjs blocage »): the zone sat on
   * « Enregistrement de l'image… » and never moved again. Two things made
   * that possible and both are fixed here — the byte read had no deadline
   * (dropItems), and while `busy` is set the zone is DISABLED, so one stuck drop
   * locked the field for the life of the dialog. A refusal the human can read is
   * the whole point; a spinner is not one.
   */
  function deadReader(): void {
    class DeadReader {
      onload: null | (() => void) = null;
      onerror: null | (() => void) = null;
      result: string | null = null;
      abort(): void { /* noop */ }
      readAsDataURL(): void { /* never answers */ }
    }
    vi.stubGlobal('FileReader', DeadReader);
  }

  it('🚨 ends in a SENTENCE, and hands the zone back', async () => {
    deadReader();
    vi.useFakeTimers();
    const onChange = vi.fn();
    try {
      render(<LinkIconField value={null} onChange={onChange} />);
      await act(async () => { dispatch(zone(), ['Files'], { files: [png()] }); });

      // It says which HALF it is in: reading the drop, not writing a file.
      expect(screen.getByRole('button', { name: /Reading the image/ })).toBeTruthy();

      await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });

      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getByRole('alert').textContent ?? '').toContain('timed out');
      // 🚨 And the zone offers itself again. A field parked behind a
      // spinner cannot even be retried.
      expect(screen.getByRole('button', { name: /Drop an image/ })).toBeTruthy();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('🎭 past two seconds the line CARRIES the count — slow and stuck stop looking alike', async () => {
    deadReader();
    vi.useFakeTimers();
    try {
      render(<LinkIconField value={null} onChange={vi.fn()} />);
      await act(async () => { dispatch(zone(), ['Files'], { files: [png()] }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(3_100); });
      expect(screen.getByRole('button', { name: /Reading the image.*3s/ })).toBeTruthy();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('🎭 a SECOND drop starts its count at zero, never at the last one', async () => {
    // The clock is reset when nothing is in flight. Left standing, the next
    // operation opens on the previous one's number — an interface asserting a
    // duration that has not happened yet.
    deadReader();
    vi.useFakeTimers();
    try {
      render(<LinkIconField value={null} onChange={vi.fn()} />);
      await act(async () => { dispatch(zone(), ['Files'], { files: [png()] }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
      // Failed and handed back; now drop again.
      await act(async () => { dispatch(zone(), ['Files'], { files: [png()] }); });
      expect(screen.queryByRole('button', { name: /Reading the image.*\ds/ })).toBeNull();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('a finished drop leaves no count behind', async () => {
    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    await dropFiles(zone(), [png()]);
    expect(onChange).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Reading|Saving/ })).toBeNull();
  });
});

describe('LinkIconField — one press, one OS dialog', () => {
  it('🚨 a second press while the picker is open does NOT open a second one', async () => {
    // The whole zone is the button, and the OS dialog has no deadline (it is up
    // for as long as the human is choosing). Two dialogs means the second
    // answer overwrites the first, with no way to tell which one was answered.
    let settle: (v: string | null) => void = () => {};
    mockMnemo.dialog.selectFile.mockImplementation(
      () => new Promise<string | null>(r => { settle = r; }));

    const onChange = vi.fn();
    render(<LinkIconField value={null} onChange={onChange} />);
    fireEvent.click(zone());
    fireEvent.click(zone());
    expect(mockMnemo.dialog.selectFile).toHaveBeenCalledTimes(1);

    await act(async () => { settle('C:/pics/chosen.png'); await Promise.resolve(); });
    expect(onChange).toHaveBeenCalledWith({ path: 'C:/pics/chosen.png', origPath: null });

    // And the latch is released: the next press asks again.
    fireEvent.click(zone());
    expect(mockMnemo.dialog.selectFile).toHaveBeenCalledTimes(2);
  });

  it('a picker that FAILS releases the latch too', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockMnemo.dialog.selectFile.mockRejectedValue(new Error('no dialog'));
    render(<LinkIconField value={null} onChange={vi.fn()} />);
    fireEvent.click(zone());
    await flush(2);
    fireEvent.click(zone());
    expect(mockMnemo.dialog.selectFile).toHaveBeenCalledTimes(2);
  });
});
