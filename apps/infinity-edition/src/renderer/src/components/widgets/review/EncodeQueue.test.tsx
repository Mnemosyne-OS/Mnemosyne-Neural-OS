// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';
import { EncodeQueuePanel } from './EncodeQueuePanel';
import EncodeQueueWidget from '../EncodeQueueWidget';
import { EncodeDialog } from './EncodeDialog';
import { formatDuration, parseTargetMB, queueParts, type PanelJob } from './reviewPanelModel';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));

/** The English strings, as `useI18n` would give them. */
function t(key: string, params: Record<string, string | number> = {}): string {
  const v = key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), en);
  if (typeof v !== 'string') return key;
  return v.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k] ?? `{{${k}}}`));
}

type Fn = ReturnType<typeof vi.fn>;
const q = window.mnemo.encodeQueue as unknown as { list: Fn; plan: Fn; add: Fn; cancel: Fn; clear: Fn; onChanged: Fn };
const MB = 1_048_576;
const job = (over: Partial<PanelJob>): PanelJob => ({
  id: 'ej_1', reviewId: 'rv_000000000000000a', title: 'Masterclass FR', source: 'C:\\out\\m.mp4', targetMB: 8, maxHeight: null,
  createdAt: 1, state: 'queued', attempt: 0, ...over,
});

describe('the queue model (doc 196 §20)', () => {
  it('reads lengths, sizes typed by a person, and the three parts of the queue', () => {
    expect(formatDuration(42)).toBe('0:42');
    expect(formatDuration(185)).toBe('3:05');
    expect(formatDuration(3723)).toBe('1:02:03');
    expect(parseTargetMB('7,5')).toBe(7.5);
    expect(parseTargetMB(' 16 ')).toBe(16);
    for (const bad of ['', '0', 'abc', '5000']) expect(parseTargetMB(bad)).toBeNull();
    const parts = queueParts([
      job({ id: 'a', state: 'done', finishedAt: 5 }), job({ id: 'b', state: 'queued', createdAt: 9 }),
      job({ id: 'c', state: 'running' }), job({ id: 'd', state: 'queued', createdAt: 2 }), job({ id: 'e', state: 'failed', finishedAt: 8 }),
    ]);
    expect(parts.running?.id).toBe('c');
    expect(parts.waiting.map((j) => j.id)).toEqual(['d', 'b']);
    expect(parts.finished.map((j) => j.id)).toEqual(['e', 'a']);
  });
});

describe('EncodeQueuePanel', () => {
  let push: ((e: { jobs: PanelJob[]; ffmpeg: string }) => void) | null = null;
  beforeEach(() => {
    q.list.mockReset();
    q.cancel.mockReset().mockResolvedValue({ success: true });
    q.clear.mockReset().mockResolvedValue({ success: true, data: { removed: 1 } });
    q.onChanged.mockReset().mockImplementation((cb: typeof push) => { push = cb; return () => {}; });
  });

  it('shows the running copy: how far, the time left measured by main, its speed; Stop asks main', async () => {
    q.list.mockResolvedValueOnce({ success: true, data: { ffmpeg: 'ready', jobs: [
      job({ id: 'ej_run', state: 'running', attempt: 2, progress: 0.42, etaSeconds: 83, speed: 4.5, encoder: 'h264_nvenc', plan: { videoKbps: 900, audioKbps: 64, height: 540 } }),
    ] } });
    render(<EncodeQueuePanel t={t} lang="en" />);
    const bar = await screen.findByRole('progressbar', { name: 'Encoding of “Masterclass FR”' });
    expect(bar.getAttribute('aria-valuenow')).toBe('42');
    expect(screen.getByText('1:23 left')).toBeTruthy();
    expect(screen.getByText('4.5× real time')).toBeTruthy();
    expect(screen.getByText('try 2/3')).toBeTruthy();
    expect(screen.getByText('540p · h264_nvenc')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(q.cancel).toHaveBeenCalledWith({ id: 'ej_run' }));
  });

  it('before main measured anything, it says so: never a guessed time', async () => {
    q.list.mockResolvedValueOnce({ success: true, data: { ffmpeg: 'ready', jobs: [job({ state: 'running', progress: 0.01 })] } });
    render(<EncodeQueuePanel t={t} lang="en" />);
    expect(await screen.findByText('time left: measuring')).toBeTruthy();
    expect(screen.queryByText(/ left$/)).toBeNull();
  });

  it('follows main\'s pushes: a job that finishes shows its real size; one over the size SAYS it', async () => {
    q.list.mockResolvedValueOnce({ success: true, data: { ffmpeg: 'ready', jobs: [job({ state: 'running', progress: 0.5 })] } });
    render(<EncodeQueuePanel t={t} lang="en" />);
    await screen.findByRole('progressbar');
    act(() => push?.({ ffmpeg: 'ready', jobs: [
      job({ id: 'ok', state: 'done', bytes: 7.6 * MB, out: 'C:\\out\\m-8mb.mp4', finishedAt: 3 }),
      job({ id: 'big', title: 'Short', state: 'done', bytes: 9.2 * MB, over: true, attempt: 3, out: 'C:\\out\\s-8mb.mp4', finishedAt: 2 }),
      job({ id: 'tiny', title: 'Long', state: 'failed', error: 'TOO_SMALL', minMB: 10, finishedAt: 1 }),
    ] }));
    expect(screen.queryByRole('progressbar')).toBeNull();
    const done = document.querySelector('[data-job="ok"]') as HTMLElement;
    expect(within(done).getByText(/\(asked: under 8 MB\)$/)).toBeTruthy();
    const over = document.querySelector('[data-job="big"]') as HTMLElement;
    expect(within(over).getByText(/over the 8 MB asked, after 3 tries$/).className).toContain('rv-warn');
    expect(screen.getByText('Too small: at least 10 MB')).toBeTruthy();
  });

  it('a finished copy opens its folder and goes on the clipboard by its recorded path', async () => {
    const review = window.mnemo.review as unknown as { showFile: Fn; copyFile: Fn };
    review.showFile.mockReset().mockResolvedValue({ success: true });
    review.copyFile.mockReset().mockResolvedValue({ success: true, data: 'file' });
    q.list.mockResolvedValueOnce({ success: true, data: { ffmpeg: 'ready', jobs: [job({ id: 'ok', state: 'done', bytes: MB, out: 'C:\\out\\m-8mb.mp4', finishedAt: 3 })] } });
    render(<EncodeQueuePanel t={t} lang="en" />);
    await waitFor(() => expect(document.querySelector('[data-job="ok"]')).not.toBeNull());
    const done = document.querySelector('[data-job="ok"]') as HTMLElement;
    fireEvent.click(within(done).getByRole('button', { name: /^Opens the folder/ }));
    await waitFor(() => expect(review.showFile).toHaveBeenCalledWith({ id: 'rv_000000000000000a', copy: 'C:\\out\\m-8mb.mp4' }));
    fireEvent.click(within(done).getByRole('button', { name: /^Copy the video/ }));
    await waitFor(() => expect(review.copyFile).toHaveBeenCalledWith({ id: 'rv_000000000000000a', copy: 'C:\\out\\m-8mb.mp4' }));
    expect(await screen.findByText('Video copied: Ctrl+V pastes it')).toBeTruthy();
  });

  it('a finished copy that only got its path on the clipboard says so', async () => {
    const review = window.mnemo.review as unknown as { copyFile: Fn };
    review.copyFile.mockReset().mockResolvedValue({ success: true, data: 'path' });
    q.list.mockResolvedValueOnce({ success: true, data: { ffmpeg: 'ready', jobs: [job({ id: 'ok', state: 'done', bytes: MB, out: 'C:\\out\\m-8mb.mp4', finishedAt: 3 })] } });
    render(<EncodeQueuePanel t={t} lang="en" />);
    await waitFor(() => expect(document.querySelector('[data-job="ok"]')).not.toBeNull());
    fireEvent.click(within(document.querySelector('[data-job="ok"]') as HTMLElement).getByRole('button', { name: /^Copy the video/ }));
    expect(await screen.findByText('Path copied: the video itself could not be')).toBeTruthy();
  });

  it('closing the panel lets go of main\u2019s pushes', async () => {
    const off = vi.fn();
    q.onChanged.mockReset().mockImplementation(() => off);
    q.list.mockResolvedValueOnce({ success: true, data: { ffmpeg: 'ready', jobs: [] } });
    const { unmount } = render(<EncodeQueuePanel t={t} lang="en" />);
    await screen.findByText(/^No encoding/);
    unmount();
    expect(off).toHaveBeenCalled();
  });

  it('waiting jobs can be removed; Clear finished asks main', async () => {
    q.list.mockResolvedValueOnce({ success: true, data: { ffmpeg: 'ready', jobs: [job({ id: 'w' }), job({ id: 'f', state: 'cancelled', finishedAt: 1 })] } });
    render(<EncodeQueuePanel t={t} lang="en" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(q.cancel).toHaveBeenCalledWith({ id: 'w' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear finished' }));
    await waitFor(() => expect(q.clear).toHaveBeenCalled());
  });

  it('without ffmpeg it says where to get it; an unreadable queue says so and retries', async () => {
    q.list.mockResolvedValueOnce({ success: false, error: 'EACCES' }).mockResolvedValueOnce({ success: true, data: { ffmpeg: 'missing', jobs: [] } });
    render(<EncodeQueuePanel t={t} lang="en" />);
    expect((await screen.findByRole('alert')).textContent).toContain('Queue unreadable: EACCES');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'Open Settings › Video' })).toBeTruthy();
  });
});

describe('EncodeDialog', () => {
  const review = { id: 'rv_000000000000000a', title: 'Masterclass FR' };
  const PLAN = { seconds: 176, width: 1920, height: 1080, sourceBytes: 120 * MB, plan: { videoKbps: 420, audioKbps: 64, height: 540 } };
  beforeEach(() => {
    q.list.mockReset().mockResolvedValue({ success: true, data: { ffmpeg: 'ready', jobs: [] } });
    q.plan.mockReset().mockResolvedValue({ success: true, data: PLAN });
    q.add.mockReset().mockResolvedValue({ success: true, data: { job: job({}), reused: false } });
  });

  it('a preset sets the size; main\'s plan is read for it and shown; Add queues the review\'s film', async () => {
    const onQueued = vi.fn();
    render(<EncodeDialog review={review} t={t} lang="en" onClose={vi.fn()} onQueued={onQueued} />);
    fireEvent.click(await screen.findByRole('button', { name: '8 MB' }));
    await waitFor(() => expect(q.plan).toHaveBeenLastCalledWith({ reviewId: review.id, targetMB: 8, maxHeight: null }));
    expect(await screen.findByText(/Copy: 540p, picture 420 kbit\/s, sound 64 kbit\/s/)).toBeTruthy();
    expect(screen.getByText(/Film: 2:56, 1080p/)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '720' } });
    await waitFor(() => expect(q.plan).toHaveBeenLastCalledWith({ reviewId: review.id, targetMB: 8, maxHeight: 720 }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to the queue' }));
    await waitFor(() => expect(q.add).toHaveBeenCalledWith({ reviewId: review.id, targetMB: 8, maxHeight: 720 }));
    expect(onQueued).toHaveBeenCalledWith(false);
  });

  it('a size too small says the smallest that works, and Add stays off', async () => {
    q.plan.mockResolvedValue({ success: false, error: 'TOO_SMALL', minMB: 3 });
    render(<EncodeDialog review={review} t={t} lang="en" onClose={vi.fn()} onQueued={vi.fn()} />);
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: '1' } });
    expect(await screen.findByText('Too small for this film: at least 3 MB.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add to the queue' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a film already under the size is said so and cannot be queued (D1: a "lighter" copy never weighs more); nonsense in the field asks for a size', async () => {
    q.plan.mockResolvedValue({ success: true, data: { ...PLAN, sourceBytes: 5 * MB } });
    render(<EncodeDialog review={review} t={t} lang="en" onClose={vi.fn()} onQueued={vi.fn()} />);
    expect(await screen.findByText(/The film is already under this size: nothing to make lighter\./)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add to the queue' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'big' } });
    expect(await screen.findByText('A size from 1 to 4000 MB.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add to the queue' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a plan main could not read keeps Add off, and a refusal of main is said in words', async () => {
    q.plan.mockResolvedValueOnce({ success: false, error: 'BAD_SOURCE' });
    render(<EncodeDialog review={review} t={t} lang="en" onClose={vi.fn()} onQueued={vi.fn()} />);
    expect(await screen.findByText('Plan not read: BAD_SOURCE')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Add to the queue' }) as HTMLButtonElement).disabled).toBe(true);
    q.plan.mockResolvedValue({ success: true, data: PLAN });
    q.add.mockResolvedValueOnce({ success: false, error: 'ALREADY_UNDER' });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '25' } });
    await screen.findByText(/Copy: 540p/);
    fireEvent.click(screen.getByRole('button', { name: 'Add to the queue' }));
    expect(await screen.findByText('Not queued: the film is already under this size')).toBeTruthy();
  });

  it('a queue that cannot be read is said, never an empty dialog', async () => {
    q.list.mockResolvedValue({ success: false, error: 'EACCES' });
    render(<EncodeDialog review={review} t={t} lang="en" onClose={vi.fn()} onQueued={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toBe('Queue unreadable: EACCES');
  });

  it('a ceiling the film is already under goes back to automatic (D11)', async () => {
    render(<EncodeDialog review={review} t={t} lang="en" onClose={vi.fn()} onQueued={vi.fn()} />);
    const select = await screen.findByRole('combobox');
    // While the plan is asked, every height is offered; 1080 is the film's own.
    fireEvent.change(select, { target: { value: '1080' } });
    await waitFor(() => expect((select as HTMLSelectElement).value).toBe(''));
    expect(screen.queryByRole('option', { name: '1080p' })).toBeNull();
    await waitFor(() => expect(q.plan).toHaveBeenLastCalledWith({ reviewId: review.id, targetMB: 16, maxHeight: null }));
  });

  it('without ffmpeg there is nothing to add: it says where ffmpeg is installed', async () => {
    q.list.mockResolvedValue({ success: true, data: { ffmpeg: 'missing', jobs: [] } });
    render(<EncodeDialog review={review} t={t} lang="en" onClose={vi.fn()} onQueued={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'Open Settings › Video' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add to the queue' })).toBeNull();
    expect(q.plan).not.toHaveBeenCalled();
  });
});

describe('EncodeQueueWidget (its own board window)', () => {
  it('shows the same queue under its own title', async () => {
    q.list.mockReset().mockResolvedValue({ success: true, data: { ffmpeg: 'ready', jobs: [job({ state: 'running', progress: 0.3 })] } });
    q.onChanged.mockReset().mockImplementation(() => () => {});
    render(<EncodeQueueWidget {...({} as ComponentProps<typeof EncodeQueueWidget>)} />);
    expect(screen.getByTestId('shell').getAttribute('data-title')).toBe('ENCODING QUEUE');
    expect(await screen.findByRole('progressbar', { name: 'Encoding of “Masterclass FR”' })).toBeTruthy();
  });
});
