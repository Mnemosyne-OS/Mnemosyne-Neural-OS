// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TitleBar.test.tsx — Unit tests for TitleBar and Protocol P1
 *
 * Covers: initial render, close button, P1 modal (open/close/confirm),
 * ongoing activity (download/embed), activity indicator.
 *
 * All renders and state-triggering interactions are wrapped in act()
 * to satisfy React 18 strict mode requirements.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup, waitFor } from '@testing-library/react';
import TitleBar from './TitleBar';
import { mockMnemo } from '../../../../test/setup';

// Reset mocks before each test
beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('TitleBar', () => {
  // ── Initial render ──────────────────────────────────────────────────────────
  describe('Initial render', () => {
    it('displays the application name', async () => {
      await act(async () => { render(<TitleBar />); });
      expect(screen.getByText(/mnemosyne os/i)).toBeInTheDocument();
    });

    it('renders the 3 window control buttons', async () => {
      await act(async () => { render(<TitleBar />); });
      const buttons = document.querySelectorAll('button');
      expect(buttons.length).toBeGreaterThanOrEqual(3);
    });

    it('on macOS leaves room at the left for the native traffic lights', async () => {
      const win = mockMnemo.window as { platform?: string };
      const before = win.platform;
      win.platform = 'darwin';
      try {
        await act(async () => { render(<TitleBar />); });
        const bar = document.querySelector('.titlebar-drag-region') as HTMLElement;
        expect(bar.style.paddingLeft).toBe('78px');
        // and draws none of its own window buttons beside the native ones
        expect(screen.queryByTitle(/titlebar\.close|^close$/i)).not.toBeInTheDocument();
      } finally {
        win.platform = before;
      }
    });

    it('keeps the remote agents pill in the left group, never as a spread child of the bar', async () => {
      const status = mockMnemo.remoteAgents.status as ReturnType<typeof vi.fn>;
      const base = (await status())?.data;
      status.mockResolvedValueOnce({ success: true, data: { ...base, door: 'on', clients: [
        { clientId: 'a1', clientName: null }, { clientId: 'a2', clientName: null },
      ] } });
      await act(async () => { render(<TitleBar />); });
      const pill = await screen.findByTestId('remote-agents-badge');
      const bar = document.querySelector('.titlebar-drag-region') as HTMLElement;
      const left = screen.getByTestId('titlebar-left-group');
      // `space-between` spreads the bar's direct children: the pill must not be one.
      expect(left.parentElement).toBe(bar);
      expect(left.contains(pill)).toBe(true);
      expect(left.contains(screen.getByText(/mnemosyne os/i))).toBe(true);
    });

    it('shows no activity indicator at rest', async () => {
      await act(async () => { render(<TitleBar />); });
      expect(document.querySelector('[data-testid="activity-indicator"]')).toBeNull();
    });
  });

  // ── Window controls ─────────────────────────────────────────────────────────
  describe('Window buttons', () => {
    it('minimize calls window.mnemo.window.minimize()', async () => {
      await act(async () => { render(<TitleBar />); });
      const minimizeBtn = screen.getByTitle(/minimiз|minimize|réduire/i);
      await act(async () => { fireEvent.click(minimizeBtn); });
      expect(mockMnemo.window.minimize).toHaveBeenCalledOnce();
    });

    it('maximize calls window.mnemo.window.maximize()', async () => {
      await act(async () => { render(<TitleBar />); });
      const maximizeBtn = screen.getByTitle(/maximiz|agrandir/i);
      await act(async () => { fireEvent.click(maximizeBtn); });
      expect(mockMnemo.window.maximize).toHaveBeenCalledOnce();
    });
  });

  // ── Protocol P1 — Direct close (no activity) ────────────────────────────────
  describe('Protocol P1 — Direct close (no activity)', () => {
    it('closes directly if no activity is running', async () => {
      vi.useFakeTimers();
      await act(async () => { render(<TitleBar />); });

      const closeBtn = screen.getByTitle(/^(close|fermer)$/i);
      await act(async () => { fireEvent.click(closeBtn); });

      // No modal → shutdown screen
      expect(screen.queryByText(/protocol.*p1/i)).toBeNull();

      // After 800ms → close called
      await act(async () => { vi.advanceTimersByTime(800); });
      expect(mockMnemo.window.close).toHaveBeenCalledOnce();
      vi.useRealTimers();
    });
  });

  // ── Protocol P1 — Confirmation modal ────────────────────────────────────────
  describe('Protocol P1 — Modal (activity in progress)', () => {
    let unsubActivity: () => void;

    beforeEach(async () => {
      // Simulate an ongoing embed activity via the mock
      let capturedCb: ((ev: unknown) => void) | null = null;
      mockMnemo.activity.on.mockImplementation((cb: (ev: unknown) => void) => {
        capturedCb = cb;
        return () => { capturedCb = null; };
      });

      await act(async () => { render(<TitleBar />); });

      // Trigger an activity (the cast defeats TS's stale null-narrowing:
      // the assignment happens inside the mockImplementation closure)
      const cb = capturedCb as ((ev: unknown) => void) | null;
      if (cb) {
        await act(async () => {
          cb({
            type: 'embed',
            label: 'Indexing DevVault — 42/380',
            progress: 11,
            done: false,
          });
        });
      }

      unsubActivity = () => capturedCb?.({ type: 'embed', label: '', done: true });
    });

    it('opens the P1 modal on Close click when activity is running', async () => {
      const closeBtn = screen.getByTitle(/^(close|fermer)$/i);
      await act(async () => { fireEvent.click(closeBtn); });

      const p1Elements = screen.getAllByText(/PROTOCOL.*P1.*SHUTDOWN/i);
      expect(p1Elements.length).toBeGreaterThan(0);
    });

    it('shows the active activity warning in the modal', async () => {
      const closeBtn = screen.getByTitle(/^(close|fermer)$/i);
      await act(async () => { fireEvent.click(closeBtn); });

      const p1Elements = screen.getAllByText(/PROTOCOL.*P1.*SHUTDOWN/i);
      expect(p1Elements.length).toBeGreaterThan(0);
    });

    it('Cancel button closes the modal without closing the app', async () => {
      const closeBtn = screen.getByTitle(/^(close|fermer)$/i);
      await act(async () => { fireEvent.click(closeBtn); });

      const cancelBtn = screen.getByRole('button', { name: /annuler|cancel/i });
      await act(async () => { fireEvent.click(cancelBtn); });

      expect(screen.queryByText(/protocol.*p1|protocole.*p1/i)).toBeNull();
      expect(mockMnemo.window.close).not.toHaveBeenCalled();
    });

    it('Confirm button closes the app', async () => {
      vi.useFakeTimers();
      const closeBtn = screen.getByTitle(/^(close|fermer)$/i);
      await act(async () => { fireEvent.click(closeBtn); });

      const confirmBtn = screen.getByRole('button', { name: /fermer (quand même|mnemosyne)|close mnemosyne/i });
      await act(async () => { fireEvent.click(confirmBtn); });

      await act(async () => { vi.advanceTimersByTime(800); });
      expect(mockMnemo.window.close).toHaveBeenCalledOnce();
      vi.useRealTimers();
    });

    afterEach(async () => {
      await act(async () => { unsubActivity(); });
    });
  });

  // ── A 3D build running: closing stops it, so the close asks (buildCloseGuard) ──
  describe('Protocol P1 — a 3D build running', () => {
    const job = (over: Partial<SplatJobView>): SplatJobView => ({
      id: 'job-9', video: 'C:/series', quality: 'full', scope: 'place', step: 'train', startedAt: 0, stepStartedAt: 0,
      framesTotal: 200, framesKept: 200, posesPlaced: 200, coverageDeg: null, placer: 'global', blurRead: null, redoOf: null,
      framesMatted: null, matteTotal: null, trainStep: 12_000, trainStepAt: 0, trainSteps: 60_000, cuda: true,
      outDir: 'C:/splats/job-9', error: null, source: 'photos', framesSeen: null, colmap: null, liveStep: null, ...over,
    });
    const running = (over: Partial<SplatJobView>) => {
      mockMnemo.splat.status.mockResolvedValueOnce({ success: true, data: { supported: true, unsupportedReason: null, installed: true, version: '', flavor: 'cuda', wantFlavor: 'cuda', downloadBytes: null, downloading: false, ffmpegInstalled: true, objectOnly: 'ready', job: job(over) } });
    };
    const clickClose = async () => {
      await act(async () => { render(<TitleBar />); });
      await act(async () => { fireEvent.click(screen.getByTitle(/^(close|fermer)$/i)); });
    };

    it('a build Brush wrote a step of: the modal says it, and « Pause and close » keeps it, then closes', async () => {
      running({});
      let push: ((v: SplatJobView) => void) | null = null;
      mockMnemo.splat.onJob.mockImplementationOnce((cb: (v: SplatJobView) => void) => { push = cb; return () => { push = null; }; });
      await clickClose();
      expect(screen.getByTestId('p1-build')).toBeInTheDocument();
      expect(mockMnemo.window.close).not.toHaveBeenCalled();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /pause and close|mettre en pause et fermer/i })); });
      expect(mockMnemo.splat.keepNow).toHaveBeenCalledWith('job-9');
      // Nothing closes while Brush has not handed the step over (a close is 800 ms after it is asked).
      await act(async () => { await new Promise((r) => setTimeout(r, 900)); });
      expect(mockMnemo.window.close).not.toHaveBeenCalled();
      await act(async () => { (push as ((v: SplatJobView) => void) | null)?.(job({ step: 'done', trainStopped: { step: 12_000, reason: 'KEPT', detail: '' } })); });
      await waitFor(() => expect(mockMnemo.window.close).toHaveBeenCalledOnce(), { timeout: 2_000 });
    });

    it('a pause the host refuses keeps the app open and says so', async () => {
      running({});
      mockMnemo.splat.keepNow.mockResolvedValueOnce({ success: false, error: 'NOTHING_TO_KEEP' });
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      await clickClose();
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: /pause and close|mettre en pause et fermer/i })); });
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(mockMnemo.window.close).not.toHaveBeenCalled();
    });

    it('a resumed build before its first new step cannot be paused: no « Pause and close », closing still asks', async () => {
      running({ trainStep: 4_000, trainFrom: 4_000 });
      await clickClose();
      expect(screen.getByTestId('p1-build')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /pause and close|mettre en pause et fermer/i })).toBeNull();
    });

    it('a window whose close does not end the app closes plainly, the build goes on', async () => {
      vi.useFakeTimers();
      running({});
      mockMnemo.quit.getState.mockResolvedValueOnce({ success: true, owner: false, pending: 0, config: { promptEnabled: true, auto: false, options: { facts: true, dream: false } } });
      await clickClose();
      expect(screen.queryByTestId('p1-build')).toBeNull();
      await act(async () => { vi.advanceTimersByTime(800); });
      expect(mockMnemo.window.close).toHaveBeenCalledOnce();
      expect(mockMnemo.splat.keepNow).not.toHaveBeenCalled();
      vi.useRealTimers();
    });
  });

  // ── DocWatch ingest line (sequential per-folder queue) ──────────────────────
  describe('Ingest line indicator', () => {
    // D18: a model download whose total the server did not give used to draw
    // the bar at 0 % — `bytesTotal: 0` is the contract's "unknown", and an
    // unknown has no percent.
    it('a download with an unknown total shows the activity without a percent', async () => {
      // 🪤 setup.ts hands ONE shared vi.fn (`noopSub`) to every subscription,
      // `activity.on` included — a mockImplementation on it would capture the
      // activity bus callback instead. This test gets its own subscriber.
      const model = mockMnemo.model as { onDownloadProgress: unknown };
      const shared = model.onDownloadProgress;
      let push: ((p: unknown) => void) | null = null;
      model.onDownloadProgress = vi.fn((cb: (p: unknown) => void) => { push = cb; return () => {}; });
      try {
        await act(async () => { render(<TitleBar />); });
        expect(push).not.toBeNull();
        await act(async () => { push!({ modelId: 'm', status: 'downloading', bytesReceived: 5e6, bytesTotal: 0, speedBps: 0 }); });
        // The label is the real English string ("Download") and what downloads, with NO percent.
        expect(screen.getByText(/^Download · m$/)).toBeInTheDocument();
        expect(screen.queryByText(/\d+%/)).toBeNull();
        await act(async () => { push!({ modelId: 'm', status: 'downloading', bytesReceived: 5e6, bytesTotal: 1e7, speedBps: 0 }); });
        expect(screen.getByText(/50%/)).toBeInTheDocument();
        // A cancel is the download's last word: the line goes, never parked at its percent.
        await act(async () => { push!({ modelId: 'm', status: 'cancelled', bytesReceived: 0, bytesTotal: 1e7, speedBps: 0 }); });
        expect(screen.queryByText(/50%/)).toBeNull();
      } finally {
        model.onDownloadProgress = shared;
      }
    });

    it('shows the active folder with real x/y progress and the waiting count, then clears on drained', async () => {
      let onQueue: ((evt: IngestQueueEvent) => void) | null = null;
      mockMnemo.docwatch.onQueue = vi.fn((cb: (evt: IngestQueueEvent) => void) => {
        onQueue = cb;
        return () => {};
      }) as unknown as typeof mockMnemo.docwatch.onQueue;

      await act(async () => { render(<TitleBar />); });

      const entry = (over: Partial<IngestQueueEntry>): IngestQueueEntry => ({
        vaultId: 'v1', vaultName: 'Dev', targetPath: 'C:\\photos\\alpha',
        fileCount: 100, processed: 12, status: 'active',
        etaSeconds: null, enqueuedAt: new Date().toISOString(),
        ...over,
      });

      await act(async () => {
        onQueue?.({
          kind: 'progress',
          entries: [entry({}), entry({ targetPath: 'C:\\photos\\beta', status: 'waiting', processed: 0 })],
          timestamp: new Date().toISOString(),
        });
      });

      // Label names the FOLDER being ingested; sub carries x/y + who is waiting.
      expect(screen.getByText(/alpha/)).toBeInTheDocument();
      expect(screen.getByText(/12\/100/)).toBeInTheDocument();

      await act(async () => {
        onQueue?.({ kind: 'drained', entries: [], timestamp: new Date().toISOString() });
      });
      expect(screen.queryByText(/12\/100/)).toBeNull();
    });

    // [INGEST-HOLD] Tony, 2026-10-04: the pause was missing during a catch-up of
    // a words-only vault (no embedding, so `busy` never went true). The chip
    // shows while the line runs, and a pause on says the line waits.
    it('the pause chip shows while the folder line runs, and the line says it is paused when a hold is on', async () => {
      const model = mockMnemo.model as unknown as Record<string, unknown>;
      const sharedState = model.embedState;
      const sharedOn = model.onEmbedState;
      let pushState: ((s: unknown) => void) | null = null;
      model.embedState = vi.fn(async () => ({ success: true, data: { busy: false, paused: false, hold: null } }));
      model.onEmbedState = vi.fn((cb: (s: unknown) => void) => { pushState = cb; return () => {}; });
      let onQueue: ((evt: IngestQueueEvent) => void) | null = null;
      mockMnemo.docwatch.onQueue = vi.fn((cb: (evt: IngestQueueEvent) => void) => {
        onQueue = cb;
        return () => {};
      }) as unknown as typeof mockMnemo.docwatch.onQueue;
      try {
        await act(async () => { render(<TitleBar />); });
        expect(screen.queryByTestId('embed-hold-chip')).toBeNull();

        await act(async () => {
          onQueue?.({
            kind: 'started',
            entries: [{
              vaultId: 'v1', vaultName: 'Code', targetPath: 'C:\repo',
              fileCount: 151, processed: 9, status: 'active',
              etaSeconds: null, enqueuedAt: new Date().toISOString(),
            }],
            timestamp: new Date().toISOString(),
          });
        });
        expect(await screen.findByTestId('embed-hold-chip')).toBeInTheDocument();
        expect(screen.queryByTestId('queue-paused')).toBeNull();

        await act(async () => { pushState?.({ busy: false, paused: true, hold: { kind: 'restart' }, carried: false }); });
        expect(screen.getByTestId('queue-paused')).toBeInTheDocument();

        await act(async () => { pushState?.({ busy: false, paused: false, hold: null, carried: false }); });
        await act(async () => { onQueue?.({ kind: 'drained', entries: [], timestamp: new Date().toISOString() }); });
        expect(screen.queryByTestId('embed-hold-chip')).toBeNull();
      } finally {
        model.embedState = sharedState;
        model.onEmbedState = sharedOn;
      }
    });

    it('the pause chip shows while the dev simulator runs a pretend backlog', async () => {
      const { startSimulation, stopSimulation } = await import('../../lib/devWorkSimulator');
      const model = mockMnemo.model as unknown as Record<string, unknown>;
      const sharedState = model.embedState;
      model.embedState = vi.fn(async () => ({ success: true, data: { busy: false, paused: false, hold: null } }));
      try {
        await act(async () => { render(<TitleBar />); });
        expect(screen.queryByTestId('embed-hold-chip')).toBeNull();
        await act(async () => { startSimulation({ files: 50 }); });
        expect(await screen.findByTestId('embed-hold-chip')).toBeInTheDocument();
        await act(async () => { stopSimulation(); });
        expect(screen.queryByTestId('embed-hold-chip')).toBeNull();
      } finally {
        stopSimulation();
        model.embedState = sharedState;
      }
    });

    it('a per-file embed event never overwrites the line while it runs', async () => {
      let onQueue: ((evt: IngestQueueEvent) => void) | null = null;
      let onEvent: ((evt: { type: string; fileName?: string }) => void) | null = null;
      mockMnemo.docwatch.onQueue = vi.fn((cb: (evt: IngestQueueEvent) => void) => {
        onQueue = cb;
        return () => {};
      }) as unknown as typeof mockMnemo.docwatch.onQueue;
      mockMnemo.docwatch.onEvent = vi.fn((cb: (evt: { type: string; fileName?: string }) => void) => {
        onEvent = cb;
        return () => {};
      }) as unknown as typeof mockMnemo.docwatch.onEvent;

      await act(async () => { render(<TitleBar />); });

      await act(async () => {
        onQueue?.({
          kind: 'started',
          entries: [{
            vaultId: 'v1', vaultName: 'Dev', targetPath: 'C:\\photos\\alpha',
            fileCount: 50, processed: 3, status: 'active',
            etaSeconds: null, enqueuedAt: new Date().toISOString(),
          }],
          timestamp: new Date().toISOString(),
        });
        onEvent?.({ type: 'embedding', fileName: 'stray.md' });
      });

      // The line keeps the slot: folder progress stays, the stray file never shows.
      expect(screen.getByText(/3\/50/)).toBeInTheDocument();
      expect(screen.queryByText(/stray\.md/)).toBeNull();
    });
  });
  // ── The closing screen on the AUTO path ─────────────────────────────────────
  //
  // With "always consolidate" remembered there is no modal: the whole pass runs
  // behind the closing screen. It used to show a blinking logo and the word
  // "Saving", so a legitimate multi-minute pass and a hung one looked the same.
  // Field report 2026-09-20: "the app does not close itself any more."
  describe('Closing screen — silent consolidation', () => {
    // 🪤 mockMnemo is shared and clearAllMocks does NOT drop implementations,
    // so anything set here must be put back or it decides later files' results.
    const pristine = {
      getState: mockMnemo.quit.getState.getMockImplementation(),
      runConsolidation: mockMnemo.quit.runConsolidation.getMockImplementation(),
      onProgress: mockMnemo.quit.onProgress.getMockImplementation(),
      setConfig: mockMnemo.quit.setConfig.getMockImplementation(),
    };

    const armAuto = (options: { facts: boolean; dream: boolean }) => {
      mockMnemo.quit.getState.mockResolvedValue({
        success: true, owner: true, pending: 3,
        config: { promptEnabled: true, auto: true, options },
        estimate: { conversations: 3, factsSeconds: 6, dreamSeconds: null },
      });
    };

    afterEach(() => {
      mockMnemo.quit.getState.mockReset();
      mockMnemo.quit.runConsolidation.mockReset();
      mockMnemo.quit.onProgress.mockReset();
      if (pristine.getState) mockMnemo.quit.getState.mockImplementation(pristine.getState);
      else mockMnemo.quit.getState.mockResolvedValue({ success: true, owner: true, pending: 0, config: { promptEnabled: true, auto: false, options: { facts: true, dream: false } }, estimate: { conversations: 0, factsSeconds: 0, dreamSeconds: null } });
      if (pristine.runConsolidation) mockMnemo.quit.runConsolidation.mockImplementation(pristine.runConsolidation);
      else mockMnemo.quit.runConsolidation.mockResolvedValue({ success: true, result: {} });
      if (pristine.onProgress) mockMnemo.quit.onProgress.mockImplementation(pristine.onProgress);
      else mockMnemo.quit.onProgress.mockReturnValue(() => {});
      mockMnemo.quit.setConfig.mockReset();
      if (pristine.setConfig) mockMnemo.quit.setConfig.mockImplementation(pristine.setConfig);
      else mockMnemo.quit.setConfig.mockResolvedValue({ success: true, config: { promptEnabled: true, auto: false, options: { facts: true, dream: false } } });
    });

    const clickClose = async () => {
      const closeBtn = screen.getByTitle(/^(close|fermer)$/i);
      await act(async () => { fireEvent.click(closeBtn); });
    };

    it('names the leg that is running instead of a generic "saving"', async () => {
      armAuto({ facts: true, dream: false });
      // Never settles: this is the state the field report describes.
      mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
      await act(async () => { render(<TitleBar />); });
      await clickClose();

      // The phase line itself, not merely the word: the "always consolidate"
      // checkbox on this screen also says "consolider".
      expect(screen.getByText(/consolidation des faits|consolidating facts/i)).toBeInTheDocument();
    });

    it('the opening leg is derived from what was ticked, not assumed', async () => {
      // Dream only. Reading "consolidating facts" here would be a leg nobody ran.
      armAuto({ facts: false, dream: true });
      mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
      await act(async () => { render(<TitleBar />); });
      await clickClose();

      expect(screen.getByText(/rêve en cours|dreaming/i)).toBeInTheDocument();
      expect(screen.queryByText(/consolidation des faits|consolidating facts/i)).toBeNull();
    });

    it('offers a way out, and pressing it asks the engine to stop', async () => {
      armAuto({ facts: true, dream: false });
      mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
      await act(async () => { render(<TitleBar />); });
      await clickClose();

      const stopBtn = screen.getByRole('button', { name: /fermer maintenant|close now/i });
      await act(async () => { fireEvent.click(stopBtn); });
      expect(mockMnemo.quit.abort).toHaveBeenCalledWith(true);
    });

    it('offers nothing to stop when nothing was ticked', async () => {
      // No leg runs, so a button would be a control with nothing behind it.
      armAuto({ facts: false, dream: false });
      await act(async () => { render(<TitleBar />); });
      await clickClose();

      expect(screen.queryByRole('button', { name: /fermer maintenant|close now/i })).toBeNull();
    });

    it("shows the engine's own steps, so a dream can be seen working", async () => {
      armAuto({ facts: true, dream: true });
      mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
      let push: ((p: unknown) => void) | null = null;
      mockMnemo.quit.onProgress.mockImplementation((cb: (p: unknown) => void) => {
        push = cb;
        return () => { push = null; };
      });
      await act(async () => { render(<TitleBar />); });
      await clickClose();

      const send = push as ((p: unknown) => void) | null;
      expect(send).not.toBeNull();
      await act(async () => {
        send!({ phase: 'dream', lines: ['octave-vec — notes…', 'octave-vec — notes: 20 chronicle(s)'] });
      });
      expect(screen.getByText(/octave-vec — notes: 20 chronicle/)).toBeInTheDocument();
    });

    it('keeps only the tail, never a DOM node per line of a long dream', async () => {
      armAuto({ facts: true, dream: true });
      mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
      let push: ((p: unknown) => void) | null = null;
      mockMnemo.quit.onProgress.mockImplementation((cb: (p: unknown) => void) => {
        push = cb;
        return () => { push = null; };
      });
      await act(async () => { render(<TitleBar />); });
      await clickClose();

      const send = push as ((p: unknown) => void) | null;
      await act(async () => {
        send!({ phase: 'dream', lines: Array.from({ length: 40 }, (_, i) => `step ${i}`) });
      });
      expect(screen.getByText('step 39')).toBeInTheDocument();
      expect(screen.queryByText('step 0')).toBeNull();
    });

    it('runs a clock, because the dream goes silent for half a minute at a time', async () => {
      vi.useFakeTimers();
      try {
        armAuto({ facts: true, dream: true });
        mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
        await act(async () => { render(<TitleBar />); });
        await clickClose();

        expect(screen.getByText('00:00')).toBeInTheDocument();
        // The stretch measured on the field log: not one line emitted, and the
        // screen still has to say that something is happening.
        await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
        expect(screen.getByText('00:31')).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    // Field 2026-09-23: the counter froze at 2/59 and read as a hang. It was
    // not: AUTO pins the LOCAL route so it never spends credits on the way out,
    // and the third conversation was waiting on a 2B model loading from disk.
    // The counter cannot move during that, so the line has to say it.
    it('says it is loading the model instead of claiming to consolidate', async () => {
      armAuto({ facts: true, dream: false });
      mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
      let push: ((p: unknown) => void) | null = null;
      mockMnemo.quit.onProgress.mockImplementation((cb: (p: unknown) => void) => {
        push = cb;
        return () => { push = null; };
      });
      await act(async () => { render(<TitleBar />); });
      await clickClose();

      const send = push as ((p: unknown) => void) | null;
      await act(async () => { send!({ phase: 'facts', stage: 'model_load', detail: 'qwen35-2b-q4' }); });
      expect(screen.getByText(/chargement du modèle|loading the local model/i)).toBeInTheDocument();
      expect(screen.queryByText(/consolidation des faits|consolidating facts/i)).toBeNull();
    });

    // `quit.setConfig` had exactly one caller, inside the modal, and the modal
    // stops appearing once auto is on. Ticking "always" was a one-way door.
    it('offers the way back out of AUTO, which had no other exit', async () => {
      armAuto({ facts: true, dream: true });
      mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
      await act(async () => { render(<TitleBar />); });
      await clickClose();

      const box = screen.getByRole('checkbox');
      expect(box).toBeChecked();
      await act(async () => { fireEvent.click(box); });

      expect(mockMnemo.quit.setConfig).toHaveBeenCalledWith(
        expect.objectContaining({ auto: false, options: { facts: true, dream: true } }),
      );
    });

    it('never re-arms AUTO from here, and keeps the work that was chosen', async () => {
      armAuto({ facts: false, dream: true });
      mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
      await act(async () => { render(<TitleBar />); });
      await clickClose();

      const box = screen.getByRole('checkbox');
      await act(async () => { fireEvent.click(box); });
      // A second press must not write `auto: true` back: this control only ever
      // goes one way, and the options are the human's, not a default.
      await act(async () => { fireEvent.click(box); });

      expect(mockMnemo.quit.setConfig).toHaveBeenCalledTimes(1);
      expect(mockMnemo.quit.setConfig).toHaveBeenCalledWith(
        expect.objectContaining({ auto: false, options: { facts: false, dream: true } }),
      );
    });

    it('closes the window even if the pass never comes back', async () => {
      vi.useFakeTimers();
      try {
        armAuto({ facts: true, dream: false });
        mockMnemo.quit.runConsolidation.mockReturnValue(new Promise(() => {}));
        await act(async () => { render(<TitleBar />); });
        await clickClose();

        expect(mockMnemo.window.close).not.toHaveBeenCalled();
        // The ceiling is generous on purpose; what matters is that it exists.
        await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000 + 1_000); });
        expect(mockMnemo.window.close).toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
