// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Regression tests from the cold review of doc 215 (2026-11-10).
 * Each one was a verification probe that was red before its fix.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import DubWidget from '../DubWidget';
import type { DubJobState, DubLineState } from '../../../../../shared/types/dub/dubJob';

vi.mock('../WidgetShell', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
const props = {} as ComponentProps<typeof DubWidget>;
type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.dub as unknown as Record<'status' | 'pickVideo' | 'list' | 'get' | 'start' | 'render' | 'editLine' | 'respeak' | 'cancel' | 'reveal' | 'onJob', Fn>;
const ready = { supported: true, ffmpeg: true, qwen3: true, whisper: true, ownVoice: true, clones: ['irina'], targets: ['es', 'fr'], localModel: 'lfm-8b', running: null as string | null };

const lineOf = (over: Partial<DubLineState> = {}): DubLineState => ({
  index: 0, start: 0, end: 2, slotEnd: 3.9, text: 'Bonjour.', translation: 'Hola.', edited: false, shortened: false,
  clip: { file: 'C:/d/clips/0000.wav', seconds: 1 }, fit: 'fits', tempo: 1, ...over,
});
const jobOf = (over: Partial<DubJobState> = {}): DubJobState => ({
  id: 'd1', dir: 'C:/d', video: 'C:/v/film.mp4', title: 'film', createdAt: 1, updatedAt: 2,
  request: { video: 'C:/v/film.mp4', target: 'es', voice: { kind: 'own' }, model: { route: 'local' }, maxTempo: 1.25 },
  phase: 'done', running: false, waitingForVoice: false, error: null, progress: null, mediaS: 10, language: 'fr',
  lines: [lineOf()], tooLong: [], unmeasured: [], output: null, ...over,
});
const row = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, title, video: `C:/v/${title}.mp4`, target: 'es', phase: 'review', running: false, lines: 1, tooLong: 1, updatedAt: 2, output: null, ...over });

describe('PROBE doc 215, the window', () => {
  it('W1 a second dub can be started once the first one is finished, without closing the window', async () => {
    let push: ((s: DubJobState) => void) | null = null;
    api().onJob.mockImplementationOnce((cb: (s: DubJobState) => void) => { push = cb; return () => {}; });
    // main's truth: nothing runs, then the started dub runs, then nothing runs again.
    let running: string | null = null;
    api().status.mockImplementation(async () => ({ success: true, data: { ...ready, running } }));
    api().list.mockResolvedValue({ success: true, data: [] });
    api().pickVideo.mockResolvedValue({ success: true, data: 'C:/v/film.mp4' });
    api().get.mockImplementation(async () => ({ success: true, data: running ? jobOf({ phase: 'audio', running: true, lines: null }) : jobOf({ phase: 'done', running: false, updatedAt: 9 }) }));
    api().start.mockImplementationOnce(async () => { running = 'd1'; return { success: true, data: jobOf({ phase: 'audio', running: true, lines: null }) }; });
    render(<DubWidget {...props} />);
    fireEvent.click(await screen.findByText('Choose a video'));
    await screen.findByText('film.mp4');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Dub' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Dub' }));
    await waitFor(() => expect(api().start).toHaveBeenCalled());
    await screen.findByRole('button', { name: 'Cancel' });
    // The dub finishes: main pushes the final state, and nothing runs any more.
    running = null;
    push!(jobOf({ phase: 'done', running: false, updatedAt: 9 }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull());
    fireEvent.click(screen.getByText('Choose a video'));
    await screen.findByText('film.mp4');
    await new Promise((r) => setTimeout(r, 300));
    const dub = screen.getByRole('button', { name: 'Dub' }) as HTMLButtonElement;
    console.log('[W1] status calls:', api().status.mock.calls.length, '| "Dub" disabled after the first dub finished:', dub.disabled);
    expect(dub.disabled).toBe(false);
  });

  it('W2 the "export anyway" box ticked for one dub is not already ticked on another dub', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().list.mockResolvedValue({ success: true, data: [row('d1', 'film'), row('d2', 'autre')] });
    api().get.mockImplementation(async ({ id }: { id: string }) => ({ success: true, data: jobOf({ id, title: id === 'd1' ? 'film' : 'autre', phase: 'review', tooLong: [0], lines: [lineOf({ fit: 'too-long' })] }) }));
    render(<DubWidget {...props} />);
    const box1 = await screen.findByLabelText(/Export anyway: 1 line/) as HTMLInputElement;
    fireEvent.click(box1);
    await waitFor(() => expect(box1.checked).toBe(true));
    fireEvent.click(screen.getByText('autre'));
    await waitFor(() => expect(api().get).toHaveBeenCalledWith({ id: 'd2' }));
    await screen.findByRole('heading', { name: /autre/ });
    const box2 = screen.getByLabelText(/Export anyway: 1 line/) as HTMLInputElement;
    const make = screen.getByRole('button', { name: 'Make the video' }) as HTMLButtonElement;
    console.log('[W2] on the second dub, box already ticked:', box2.checked, '| "Make the video" enabled:', !make.disabled);
    expect(box2.checked).toBe(false);
  });

  it('W3 after the person corrected the only too-long line, the window lets them voice it without ticking "export anyway"', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().list.mockResolvedValue({ success: true, data: [row('d1', 'film')] });
    // What main answers after editLine since the fix (probe P3): the clip is gone and the line left the too-long list.
    api().get.mockResolvedValue({ success: true, data: jobOf({ phase: 'review', tooLong: [], lines: [lineOf({ translation: 'Hola.', edited: true, clip: null, fit: null, tempo: null })] }) });
    render(<DubWidget {...props} />);
    const make = await screen.findByRole('button', { name: 'Make the video' }) as HTMLButtonElement;
    console.log('[W3] corrected line, no clip yet. "Make the video" disabled:', make.disabled, '| text shown:', screen.queryByText(/still too long/) ? 'still too long' : 'other');
    expect(make.disabled).toBe(false);
  });

  it('W4 a dub with both too-long lines and lines without voice says both in the box the person ticks', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().list.mockResolvedValue({ success: true, data: [row('d1', 'film')] });
    api().get.mockResolvedValue({ success: true, data: jobOf({ phase: 'review', tooLong: [0], unmeasured: [1], lines: [lineOf({ fit: 'too-long' }), lineOf({ index: 1, translation: null, clip: null, fit: null, tempo: null })] }) });
    render(<DubWidget {...props} />);
    await screen.findByRole('button', { name: 'Make the video' });
    const labels = [...document.querySelectorAll('label.dub-consent')].map((l) => l.textContent);
    console.log('[W4] box label(s):', JSON.stringify(labels));
    expect(labels.join(' ')).toMatch(/keep the original sound/);
  });
});
