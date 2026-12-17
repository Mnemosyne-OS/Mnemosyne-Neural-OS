// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The launcher the Hub becomes at a distance. Two things matter here: it only
 * ever offers what can actually be RUN, and it never claims you own nothing
 * while the catalog is still loading.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import MnemohubFar from './MnemohubFar';
import type { AppItem } from './appCatalog';

const t = (key: string) => key;

const app = (id: string, over: Partial<AppItem> = {}): AppItem => ({
  id,
  name: id,
  displayName: id.toUpperCase(),
  developer: 'yaka',
  version: '1.0.0',
  icon: '◆',
  description: '',
  category: 'Productivity',
  type: 'widget',
  status: 'installed',
  gitUrl: '',
  ...over,
});

const base = {
  devApps: [] as AppItem[],
  installedApps: [] as AppItem[],
  runningIds: new Set<string>(),
  favorites: new Set<string>() as ReadonlySet<string>,
  loading: false,
  zoom: 1,
  onOpen: () => {},
  t,
};

/** The app tiles only — the size lever is a button too, and not one of these. */
const tiles = () => screen.getAllByRole('button').filter((b) => b.dataset.running !== undefined);

/** The icon box of the first tile, whose width is what +/- and the zoom move. */
const iconWidth = (container: HTMLElement): number => {
  const span = container.querySelector('button[data-running] span') as HTMLElement | null;
  return parseFloat(span?.style.width ?? '0');
};

beforeEach(() => {
  localStorage.clear();
});

describe('MnemohubFar', () => {
  it('says it is still loading rather than "you have nothing"', () => {
    render(<MnemohubFar {...base} loading />);
    expect(screen.getByText('hub.loading')).toBeTruthy();
    expect(screen.queryByText('hub.myApps.empty')).toBeNull();
  });

  it('says the shelf is empty once it has actually looked', () => {
    render(<MnemohubFar {...base} />);
    expect(screen.getByText('hub.myApps.empty')).toBeTruthy();
  });

  it('shows the cartridges that are already loaded, even while the catalog reloads', () => {
    // A refresh must not blank a launcher whose apps are installed on disk.
    render(<MnemohubFar {...base} loading installedApps={[app('muse')]} />);
    expect(screen.getByText('MUSE')).toBeTruthy();
    expect(screen.queryByText('hub.loading')).toBeNull();
  });

  // Not everyone is a developer (Tony, 07/10): the dev shelf comes last.
  it('puts favorites first, then installed apps, Memory Packs, and dev cartridges last', () => {
    render(
      <MnemohubFar
        {...base}
        devApps={[app('mine', { isDev: true })]}
        installedApps={[app('muse'), app('law', { category: 'Memory' }), app('pheme')]}
        favorites={new Set(['pheme'])}
      />,
    );
    const labels = tiles().map((b) => b.getAttribute('aria-label') ?? '');
    expect(labels.map(l => l.split(' ')[0])).toEqual(['PHEME', 'MUSE', 'LAW', 'MINE']);
    expect(screen.getByText('hub.devapps.title')).toBeTruthy();
    expect(screen.getByText('hub.filter.installed')).toBeTruthy();
  });

  it('opens a cartridge in one click', () => {
    const onOpen = vi.fn();
    render(<MnemohubFar {...base} installedApps={[app('muse')]} onOpen={onOpen} />);
    fireEvent.click(tiles()[0] as HTMLElement);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'muse' }));
  });

  it('marks what is already running', () => {
    render(
      <MnemohubFar
        {...base}
        installedApps={[app('muse'), app('pheme')]}
        runningIds={new Set(['pheme'])}
      />,
    );
    const running = tiles().filter((b) => b.dataset.running === 'true');
    expect(running).toHaveLength(1);
    expect(running[0]?.getAttribute('aria-label')).toContain('PHEME');
  });

  it('prefers the cartridge\'s own icon over the fallback glyph', () => {
    const { container } = render(
      <MnemohubFar {...base} installedApps={[app('muse', { iconUrl: 'data:image/svg+xml,<svg/>' })]} />,
    );
    expect(container.querySelector('img')).toBeTruthy();
  });
});

describe('MnemohubFar — icon size', () => {
  it('grows the icons as the canvas pulls away', () => {
    const { container } = render(<MnemohubFar {...base} installedApps={[app('muse')]} />);
    const near = iconWidth(container);
    cleanup();
    const far = render(<MnemohubFar {...base} zoom={0.25} installedApps={[app('muse')]} />);
    // Field call: fine at 50%, unreadable below — so below 50% the tile has to
    // grow in world units to hold its apparent size.
    expect(iconWidth(far.container)).toBeGreaterThan(near);
  });

  it('stops resizing them once the board is far, so the grid holds still', () => {
    // The complaint this answers: the cells are auto-filled, so every size
    // change can drop a column and move every icon. Past the freeze the size
    // is the same at 25% as at 5%, and the launcher stays where it was put.
    const a = render(<MnemohubFar {...base} zoom={0.25} installedApps={[app('muse')]} />);
    const at25 = iconWidth(a.container);
    cleanup();
    const b = render(<MnemohubFar {...base} zoom={0.05} installedApps={[app('muse')]} />);
    expect(iconWidth(b.container)).toBe(at25);
  });

  it('lets the human override the size, and remembers it', () => {
    const { container } = render(<MnemohubFar {...base} installedApps={[app('muse')]} />);
    const before = iconWidth(container);
    fireEvent.click(screen.getByLabelText('hub.far.iconBigger'));
    expect(iconWidth(container)).toBeGreaterThan(before);
    const chosen = iconWidth(container);

    cleanup();
    const reopened = render(<MnemohubFar {...base} installedApps={[app('muse')]} />);
    expect(iconWidth(reopened.container)).toBe(chosen);
  });

  it('stops at both ends instead of shrinking to nothing', () => {
    render(<MnemohubFar {...base} installedApps={[app('muse')]} />);
    const smaller = screen.getByLabelText('hub.far.iconSmaller');
    fireEvent.click(smaller);
    expect((smaller as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers no size lever when there is nothing to size', () => {
    render(<MnemohubFar {...base} />);
    expect(screen.queryByLabelText('hub.far.iconBigger')).toBeNull();
  });
});

describe('MnemohubFar — density', () => {
  it('lays the icons on fixed cells, never stretched ones', () => {
    // Stretched columns (`1fr`) hand every leftover pixel of a row back to the
    // cells, which is what turned three icons in a 570px panel into three
    // 190px cells with 80px of air. Fixed cells pack them like a pad.
    const { container } = render(<MnemohubFar {...base} installedApps={[app('muse')]} />);
    const grid = container.querySelector('div[style*="grid-template-columns"]') as HTMLElement;
    expect(grid.style.gridTemplateColumns).toContain('px');
    expect(grid.style.gridTemplateColumns).not.toContain('fr');
    expect(grid.style.justifyContent).toBe('start');
  });
});

describe('MnemohubFar — filter pills', () => {
  const pill = (f: string) => document.querySelector(`button[data-filter="${f}"]`) as HTMLElement | null;
  const names = () => tiles().map((b) => (b.getAttribute('aria-label') ?? '').split(' ')[0]);
  const shelf = {
    devApps: [app('mine', { isDev: true })],
    installedApps: [app('muse'), app('law', { category: 'Memory' })],
  };

  it('offers memory and dev only to someone who has some', () => {
    render(<MnemohubFar {...base} installedApps={[app('muse')]} />);
    expect(pill('all')).toBeTruthy();
    expect(pill('favorites')).toBeTruthy();
    expect(pill('memory')).toBeNull();
    expect(pill('dev')).toBeNull();
  });

  it('each pill shows its kind only, and remembers the choice', () => {
    render(<MnemohubFar {...base} {...shelf} favorites={new Set(['law'])} />);
    fireEvent.click(pill('memory')!);
    expect(names()).toEqual(['LAW']);
    expect(pill('memory')!.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(pill('dev')!);
    expect(names()).toEqual(['MINE']);
    fireEvent.click(pill('favorites')!);
    expect(names()).toEqual(['LAW']);
    expect(localStorage.getItem('mnemohub.launcherFilter')).toBe('favorites');
  });

  it('an empty favorites pill says how to fill it, never a blank grid', () => {
    render(<MnemohubFar {...base} {...shelf} />);
    fireEvent.click(pill('favorites')!);
    expect(tiles()).toHaveLength(0);
    expect(screen.getByText('hub.far.favoritesEmpty')).toBeTruthy();
  });

  it('a remembered pill that is no longer offered falls back to all', () => {
    localStorage.setItem('mnemohub.launcherFilter', 'dev');
    render(<MnemohubFar {...base} installedApps={[app('muse')]} />);
    expect(names()).toEqual(['MUSE']);
    expect(pill('all')!.getAttribute('aria-pressed')).toBe('true');
  });

  it('counts what each pill would show', () => {
    render(<MnemohubFar {...base} {...shelf} favorites={new Set(['mine'])} />);
    expect(pill('all')!.textContent).toContain('3');
    expect(pill('dev')!.textContent).toContain('1');
    expect(pill('favorites')!.textContent).toContain('1');
  });
});

describe('MnemohubFar — knowledge cartridges', () => {
  // MnemoLaw and MnemoClio are linked from the dev workspace and landed in
  // « Dev » (07/10): what a cartridge IS beats where it came from.
  it('a dev-linked knowledge cartridge sits under Knowledge, not Dev', () => {
    render(
      <MnemohubFar
        {...base}
        devApps={[app('law', { isDev: true, category: 'Memory' }), app('mine', { isDev: true })]}
      />,
    );
    const pill = (f: string) => document.querySelector(`button[data-filter="${f}"]`) as HTMLElement;
    expect(pill('memory').textContent).toContain('1');
    expect(pill('dev').textContent).toContain('1');
    fireEvent.click(pill('memory'));
    expect(tiles().map((b) => (b.getAttribute('aria-label') ?? '').split(' ')[0])).toEqual(['LAW']);
  });
});

describe('MnemohubFar — tooltips', () => {
  // The house bubble, not the OS `title` (Tony, 07/10: « fais les tooltip design »).
  it('a pill and a tile each say what they are in the house bubble, and no OS title is left', () => {
    vi.useFakeTimers();
    try {
      render(<MnemohubFar {...base} installedApps={[app('muse')]} runningIds={new Set(['muse'])} />);
      const pill = document.querySelector('button[data-filter="favorites"]') as HTMLElement;
      fireEvent.mouseEnter(pill);
      act(() => { vi.advanceTimersByTime(400); });
      expect(screen.getByRole('tooltip').textContent).toBe('hub.far.tipFavorites');
      fireEvent.mouseLeave(pill);
      expect(screen.queryByRole('tooltip')).toBeNull();
      fireEvent.mouseEnter(tiles()[0]!);
      act(() => { vi.advanceTimersByTime(400); });
      expect(screen.getByRole('tooltip').textContent).toBe('MUSE · hub.far.tipRunning');
      expect(document.querySelectorAll('[title]')).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
