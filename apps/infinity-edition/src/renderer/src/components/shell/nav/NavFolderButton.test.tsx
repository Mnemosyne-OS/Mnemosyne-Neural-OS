// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NavFolderButton — what the dock lens needs from a folder (doc 59 §8.1): the
 * button swells like any entry, its popup says it is not the dock, and the
 * popup is placed from the slot, which the lens never moves.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { NavFolderButton } from './NavFolderButton';
import type { DockFolder } from '../../../lib/dockConfig';
import { NAV_BUTTON_TRANSITION } from './dockLens';
import { FOLDER_POPUP_GAP } from './folderPopupPlacement';

afterEach(() => { cleanup(); localStorage.clear(); });

const FOLDER: DockFolder = {
  id: 'dev',
  name: 'Dev',
  icon: '⧉',
  items: [
    { id: 'notes', icon: '✎', label: 'Notes', type: 'builtin' },
    { id: 'todo', icon: '✓', label: 'Todo Backlog', type: 'builtin' },
  ],
};

function renderFolder() {
  render(
    <NavFolderButton
      folder={FOLDER}
      activeCount={0}
      onItemClick={vi.fn()}
      isItemActive={() => false}
      onItemCtx={vi.fn()}
      onFolderCtx={vi.fn()}
      onDropItem={vi.fn()}
      onReorderItem={vi.fn()}
    />,
  );
  return screen.getByRole('button', { name: 'Dev' });
}

function rect(left: number, top: number, size: number): DOMRect {
  return { left, top, width: size, height: size, right: left + size, bottom: top + size, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

describe('NavFolderButton under the dock lens', () => {
  it('marks the BUTTON as a lens entry, never its slot', () => {
    // A transformed slot would turn the popup's position:fixed into a
    // position relative to the slot: the popup would follow the swell.
    const btn = renderFolder();
    expect(btn.hasAttribute('data-dock-lens')).toBe(true);
    expect((btn.parentElement as HTMLElement).hasAttribute('data-dock-lens')).toBe(false);
  });

  it('lets CSS animate its colours only, never the transform the lens writes', () => {
    expect(renderFolder().style.transition).toBe(NAV_BUTTON_TRANSITION);
  });

  it('marks its popup, so a pointer inside it does not swell the icons under it', () => {
    const btn = renderFolder();
    fireEvent.click(btn);
    const popup = document.querySelector('[data-dock-popup]');
    expect(popup).not.toBeNull();
    expect(popup?.textContent).toContain('Notes');
  });

  it('places the popup from the slot at rest, not from the swollen button', () => {
    const btn = renderFolder();
    // Slot at rest: 36 px from x 8. The button inside it swollen to x1.35.
    (btn.parentElement as HTMLElement).getBoundingClientRect = () => rect(8, 100, 36);
    btn.getBoundingClientRect = () => rect(1.7, 93.7, 48.6);
    fireEvent.click(btn);
    const popup = document.querySelector<HTMLElement>('[data-dock-popup]');
    // Beside the slot's right edge (44), wherever the swell has the button.
    expect(popup?.style.left).toBe(`${44 + FOLDER_POPUP_GAP}px`);
  });
});

describe('the folder popup on the rail', () => {
  it('opens BELOW a rail docked on top, never over its icons (field 2026-11-17)', () => {
    localStorage.setItem('mnemo_nav_side', 'top');
    const nav = document.createElement('nav');
    nav.setAttribute('data-testid', 'nav');
    document.body.appendChild(nav);
    render(
      <NavFolderButton
        folder={FOLDER} activeCount={0} onItemClick={vi.fn()} isItemActive={() => false}
        onItemCtx={vi.fn()} onFolderCtx={vi.fn()} onDropItem={vi.fn()} onReorderItem={vi.fn()}
      />,
      { container: nav },
    );
    nav.getBoundingClientRect = () => ({ left: 0, top: 36, right: 1600, bottom: 88, width: 1600, height: 52, x: 0, y: 36, toJSON: () => ({}) } as DOMRect);
    const btn = screen.getByRole('button', { name: 'Dev' });
    (btn.parentElement as HTMLElement).getBoundingClientRect = () => rect(400, 44, 36);
    fireEvent.click(btn);
    const popup = document.querySelector<HTMLElement>('[data-dock-popup]');
    expect(popup?.style.top).toBe(`${88 + FOLDER_POPUP_GAP}px`);
    // Centred under the folder (jsdom's window is 1024 px wide).
    expect(popup?.style.left).toBe(`${418 - 100}px`);
    nav.remove();
  });

  it('is drawn as a window of the theme: its surface, blur and shadow', () => {
    const btn = renderFolder();
    fireEvent.click(btn);
    const popup = document.querySelector<HTMLElement>('[data-dock-popup]');
    expect(popup?.style.background).toBe('var(--widget-panel-bg)');
    expect(popup?.style.backdropFilter).toBe('var(--widget-backdrop)');
    expect(popup?.style.boxShadow).toBe('var(--shadow-widget)');
  });
});

describe('the folder rows while one of them is dragged', () => {
  it('disarm their drop zones after a drop that stopped propagating (capture, doc 59 §8.4)', () => {
    const btn = renderFolder();
    fireEvent.click(btn);
    const popup = document.querySelector<HTMLElement>('[data-dock-popup]')!;
    const row = Array.from(popup.querySelectorAll<HTMLElement>('[draggable="true"]')).find(el => el.textContent?.includes('Notes'))!;
    const dataTransfer = { setData: () => {}, getData: () => '', effectAllowed: 'none', dropEffect: 'none' };
    fireEvent.dragStart(row, { dataTransfer });
    const armed = () => Array.from(popup.querySelectorAll<HTMLElement>('div')).filter(el => el.style.pointerEvents === 'auto').length;
    expect(armed()).toBeGreaterThan(0);
    // The rail's drop handler stops the event before it reaches the window.
    const elsewhere = document.createElement('div');
    document.body.appendChild(elsewhere);
    elsewhere.addEventListener('drop', e => e.stopPropagation());
    fireEvent.drop(elsewhere, { dataTransfer });
    expect(armed()).toBe(0);
    elsewhere.remove();
  });
});
