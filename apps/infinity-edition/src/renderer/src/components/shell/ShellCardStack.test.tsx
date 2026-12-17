// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ShellCardStack — the container that made the shell's cards visible.
 *
 * What is pinned here is what was actually wrong on 2026-09-01: the cards were
 * parked in the bottom-right corner where the human never looked, and two of
 * them shared a z-index in that same corner so they drew on top of each other.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const navSide = { side: 'left' as string };
vi.mock('../../theme/useNavSide', () => ({
  useNavSide: () => navSide,
}));

import ShellCardStack from './ShellCardStack';
import { stackTopPx } from './shellCardStackTop';

// A stored position outlives a test and would make the ORDER of these
// significant, which is the kind of green nobody can trust.
beforeEach(() => { localStorage.clear(); });

describe('stackTopPx', () => {
  it('clears the title bar', () => {
    // 36px of draggable chrome, plus a gap. Anything less puts a card's own
    // header under a bar the human cannot click through.
    expect(stackTopPx('left')).toBeGreaterThanOrEqual(36);
  });

  it('also clears the nav rail when the human docked it on top', () => {
    expect(stackTopPx('top')).toBeGreaterThan(stackTopPx('left'));
    expect(stackTopPx('top') - stackTopPx('left')).toBe(52);
  });

  it('treats every other edge the same as left', () => {
    // A rail on the right, or at the bottom, takes nothing off the top.
    expect(stackTopPx('right')).toBe(stackTopPx('left'));
    expect(stackTopPx('bottom')).toBe(stackTopPx('left'));
  });
});

describe('ShellCardStack', () => {
  it('sits under the header and centred, never in the corner nobody looks at', () => {
    navSide.side = 'left';
    render(<ShellCardStack><div>card</div></ShellCardStack>);
    const stack = screen.getByTestId('shell-card-stack');

    expect(stack.style.top).toBe('46px');
    expect(stack.style.left).toBe('50%');
    // The regression this whole container exists to prevent.
    expect(stack.style.bottom).toBe('');
    expect(stack.style.right).toBe('');
  });

  it('moves down when the nav rail is docked on top', () => {
    navSide.side = 'top';
    render(<ShellCardStack><div>card</div></ShellCardStack>);

    expect(screen.getByTestId('shell-card-stack').style.top).toBe('98px');
  });

  /**
   * Centred and visible is not the same as blocking. The governance tenet says
   * the question must never hold the app hostage (doc 79), and a 380px-wide
   * container across the top of the canvas would swallow clicks meant for what
   * is behind it.
   */
  it('lets clicks through everywhere except on the cards themselves', () => {
    navSide.side = 'left';
    render(<ShellCardStack><div>card</div></ShellCardStack>);

    expect(screen.getByTestId('shell-card-stack').style.pointerEvents).toBe('none');
  });

  it('shows no grip while there is nothing to move', () => {
    navSide.side = 'left';
    render(<ShellCardStack>{null}</ShellCardStack>);

    // Every card returns null when idle, so the stack is usually empty and a
    // grip floating over an idle screen is a control for nothing.
    expect(screen.queryByTestId('shell-card-grip')).toBeNull();
  });

  it('stacks its cards instead of letting them overlap', () => {
    navSide.side = 'left';
    render(
      <ShellCardStack>
        <div>first</div>
        <div>second</div>
      </ShellCardStack>,
    );
    const stack = screen.getByTestId('shell-card-stack');

    // Two cards used to be absolutely positioned at the same corner with the
    // same z-index. A column with a gap is the fix.
    expect(stack.style.flexDirection).toBe('column');
    expect(stack.style.gap).toBe('10px');
    // The cards live in the measured slot, which is the stack's only child
    // until a grip appears beside it.
    expect(stack.querySelectorAll('div > div').length).toBeGreaterThanOrEqual(2);
  });

  it('remembers where the human put it, clamped to the window', () => {
    navSide.side = 'left';
    localStorage.setItem('mnemo.workCard.position', JSON.stringify({ x: 99999, y: 99999 }));
    render(<ShellCardStack><div>card</div></ShellCardStack>);
    const stack = screen.getByTestId('shell-card-stack');

    // Stored against a bigger window, pulled back so a strip stays grabbable
    // rather than stranding the card off-screen.
    expect(stack.style.left).not.toBe('50%');
    expect(parseFloat(stack.style.left)).toBeLessThan(window.innerWidth);
    expect(parseFloat(stack.style.top)).toBeLessThan(window.innerHeight);
  });

  it('falls back to the centred default when the stored position is junk', () => {
    navSide.side = 'left';
    localStorage.setItem('mnemo.workCard.position', 'not json');
    render(<ShellCardStack><div>card</div></ShellCardStack>);

    expect(screen.getByTestId('shell-card-stack').style.left).toBe('50%');
  });
});

/**
 * The gesture itself, which nothing exercised: the position RULES were tested
 * and the drag was not, so "on peut pas la deplacer" arrived from the field
 * with a green suite behind it.
 */
describe('ShellCardStack — dragging it', () => {
  const dragFrom = (el: Element, from: [number, number], to: [number, number]) => {
    fireEvent.pointerDown(el, { clientX: from[0], clientY: from[1], button: 0 });
    fireEvent.pointerMove(window, { clientX: to[0], clientY: to[1] });
    fireEvent.pointerUp(window, { clientX: to[0], clientY: to[1] });
  };

  it('moves when the grip is dragged', () => {
    navSide.side = 'left';
    render(<ShellCardStack><div style={{ height: 100 }}>card</div></ShellCardStack>);
    const stack = screen.getByTestId('shell-card-stack');
    const grip = screen.queryByTestId('shell-card-grip');
    expect(grip).not.toBeNull();

    dragFrom(grip!, [800, 60], [400, 300]);

    expect(stack.style.left).not.toBe('50%');
    expect(stack.style.transform).toBe('none');
  });

  /**
   * The gesture people actually make. A 46px grip is a prise nobody guesses,
   * which is why the field report was "on peut pas la deplacer" while the grip
   * was sitting right there.
   */
  it('moves when the CARD itself is dragged', () => {
    navSide.side = 'left';
    render(<ShellCardStack><div style={{ height: 100 }}>card body</div></ShellCardStack>);
    const stack = screen.getByTestId('shell-card-stack');

    dragFrom(screen.getByText('card body'), [800, 120], [300, 400]);

    expect(stack.style.left).not.toBe('50%');
  });

  /**
   * The wave's "start now" answers a governance question. A pointerdown on it
   * must never become a drag, or the card moves and the question stays open.
   */
  it('leaves buttons alone', () => {
    navSide.side = 'left';
    render(
      <ShellCardStack>
        <div style={{ height: 100 }}><button type="button">start now</button></div>
      </ShellCardStack>,
    );
    const stack = screen.getByTestId('shell-card-stack');

    dragFrom(screen.getByText('start now'), [800, 120], [300, 400]);

    expect(stack.style.left).toBe('50%');
  });

  /**
   * Under the threshold the press stays a press: a click that moved one pixel
   * is still a click, and turning it into a drag would leave the card nudged
   * every time someone answers the question.
   */
  it('a press that barely moves is not a drag', () => {
    navSide.side = 'left';
    render(<ShellCardStack><div style={{ height: 100 }}>card body</div></ShellCardStack>);
    const stack = screen.getByTestId('shell-card-stack');

    dragFrom(screen.getByText('card body'), [800, 120], [802, 121]);

    expect(stack.style.left).toBe('50%');
    expect(localStorage.getItem('mnemo.workCard.position')).toBeNull();
  });

  it('remembers where it was dropped', () => {
    navSide.side = 'left';
    render(<ShellCardStack><div style={{ height: 100 }}>card</div></ShellCardStack>);

    dragFrom(screen.getByTestId('shell-card-grip'), [800, 60], [420, 260]);

    expect(localStorage.getItem('mnemo.workCard.position')).not.toBeNull();
  });
});

/**
 * The cost of the gesture, which is what the field actually reported:
 * "déplacer la modale de travaux en cours fait tout ramer quand l'embedding est
 * lancé".
 *
 * These pin the shape of the fix rather than a duration — a millisecond count
 * measured in jsdom would say nothing about a painted window. What they hold is
 * that a move no longer goes through React and no longer touches a layout
 * property: the node is moved by `transform` alone, and `top`/`left` are
 * written exactly once, on drop.
 */
describe('ShellCardStack — what a move costs', () => {
  /** rAF, run now: the scheduling is what is under test, not the frame clock. */
  const syncFrames = () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
  };

  afterEach(() => { vi.unstubAllGlobals(); });

  it('moves the node with a transform, not with top/left', () => {
    navSide.side = 'left';
    syncFrames();
    render(<ShellCardStack><div style={{ height: 100 }}>card</div></ShellCardStack>);
    const stack = screen.getByTestId('shell-card-stack');

    fireEvent.pointerDown(screen.getByTestId('shell-card-grip'), { clientX: 800, clientY: 60, button: 0 });
    const atPickup = { left: stack.style.left, top: stack.style.top };

    fireEvent.pointerMove(window, { clientX: 700, clientY: 160 });
    fireEvent.pointerMove(window, { clientX: 600, clientY: 260 });

    // The whole point: two moves, zero writes to a layout property. Every
    // `top`/`left` write is a reflow of a page that also holds the canvas and
    // every open cartridge iframe.
    expect(stack.style.left).toBe(atPickup.left);
    expect(stack.style.top).toBe(atPickup.top);
    expect(stack.style.transform).toMatch(/^translate3d\(/);
  });

  /**
   * 🪤 React only writes `style.transform` when its OWN previous value differs.
   * It declared `none` before the gesture and declares `none` after, so it
   * writes nothing — and without an explicit hand-back the card would keep the
   * last transform of the drag and sit one delta away from where it was
   * dropped, forever.
   */
  it('hands the transform back when the gesture ends', () => {
    navSide.side = 'left';
    syncFrames();
    render(<ShellCardStack><div style={{ height: 100 }}>card</div></ShellCardStack>);
    const stack = screen.getByTestId('shell-card-stack');

    fireEvent.pointerDown(screen.getByTestId('shell-card-grip'), { clientX: 800, clientY: 60, button: 0 });
    fireEvent.pointerMove(window, { clientX: 640, clientY: 240 });
    expect(stack.style.transform).toMatch(/^translate3d\(/);

    fireEvent.pointerUp(window, { clientX: 640, clientY: 240 });

    expect(stack.style.transform).toBe('none');
    // And the position it was dropped at is the one that got committed.
    expect(stack.style.top).toBe('180px');
  });

  /** A burst of moves inside one frame is one style write, not one per event. */
  it('writes the node at most once per frame', () => {
    navSide.side = 'left';
    const painted: number[] = [];
    let pending: FrameRequestCallback | null = null;
    let booked = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { booked++; pending = cb; return 7; });
    vi.stubGlobal('cancelAnimationFrame', () => { pending = null; });

    render(<ShellCardStack><div style={{ height: 100 }}>card</div></ShellCardStack>);
    const stack = screen.getByTestId('shell-card-stack');

    fireEvent.pointerDown(screen.getByTestId('shell-card-grip'), { clientX: 800, clientY: 60, button: 0 });
    for (let i = 0; i < 5; i++) {
      fireEvent.pointerMove(window, { clientX: 700 - i, clientY: 200 + i });
      if (stack.style.transform.startsWith('translate3d')) painted.push(i);
    }

    // Nothing painted yet: five moves booked ONE frame between them.
    expect(painted).toEqual([]);
    expect(pending).not.toBeNull();
    // The guard itself: five events, ONE frame booked. Without it each move
    // books its own, which is the per-event work this rewrite removed.
    expect(booked).toBe(1);

    (pending as unknown as FrameRequestCallback)(0);
    // And that one frame shows the LAST position, not the first.
    expect(stack.style.transform).toContain('144px');
  });

  /** Rule 10 / rule 13: an unmount mid-gesture takes its listeners with it. */
  it('drops a gesture in flight when it unmounts', () => {
    navSide.side = 'left';
    syncFrames();
    const view = render(<ShellCardStack><div style={{ height: 100 }}>card</div></ShellCardStack>);

    fireEvent.pointerDown(screen.getByTestId('shell-card-grip'), { clientX: 800, clientY: 60, button: 0 });
    view.unmount();

    // No listener left to answer, so nothing is written and nothing throws.
    expect(() => fireEvent.pointerMove(window, { clientX: 100, clientY: 100 })).not.toThrow();
    expect(() => fireEvent.pointerUp(window, { clientX: 100, clientY: 100 })).not.toThrow();
    expect(localStorage.getItem('mnemo.workCard.position')).toBeNull();
  });
});
