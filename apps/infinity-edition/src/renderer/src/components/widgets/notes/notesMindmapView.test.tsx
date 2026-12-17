// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * notesMindmapView.test — a verdict about one note never lands on another.
 *
 * "Search anyway" asks memory for the weak neighbours of the CENTER note.
 * The neighbours it returns were keyed by path, but the "not indexed yet"
 * verdict was not: open another note while the search is out, and the old
 * note's verdict was shown for the new one — a note that IS indexed, told it
 * is not, with the button to find out gone.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, act, cleanup } from '@testing-library/react';
import NoteMindmapView from './NoteMindmapView';
import en from '../../../i18n/locales/en.json';

afterEach(cleanup);

const EMPTY = { nodes: [], links: [] };

function mount(activeNotePath: string) {
  return render(
    <NoteMindmapView
      semanticTopology={EMPTY}
      backlinksMap={{}}
      allFiles={[]}
      activeNotePath={activeNotePath}
      mapLoading={false}
    />,
  );
}

const searchButton = (c: HTMLElement) =>
  [...c.querySelectorAll('button')].find(b => b.textContent === en.notes.findConnections) as HTMLButtonElement | undefined;

describe('a search that comes back after the center moved', () => {
  it('does not stamp the old note\'s "not indexed" on the new one', async () => {
    let resolveOld!: (v: unknown) => void;
    window.mnemo.notesSpines.findConnections = vi.fn(() => new Promise<unknown>(r => { resolveOld = r; })) as unknown as typeof window.mnemo.notesSpines.findConnections;

    const { container, rerender } = mount('C:/notes/old.md');
    await act(async () => { fireEvent.click(searchButton(container)!); });
    expect(window.mnemo.notesSpines.findConnections).toHaveBeenCalledWith('C:/notes/old.md');

    // Another note is opened while memory is still being asked.
    rerender(
      <NoteMindmapView semanticTopology={EMPTY} backlinksMap={{}} allFiles={[]} activeNotePath="C:/notes/new.md" mapLoading={false} />,
    );
    await act(async () => { resolveOld({ success: true, data: { indexed: false, neighbors: [] } }); });

    expect(container.textContent).not.toContain(en.notes.notIndexedYet);
    // The new note can still be asked about.
    expect(searchButton(container)).toBeDefined();
  });
});
