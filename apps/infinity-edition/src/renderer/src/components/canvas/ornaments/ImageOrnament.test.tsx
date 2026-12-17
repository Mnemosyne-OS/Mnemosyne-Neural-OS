// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ImageOrnament.test.tsx — the sticker/photo chip's tilt and its freeze.
 *
 * The traps: a frozen item must refuse the DRAG itself (not merely snap back),
 * its gesture handles must be gone rather than just invisible (an opacity-0
 * handle still catches the pointer), and the freeze button must survive the
 * freeze — otherwise freezing a sticker on the plane is a one-way door.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor, within } from '@testing-library/react';
import ImageOrnament from './ImageOrnament';
import { mockMnemo } from '../../../../../test/setup';
import { setSelectedOrnament, getSelectedOrnament } from './ornamentSelection';
import { setPlanePressHandler, resetPlanePress } from '../canvasPan';

beforeEach(() => {
  vi.clearAllMocks();
  // Selection is a module singleton: a test that leaves one selected would
  // hand the next test a component already showing its action bar.
  setSelectedOrnament(null);
  // Same reason as the selection: the plane's double-click memory is a module
  // singleton, and a press left over from another test would read as the
  // second half of a travel gesture.
  resetPlanePress();
  setPlanePressHandler(null);
  localStorage.setItem('mnemo_lang', 'en');
  // The default mock refuses — which the component correctly reads as
  // "unavailable". Hand it real pixels so the image path is exercised.
  mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AA' });
});
afterEach(() => { cleanup(); });

const baseProps = {
  id: 'sticker-1',
  kind: 'sticker' as const,
  path: 'C:/pics/logo.png',
  x: 40,
  y: 60,
  w: 120,
  rot: 0,
  locked: false,
  tint: null as string | null,
  origPath: null as string | null,
  flipX: false,
  flipY: false,
  onMove: vi.fn(),
  onResize: vi.fn(),
  onRotate: vi.fn(),
  onToggleLock: vi.fn(),
  onTint: vi.fn(),
  onFlip: vi.fn(),
  onBgApplied: vi.fn(),
  onBgRestore: vi.fn(),
  onRemove: vi.fn(),
};

async function renderOrnament(overrides: Partial<typeof baseProps> = {}) {
  const props = { ...baseProps, ...overrides };
  await act(async () => { render(<ImageOrnament {...props} />); });
  return props;
}

describe('ImageOrnament — the image leaves the plane (field 2026-11-17)', () => {
  const openMenu = () => {
    const box = document.querySelector('[style*="rotate(0deg)"]') as HTMLElement;
    fireEvent.contextMenu(box, { clientX: 10, clientY: 10 });
  };

  it('sets its own file as the board background and closes the menu', async () => {
    const onSetWallpaper = vi.fn();
    await act(async () => { render(<ImageOrnament {...baseProps} onSetWallpaper={onSetWallpaper} />); });
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: /Set as Mnemosyne background/i }));
    expect(onSetWallpaper).toHaveBeenCalledWith('C:/pics/logo.png');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('offers no background entry when nobody can take it', async () => {
    await renderOrnament();
    openMenu();
    expect(screen.queryByRole('menuitem', { name: /Set as Mnemosyne background/i })).toBeNull();
  });

  it('shows the file in its folder through the reveal door', async () => {
    mockMnemo.dialog.openInOS.mockResolvedValueOnce({ success: true });
    await renderOrnament();
    openMenu();
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /Show in folder/i })); });
    expect(mockMnemo.dialog.openInOS).toHaveBeenCalledWith('C:/pics/logo.png');
    expect(screen.queryByText(/The folder could not be opened/)).toBeNull();
  });

  it('says so on the image when the reveal is refused', async () => {
    mockMnemo.dialog.openInOS.mockResolvedValueOnce({ success: false, error: 'Access denied' });
    await renderOrnament();
    openMenu();
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /Show in folder/i })); });
    await waitFor(() => expect(screen.getByText(/The folder could not be opened/)).toBeInTheDocument());
  });
});

describe('ImageOrnament — tilt', () => {
  it('paints the stored rotation on the box', async () => {
    await renderOrnament({ rot: 45 });
    const box = document.querySelector('[style*="rotate(45deg)"]');
    expect(box).not.toBeNull();
  });

  it('is upright at rot 0', async () => {
    await renderOrnament();
    expect(document.querySelector('[style*="rotate(0deg)"]')).not.toBeNull();
  });
});

describe('ImageOrnament — freeze', () => {
  it('toggles the freeze on from the chip button', async () => {
    const props = await renderOrnament();
    fireEvent.click(screen.getByRole('button', { name: 'Freeze' }));
    expect(props.onToggleLock).toHaveBeenCalledWith(true);
  });

  it('a frozen item still offers its unfreeze button', async () => {
    const props = await renderOrnament({ locked: true });
    const btn = screen.getByRole('button', { name: 'Unfreeze' });
    fireEvent.click(btn);
    expect(props.onToggleLock).toHaveBeenCalledWith(false);
  });

  it('a frozen item takes no pointer on its gesture handles', async () => {
    await renderOrnament({ locked: true });
    const handles = Array.from(document.querySelectorAll('[role="presentation"]')) as HTMLElement[];
    expect(handles).toHaveLength(2); // rotate + resize
    for (const h of handles) expect(h.style.pointerEvents).toBe('none');
  });

  it('a frozen item refuses the drag itself', async () => {
    const props = await renderOrnament({ locked: true });
    const chip = document.querySelector('[style*="rotate(0deg)"]')?.parentElement as HTMLElement;
    fireEvent.pointerDown(chip, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 260, clientY: 240 });
    fireEvent.pointerUp(window);
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it('the resize handle stays reachable while unlocked — the drag grows the item', async () => {
    const props = await renderOrnament();
    const handle = document.querySelector('[style*="nwse-resize"]') as HTMLElement;
    // Hit-testable without a prior hover: the handle sticks OUT of the box, so
    // gating its pointer-events on hover made it unreachable from outside.
    expect(handle.style.pointerEvents).not.toBe('none');
    fireEvent.pointerDown(handle, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 160, clientY: 100 });
    fireEvent.pointerUp(window);
    expect(props.onResize).toHaveBeenCalledWith(180);
  });

  it('an unfrozen SELECTED item still moves (the freeze test above is not vacuous)', async () => {
    const props = await renderOrnament();
    // Selected = the one being worked on: that is what makes the press its own
    // drag rather than the plane's pan.
    setSelectedOrnament('sticker-1');
    const chip = document.querySelector('[style*="rotate(0deg)"]')?.parentElement as HTMLElement;
    fireEvent.pointerDown(chip, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 260, clientY: 240 });
    fireEvent.pointerUp(window);
    expect(props.onMove).toHaveBeenCalled();
  });

  it('an UNSELECTED item hands the press to the plane instead of moving', async () => {
    // The plane is what the canvas registers while it is unlocked. With one
    // listening, an unselected sticker is scenery: the press pans the board.
    const plane = vi.fn();
    setPlanePressHandler(plane);
    try {
      const props = await renderOrnament();
      const chip = document.querySelector('[style*="rotate(0deg)"]')?.parentElement as HTMLElement;
      fireEvent.pointerDown(chip, { button: 0, clientX: 100, clientY: 100 });
      fireEvent.pointerMove(window, { clientX: 260, clientY: 240 });
      fireEvent.pointerUp(window);
      expect(plane).toHaveBeenCalledTimes(1);
      expect(props.onMove).not.toHaveBeenCalled();
    } finally {
      setPlanePressHandler(null);
    }
  });

  it('with NO plane to pan (locked canvas) the item keeps its drag', async () => {
    // The fallback that keeps a press from doing nothing at all: on the locked
    // canvas there is no view to move, so the sticker takes the press back.
    const props = await renderOrnament();
    const chip = document.querySelector('[style*="rotate(0deg)"]')?.parentElement as HTMLElement;
    fireEvent.pointerDown(chip, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 260, clientY: 240 });
    fireEvent.pointerUp(window);
    expect(props.onMove).toHaveBeenCalled();
  });

  it('the middle button belongs to nobody: it always reaches the plane', async () => {
    const plane = vi.fn();
    setPlanePressHandler(plane);
    try {
      const props = await renderOrnament();
      setSelectedOrnament('sticker-1'); // even the item being worked on
      const chip = document.querySelector('[style*="rotate(0deg)"]')?.parentElement as HTMLElement;
      fireEvent.pointerDown(chip, { button: 1, clientX: 100, clientY: 100 });
      fireEvent.pointerMove(window, { clientX: 260, clientY: 240 });
      fireEvent.pointerUp(window);
      expect(plane).toHaveBeenCalledTimes(1);
      expect(props.onMove).not.toHaveBeenCalled();
    } finally {
      setPlanePressHandler(null);
    }
  });
});

describe('ImageOrnament — right-click menu', () => {
  it('opens on right-click and offers the tint, even on a frozen item', async () => {
    await renderOrnament({ locked: true });
    const box = document.querySelector('[style*="rotate(0deg)"]') as HTMLElement;
    fireEvent.contextMenu(box, { clientX: 120, clientY: 90 });

    const menu = screen.getByRole('menu');
    expect(menu).toBeInTheDocument();
    // A frozen sticker is pinned in place and in size — its APPEARANCE stays
    // editable, or a freeze would lock the colour too.
    expect(screen.getByLabelText('#e4572e')).toBeInTheDocument();
  });

  it('paints the picked swatch through the store callback', async () => {
    const props = await renderOrnament();
    const box = document.querySelector('[style*="rotate(0deg)"]') as HTMLElement;
    fireEvent.contextMenu(box, { clientX: 10, clientY: 10 });

    fireEvent.click(screen.getByLabelText('#3b82f6'));
    expect(props.onTint).toHaveBeenCalledWith('#3b82f6');
  });

  it('clears the tint only when there is one to clear', async () => {
    const props = await renderOrnament({ tint: '#f5c518' });
    const box = document.querySelector('[style*="rotate(0deg)"]') as HTMLElement;
    fireEvent.contextMenu(box, { clientX: 10, clientY: 10 });

    fireEvent.click(screen.getByRole('menuitem', { name: /No tint/i }));
    expect(props.onTint).toHaveBeenCalledWith(null);
  });

  it('repaints the image in the tint colour, on real pixels', async () => {
    const fill = { value: '' };
    const ctx = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      globalCompositeOperation: '',
      set fillStyle(v: string) { fill.value = v; },
      get fillStyle() { return fill.value; },
    };
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
    const toDataURL = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL')
      .mockReturnValue('data:image/png;base64,TINTED');
    // jsdom never fires load on an <img>, and never measures one: drive both.
    vi.spyOn(window, 'Image').mockImplementation(() => {
      const el = { naturalWidth: 64, naturalHeight: 32, onload: null, onerror: null } as unknown as HTMLImageElement;
      Object.defineProperty(el, 'src', { set() { queueMicrotask(() => el.onload?.(new Event('load'))); } });
      return el;
    });

    await renderOrnament({ tint: '#ff0000' });
    await waitFor(() => {
      const img = document.querySelector('img') as HTMLImageElement;
      expect(img.getAttribute('src')).toBe('data:image/png;base64,TINTED');
    });
    expect(ctx.globalCompositeOperation).toBe('source-in');
    expect(fill.value).toBe('#ff0000');

    getContext.mockRestore();
    toDataURL.mockRestore();
  });

  it('a tint that cannot be painted shows the REAL image, never a hole', async () => {
    // No 2D context (the case that bit us in production was a mask that painted
    // nothing at all): the sticker must still be on the plane.
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(window, 'Image').mockImplementation(() => {
      const el = { naturalWidth: 64, naturalHeight: 32, onload: null, onerror: null } as unknown as HTMLImageElement;
      Object.defineProperty(el, 'src', { set() { queueMicrotask(() => el.onload?.(new Event('load'))); } });
      return el;
    });

    await renderOrnament({ tint: '#ff0000' });
    await waitFor(() => expect(warn).toHaveBeenCalled());
    const img = document.querySelector('img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('data:image/png;base64,AA');

    getContext.mockRestore();
    warn.mockRestore();
  });

  it('a press inside the menu never reaches the chip below it', async () => {
    const props = await renderOrnament();
    const box = document.querySelector('[data-ornament-id]') as HTMLElement;
    fireEvent.contextMenu(box, { clientX: 10, clientY: 10 });

    const swatch = screen.getByLabelText('#3b82f6');
    fireEvent.pointerDown(swatch, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
    fireEvent.pointerUp(window);

    // A portal escapes the DOM, not the REACT tree: without the menu's
    // pointerdown guard this press started the chip's drag, whose
    // preventDefault() cancelled the compatibility mouse events — the menu
    // rendered perfectly and every button was dead.
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it('closes on Escape', async () => {
    await renderOrnament();
    const box = document.querySelector('[style*="rotate(0deg)"]') as HTMLElement;
    fireEvent.contextMenu(box, { clientX: 10, clientY: 10 });
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('removes the ornament from the menu', async () => {
    const props = await renderOrnament();
    const box = document.querySelector('[style*="rotate(0deg)"]') as HTMLElement;
    fireEvent.contextMenu(box, { clientX: 10, clientY: 10 });

    // Exact name: /Remove/i would also match the "Remove background" entry.
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(props.onRemove).toHaveBeenCalled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('ImageOrnament — background removal', () => {
  const openMenu = () => {
    const box = document.querySelector('[style*="rotate(0deg)"]') as HTMLElement;
    fireEvent.contextMenu(box, { clientX: 10, clientY: 10 });
  };

  it('the cut PNG the engine wrote is adopted through the store callback', async () => {
    mockMnemo.theia.removeBackground.mockResolvedValue({
      success: true, data: { path: 'C:/stickers/logo-nobg-abcd.png' },
    });
    const props = await renderOrnament();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove background' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(props.onBgApplied).toHaveBeenCalledWith('C:/stickers/logo-nobg-abcd.png');
    });
    expect(mockMnemo.theia.removeBackground).toHaveBeenCalledWith('C:/pics/logo.png');
  });

  it('a refusal shows an explicit failure chip on the image, never silence', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Explicit: clearAllMocks does not undo a prior test's mockResolvedValue.
    mockMnemo.theia.removeBackground.mockResolvedValue({ success: false, error: 'MOCK_NO_RMBG' });
    const props = await renderOrnament();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove background' }));
    await waitFor(() => {
      expect(screen.getByText('Background removal failed')).toBeInTheDocument();
    });
    expect(props.onBgApplied).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a missing engine says WHERE to install it, not just "failed"', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.theia.removeBackground.mockResolvedValue({ success: false, error: 'THEIA_ENGINE_REQUIRED' });
    await renderOrnament();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove background' }));
    await waitFor(() => {
      expect(screen.getByText(/image engine/i)).toBeInTheDocument();
    });
    warn.mockRestore();
  });

  it('an engine the OS refuses to LAUNCH is told apart from a missing one', async () => {
    // Field 2026-08-31: a Windows tester whose every matte died on
    // `spawn UNKNOWN`. "Background removal failed" sends that person to retry
    // forever; the antivirus and the reinstall are the only two things that
    // can help. The detail after the code names the executable Windows refused.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.theia.removeBackground.mockResolvedValue({
      success: false,
      error: 'SPAWN_BLOCKED: could not start C:\venv\Scripts\python.exe (spawn UNKNOWN)',
    });
    await renderOrnament();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove background' }));
    await waitFor(() => {
      expect(screen.getByText(/refused to start/i)).toBeInTheDocument();
    });
    expect(screen.queryByText('Background removal failed')).not.toBeInTheDocument();
    warn.mockRestore();
  });

  it('an animated sticker gets the entry disabled WITH the reason, never missing', async () => {
    await renderOrnament({ path: 'C:/pics/party.gif' });
    openMenu();
    const entry = screen.getByRole('menuitem', { name: 'Remove background' });
    expect(entry).toBeDisabled();
    expect(entry).toHaveAttribute('title', expect.stringMatching(/still images only/i));
    expect(mockMnemo.theia.removeBackground).not.toHaveBeenCalled();
  });

  it('adopts a cut PUSHED over theia:progress when the invoke reply never lands', async () => {
    // The belt of 2026-08-26: the engine finished in 16.6 s, the invoke's
    // reply never reached the window, chips ticked for minutes. The done
    // event carries src+path and the busy ornament adopts its OWN cut.
    let progressCb: ((p: Record<string, unknown>) => void) | null = null;
    mockMnemo.theia.onProgress.mockImplementation((cb: (p: Record<string, unknown>) => void) => {
      progressCb = cb;
      return () => {};
    });
    mockMnemo.theia.removeBackground.mockReturnValue(new Promise(() => {})); // reply lost
    const props = await renderOrnament();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove background' }));
    await waitFor(() => expect(progressCb).not.toBeNull());

    // A done event for ANOTHER source must never be adopted.
    act(() => { progressCb!({ kind: 'rmbg', pct: 100, done: true, src: 'C:/other.png', path: 'C:/stickers/other-nobg.png' }); });
    expect(props.onBgApplied).not.toHaveBeenCalled();

    act(() => { progressCb!({ kind: 'rmbg', pct: 100, done: true, src: 'C:/pics/logo.png', path: 'C:/stickers/logo-nobg-push.png' }); });
    expect(props.onBgApplied).toHaveBeenCalledWith('C:/stickers/logo-nobg-push.png');
  });

  it('the busy chip cancels the wait on click, and a re-click starts fresh', async () => {
    mockMnemo.theia.removeBackground.mockReturnValue(new Promise(() => {})); // reply never lands
    await renderOrnament();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove background' }));
    const chip = await screen.findByTitle(/Cancel the wait/i);
    fireEvent.click(chip);
    // The wait is discarded — the chip is gone, the menu entry is armed again.
    expect(screen.queryByTitle(/Cancel the wait/i)).not.toBeInTheDocument();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove background' }));
    expect(mockMnemo.theia.removeBackground).toHaveBeenCalledTimes(2);
  });

  it('offers the way back once a removal is remembered', async () => {
    const props = await renderOrnament({ origPath: 'C:/pics/logo-original.jpg' });
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Restore background' }));
    expect(props.onBgRestore).toHaveBeenCalled();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('no restore entry without a remembered original', async () => {
    await renderOrnament();
    openMenu();
    expect(screen.queryByRole('menuitem', { name: 'Restore background' })).not.toBeInTheDocument();
  });
});

describe('ImageOrnament — selection', () => {
  const boxOf = () => document.querySelector('[data-ornament-id]') as HTMLElement;
  /**
   * Selecting is what a CLICK does — press AND release without travelling.
   * A press alone is not enough on purpose: an unselected sticker hands its
   * presses to the plane, so a pan very often starts on one, and selecting on
   * the press would light up every sticker a pan crossed.
   */
  const clickOrnament = (x = 50, y = 50) => {
    fireEvent.pointerDown(boxOf(), { button: 0, clientX: x, clientY: y });
    fireEvent.pointerUp(window, { clientX: x, clientY: y });
  };

  it('shows nothing loud until it is clicked', async () => {
    await renderOrnament();
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  });

  it('a click selects it and raises the action bar', async () => {
    await renderOrnament();
    clickOrnament();

    expect(getSelectedOrnament()).toBe('sticker-1');
    const bar = screen.getByRole('toolbar');
    // The actions are named, not guessed from an icon. Scoped to the bar: the
    // corner badge carries the same label, and that is deliberate.
    expect(within(bar).getByRole('button', { name: 'Tint' })).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Freeze' })).toBeInTheDocument();
  });

  it('the selected item stops hiding its handles behind a hover', async () => {
    await renderOrnament();
    clickOrnament();
    const resize = document.querySelector('[style*="nwse-resize"]') as HTMLElement;
    expect(resize.style.opacity).toBe('1');
  });

  it('a frozen item shows the straighten action greyed, never missing', async () => {
    await renderOrnament({ locked: true, rot: 30 });
    clickOrnament();
    const bar = screen.getByRole('toolbar');
    expect(within(bar).getByRole('button', { name: 'Straighten' })).toBeDisabled();
  });

  it('the bar removes the ornament, and freezes it', async () => {
    const props = await renderOrnament();
    clickOrnament();

    const bar = screen.getByRole('toolbar');
    fireEvent.click(within(bar).getByRole('button', { name: 'Freeze' }));
    expect(props.onToggleLock).toHaveBeenCalledWith(true);
    fireEvent.click(within(bar).getByRole('button', { name: 'Remove' }));
    expect(props.onRemove).toHaveBeenCalled();
  });

  it('the tint button opens the full menu', async () => {
    await renderOrnament();
    clickOrnament();
    fireEvent.click(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Tint' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('a press that travels is a PAN, and leaves nothing selected behind', async () => {
    // The regression this guards: a board covered in stickers stopped panning,
    // then panning started selecting whatever it began on.
    await renderOrnament();
    fireEvent.pointerDown(boxOf(), { button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(window, { clientX: 240, clientY: 190 });
    expect(getSelectedOrnament()).toBeNull();
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  });

  it('deselecting hides the bar again', async () => {
    await renderOrnament();
    clickOrnament();
    expect(screen.getByRole('toolbar')).toBeInTheDocument();

    // What the canvas root does on a press outside / on Escape.
    await act(async () => { setSelectedOrnament(null); });
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  });
});

describe('ImageOrnament — mirror', () => {
  it('leaves an unmirrored image with no transform of its own', async () => {
    await renderOrnament();
    const img = document.querySelector('img') as HTMLImageElement;
    expect(img.style.transform).toBe('');
  });

  it('mirrors the PIXELS, not the frame', async () => {
    // The frame carries the rotate and resize handles: flipping it would make
    // a drag to the right shrink the item.
    await renderOrnament({ flipX: true });
    const img = document.querySelector('img') as HTMLImageElement;
    expect(img.style.transform).toBe('scale(-1, 1)');
    expect(document.querySelector('[style*="rotate"]')?.getAttribute('style')).not.toContain('scale(-1');
  });

  it('mirrors both axes at once', async () => {
    await renderOrnament({ flipX: true, flipY: true });
    const img = document.querySelector('img') as HTMLImageElement;
    expect(img.style.transform).toBe('scale(-1, -1)');
  });
});

/**
 * The free editing tier (doc 88). Three ops on the matte the background
 * removal already pays for — so what matters is that they reach their OWN
 * main-side call, adopt their own file, and share the cut's wait and undo
 * rather than inventing a second set.
 */
describe('ImageOrnament — the free editing tier', () => {
  const openMenu = () => {
    const box = document.querySelector('[style*="rotate(0deg)"]') as HTMLElement;
    fireEvent.contextMenu(box, { clientX: 10, clientY: 10 });
  };

  const OPS = [
    { label: 'Crop to the subject', call: 'cropSubject' as const, out: 'C:/stickers/logo-crop-1234.png' },
    { label: 'Blur the background', call: 'blurBackground' as const, out: 'C:/stickers/logo-blur-1234.png' },
    { label: 'Sticker outline', call: 'outlineSticker' as const, out: 'C:/stickers/logo-outline-1234.png' },
  ];

  for (const { label, call, out } of OPS) {
    it(`"${label}" runs its own op and adopts its own file`, async () => {
      mockMnemo.theia[call].mockResolvedValue({ success: true, data: { path: out } });
      const props = await renderOrnament();
      openMenu();
      fireEvent.click(screen.getByRole('menuitem', { name: label }));
      await waitFor(() => { expect(props.onBgApplied).toHaveBeenCalledWith(out); });
      expect(mockMnemo.theia[call]).toHaveBeenCalledWith('C:/pics/logo.png');
      // Each op is its own: none of them may fall back to the cut.
      expect(mockMnemo.theia.removeBackground).not.toHaveBeenCalled();
    });
  }

  it('a refused edit says so on the image, in its OWN words', async () => {
    // Not "background removal failed": the label named the wrong operation for
    // all three, and a crop that ran perfectly read as a background removal
    // (field 2026-08-27).
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockMnemo.theia.cropSubject.mockResolvedValue({ success: false, error: 'NO_SUBJECT' });
    const props = await renderOrnament();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Crop to the subject' }));
    await waitFor(() => {
      expect(screen.getByText('Edit failed')).toBeInTheDocument();
    });
    expect(screen.queryByText('Background removal failed')).not.toBeInTheDocument();
    expect(props.onBgApplied).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('the busy chip names the op that is actually running', async () => {
    // One promise that never settles: the chip is what the human reads for the
    // whole wait, so it has to say WHICH wait this is.
    mockMnemo.theia.blurBackground.mockReturnValue(new Promise(() => {}));
    await renderOrnament();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Blur the background' }));
    await waitFor(() => { expect(screen.getByText('Blurring…')).toBeInTheDocument(); });
    expect(screen.queryByText('Removing background…')).not.toBeInTheDocument();
  });

  it('offers nothing the engine cannot read', async () => {
    // Same gate as the cut: an animated or vector file has no still raster to
    // matte, so the entries are visible and DISABLED with the reason, never
    // silently missing.
    await renderOrnament({ path: 'C:/pics/loop.gif' });
    openMenu();
    for (const { label } of OPS) {
      expect((screen.getByRole('menuitem', { name: label }) as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
