// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppDetailPage — the three honest outcomes (site page / no site page / site
 * unreadable), a failed read retried, the launch action, Escape. The language
 * fallback is pinned in appPageModel.test.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import type { AppDetailPage } from './AppDetailPage';
import type { AppItem } from './appCatalog';

const mnemo = () => window.mnemo as unknown as {
  catalog: { sitePages: ReturnType<typeof vi.fn>; siteShot: ReturnType<typeof vi.fn> };
  feedback: { appReviews: ReturnType<typeof vi.fn> };
};

const app = (over: Partial<AppItem> = {}): AppItem => ({
  id: '@mnemosyne-plugins/mnemo-reader', name: 'reader', displayName: 'MnemoReader', developer: 'yaka',
  version: '1.0.0', icon: '📚', description: 'Short catalog line.', category: 'Productivity',
  type: 'both', status: 'installed', installedVersion: '1.0.0', gitUrl: '', ...over,
});

const handlers = () => ({
  onBack: vi.fn(), onInstall: vi.fn(), onUpdate: vi.fn(), onLaunchWindow: vi.fn(), onRunWidget: vi.fn(), onLocked: vi.fn(),
});

const sitePage = {
  slug: 'reader', ids: ['@mnemosyne-plugins/mnemo-reader'], repo: 'https://github.com/Mnemosyne-OS/MnemoReader',
  shots: [{ src: 'https://mnemosyne-os.io/catalogue/reader/reader.png', alt: { en: 'Reading aloud' } }],
  copy: { en: { tag: 'Drop a book.', body: ['It lands in a <strong>Library vault</strong>.'] } },
};

// The module keeps one read per session; a fresh module per test.
let Page: typeof AppDetailPage;
beforeEach(async () => {
  vi.resetModules();
  Page = (await import('./AppDetailPage')).AppDetailPage;
});
afterEach(() => { cleanup(); });

describe('AppDetailPage', () => {
  it('shows the site\'s long text, bold kept, and its screenshot', async () => {
    mnemo().catalog.sitePages.mockResolvedValueOnce({ success: true, data: { pages: [sitePage], hubUrl: 'https://mnemosyne-os.io/hub', fetchedAt: 1 } });
    mnemo().catalog.siteShot.mockResolvedValueOnce({ success: true, data: 'data:image/png;base64,AA==' });
    render(<Page app={app()} licensed={false} running={false} {...handlers()} />);
    expect(await screen.findByText('Library vault')).toHaveProperty('tagName', 'STRONG');
    expect(screen.getByText('Drop a book.')).toBeInTheDocument();
    expect(await screen.findByAltText('Reading aloud')).toBeInTheDocument();
  });

  it('no site page: the catalog line, said as such', async () => {
    mnemo().catalog.sitePages.mockResolvedValueOnce({ success: true, data: { pages: [], hubUrl: 'h', fetchedAt: 1 } });
    render(<Page app={app()} licensed={false} running={false} {...handlers()} />);
    expect(await screen.findByText('Short catalog line.')).toBeInTheDocument();
    expect(screen.getByText(/no detailed page/i)).toBeInTheDocument();
  });

  it('site unreadable: the catalog line AND the reason, never a blank page', async () => {
    mnemo().catalog.sitePages.mockResolvedValueOnce({ success: false, error: 'FETCH_TIMEOUT' });
    render(<Page app={app()} licensed={false} running={false} {...handlers()} />);
    expect(await screen.findByText('Short catalog line.')).toBeInTheDocument();
    expect(screen.getByText(/FETCH_TIMEOUT/)).toBeInTheDocument();
  });

  it('a failed read is retried on the next open', async () => {
    mnemo().catalog.sitePages
      .mockResolvedValueOnce({ success: false, error: 'FETCH_TIMEOUT' })
      .mockResolvedValueOnce({ success: true, data: { pages: [sitePage], hubUrl: 'h', fetchedAt: 1 } });
    const first = render(<Page app={app()} licensed={false} running={false} {...handlers()} />);
    await screen.findByText(/FETCH_TIMEOUT/);
    first.unmount();
    render(<Page app={app()} licensed={false} running={false} {...handlers()} />);
    expect(await screen.findByText('Drop a book.')).toBeInTheDocument();
  });

  it('runs a hybrid on the canvas from the main button', async () => {
    mnemo().catalog.sitePages.mockResolvedValueOnce({ success: true, data: { pages: [], hubUrl: 'h', fetchedAt: 1 } });
    const h = handlers();
    render(<Page app={app()} licensed={false} running={false} {...h} />);
    fireEvent.click(screen.getByRole('button', { name: /run on canvas/i }));
    expect(h.onRunWidget).toHaveBeenCalledTimes(1);
  });

  it('the site names a video: a « Video » section plays it over the page, Escape closes the video before the page', async () => {
    const VID = 'c69xuETxOWM';
    mnemo().catalog.sitePages.mockResolvedValueOnce({ success: true, data: { pages: [{ ...sitePage, video: { fr: VID, en: '2Rm6lkap1w8' } }], hubUrl: 'h', fetchedAt: 1 } });
    mnemo().catalog.siteShot.mockResolvedValue({ success: true, data: 'data:image/png;base64,AA==' });
    const h = handlers();
    const { container } = render(<Page app={app({ status: 'available', installedVersion: undefined })} licensed={false} running={false} {...h} />);
    // The test language is English: the English video is the one offered.
    fireEvent.click(await screen.findByRole('button', { name: /watch the video/i }));
    const frame = container.querySelector('iframe') as HTMLIFrameElement;
    expect(frame.src).toContain('/embed/2Rm6lkap1w8');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(container.querySelector('iframe')).toBeNull());
    expect(h.onBack).not.toHaveBeenCalled();
  });

  it("no site video: the installed manifest's video, and none when neither names one", async () => {
    (window.mnemo.plugins as unknown as { getInstalled: unknown }).getInstalled = vi.fn(async () => ({
      success: true,
      plugins: [{ id: '@mnemosyne-plugins/mnemo-reader', manifest: { tutorialVideo: { en: 'https://youtu.be/GRJaKcXZS94' } } }],
    }));
    mnemo().catalog.sitePages.mockResolvedValue({ success: true, data: { pages: [], hubUrl: 'h', fetchedAt: 1 } });
    const first = render(<Page app={app()} licensed={false} running={false} {...handlers()} />);
    expect(await screen.findByRole('button', { name: /watch the video/i })).toBeInTheDocument();
    first.unmount();
    (window.mnemo.plugins as unknown as { getInstalled: unknown }).getInstalled = vi.fn(async () => ({ success: true, plugins: [] }));
    vi.resetModules();
    const Fresh = (await import('./AppDetailPage')).AppDetailPage;
    render(<Fresh app={app()} licensed={false} running={false} {...handlers()} />);
    await screen.findByText('Short catalog line.');
    expect(screen.queryByRole('button', { name: /watch the video/i })).toBeNull();
  });

  it('Escape goes back to the store', async () => {
    mnemo().catalog.sitePages.mockResolvedValueOnce({ success: true, data: { pages: [], hubUrl: 'h', fetchedAt: 1 } });
    const h = handlers();
    render(<Page app={app()} licensed={false} running={false} {...h} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(h.onBack).toHaveBeenCalledTimes(1));
  });
});

describe('AppDetailPage — store strip and reviews', () => {
  const noPages = () => mnemo().catalog.sitePages.mockResolvedValueOnce({ success: true, data: { pages: [], hubUrl: 'h', fetchedAt: 1 } });

  it('the strip shows the average, the count and the version', async () => {
    noPages();
    render(<Page app={app({ rating: 4.56, ratingCount: 12 })} licensed={false} running={false} {...handlers()} />);
    expect(screen.getAllByText('4.6').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/12 ratings/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('1.0.0').length).toBeGreaterThan(0);
  });

  it('an unrated app shows a dash, never 0.0', async () => {
    noPages();
    render(<Page app={app()} licensed={false} running={false} {...handlers()} />);
    expect(screen.queryByText('0.0')).toBeNull();
    expect(screen.getAllByText(/no rating yet/i).length).toBeGreaterThan(0);
  });

  it('an unrated app invites the first vote: a star opens the dialog already set', async () => {
    noPages();
    const onRate = vi.fn();
    const a = app();
    render(<Page app={a} licensed={false} running={false} {...handlers()} onRate={onRate} />);
    expect(screen.getByText(/be the first to rate MnemoReader/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /give 4 stars/i }));
    expect(onRate).toHaveBeenCalledWith(a, 4);
  });

  it('the strip offers « Rate » on an unrated app', async () => {
    noPages();
    const onRate = vi.fn();
    render(<Page app={app()} licensed={false} running={false} {...handlers()} onRate={onRate} />);
    fireEvent.click(screen.getByRole('button', { name: /^rate$/i }));
    expect(onRate).toHaveBeenCalledTimes(1);
  });

  it('a rated app shows its average, not the invitation', async () => {
    noPages();
    render(<Page app={app({ rating: 4, ratingCount: 3 })} licensed={false} running={false} {...handlers()} onRate={vi.fn()} />);
    expect(screen.queryByText(/be the first/i)).toBeNull();
    expect(screen.getAllByText('4.0').length).toBeGreaterThan(0);
  });

  it('lists the written reviews as text, and "write a review" opens the dialog', async () => {
    noPages();
    mnemo().feedback.appReviews.mockResolvedValueOnce({ success: true, data: { reviews: [
      { id: 'r1', author: '0x12…ab', alias: 'Tony', stars: 5, text: '<b>Great</b> app', updatedAt: new Date().toISOString() },
    ] } });
    const onRate = vi.fn();
    render(<Page app={app()} licensed={false} running={false} {...handlers()} onRate={onRate} />);
    expect(await screen.findByText('<b>Great</b> app')).toBeInTheDocument();
    expect(screen.getByText('Tony')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /write a review/i }));
    expect(onRate).toHaveBeenCalledTimes(1);
  });

  it('says when the reviews could not be read', async () => {
    noPages();
    mnemo().feedback.appReviews.mockResolvedValueOnce({ success: false, error: 'REVIEWS_HTTP_502' });
    render(<Page app={app()} licensed={false} running={false} {...handlers()} onRate={vi.fn()} />);
    expect(await screen.findByText(/REVIEWS_HTTP_502/)).toBeInTheDocument();
  });

  it('no reviews section for an app the gate does not rate', async () => {
    noPages();
    render(<Page app={app()} licensed={false} running={false} {...handlers()} />);
    expect(screen.queryByText(/ratings & reviews/i)).toBeNull();
  });
});
