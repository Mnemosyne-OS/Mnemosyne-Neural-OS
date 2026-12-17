// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LinkOrnament.test.tsx — the couture between a click on the plane and a
 * browser actually opening.
 *
 * Every piece of this was green on its own before this file existed, which is
 * exactly the shape of failure the house rule warns about: the store had tests,
 * the model had tests, and nothing had ever pressed the chip.
 *
 * What it pins:
 *  - 🪤 a DOUBLE-click opens ONCE. People double-click a desktop shortcut — that
 *    is the habit this chip borrows its shape from — and both presses travel
 *    less than the drag threshold, so the un-guarded version opened two tabs for
 *    one gesture. A later, deliberate second click must still work.
 *  - the stored `target` decides WHICH browser, and the two routes are different
 *    IPC calls. Sending a capture link to the OS browser is not a cosmetic bug:
 *    it is the page silently not entering memory.
 *  - a failure SAYS SO. `openExternal` used to swallow both its failure paths,
 *    which is why the handler in main was changed; a chip that quietly does
 *    nothing is a chip the person will press four more times.
 *  - a FROZEN chip still opens. The freeze pins geometry; refusing to open would
 *    make the lock icon promise something else.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup, act, screen } from '@testing-library/react';
import LinkOrnament from './LinkOrnament';
import { mockMnemo } from '../../../../../test/setup';
import { setSelectedOrnament } from './ornamentSelection';
import { setPlanePressHandler, resetPlanePress } from '../canvasPan';
import { readOrnaments, addLinkItem } from './useOrnaments';

const HOUR = 3_600_000;
const LS_KEY = 'mnemo_canvas_ornaments';

const controls = {
  id: 'link-1',
  title: 'Reddit',
  scale: 1,
  rot: 0,
  locked: false,
  onMove: vi.fn(),
  onRotate: vi.fn(),
  onScale: vi.fn(),
  onToggleLock: vi.fn(),
  onRemove: vi.fn(),
};

const baseProps = {
  url: 'https://reddit.com/r/selfhosted',
  label: 'Reddit',
  target: 'os' as const,
  view: 'chip' as const,
  iconPath: null as string | null,
  cadenceMs: null as number | null,
  lastClickAt: null as number | null,
  x: 40,
  y: 60,
  controls,
  onEdit: vi.fn(),
};

/** A clock we move by hand: the coalescing window is measured in real ms. */
let now = 1_700_000_000_000;

beforeEach(() => {
  vi.clearAllMocks();
  setSelectedOrnament(null);
  resetPlanePress();
  setPlanePressHandler(null);
  localStorage.setItem('mnemo_lang', 'en');
  localStorage.removeItem(LS_KEY);
  now = 1_700_000_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  mockMnemo.openExternal.mockResolvedValue({ success: true });
  mockMnemo.capture.browserOpen.mockResolvedValue({ success: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

function chip(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-ornament-id="link-1"]');
  if (!el) throw new Error('the link chip did not render');
  return el;
}

/** A press and a release in the same spot — what a click is on this plane. */
async function click(el: HTMLElement, at = { clientX: 50, clientY: 50 }) {
  await act(async () => {
    fireEvent.pointerDown(el, { button: 0, pointerId: 1, ...at });
    fireEvent.pointerUp(window, { pointerId: 1, ...at });
  });
}

describe('LinkOrnament — one click opens it', () => {
  it('hands the stored address to the OS browser', async () => {
    const { container } = render(<LinkOrnament {...baseProps} />);
    await click(chip(container));
    expect(mockMnemo.openExternal).toHaveBeenCalledWith('https://reddit.com/r/selfhosted');
    expect(mockMnemo.capture.browserOpen).not.toHaveBeenCalled();
  });

  it('uses the CAPTURE browser when that is what the chip is set to', async () => {
    const { container } = render(<LinkOrnament {...baseProps} target="capture" />);
    await click(chip(container));
    expect(mockMnemo.capture.browserOpen).toHaveBeenCalledWith({ url: baseProps.url });
    expect(mockMnemo.openExternal).not.toHaveBeenCalled();
  });

  it('also SELECTS the chip, which is what lets it be dragged afterwards', async () => {
    const { container } = render(<LinkOrnament {...baseProps} />);
    await click(chip(container));
    // An unselected chip hands its presses to the plane (OrnamentChip), so
    // without this the shortcut could never be moved.
    expect(container.querySelector('[role="toolbar"]')).not.toBeNull();
  });

  it('does NOT open when the press travelled — that press was a pan', async () => {
    const { container } = render(<LinkOrnament {...baseProps} />);
    await act(async () => {
      fireEvent.pointerDown(chip(container), { button: 0, pointerId: 1, clientX: 50, clientY: 50 });
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 140, clientY: 90 });
    });
    expect(mockMnemo.openExternal).not.toHaveBeenCalled();
  });

  it('a FROZEN chip still opens — the freeze is about geometry', async () => {
    const { container } = render(
      <LinkOrnament {...baseProps} controls={{ ...controls, locked: true }} />,
    );
    await click(chip(container));
    expect(mockMnemo.openExternal).toHaveBeenCalledTimes(1);
  });
});

describe('LinkOrnament — the double-click habit', () => {
  it('🪤 opens ONCE for a double-click', async () => {
    const { container } = render(<LinkOrnament {...baseProps} />);
    const el = chip(container);
    await click(el);
    now += 120; // inside the double-click window
    await click(el);
    expect(mockMnemo.openExternal).toHaveBeenCalledTimes(1);
  });

  it('still opens again for a deliberate second click, later', async () => {
    const { container } = render(<LinkOrnament {...baseProps} />);
    const el = chip(container);
    await click(el);
    now += 900;
    await click(el);
    expect(mockMnemo.openExternal).toHaveBeenCalledTimes(2);
  });
});

describe('LinkOrnament — a failure says so', () => {
  it('shows the sentence AND the raw code the route answered with', async () => {
    mockMnemo.openExternal.mockResolvedValue({ success: false, error: 'DISALLOWED_URL' });
    const { container } = render(<LinkOrnament {...baseProps} />);
    await click(chip(container));
    const notice = await screen.findByRole('status');
    expect(notice.textContent).toContain('Could not open it');
    expect(notice.textContent).toContain('DISALLOWED_URL');
  });

  it('says nothing when it worked', async () => {
    const { container } = render(<LinkOrnament {...baseProps} />);
    await click(chip(container));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('🎭 treats a preload that answers NOTHING as an unknown, not a failure', async () => {
    // An older bridge resolves undefined. Accusing it of failing would send
    // someone looking for a problem that is not there — the browser coming up
    // is the proof.
    mockMnemo.openExternal.mockResolvedValue(undefined);
    const { container } = render(<LinkOrnament {...baseProps} />);
    await click(chip(container));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('reports a bridge that is not there at all', async () => {
    const saved = mockMnemo.capture.browserOpen;
    mockMnemo.capture.browserOpen = undefined;
    try {
      const { container } = render(<LinkOrnament {...baseProps} target="capture" />);
      await click(chip(container));
      const notice = await screen.findByRole('status');
      expect(notice.textContent).toContain('NO_BRIDGE');
    } finally {
      mockMnemo.capture.browserOpen = saved;
    }
  });
});

describe('LinkOrnament — its own menu entries', () => {
  it('offers a ONE-OFF open in the other browser', async () => {
    const { container } = render(<LinkOrnament {...baseProps} />);
    fireEvent.contextMenu(chip(container));
    await act(async () => {
      fireEvent.click(screen.getByText('Open in the capture browser'));
    });
    expect(mockMnemo.capture.browserOpen).toHaveBeenCalledWith({ url: baseProps.url });
    // A one-off, so it changed nothing about the chip.
    expect(baseProps.onEdit).not.toHaveBeenCalled();
  });

  it('reaches the edit dialog', () => {
    const onEdit = vi.fn();
    const { container } = render(<LinkOrnament {...baseProps} onEdit={onEdit} />);
    fireEvent.contextMenu(chip(container));
    fireEvent.click(screen.getByText('Edit…'));
    expect(onEdit).toHaveBeenCalled();
  });
});

describe('LinkOrnament — nothing is invented', () => {
  it('falls back to the HOST when the shortcut has no name', () => {
    const { container } = render(<LinkOrnament {...baseProps} label="" />);
    expect(chip(container).textContent).toContain('reddit.com');
  });

  it('🎭 draws a glyph, not a placeholder letter, when there is none to draw', () => {
    const { container } = render(
      <LinkOrnament {...baseProps} label="★" url="https://★.example/" />,
    );
    // No letter or digit anywhere in the label or the host → an svg, and in
    // particular NOT a '?' pretending to be the site's initial.
    expect(chip(container).textContent).not.toContain('?');
    expect(chip(container).querySelector('svg')).not.toBeNull();
  });
});

describe('LinkOrnament — the click is recorded', () => {
  it('🚨 stamps the CLICK, on the chip that was clicked', () => {
    // The browser never reports back, so this is the only instant the app
    // observes — and the reason the line says "clicked", not "opened".
    addLinkItem('https://reddit.com/r/selfhosted', 'Reddit', 'os');
    const id = readOrnaments().links[0]!.id;
    const { container } = render(
      <LinkOrnament {...baseProps} controls={{ ...controls, id }} />,
    );
    return click(container.querySelector<HTMLElement>(`[data-ornament-id="${id}"]`)!)
      .then(() => {
        expect(readOrnaments().links[0]!.lastClickAt).toBe(now);
      });
  });

  it('🚨 stamps it BEFORE the round-trip: a browser that never answers still leaves the click', async () => {
    // Rule 18. The other test resolves at once, so before and after the answer
    // look the same there; the verifier's mutant moved the stamp into the
    // `.then` and every test stayed green.
    mockMnemo.openExternal.mockReturnValue(new Promise(() => {}));
    addLinkItem('https://reddit.com/r/selfhosted', 'Reddit', 'os');
    const id = readOrnaments().links[0]!.id;
    const { container } = render(<LinkOrnament {...baseProps} controls={{ ...controls, id }} />);
    await click(container.querySelector<HTMLElement>(`[data-ornament-id="${id}"]`)!);
    expect(mockMnemo.openExternal).toHaveBeenCalled();
    expect(readOrnaments().links[0]!.lastClickAt).toBe(now);
  });

  it('records nothing when the press travelled — that was a pan', async () => {
    addLinkItem('https://reddit.com/r/selfhosted', 'Reddit', 'os');
    const id = readOrnaments().links[0]!.id;
    const { container } = render(
      <LinkOrnament {...baseProps} controls={{ ...controls, id }} />,
    );
    const el = container.querySelector<HTMLElement>(`[data-ornament-id="${id}"]`)!;
    await act(async () => {
      fireEvent.pointerDown(el, { button: 0, pointerId: 1, clientX: 50, clientY: 50 });
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 200, clientY: 50 });
    });
    expect(readOrnaments().links[0]!.lastClickAt).toBeNull();
  });
});

describe('LinkOrnament — the three views', () => {
  it('"icon" shows the badge and NOT the name', () => {
    const { container } = render(<LinkOrnament {...baseProps} view="icon" />);
    expect(chip(container).textContent).not.toContain('Reddit');
    expect(container.querySelector('[data-testid="link-details"]')).toBeNull();
  });

  it('"chip" shows the name and no details block', () => {
    const { container } = render(<LinkOrnament {...baseProps} view="chip" />);
    expect(chip(container).textContent).toContain('Reddit');
    expect(container.querySelector('[data-testid="link-details"]')).toBeNull();
  });

  it('"details" adds the block', () => {
    const { container } = render(<LinkOrnament {...baseProps} view="details" />);
    expect(chip(container).textContent).toContain('Reddit');
    expect(container.querySelector('[data-testid="link-details"]')).not.toBeNull();
  });

  it('the menu switches the view, and marks the one in force', () => {
    addLinkItem('https://reddit.com/r/selfhosted', 'Reddit', 'os');
    const id = readOrnaments().links[0]!.id;
    const { container } = render(
      <LinkOrnament {...baseProps} controls={{ ...controls, id }} />,
    );
    fireEvent.contextMenu(container.querySelector<HTMLElement>(`[data-ornament-id="${id}"]`)!);

    const current = screen.getByRole('menuitemradio', { name: 'Icon and name' });
    expect(current.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(screen.getByRole('menuitemradio', { name: 'With details' }));
    expect(readOrnaments().links[0]!.view).toBe('details');
  });
});

describe('LinkOrnament — the details block says only what was measured', () => {
  function details(container: HTMLElement): string {
    return container.querySelector('[data-testid="link-details"]')?.textContent ?? '';
  }

  it('🎭 "never clicked" — not a zero delay', () => {
    const { container } = render(<LinkOrnament {...baseProps} view="details" />);
    expect(details(container)).toContain('Never clicked');
  });

  it('how long since the last click', () => {
    const { container } = render(
      <LinkOrnament {...baseProps} view="details" lastClickAt={now - 3 * HOUR} />,
    );
    expect(details(container)).toContain('Clicked 3 h ago');
  });

  it('no cadence declared = no second line at all', () => {
    const { container } = render(
      <LinkOrnament {...baseProps} view="details" lastClickAt={now - 3 * HOUR} />,
    );
    expect(details(container)).not.toContain('Next in');
    expect(details(container)).not.toContain('Due now');
  });

  it('counts down to a declared cadence', () => {
    const { container } = render(
      <LinkOrnament
        {...baseProps} view="details"
        lastClickAt={now - 3 * HOUR} cadenceMs={12 * HOUR}
      />,
    );
    expect(details(container)).toContain('Next in 9 h');
  });

  it('says it is due once the interval has passed', () => {
    const { container } = render(
      <LinkOrnament
        {...baseProps} view="details"
        lastClickAt={now - 30 * HOUR} cadenceMs={24 * HOUR}
      />,
    );
    expect(details(container)).toContain('Due now');
    expect(details(container)).not.toContain('Next in');
  });

  /**
   * 🚨 Verifier pass, 2026-09-25: the clock only ticks every 30 s, and a click
   * writes a stamp newer than it. linkTiming read that as a FUTURE stamp, so the
   * chip said "Never clicked · Due now" right after being clicked.
   */
  it('🚨 right after a click the line says so, even between two ticks of its clock', () => {
    const { container, rerender } = render(
      <LinkOrnament {...baseProps} view="details" lastClickAt={now - 3 * HOUR} cadenceMs={12 * HOUR} />,
    );
    now += 10_000;   // time passes, the 30 s tick has not come yet
    rerender(
      <LinkOrnament {...baseProps} view="details" lastClickAt={now} cadenceMs={12 * HOUR} />,
    );
    expect(details(container)).not.toContain('Never clicked');
    expect(details(container)).not.toContain('Due now');
    expect(details(container)).toContain('Next in 12 h');
  });

  it('🎭 a stamp truly in the future is still refused, not read as "just now"', () => {
    const { container } = render(
      <LinkOrnament {...baseProps} view="details" lastClickAt={now + HOUR} />,
    );
    expect(details(container)).toContain('Never clicked');
  });

  it('the clock only runs for a chip that has something to count (rule 23)', () => {
    const spy = vi.spyOn(window, 'setInterval');
    const running = () => spy.mock.calls.filter(c => c[1] === 30_000).length;

    const a = render(<LinkOrnament {...baseProps} view="chip" cadenceMs={12 * HOUR} />);
    const b = render(<LinkOrnament {...baseProps} view="details" />);
    expect(running()).toBe(0);
    a.unmount(); b.unmount();

    render(<LinkOrnament {...baseProps} view="details" cadenceMs={12 * HOUR} />);
    expect(running()).toBe(1);
  });

  it('⚖️ being due does NOT stop the click — the cadence reports, it never refuses', async () => {
    const { container } = render(
      <LinkOrnament
        {...baseProps} view="details"
        lastClickAt={now - 30 * HOUR} cadenceMs={24 * HOUR}
      />,
    );
    await click(chip(container));
    expect(mockMnemo.openExternal).toHaveBeenCalledTimes(1);
  });
});

describe('LinkOrnament — the icon', () => {
  /** The reader answers on a microtask; let React settle before asserting. */
  async function settle() {
    await act(async () => { await Promise.resolve(); });
  }

  it('draws the picture when it can be read', async () => {
    mockMnemo.stickers.imageData.mockResolvedValue({ success: true, data: 'data:image/png;base64,AA' });
    const { container } = render(<LinkOrnament {...baseProps} iconPath="C:/pics/r.png" />);
    await settle();
    // The badge's <img> is decorative (empty alt), so it is found by tag.
    const img = chip(container).querySelector('img');
    expect(img?.getAttribute('src')).toBe('data:image/png;base64,AA');
  });

  it('🎭 a BROKEN icon falls back to the monogram and is MARKED as broken', async () => {
    // "No icon" and "the icon is gone" must not look identical, or nobody ever
    // fixes the second one.
    mockMnemo.stickers.imageData.mockResolvedValue({ success: false, error: 'ENOENT' });
    const { container } = render(<LinkOrnament {...baseProps} iconPath="C:/pics/gone.png" />);
    await settle();
    expect(chip(container).querySelector('[aria-label="Icon unreadable"]')).not.toBeNull();
    expect(chip(container).querySelector('img')).toBeNull();
    expect(chip(container).textContent).toContain('R');
  });

  it('no icon asks the reader for nothing', () => {
    render(<LinkOrnament {...baseProps} iconPath={null} />);
    expect(mockMnemo.stickers.imageData).not.toHaveBeenCalled();
  });
});
