// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesLayoutWiring.test — the measured width actually reaching the DOM.
 *
 * `notesLayout.test.ts` pins the rules. What it cannot see is whether anyone
 * asked them: the bug being fixed was not a wrong number, it was three panels
 * with `flexShrink: 0` that nobody ever told to move over. So this mounts the
 * real notes app at two widths and looks at what the tree is actually drawn as.
 *
 * 🪤 jsdom has no layout engine — every `clientWidth` is 0 — so the element
 * measurement is stubbed here. Without the stub this file would pass while
 * measuring nothing, which is the shape of test that makes a regression
 * invisible.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';
import NotesAppContent from '../NotesAppContent';
import { RIBBON_W, SIDEBAR_MIN } from './notesLayout';

const NOTES_DIR = 'C:/ws/notes';

let stubbedWidth = 0;
const realClientWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  Object.defineProperty(Element.prototype, 'clientWidth', {
    configurable: true,
    get: () => stubbedWidth,
  });
  window.mnemo.vault.getConfig = vi.fn().mockResolvedValue({ rootPath: 'C:/ws' });
  window.mnemo.docwatch.onEvent = vi.fn().mockReturnValue(() => {});
  window.mnemo.dialog.readDir = vi.fn(async (path: string) => (path === NOTES_DIR
    ? { success: true, files: [{ name: 'a.md', path: `${NOTES_DIR}/a.md`, isDirectory: false, mtime: Date.now() }] }
    : { success: false, error: 'ENOENT' })) as typeof window.mnemo.dialog.readDir;
  window.mnemo.dialog.readFile = vi.fn(async () => ({ success: true, content: '# a' })) as typeof window.mnemo.dialog.readFile;
  window.mnemo.dialog.mkdir = vi.fn(async () => ({ success: true })) as typeof window.mnemo.dialog.mkdir;
});

afterEach(() => {
  cleanup();
  if (realClientWidth) Object.defineProperty(Element.prototype, 'clientWidth', realClientWidth);
});

/** The file tree's own box — the only element carrying an explicit px width. */
function tree(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('[data-notes-tree]');
}

describe('the tree, at the width it is given', () => {
  it('is a column with its own width when there is room', async () => {
    stubbedWidth = 1400;
    const { container } = render(<NotesAppContent widgetId="notes" />);
    await waitFor(() => expect(tree(container)).not.toBeNull());
    const el = tree(container)!;
    expect(el.style.width).toBe('240px');
    expect(el.style.position).toBe('relative');
  });

  it('is capped rather than allowed to eat the window', async () => {
    localStorage.setItem('mnemo:notes_sidebar_width', '560');
    stubbedWidth = 900;
    const { container } = render(<NotesAppContent widgetId="notes" />);
    await waitFor(() => expect(tree(container)).not.toBeNull());
    // 560 was an intention on a wide window; here it is 40% of what is left.
    expect(tree(container)!.style.width).toBe(`${Math.floor((900 - RIBBON_W) * 0.4)}px`);
  });

  it('floats over the editor once a column would leave no writing room', async () => {
    stubbedWidth = 460;
    const { container } = render(<NotesAppContent widgetId="notes" />);
    await waitFor(() => expect(tree(container)).not.toBeNull());
    const el = tree(container)!;
    // 🚨 Still rendered, still openable: forcing it closed would turn the
    // ribbon's chevron into a control that opens nothing.
    expect(el.style.position).toBe('absolute');
    expect(el.style.left).toBe(`${RIBBON_W}px`);
    expect(parseInt(el.style.width, 10)).toBeGreaterThanOrEqual(SIDEBAR_MIN);
  });

  it('takes nothing away before anything has been measured', async () => {
    // jsdom's own answer, and the app's first frame: 0. The layout must not
    // read that as "narrowest possible" and open collapsed.
    stubbedWidth = 0;
    const { container } = render(<NotesAppContent widgetId="notes" />);
    await waitFor(() => expect(tree(container)).not.toBeNull());
    expect(tree(container)!.style.position).toBe('relative');
    expect(tree(container)!.style.width).toBe('240px');
  });
});
