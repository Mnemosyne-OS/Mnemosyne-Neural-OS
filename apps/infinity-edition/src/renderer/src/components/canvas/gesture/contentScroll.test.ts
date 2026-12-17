// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * contentScroll.test.ts — the scroll gesture moves the FRONT window's main
 * scroll area, and only that (doc 106 §29.2).
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { frontWidget, scrollContainerIn, scrollFrontContent } from './contentScroll';

/** jsdom has no layout: give an element the sizes a browser would measure. */
function sized(el: HTMLElement, clientH: number, scrollH: number, clientW = 300): HTMLElement {
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: clientH });
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: scrollH });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: clientW });
  return el;
}
function widget(id: string, z: number): HTMLElement {
  const w = document.createElement('div');
  w.setAttribute('data-widget-id', id);
  w.style.zIndex = String(z);
  document.body.appendChild(w);
  return w;
}
function scroller(parent: HTMLElement, clientH: number, scrollH: number, clientW = 300): HTMLElement {
  const el = sized(document.createElement('div'), clientH, scrollH, clientW);
  el.style.overflowY = 'auto';
  parent.appendChild(el);
  return el;
}

beforeEach(() => {
  document.body.innerHTML = '';
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
});

describe('the front window', () => {
  it('is the visible window with the highest z-index', () => {
    widget('notes', 5);
    const chat = widget('chat', 12);
    const hidden = widget('gallery', 30);
    hidden.style.display = 'none';
    expect(frontWidget()).toBe(chat);
  });

  it('is nobody on an empty plane', () => {
    expect(frontWidget()).toBeNull();
  });
});

describe('the scroll area inside it', () => {
  it('is the largest element that can scroll vertically', () => {
    const w = widget('notes', 1);
    scroller(w, 100, 400, 100);
    const editor = scroller(w, 500, 2000, 600);
    expect(scrollContainerIn(w)).toBe(editor);
  });

  it('ignores what has nothing more to show, or does not allow scrolling', () => {
    const w = widget('notes', 1);
    scroller(w, 500, 500);
    const clipped = sized(document.createElement('div'), 500, 2000);
    clipped.style.overflowY = 'hidden';
    w.appendChild(clipped);
    expect(scrollContainerIn(w)).toBeNull();
  });
});

describe('scrolling', () => {
  it('moves the front window down by the asked distance', async () => {
    const back = widget('notes', 1);
    const backArea = scroller(back, 500, 2000);
    const front = widget('reader', 9);
    const area = scroller(front, 500, 2000);
    expect(await scrollFrontContent(120)).toBe('window');
    expect(area.scrollTop).toBe(120);
    expect(backArea.scrollTop).toBe(0);
  });

  it('says nothing scrolled when the front window cannot scroll', async () => {
    widget('chat', 3);
    expect(await scrollFrontContent(120)).toBeNull();
  });

  it('a zero or unreadable distance does nothing', async () => {
    const area = scroller(widget('notes', 1), 500, 2000);
    expect(await scrollFrontContent(0)).toBeNull();
    expect(await scrollFrontContent(NaN)).toBeNull();
    expect(area.scrollTop).toBe(0);
  });

  it('asks main when another window has the focus, and reports its answer', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const area = scroller(widget('notes', 1), 500, 2000);
    const api = (window as unknown as { mnemo: { gesture: { scrollFocused: ReturnType<typeof vi.fn> } } }).mnemo.gesture;
    api.scrollFocused.mockResolvedValueOnce({ success: true, data: { scrolled: true } });
    expect(await scrollFrontContent(80)).toBe('browser');
    expect(api.scrollFocused).toHaveBeenLastCalledWith(80);
    expect(area.scrollTop).toBe(0);
    api.scrollFocused.mockResolvedValueOnce({ success: true, data: { scrolled: false } });
    expect(await scrollFrontContent(80)).toBeNull();
  });
});

describe('the capture browser is asked one call at a time', () => {
  it('adds up the frames sent while a call is in flight, and sends them next', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const api = (window as unknown as { mnemo: { gesture: { scrollFocused: ReturnType<typeof vi.fn> } } }).mnemo.gesture;
    let release!: (v: unknown) => void;
    api.scrollFocused.mockReset();
    api.scrollFocused
      .mockImplementationOnce(() => new Promise(r => { release = r; }))
      .mockResolvedValueOnce({ success: true, data: { scrolled: true } });
    const first = scrollFrontContent(10);
    void scrollFrontContent(20);
    void scrollFrontContent(30);
    expect(api.scrollFocused).toHaveBeenCalledTimes(1);
    release({ success: true, data: { scrolled: true } });
    expect(await first).toBe('browser');
    expect(api.scrollFocused).toHaveBeenCalledTimes(2);
    expect(api.scrollFocused).toHaveBeenLastCalledWith(50);
    api.scrollFocused.mockResolvedValue({ success: true, data: { scrolled: false } });
  });

  it('a main that never answers is « not scrolled » after the deadline, and frees the next call', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      vi.spyOn(document, 'hasFocus').mockReturnValue(false);
      const api = (window as unknown as { mnemo: { gesture: { scrollFocused: ReturnType<typeof vi.fn> } } }).mnemo.gesture;
      api.scrollFocused.mockReset();
      api.scrollFocused.mockImplementationOnce(() => new Promise(() => {}));
      const pending = scrollFrontContent(10);
      await vi.advanceTimersByTimeAsync(1000);
      expect(await pending).toBeNull();
      api.scrollFocused.mockResolvedValueOnce({ success: true, data: { scrolled: true } });
      expect(await scrollFrontContent(10)).toBe('browser');
      api.scrollFocused.mockResolvedValue({ success: true, data: { scrolled: false } });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a cartridge window (an iframe the page cannot reach)', () => {
  function cartridge(src: string): HTMLIFrameElement {
    const w = widget('founders', 20);
    const f = document.createElement('iframe');
    f.src = src;
    Object.defineProperty(f, 'clientWidth', { configurable: true, value: 600 });
    Object.defineProperty(f, 'clientHeight', { configurable: true, value: 400 });
    w.appendChild(f);
    return f;
  }

  it('asks main to scroll that frame, by its src', async () => {
    vi.mocked(window.mnemo.gesture.scrollFrame).mockResolvedValueOnce({ success: true, data: { scrolled: true } });
    cartridge('http://localhost:5301/index.html');
    expect(await scrollFrontContent(90)).toBe('window');
    expect(window.mnemo.gesture.scrollFrame).toHaveBeenLastCalledWith('http://localhost:5301/index.html', 90);
  });

  it('says nothing scrolled when main says so', async () => {
    vi.mocked(window.mnemo.gesture.scrollFrame).mockResolvedValueOnce({ success: true, data: { scrolled: false } });
    cartridge('http://localhost:5301/index.html');
    expect(await scrollFrontContent(90)).toBeNull();
  });

  it('a widget that scrolls on its own never asks main', async () => {
    vi.mocked(window.mnemo.gesture.scrollFrame).mockClear();
    const w = widget('notes', 30);
    scroller(w, 200, 900);
    cartridge('http://localhost:5301/index.html');
    expect(await scrollFrontContent(50)).toBe('window');
    expect(window.mnemo.gesture.scrollFrame).not.toHaveBeenCalled();
  });
});

