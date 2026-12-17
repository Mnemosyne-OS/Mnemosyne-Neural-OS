// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SeriesWidget.test.tsx — the Planches window (doc 211), on mocked channels.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import SeriesWidget from '../SeriesWidget';
import { keptOf, neighbourOf, step, versionFile } from './seriesModel';
import type { SeriesForPanel } from '../../../../../shared/types/series/seriesStore';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));
const props = {} as ComponentProps<typeof SeriesWidget>;
type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.series as unknown as { list: Fn; get: Fn; setCurrent: Fn; exportPdf: Fn; onChanged: Fn };

const v = (n: number, note?: string) => ({ n, file: `v${n}.png`, sha1: String(n), bytes: 10, width: 1270, height: 760, at: 1_000 * n, source: 'x', ...(note ? { note } : {}) });
const series = (current: number | null = null): SeriesForPanel => ({
  id: 'ph-gallery', title: 'Product Hunt gallery', createdAt: 1, updatedAt: 2, askedBy: { appId: 'a', label: 'Claude Code' },
  order: ['01-hero', '02-vaults'],
  slides: {
    '01-hero': { id: '01-hero', current, versions: [v(1), v(2, 'LOCAL FIRST badge')] },
    '02-vaults': { id: '02-vaults', current: null, versions: [v(1)] },
  },
  dir: 'C:\\Users\\t\\.mnemosyne\\series\\ph-gallery',
});

let changed: ((e: { id: string }) => void) | null = null;
beforeEach(() => {
  api().list.mockReset().mockResolvedValue({ success: true, data: [{ id: 'ph-gallery', title: 'Product Hunt gallery', updatedAt: 2, slides: 2, versions: 3, askedBy: 'Claude Code' }] });
  api().get.mockReset().mockResolvedValue({ success: true, data: series() });
  api().setCurrent.mockReset().mockResolvedValue({ success: true, data: series(1) });
  api().exportPdf.mockReset().mockResolvedValue({ success: true, data: { canceled: false, path: 'C:\\Docs\\Product Hunt gallery.pdf', pages: 2, bytes: 100 } });
  api().onChanged.mockReset().mockImplementation((cb: (e: { id: string }) => void) => { changed = cb; return () => { changed = null; }; });
  window.mnemo.explorer.mediaKey = vi.fn().mockResolvedValue({ success: true, data: { key: 'k' } });
});

describe('seriesModel', () => {
  it('the kept version, else the latest; the neighbour; a clamped step; the file path', () => {
    const s = series();
    expect(keptOf(s.slides['01-hero']!)!.n).toBe(2);
    expect(keptOf({ ...s.slides['01-hero']!, current: 1 })!.n).toBe(1);
    expect(neighbourOf(s.slides['01-hero']!, 2)).toBe(1);
    expect(neighbourOf(s.slides['01-hero']!, 1)).toBe(2);
    expect(neighbourOf(s.slides['02-vaults']!, 1)).toBeNull();
    expect(step(['a', 'b'], 'b', 1)).toBe('b');
    expect(versionFile(s, '01-hero', v(2))).toBe('C:\\Users\\t\\.mnemosyne\\series\\ph-gallery\\slides\\01-hero\\v2.png');
  });
});

describe('SeriesWidget', () => {
  it('no series: says how an agent shows one', async () => {
    api().list.mockResolvedValueOnce({ success: true, data: [] });
    render(<SeriesWidget {...props} />);
    expect(await screen.findByText(/os_run series\.push/)).toBeTruthy();
  });

  it('a list that cannot be read shows the error', async () => {
    api().list.mockResolvedValueOnce({ success: false, error: 'BOOM' });
    render(<SeriesWidget {...props} />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/BOOM/);
  });

  it('shows the kept version, one pill per version, the kept one marked, and the note of the shown one', async () => {
    render(<SeriesWidget {...props} />);
    const img = await screen.findByAltText('01-hero v2');
    expect(img.getAttribute('src')).toMatch(/^mnemo-media:\/\/f\/.+\?k=k$/);
    const pills = screen.getAllByRole('button', { name: /^v\d$/ });
    expect(pills.map((p) => p.textContent)).toEqual(['v1', 'v2']);
    expect(pills[1]!.className).toMatch(/\bkept\b/);
    expect(screen.getByText('LOCAL FIRST badge')).toBeTruthy();
    expect(screen.getByText(/✓ Kept/)).toBeTruthy();
  });

  it('flipping to v1 offers to keep it, and keeping it calls main with that version', async () => {
    render(<SeriesWidget {...props} />);
    await screen.findByAltText('01-hero v2');
    fireEvent.click(screen.getByRole('button', { name: 'v1' }));
    expect(await screen.findByAltText('01-hero v1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep this version' }));
    await waitFor(() => expect(api().setCurrent).toHaveBeenCalledWith({ id: 'ph-gallery', slideId: '01-hero', version: 1 }));
  });

  it('keeping the latest again sends null (follow the latest)', async () => {
    api().get.mockResolvedValue({ success: true, data: series(1) });
    render(<SeriesWidget {...props} />);
    await screen.findByAltText('01-hero v1');
    fireEvent.click(screen.getByRole('button', { name: 'v2' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep this version' }));
    await waitFor(() => expect(api().setCurrent).toHaveBeenCalledWith({ id: 'ph-gallery', slideId: '01-hero', version: null }));
  });

  it('compare shows two versions side by side, the one before by default', async () => {
    render(<SeriesWidget {...props} />);
    await screen.findByAltText('01-hero v2');
    fireEvent.click(screen.getByRole('button', { name: 'Compare two versions' }));
    expect(screen.getByAltText('01-hero v2')).toBeTruthy();
    expect(screen.getByAltText('01-hero v1')).toBeTruthy();
  });

  it('arrow keys move between slides and versions', async () => {
    const { container } = render(<SeriesWidget {...props} />);
    await screen.findByAltText('01-hero v2');
    const root = container.querySelector('.sw-root')!;
    fireEvent.keyDown(root, { key: 'ArrowDown' });
    expect(await screen.findByAltText('01-hero v1')).toBeTruthy();
    fireEvent.keyDown(root, { key: 'ArrowRight' });
    expect(await screen.findByAltText('02-vaults v1')).toBeTruthy();
  });

  it('export PDF says where the file went; a missing version is named', async () => {
    render(<SeriesWidget {...props} />);
    await screen.findByAltText('01-hero v2');
    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/2 pages, C:\\Docs\\Product Hunt gallery\.pdf/);
    api().exportPdf.mockResolvedValueOnce({ success: false, error: 'MISSING_VERSION: 02-vaults v1' });
    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/missing on disk: 02-vaults v1/);
  });

  it('a canceled dialog says nothing', async () => {
    api().exportPdf.mockResolvedValueOnce({ success: true, data: { canceled: true } });
    render(<SeriesWidget {...props} />);
    await screen.findByAltText('01-hero v2');
    fireEvent.click(screen.getByRole('button', { name: 'Export PDF' }));
    await waitFor(() => expect(api().exportPdf).toHaveBeenCalled());
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('a retired slide is out of the strip until the person asks for it', async () => {
    const s = series();
    s.order.push('03-old');
    s.slides['03-old'] = { id: '03-old', current: null, retired: true, versions: [v(1)] };
    api().get.mockResolvedValue({ success: true, data: s });
    const { container } = render(<SeriesWidget {...props} />);
    await screen.findByAltText('01-hero v2');
    expect(container.querySelectorAll('.sw-thumb')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: '1 retired' }));
    expect(container.querySelectorAll('.sw-thumb.retired')).toHaveLength(1);
  });

  it('an agent push re-reads the series on screen', async () => {
    render(<SeriesWidget {...props} />);
    await screen.findByAltText('01-hero v2');
    const next = series();
    next.slides['01-hero']!.versions.push(v(3, 'retake'));
    api().get.mockResolvedValueOnce({ success: true, data: next });
    act(() => { changed?.({ id: 'ph-gallery' }); });
    expect(await screen.findByAltText('01-hero v3')).toBeTruthy();
  });
});
