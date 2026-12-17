// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Settings > Video > « 3D objects from a video » (doc 163 lot 1): the states
 * the person sees, and the numbers main measured, never one it did not.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import en from '../../../../i18n/locales/en.json';
import SplatSection from './SplatSection';
import { clock, errorKey, stepNumber, stepsFor, trainPct, trainTiming } from './splatSectionModel';

const base = { supported: true, unsupportedReason: null, installed: false, version: 'COLMAP 4.2.1 · Brush 0.3.0', flavor: null, wantFlavor: 'cuda' as const, downloadBytes: 573_457_974, downloading: false, ffmpegInstalled: true, job: null };
const view = (patch: Partial<SplatJobView>): SplatJobView => ({
  id: 'j1', video: 'C:\\Users\\x\\boots.mp4', quality: 'preview', scope: 'scene', framesMatted: null, matteTotal: null, placer: null, blurRead: null, redoOf: null, trainStepAt: null, step: 'train', startedAt: 1_000, stepStartedAt: 1_000,
  framesTotal: 847, framesKept: 85, posesPlaced: 85, coverageDeg: 335, trainStep: null, trainSteps: 7000, cuda: true,
  outDir: 'C:\\out', error: null, source: 'video', framesSeen: null, colmap: null, liveStep: null, ...patch,
});
const status = (data: object) => vi.mocked(window.mnemo.splat.status).mockResolvedValue({ success: true, data: { ...base, ...data } } as never);

beforeEach(() => { vi.mocked(window.mnemo.splat.status).mockReset(); });

describe('the screen model', () => {
  it('the train bar is the step Brush last wrote, and no bar before it wrote one', () => {
    expect(trainPct({ trainStep: null, trainSteps: 7000 })).toBeNull();
    expect(trainPct({ trainStep: 1400, trainSteps: 7000 })).toBe(20);
    expect(trainPct({ trainStep: 9000, trainSteps: 7000 })).toBe(100);
  });

  it('steps are numbered in their order; a clock reads minutes then hours', () => {
    expect(stepNumber('frames')).toBe(1);
    expect(stepNumber('train')).toBe(4);
    expect(stepNumber('done')).toBeNull();
    // The object alone runs one more step, the matte, before the building.
    expect(stepNumber('matte')).toBeNull();
    expect(stepNumber('matte', 'object')).toBe(4);
    expect(stepNumber('train', 'object')).toBe(5);
    expect(stepsFor('object')).toHaveLength(5);
    expect(stepsFor('scene')).toHaveLength(4);
    expect(clock(247_000)).toBe('4:07');
    expect(clock(3_750_000)).toBe('1:02:30');
  });

  it('the train timing: how long ago Brush last wrote, and the time left at the measured pace', () => {
    // Step began at 0; 18 000 of 30 000 measured at 18 min; now 19 min.
    const v = { trainStep: 18_000, trainStepAt: 18 * 60_000, trainSteps: 30_000, stepStartedAt: 0 };
    expect(trainTiming(v, 19 * 60_000)).toEqual({ sinceMs: 60_000, leftMs: 12 * 60_000 - 60_000 });
    // Before Brush's first file: how long it has waited, no time left (no pace yet).
    expect(trainTiming({ ...v, trainStep: 0, trainStepAt: 0 }, 30_000)).toEqual({ sinceMs: 30_000, leftMs: null });
    // Past what the pace said: no left time, never a negative one.
    expect(trainTiming(v, 40 * 60_000)!.leftMs).toBeNull();
    // Not measured at all: nothing to say.
    expect(trainTiming({ ...v, trainStepAt: null }, 1)).toBeNull();
  });

  it('an error keeps what main counted; an unknown code is shown as it came', () => {
    expect(errorKey('POSES_FAILED: 12/85')).toEqual({ key: 'video.splat.err.poses', detail: '12/85' });
    expect(errorKey('POSES_FAILED (matching): out of memory')).toEqual({ key: 'video.splat.err.poses', detail: 'out of memory' });
    expect(errorKey('SOMETHING_NEW: x')).toBeNull();
    expect(errorKey('MATTE_FAILED: 41/90 f00084.jpg: ONNX session failed')).toEqual({ key: 'video.splat.err.matte', detail: '41/90 f00084.jpg: ONNX session failed' });
    expect(errorKey('MATTE_NOT_INSTALLED')?.key).toBe('video.splat.err.matteMissing');
    expect(errorKey('THEIA_ENGINE_REQUIRED')?.key).toBe('video.splat.err.theiaEngine');
  });
});

describe('SplatSection', () => {
  it('not installed: the download button says the size, in the unit of the progress line under it', async () => {
    status({});
    render(<SplatSection ffmpegInstalled />);
    await waitFor(() => expect(screen.getByRole('button', { name: /546.9 MB/ })).toBeTruthy());
    expect(screen.getByText(en.video.splat.willCuda)).toBeTruthy();
  });

  it('unsupported: the reason main gave, and no install button that would fail', async () => {
    status({ supported: false, unsupportedReason: 'ffmpegNoMac', wantFlavor: null, downloadBytes: null });
    render(<SplatSection ffmpegInstalled={false} />);
    await waitFor(() => expect(screen.getByText(en.video.splat.unsupportedWhy.ffmpegNoMac)).toBeTruthy());
    expect(screen.queryByRole('button', { name: /MB|\?/ })).toBeNull();
  });

  it('unsupported with no reason (a main older than the reasons): the general sentence', async () => {
    status({ supported: false, unsupportedReason: null, wantFlavor: null, downloadBytes: null });
    render(<SplatSection ffmpegInstalled />);
    await waitFor(() => expect(screen.getByText(en.video.splat.unsupported)).toBeTruthy());
  });

  it('unreadable state: said, with a way to ask again', async () => {
    vi.mocked(window.mnemo.splat.status).mockResolvedValue({ success: false, error: 'boom' } as never);
    render(<SplatSection ffmpegInstalled />);
    await waitFor(() => expect(screen.getByText(en.video.splat.loadError)).toBeTruthy());
    expect(screen.getByRole('button', { name: en.video.retry })).toBeTruthy();
  });

  it('installed without ffmpeg: says to get ffmpeg first', async () => {
    status({ installed: true, flavor: 'cuda', ffmpegInstalled: false });
    render(<SplatSection ffmpegInstalled={false} />);
    await waitFor(() => expect(screen.getByText(en.video.splat.needFfmpeg)).toBeTruthy());
    // 2026-11-14 (settings-toggle-10px): what to do first is read, so it is
    // the shared Settings sub-line (12 px), not 10.5 px muted.
    expect(screen.getByText(en.video.splat.needFfmpeg).style.fontSize).toBe('12px');
  });

  it('installed and idle: no video is picked here (the Objets 3D app does it), the title is the versions once', async () => {
    status({ installed: true, flavor: 'cuda' });
    render(<SplatSection ffmpegInstalled />);
    await waitFor(() => expect(screen.getByText('COLMAP 4.2.1 · Brush 0.3.0')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /video/i })).toBeNull();
  });

  it('a training job: its measured counts, and no bar before Brush wrote a file', async () => {
    status({ installed: true, flavor: 'cuda', job: view({}) });
    render(<SplatSection ffmpegInstalled />);
    await waitFor(() => expect(screen.getByTestId('splat-job')).toBeTruthy());
    expect(screen.getByText('85 frames kept of 847')).toBeTruthy();
    expect(screen.getByText('335° filmed around')).toBeTruthy();
    expect(screen.getByText(en.video.splat.trainWaiting)).toBeTruthy();
  });

  it('paused on a short arc: says the degrees, and « continue anyway » asks main', async () => {
    status({ installed: true, flavor: 'cuda', job: view({ step: 'needsConfirm', coverageDeg: 125, trainStep: null }) });
    render(<SplatSection ffmpegInstalled />);
    await waitFor(() => expect(screen.getByText(/125° filmed around the object/)).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: en.video.splat.continue }));
    await waitFor(() => expect(window.mnemo.splat.continueJob).toHaveBeenCalledWith('j1'));
  });

  it('a job cutting out the object: its step in words, the count, a running clock and a stop button', async () => {
    status({ installed: true, flavor: 'cuda', job: view({ scope: 'object', step: 'matte', framesMatted: 40, matteTotal: 100, trainStep: null }) });
    render(<SplatSection ffmpegInstalled />);
    await waitFor(() => expect(screen.getByText(`Step 4 of 5: ${en.video.splat.step.matte}`)).toBeTruthy());
    expect(screen.getByText('40 of 100 frames cut out')).toBeTruthy();
    expect(screen.getByRole('button', { name: en.video.splat.cancel })).toBeTruthy();
  });

  it('a long build says when Brush last wrote and the time left, so a quiet bar does not read as stuck', async () => {
    const now = Date.now();
    status({ installed: true, flavor: 'cuda', job: view({ step: 'train', stepStartedAt: now - 19 * 60_000, trainStep: 18_000, trainStepAt: now - 60_000, trainSteps: 30_000 }) });
    render(<SplatSection ffmpegInstalled />);
    await waitFor(() => expect(screen.getByText(/Step 18000 of 30000/)).toBeTruthy());
    expect(screen.getByText(/last measured 1:0\d ago/)).toBeTruthy();
    expect(screen.getByText(/about 1[01]:\d\d left/)).toBeTruthy();
  });

  it('a failed job names the count main measured', async () => {
    status({ installed: true, flavor: 'cuda', job: view({ step: 'failed', error: 'POSES_FAILED: 12/85' }) });
    render(<SplatSection ffmpegInstalled />);
    await waitFor(() => expect(screen.getByText(/COLMAP placed too few frames \(12\/85\)/)).toBeTruthy());
  });
});
