// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TheiaSettings.test.tsx — the download line, on the surface the field report
 * was actually looking at (doc 86 §20).
 *
 * Written during the behind-the-tests pass, because the byte line has a second
 * writer nobody had exercised: `refresh()` rebuilds the job from main's
 * `activeJob`, which carries kind/pct/stage and NOTHING else. It runs every
 * 3 s while an index pass is scheduled — which is exactly the state you are in
 * right after enabling image memory, i.e. while the download runs.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, waitFor, act, within } from '@testing-library/react';
import TheiaSettings from './TheiaSettings';

const theiaStatus = vi.mocked(window.mnemo.theia.status);

type StatusRes = Awaited<ReturnType<typeof window.mnemo.theia.status>>;
type LastPass = NonNullable<NonNullable<StatusRes['data']>['lastPass']>;
const status = (
  activeJob: { kind: string; pct: number; stage?: string } | null,
  extra: Partial<NonNullable<StatusRes['data']>> = {},
): StatusRes => ({
  success: true,
  data: {
    config: { enabled: true, rmbgModel: 'lite', extractDocImages: false },
    engineReady: true, modelReady: false, warm: false, device: 'cpu',
    gpu: { available: false }, modelId: 'siglip2',
    // A scheduled pass is what arms the 3 s status poll — the second writer.
    indexRunning: false, indexScheduled: true, lastPass: null,
    activeJob, rmbgReady: { lite: false, hq: false },
    ...extra,
  },
} as unknown as StatusRes);

/** A finished pass, with the counters it reached. */
const pass = (over: Partial<LastPass> = {}): LastPass => ({
  at: new Date('2026-09-04T12:00:00Z').toISOString(),
  vaults: 1, derived: 12, failed: 0, skippedMissingFile: 0,
  auxRefreshed: 0, spinesAssigned: 0,
  ...over,
} as LastPass);

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => { vi.useRealTimers(); cleanup(); vi.clearAllMocks(); });

describe('TheiaSettings download line', () => {
  it('keeps the bytes when the 3 s status poll rebuilds the job', async () => {
    let emit: ((p: Record<string, unknown>) => void) | null = null;
    vi.mocked(window.mnemo.theia.onProgress).mockImplementation((cb) => {
      emit = cb as unknown as (p: Record<string, unknown>) => void;
      return () => {};
    });
    theiaStatus.mockResolvedValue(status({ kind: 'download', pct: 11, stage: 'model' }));

    render(<TheiaSettings />);
    await waitFor(() => expect(emit).not.toBeNull());

    await act(async () => {
      emit?.({ kind: 'download', pct: 11, bytes: 80_000_000, total: 1_540_000_000, bps: 2_000_000 });
    });
    await waitFor(() => expect(screen.getByText(/76.3 MB of 1.4 GB/)).toBeTruthy());

    // The poll fires. main has no bytes to give; the line must not blink out.
    await act(async () => { await vi.advanceTimersByTimeAsync(3_100); });
    expect(screen.getByText(/76.3 MB of 1.4 GB/)).toBeTruthy();
  });

  it('a job of a different kind starts its own clock and carries no stale bytes', async () => {
    let emit: ((p: Record<string, unknown>) => void) | null = null;
    vi.mocked(window.mnemo.theia.onProgress).mockImplementation((cb) => {
      emit = cb as unknown as (p: Record<string, unknown>) => void;
      return () => {};
    });
    theiaStatus.mockResolvedValue(status({ kind: 'download', pct: 11 }));
    render(<TheiaSettings />);
    await waitFor(() => expect(emit).not.toBeNull());

    await act(async () => {
      emit?.({ kind: 'download', pct: 11, bytes: 80_000_000, total: 1_540_000_000, bps: 2_000_000 });
    });
    await waitFor(() => expect(screen.getByText(/76.3 MB of 1.4 GB/)).toBeTruthy());

    // An index pass takes over. Its bar must not inherit the download's bytes.
    theiaStatus.mockResolvedValue(status({ kind: 'index', pct: 4 }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3_100); });
    expect(screen.queryByText(/76.3 MB of 1.4 GB/)).toBeNull();
  });
});

/**
 * The index pass that DIED, and used to read like one that simply found less.
 *
 * `theiaIndexer` stores `lastPass = { ...stats, error }` when a pass throws
 * partway (M7 of this sweep), so the reason has been travelling over the wire
 * for a while. The renderer's type stopped one field short and the status line
 * printed only the counters — so a crash showed up as a smaller number, which
 * is a difference only someone who knew the expected figure could see.
 */
describe('TheiaSettings — the last pass', () => {
  it('says when the pass stopped on an error, next to what it managed', async () => {
    theiaStatus.mockResolvedValue(status(null, {
      modelReady: true, indexScheduled: false,
      lastPass: pass({ derived: 3, error: 'sidecar exited with code 1' }),
    }));

    render(<TheiaSettings />);

    await waitFor(() => expect(screen.getByTestId('theia-last-pass-error')).toBeTruthy());
    expect(screen.getByTestId('theia-last-pass-error').textContent)
      .toContain('sidecar exited with code 1');
    // The counters it DID reach stay on screen — the pass is not erased, it is
    // qualified. Read off the whole line: the figure and the reason are siblings
    expect(screen.getByTestId('theia-last-pass-error').parentElement?.textContent).toContain('3');
  });

  it('says nothing extra about a pass that finished', async () => {
    theiaStatus.mockResolvedValue(status(null, {
      modelReady: true, indexScheduled: false, lastPass: pass({ derived: 12 }),
    }));

    render(<TheiaSettings />);

    await waitFor(() => expect(document.body.textContent).toContain('12'));
    expect(screen.queryByTestId('theia-last-pass-error')).toBeNull();
  });
});

/** Opens one tab of the page, as a click would. */
const openTab = async (name: RegExp) => {
  const tab = await screen.findByRole('tab', { name });
  await act(async () => { tab.click(); });
};

/**
 * The depth model (doc 163, the décor in relief): its own install, from here
 * and never from a cartridge, in the Tools tab.
 */
describe('TheiaSettings — the depth model', () => {
  it('offers the download with its size, and the click reaches main', async () => {
    theiaStatus.mockResolvedValue(status(null, { indexScheduled: false, depthReady: false }));
    render(<TheiaSettings />);
    await openTab(/Tools/);

    const button = await screen.findByRole('button', { name: /Download \(99 MB\)/ });
    await act(async () => { button.click(); });
    expect(window.mnemo.theia.downloadDepth).toHaveBeenCalledTimes(1);
  });

  it('says the depth model is ready instead of offering it again', async () => {
    theiaStatus.mockResolvedValue(status(null, { indexScheduled: false, depthReady: true, upscalerReady: true }));
    render(<TheiaSettings />);
    await openTab(/Tools/);

    await screen.findByText('Depth Anything V2 Small');
    expect(screen.queryByRole('button', { name: /Download \(99 MB\)/ })).toBeNull();
  });
});

/**
 * The page's own layout rules (2026-10-22, « trop de bruit »): the engine is
 * above the tabs and never waits for the image-memory switch, and a tool the
 * engine does not exist for says so instead of offering a button.
 */
describe('TheiaSettings — the engine and the tabs', () => {
  beforeEach(() => { localStorage.clear(); });

  it('offers to install the engine with image memory OFF: the tools need it too', async () => {
    theiaStatus.mockResolvedValue(status(null, {
      engineReady: false, indexScheduled: false,
      config: { enabled: false, rmbgModel: 'lite', extractDocImages: false },
    } as never));
    render(<TheiaSettings />);

    const install = await screen.findByRole('button', { name: /^Install$/ });
    await act(async () => { install.click(); });
    expect(window.mnemo.theia.install).toHaveBeenCalledTimes(1);
  });

  // Rewritten 2026-11-14 (images-memory-three-steps): a tool row before the
  // engine used to offer NO button at all, only « Image engine required ».
  // It still never offers its own download (bound to fail); it offers the
  // engine's install, the one gesture that unblocks it.
  it('before the engine, a tool offers the engine install, never its own download', async () => {
    theiaStatus.mockResolvedValue(status(null, { engineReady: false, indexScheduled: false }));
    render(<TheiaSettings />);
    await openTab(/Tools/);

    expect(screen.queryByRole('button', { name: /Download \(99 MB\)/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Download \(67 MB\)/ })).toBeNull();
    // Enlarging and Depth, the two rows of the Tools tab.
    expect(screen.getAllByRole('button', { name: 'Install the engine · 500 MB' })).toHaveLength(2);
  });

  it('the image-memory row installs the missing engine from where it is', async () => {
    theiaStatus.mockResolvedValue(status(null, { engineReady: false, indexScheduled: false }));
    render(<TheiaSettings />);

    // Memory tab, switch on (the helper's config): the model row offers the engine.
    const install = await screen.findByRole('button', { name: 'Install the engine · 500 MB' });
    expect(document.getElementById('images-panel-memory')?.textContent).not.toContain('Image engine required');
    await act(async () => { install.click(); });
    expect(window.mnemo.theia.install).toHaveBeenCalledTimes(1);
    expect(window.mnemo.theia.downloadModel).not.toHaveBeenCalled();
  });

  it('opens on the memory tab, and remembers the tab picked', async () => {
    theiaStatus.mockResolvedValue(status(null, { indexScheduled: false }));
    const first = render(<TheiaSettings />);
    expect((await screen.findByRole('tab', { name: /Memory/ })).getAttribute('aria-selected')).toBe('true');
    await openTab(/Generation/);
    first.unmount();

    render(<TheiaSettings />);
    expect((await screen.findByRole('tab', { name: /Generation/ })).getAttribute('aria-selected')).toBe('true');
  });

  it('keeps a hidden tab mounted: a running download keeps its line', async () => {
    theiaStatus.mockResolvedValue(status({ kind: 'depth', pct: 40 }, { indexScheduled: false }));
    render(<TheiaSettings />);
    await openTab(/Tools/);
    await openTab(/Memory/);

    // The Tools panel is hidden, not gone: its bar is still in the page.
    const tools = document.getElementById('images-panel-tools');
    expect(tools?.hidden).toBe(true);
    expect(tools?.textContent).toContain('40%');
  });

  // Review 2026-11-14 (images-memory-three-steps): the button the rows gained
  // carried `var(--bg-void, rgba(…))`, a colour of its own under the theme's.
  it('the engine install button of a row wears the theme only', async () => {
    theiaStatus.mockResolvedValue(status(null, { engineReady: false, indexScheduled: false }));
    render(<TheiaSettings />);
    await screen.findByRole('button', { name: 'Install the engine · 500 MB' });
    const buttons = screen.getAllByTestId('theia-row-install-engine');
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b.getAttribute('style')).not.toMatch(/rgba?\(|#[0-9a-f]{3,8}\b|var\(--[\w-]+\s*,/i);
  });
});

/**
 * images-generation-key-pointer, second pass (2026-11-14). The default card
 * says « Or a model on this machine: « Generate on this machine », just
 * below ». Below, before the engine, there was only « Image engine required »
 * and nothing to press; after a model was installed there, the card above
 * still said nothing could draw.
 */
describe('TheiaSettings — Generation, where the default card points', () => {
  beforeEach(() => { localStorage.clear(); });

  it('before the engine, « Generate on this machine » installs it instead of a dead end', async () => {
    theiaStatus.mockResolvedValue(status(null, { engineReady: false, indexScheduled: false }));
    render(<TheiaSettings />);
    await openTab(/Generation/);

    const create = document.getElementById('images-panel-create') as HTMLElement;
    const install = await within(create).findByRole('button', { name: 'Install the engine · 500 MB' });
    await act(async () => { install.click(); });
    expect(window.mnemo.theia.install).toHaveBeenCalledTimes(1);
  });

  it('reads the doors again when the local panel below finishes installing a model', async () => {
    const forgeProgress = vi.mocked(window.mnemo.forge.onProgress);
    const listeners: Array<(p: Record<string, unknown>) => void> = [];
    forgeProgress.mockImplementation((cb) => {
      listeners.push(cb as unknown as (p: Record<string, unknown>) => void);
      return () => {};
    });
    try {
      const imageRoutes = vi.mocked(window.mnemo.theia.imageRoutes);
      theiaStatus.mockResolvedValue(status(null, { indexScheduled: false }));
      render(<TheiaSettings />);
      await waitFor(() => expect(imageRoutes).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(listeners.length).toBeGreaterThan(0));

      // The panel's own progress stream says the model is in.
      await act(async () => {
        for (const listener of [...listeners]) listener({ kind: 'model', modelId: 'sdxl-turbo', pct: 100, done: true });
      });
      await waitFor(() => expect(imageRoutes).toHaveBeenCalledTimes(2));
    } finally {
      forgeProgress.mockImplementation(() => () => {});
    }
  });
});
