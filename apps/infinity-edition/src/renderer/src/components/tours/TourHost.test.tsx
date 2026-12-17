// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TourHost.test — starting a tour, refusing an unknown one, and failing open
 * (doc 247 §3): a crashed overlay leaves a closable card in <body>, the rail
 * released on close, and a new start replaces the card.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent } from '@testing-library/react';
import type { ComponentProps } from 'react';
import TourHost from './TourHost';
import { TOUR_RAIL_EVENT, TOUR_START_EVENT, type TourRailCommand } from '../../lib/tours/tourEvents';

const crash = vi.hoisted(() => ({ on: false }));
vi.mock('./TourOverlay', async (importOriginal) => {
  const real = (await importOriginal()) as { default: (p: unknown) => JSX.Element };
  return {
    default: function MaybeCrashing(props: ComponentProps<typeof real.default>) {
      if (crash.on) throw new Error('overlay crashed (test)');
      return real.default(props);
    },
  };
});

function start(tourId: string) {
  act(() => { window.dispatchEvent(new CustomEvent(TOUR_START_EVENT, { detail: { tourId } })); });
}

let rail: TourRailCommand[] = [];
const onRail = (e: Event) => { rail.push((e as CustomEvent<TourRailCommand>).detail); };

beforeEach(() => {
  crash.on = false;
  rail = [];
  window.addEventListener(TOUR_RAIL_EVENT, onRail);
});
afterEach(() => {
  cleanup();
  window.removeEventListener(TOUR_RAIL_EVENT, onRail);
  vi.restoreAllMocks();
});

describe('TourHost', () => {
  it('draws nothing until a tour is asked for, then runs it', async () => {
    render(<TourHost />);
    expect(screen.queryByTestId('tour-bubble')).toBeNull();
    start('menu-basics');
    expect(await screen.findByTestId('tour-bubble')).toBeTruthy();
  });

  it('refuses an unknown tour, with a line in the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<TourHost />);
    start('no-such-tour');
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('tour-bubble')).toBeNull();
    expect(warn).toHaveBeenCalled();
  });

  it('a crash leaves a closable card in <body>, no veil, and closing releases the rail', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    crash.on = true;
    const { container } = render(<TourHost />);
    start('menu-basics');
    const card = await screen.findByTestId('tour-crashed');
    expect(container.contains(card)).toBe(false);
    expect(screen.queryAllByTestId('tour-veil')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('tour-crashed-close'));
    expect(screen.queryByTestId('tour-crashed')).toBeNull();
    expect(rail).toContainEqual({ type: 'hold', on: false });
  });

  it('a new start after a crash replaces the card with the tour', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    crash.on = true;
    render(<TourHost />);
    start('menu-basics');
    await screen.findByTestId('tour-crashed');
    crash.on = false;
    start('menu-basics');
    expect(await screen.findByTestId('tour-bubble')).toBeTruthy();
    expect(screen.queryByTestId('tour-crashed')).toBeNull();
  });
});
