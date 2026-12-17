// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WidgetShell.miniView.test.tsx — a window may roll up into something of its own.
 *
 * The chat's is her orb. Two things have to hold, and the second is the one
 * that would bite silently: a window that supplies NO rolled-up view must keep
 * the header bar it has always had, and rolling up must not cost a window the
 * size it had open — one pair of w/h cannot remember both the chat and its orb.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, cleanup, fireEvent, screen } from '@testing-library/react';
import WidgetShell from './WidgetShell';
import { setCanvasZoom } from '../canvas/canvasPan';
import { loadWidgetGeometry } from './widgetGeometryStore';
import { requestWidgetMode } from '../../lib/keybindings';

function stubCanvas(w = 1280, h = 800) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'clientWidth', { value: w });
  Object.defineProperty(el, 'clientHeight', { value: h });
  document.body.appendChild(el);
  return { current: el };
}

async function mount(over: { miniView?: React.ReactNode; bareFarView?: boolean } = {}) {
  await act(async () => {
    render(
      <WidgetShell
        id="chat"
        title="Mnemosyne OS"
        icon="◎"
        initW={460}
        initH={560}
        initialX={0}
        initialY={0}
        zIndex={1}
        canvasRef={stubCanvas()}
        others={[]}
        onFocus={() => {}}
        onClose={() => {}}
        onDragEnd={() => {}}
        onResizeEnd={() => {}}
        onGuide={() => {}}
        {...over}
      >
        <div>body</div>
      </WidgetShell>,
    );
  });
}

const ORB = <div data-testid="orb">orb</div>;
const panel = () => document.querySelector('.mnemo-widget-panel') as HTMLElement;
const orb = () => screen.queryByTestId('orb');
const rollUp = () => fireEvent.click(screen.getByTitle('Roll up'));
/** The eight grab zones. A window with no size to change offers none. */
const handles = () => document.querySelectorAll('[data-resize-dir]').length;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; setCanvasZoom(1); });

describe('a window with no rolled-up view of its own', () => {
  it('offers nothing to resize once it is a header bar', async () => {
    // The other half of the contract: a bar has no size worth changing, and the
    // handles it kept would sit on top of its buttons.
    await mount();
    expect(handles()).toBe(8);
    await act(async () => { rollUp(); });
    expect(handles()).toBe(0);
  });

  it('still rolls up to its header bar, container and all', async () => {
    await mount();
    await act(async () => { rollUp(); });
    expect(orb()).toBeNull();
    expect(panel().style.background).not.toBe('transparent');
    expect(panel().style.border).toContain('1px solid');
    // The bar, not a square: the height is the header's.
    expect(panel().style.height).toBe('36px');
  });
});

describe('a window that supplies one', () => {
  it('shows it instead of the bar, and drops the container around it', async () => {
    await mount({ miniView: ORB });
    await act(async () => { rollUp(); });
    expect(orb()).toBeTruthy();
    expect(panel().style.background).toBe('transparent');
    expect(panel().style.border).not.toContain('1px solid');
    expect(panel().style.boxShadow).toBe('none');
    // backdrop-filter over a transparent panel is a compositor pass painting
    // nothing — cost with no picture.
    expect(panel().style.backdropFilter).toBe('none');
  });

  it('is not collapsed to the header bar', async () => {
    // The width and the height are motion values, which jsdom never reflects
    // into inline style — comparing them here would compare '' with '' and pass
    // for free. What IS observable is that the shell did not hardcode the
    // header height, the way it does for a window with no view of its own.
    await mount({ miniView: ORB });
    await act(async () => { rollUp(); });
    expect(panel().style.height).not.toBe('36px');
  });

  it('outlines itself under the pointer without becoming a window again', async () => {
    // The ▲ and the ✕ are still in there and a control whose edge you cannot
    // see is a control you miss — but restoring the FILL put the whole window
    // back the moment you reached for a resize handle, hiding the one thing you
    // were trying to judge. Hover adds a hairline, never a plate.
    await mount({ miniView: ORB });
    await act(async () => { rollUp(); });
    expect(panel().style.border).not.toContain('1px solid');
    await act(async () => { fireEvent.mouseEnter(panel()); });
    expect(panel().style.border).toContain('1px solid');
    expect(panel().style.background).toBe('transparent');
    expect(panel().style.boxShadow).toBe('none');
    await act(async () => { fireEvent.mouseLeave(panel()); });
    expect(panel().style.border).not.toContain('1px solid');
  });

  it('keeps its resize handles, because how big a landmark is is the human call', async () => {
    await mount({ miniView: ORB });
    const openHandles = handles();
    // Guard the guard: this assertion was written against an attribute that did
    // not exist, so it compared 0 with 0 and passed for free until the handles
    // were actually tagged.
    expect(openHandles).toBe(8);
    await act(async () => { rollUp(); });
    expect(handles()).toBe(openHandles);
  });

  it('still knows the window size after a roll-up and back', async () => {
    // The failure this guards: the orb's size written over the chat's, so
    // unrolling gives back a 132px chat. Read from the store rather than the
    // DOM — the sizes travel as motion values, which jsdom does not render.
    await mount({ miniView: ORB });
    await act(async () => { rollUp(); });
    await act(async () => { fireEvent.click(screen.getByTitle('Unroll')); });
    const saved = loadWidgetGeometry('chat');
    expect(saved?.w).toBe(460);
    expect(saved?.h).toBe(560);
    expect(saved?.mini).toBe(false);
  });

  it('remembers the two sizes apart on disk', async () => {
    await mount({ miniView: ORB });
    await act(async () => { rollUp(); });
    const saved = loadWidgetGeometry('chat');
    // The stored w/h is still the OPEN window; the orb has its own number.
    expect(saved?.w).toBe(460);
    expect(saved?.h).toBe(560);
    expect(saved?.mini).toBe(true);
  });

  it('reopens as the orb when that is how it was left', async () => {
    await mount({ miniView: ORB });
    await act(async () => { rollUp(); });
    cleanup();
    await mount({ miniView: ORB });
    expect(orb()).toBeTruthy();
    expect(screen.queryByText('body')).toBeNull();
  });

  it('wears the fold mark, so the orb is not mistaken for the distance view', async () => {
    // Field 2026-09-22: rolled up at 86% zoom, the chat's orb looked exactly
    // like its far view, and the wheel "would not unlock it". The mark names
    // the gesture that does.
    await mount({ miniView: ORB, bareFarView: true });
    expect(screen.queryByLabelText('Rolled up · double-click to unroll')).toBeNull();
    await act(async () => { rollUp(); });
    expect(screen.getByLabelText('Rolled up · double-click to unroll')).toBeTruthy();
  });

  it('unrolls on a double-click, the gesture the title bar has always had', async () => {
    await mount({ miniView: ORB });
    await act(async () => { rollUp(); });
    await act(async () => {
      fireEvent.doubleClick(document.querySelector('[data-widget-mini-view]') as HTMLElement);
    });
    expect(orb()).toBeNull();
    expect(screen.getByText('body')).toBeTruthy();
  });
});

describe('a window whose DISTANCE view is scenery', () => {
  /** The zoom notification is coalesced to one dispatch per frame. */
  async function zoomTo(z: number) {
    await act(async () => {
      setCanvasZoom(z);
      await new Promise((resolve) => { requestAnimationFrame(() => resolve(null)); });
    });
  }

  it('keeps its frame up close', async () => {
    await mount({ bareFarView: true });
    expect(panel().style.background).not.toBe('transparent');
    expect(panel().style.border).toContain('1px solid');
  });

  it('drops it once the board pulls away', async () => {
    // An orb inside a rectangle with a title bar is a picture of an orb.
    await mount({ bareFarView: true });
    await zoomTo(0.25);
    expect(panel().style.background).toBe('transparent');
    expect(panel().style.border).not.toContain('1px solid');
    expect(panel().style.boxShadow).toBe('none');
  });

  it('outlines itself under the pointer, at that distance too', async () => {
    await mount({ bareFarView: true });
    await zoomTo(0.25);
    await act(async () => { fireEvent.mouseEnter(panel()); });
    expect(panel().style.border).toContain('1px solid');
    // Still no plate: resizing the orb has to show the ORB, not the frame you
    // are using to resize it.
    expect(panel().style.background).toBe('transparent');
  });

  it('leaves a distance view that did NOT ask for it framed', async () => {
    // The diagnostics panel and the Hub launcher draw READOUTS from far away,
    // and a readout with no frame is text lying on the plane.
    await mount();
    await zoomTo(0.25);
    expect(panel().style.background).not.toBe('transparent');
    expect(panel().style.border).toContain('1px solid');
  });

  it('does not wear it from across the board: the wheel is what wakes that orb', async () => {
    await mount({ miniView: ORB, bareFarView: true });
    await zoomTo(0.25);
    expect(panel().style.background).toBe('transparent');
    expect(screen.queryByLabelText('Rolled up · double-click to unroll')).toBeNull();
  });

  it('comes back framed when you come back close', async () => {
    await mount({ bareFarView: true });
    await zoomTo(0.25);
    expect(panel().style.background).toBe('transparent');
    await zoomTo(1);
    expect(panel().style.background).not.toBe('transparent');
  });
});

describe('WidgetShell — the window surface comes from the theme', () => {
  it('paints the theme window tokens, so Glass can make it translucent and blurred', async () => {
    // Every other theme resolves these to the opaque panel and no blur
    // (globals.css); a literal here would freeze the window out of Glass.
    await mount();
    expect(panel().style.background).toContain('var(--widget-panel-bg)');
    expect(panel().style.backdropFilter).toBe('var(--widget-backdrop)');
  });

  it('keeps the same surface in full screen, or Glass turns the window grey', async () => {
    await mount();
    await act(async () => { requestWidgetMode('chat', 'max'); });
    expect(document.querySelector('[data-widget-mode="max"]')).toBeTruthy();
    expect(panel().style.background).toContain('var(--widget-panel-bg)');
    expect(panel().style.backdropFilter).toBe('var(--widget-backdrop)');
  });
});
