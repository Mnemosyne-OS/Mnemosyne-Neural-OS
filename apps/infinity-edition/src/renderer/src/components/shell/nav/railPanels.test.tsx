// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The rail's tools panels (screens, presets) mounted for real in a rail
 * docked on each edge: they open off the rail, on the board's side, capped
 * under the title bar, and drawn as a window of the theme (doc 59 §8.5).
 * railPopupAnchor.test holds the placement alone; these hold its two callers.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import DisplayPicker from '../DisplayPicker';
import { PresetMenu } from './PresetMenu';
import { RAIL_POPUP_GAP } from './railPopupAnchor';
import { DesktopSwitcher } from './DesktopSwitcher';
import { DockContextMenu } from './DockContextMenu';
import { DEFAULT_DOCK_CONFIG } from '../../../lib/dockConfig';

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

/** A rail docked on `side`, 52 px thick, under a 36 px title bar, in jsdom's 1024 x 768 window. */
function mountRail(side: 'top' | 'bottom' | 'left' | 'right'): HTMLElement {
  localStorage.setItem('mnemo_nav_side', side);
  const bar = document.createElement('div');
  bar.className = 'titlebar-drag-region';
  bar.getBoundingClientRect = () => rect(0, 0, 1024, 36);
  document.body.appendChild(bar);
  const nav = document.createElement('nav');
  nav.setAttribute('data-testid', 'nav');
  const boxes = {
    top: rect(0, 36, 1024, 52), bottom: rect(0, 716, 1024, 52),
    left: rect(0, 36, 52, 732), right: rect(972, 36, 52, 732),
  };
  nav.getBoundingClientRect = () => boxes[side];
  document.body.appendChild(nav);
  return nav;
}

afterEach(() => {
  cleanup();
  document.querySelectorAll('nav[data-testid="nav"], .titlebar-drag-region').forEach(el => el.remove());
  localStorage.removeItem('mnemo_nav_side');
  vi.clearAllMocks();
});

describe('the screens panel in a real rail', () => {
  it('rail on top: the panel starts UNDER the rail, right edge under its button', async () => {
    vi.mocked(window.mnemo.display.getAll).mockResolvedValue([]);
    const nav = mountRail('top');
    render(<DisplayPicker />, { container: nav });
    const btn = screen.getByLabelText('Workspaces (multi-screen)');
    // The button the panel is anchored to: its wrapper carries the ref.
    for (let el: HTMLElement | null = btn; el && el !== nav; el = el.parentElement) el.getBoundingClientRect = () => rect(900, 44, 36, 36);
    await act(async () => { fireEvent.click(btn); });
    const panel = Array.from(document.body.querySelectorAll<HTMLElement>('div')).find(d => d.style.position === 'fixed' && d.style.width === '260px');
    expect(panel).toBeTruthy();
    expect(panel!.style.top).toBe(`${88 + RAIL_POPUP_GAP}px`);
    expect(panel!.style.bottom).toBe('');
    expect(panel!.style.left).toBe(`${936 - 260}px`);
    expect(panel!.style.background).toBe('var(--widget-panel-bg)');
  });

  it('rail on the right: the panel is LEFT of the rail and stops under the title bar', async () => {
    vi.mocked(window.mnemo.display.getAll).mockResolvedValue([]);
    const nav = mountRail('right');
    render(<DisplayPicker />, { container: nav });
    const btn = screen.getByLabelText('Workspaces (multi-screen)');
    for (let el: HTMLElement | null = btn; el && el !== nav; el = el.parentElement) el.getBoundingClientRect = () => rect(980, 600, 36, 36);
    await act(async () => { fireEvent.click(btn); });
    const panel = Array.from(document.body.querySelectorAll<HTMLElement>('div')).find(d => d.style.position === 'fixed' && d.style.width === '260px');
    expect(panel!.style.left).toBe(`${972 - RAIL_POPUP_GAP - 260}px`);
    // 768 window, bottom = 768 - 636 = 132, title bar 36, margin 8.
    expect(panel!.style.maxHeight).toBe(`${768 - 132 - 36 - 8}px`);
    expect(panel!.style.backdropFilter).toBe('var(--widget-backdrop)');
    expect(panel!.style.boxShadow).toBe('var(--shadow-widget)');
  });
});

describe('the presets panel in a real rail', () => {
  it('rail on top: the panel starts UNDER the rail', async () => {
    const nav = mountRail('top');
    render(
      <PresetMenu onSavePreset={async () => true} onLoadPreset={async () => true} onListPresets={async () => []} onDeletePreset={async () => true} />,
      { container: nav },
    );
    const btn = nav.querySelector('button') as HTMLElement;
    btn.getBoundingClientRect = () => rect(860, 44, 36, 36);
    await act(async () => { fireEvent.click(btn); });
    const panel = Array.from(document.body.querySelectorAll<HTMLElement>('div')).find(d => d.style.position === 'fixed' && d.style.width === '240px');
    expect(panel).toBeTruthy();
    expect(panel!.style.top).toBe(`${88 + RAIL_POPUP_GAP}px`);
    expect(panel!.style.left).toBe(`${896 - 240}px`);
    expect(panel!.style.background).toBe('var(--widget-panel-bg)');
  });
});

/** The rail menus' shared surface, as each one's inline style carries it (railMenuSurface). */
function expectWindowSurface(el: HTMLElement): void {
  expect(el.style.background).toBe('var(--widget-panel-bg)');
  expect(el.style.backdropFilter).toBe('var(--widget-backdrop)');
  expect(el.style.boxShadow).toBe('var(--shadow-widget)');
}

const DESKTOPS = [
  { id: 'a', name: 'Pro', openWindows: 3, showsUnrouted: true },
  { id: 'b', name: '', openWindows: 0, showsUnrouted: false },
];

function openDesktopList(side: 'right' | 'bottom', pill: DOMRect): HTMLElement {
  const nav = mountRail(side);
  render(
    <DesktopSwitcher desktops={DESKTOPS} activeId="a" canAdd compact vertical={side === 'right'}
      onSwitch={vi.fn()} onCreate={vi.fn()} onRename={vi.fn()} onRemove={vi.fn()} />,
    { container: nav },
  );
  const btn = screen.getByTestId('desktop-pill');
  btn.getBoundingClientRect = () => pill;
  fireEvent.click(btn);
  return screen.getByTestId('desktop-list');
}

describe('the desktops list in a real rail (doc 59 §8.8)', () => {
  it('rail on the right: opens LEFT of the rail, never back over it', () => {
    const list = openDesktopList('right', rect(980, 300, 42, 24));
    expect(list.style.left).toBe(`${972 - RAIL_POPUP_GAP - 200}px`);
    expectWindowSurface(list);
  });

  it('rail at the bottom: grows up from above the rail', () => {
    const list = openDesktopList('bottom', rect(200, 730, 42, 24));
    expect(list.style.bottom).toBe(`${768 - 716 + RAIL_POPUP_GAP}px`);
    expect(list.style.top).toBe('');
  });
});

describe('the other rail menus wear the windows surface (doc 59 §8.8)', () => {
  it('the desktop menu (right-click on a desktop)', () => {
    const nav = mountRail('top');
    render(
      <DesktopSwitcher desktops={DESKTOPS} activeId="a" canAdd vertical={false}
        onSwitch={vi.fn()} onCreate={vi.fn()} onRename={vi.fn()} onRemove={vi.fn()} />,
      { container: nav },
    );
    fireEvent.contextMenu(screen.getByTestId('desktop-chip-a'), { clientX: 200, clientY: 60 });
    expectWindowSurface(screen.getByTestId('desktop-menu'));
  });

  it('the dock’s right-click menu', () => {
    const { container } = render(
      <DockContextMenu
        menu={{ x: 200, y: 60, kind: 'dock' }}
        dockConfig={DEFAULT_DOCK_CONFIG}
        onUnpin={vi.fn()} onAddItem={vi.fn()} onCreateFolder={vi.fn()}
        onDeleteFolder={vi.fn()} onRenameFolder={vi.fn()} onSetFolderIcon={vi.fn()}
        onSetFolderColor={vi.fn()} onSetItemIcon={vi.fn()} onSetItemColor={vi.fn()}
        onSetItemLaunchMode={vi.fn()} onLaunchItem={vi.fn()} onResetDock={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expectWindowSurface(container.querySelector<HTMLElement>('[data-dock-ctx]')!);
  });
});
