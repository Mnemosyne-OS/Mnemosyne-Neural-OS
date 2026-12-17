// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DubWidget.test.tsx — the dubbing window and its model (doc 215 lot 3).
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import DubWidget from '../DubWidget';
import { clock, errorKey, lineBadge, progressText, sourceSegment, stepStates } from './dubModel';
import type { DubJobState, DubLineState } from '../../../../../shared/types/dub/dubJob';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));
const props = {} as ComponentProps<typeof DubWidget>;

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.dub as unknown as Record<'status' | 'pickVideo' | 'list' | 'get' | 'start' | 'render' | 'editLine' | 'respeak' | 'cancel' | 'reveal' | 'onJob', Fn>;

const ready = { supported: true, ffmpeg: true, qwen3: true, whisper: true, ownVoice: true, clones: ['irina'], targets: ['es', 'fr'], localModel: 'lfm-8b', running: null };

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

describe('dubModel', () => {
  it('marks the steps done, current and to come; shortening only when it ran', () => {
    const s = stepStates({ phase: 'voice', lines: [lineOf()], output: null });
    expect(s.map((x) => x.step)).not.toContain('shorten');
    expect(s.find((x) => x.step === 'translate')?.state).toBe('done');
    expect(s.find((x) => x.step === 'voice')?.state).toBe('current');
    expect(s.find((x) => x.step === 'mix')?.state).toBe('todo');
    expect(stepStates({ phase: 'review', lines: [lineOf({ shortened: true })], output: null }).map((x) => x.step)).toContain('shorten');
    expect(stepStates({ phase: 'done', lines: [], output: null }).every((x) => x.state === 'done')).toBe(true);
    expect(stepStates({ phase: 'failed', lines: [], output: null }).every((x) => x.state === 'todo')).toBe(true);
  });

  it('turns a coded error into a sentence key with its detail', () => {
    expect(errorKey('UNSUPPORTED_LANGUAGE:xx')).toEqual({ key: 'dub.err.UNSUPPORTED_LANGUAGE', params: { detail: 'xx' } });
    expect(errorKey('FFMPEG_FAILED:ffmpeg: Invalid argument')).toEqual({ key: 'dub.err.FFMPEG_FAILED', params: { detail: 'ffmpeg: Invalid argument' } });
    expect(errorKey('BUSY:20261110-film')).toMatchObject({ key: 'dub.err.BUSY' });
    expect(errorKey('weird thing')).toEqual({ key: 'dub.err.other', params: { detail: 'weird thing' } });
  });

  it('writes times as m:ss.s, and a dash for no time', () => {
    expect(clock(0)).toBe('0:00.0');
    expect(clock(83.25)).toBe('1:23.3');
    expect(clock(Number.NaN)).toBe('—');
  });

  it('gives each line its badge', () => {
    expect(lineBadge(lineOf({ translation: null })).key).toBe('dub.line.untranslated');
    expect(lineBadge(lineOf({ clip: null, fit: null })).key).toBe('dub.line.unspoken');
    expect(lineBadge(lineOf()).key).toBe('dub.line.fits');
    expect(lineBadge(lineOf({ fit: 'faster', tempo: 1.125 }))).toEqual({ key: 'dub.line.faster', params: { tempo: '1.13' } });
    expect(lineBadge(lineOf({ fit: 'too-long' })).key).toBe('dub.line.tooLong');
  });

  it('says progress in seconds while transcribing, in lines after', () => {
    expect(progressText({ phase: 'transcribe', progress: { done: 30, total: 60 } })).toEqual({ key: 'dub.progress.seconds', params: { done: '0:30.0', total: '1:00.0' } });
    expect(progressText({ phase: 'transcribe', progress: { done: 30, total: null } })?.key).toBe('dub.progress.secondsOnly');
    expect(progressText({ phase: 'voice', progress: { done: 2, total: 9 } })).toEqual({ key: 'dub.progress.lines', params: { done: '2', total: '9' } });
    expect(progressText({ phase: 'voice', progress: null })).toBeNull();
  });

  it('plays the original line from the 16 kHz copy, with a time fragment', () => {
    expect(sourceSegment('C:\\d', { start: 1.234, end: 3 })).toEqual({ path: 'C:\\d\\source-16k.wav', fragment: '#t=1.23,3.00' });
    expect(sourceSegment('/d', { start: 0, end: 1 }).path).toBe('/d/source-16k.wav');
  });
});

describe('DubWidget', () => {
  it('starts only once a video is picked, and sends the request with own voice and local model', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().pickVideo.mockResolvedValueOnce({ success: true, data: 'C:/v/film.mp4' });
    api().start.mockResolvedValueOnce({ success: true, data: jobOf({ phase: 'audio', running: true, lines: null }) });
    render(<DubWidget {...props} />);
    const dub = await screen.findByRole('button', { name: 'Dub' });
    await waitFor(() => expect(screen.getByText('Local · lfm-8b')).toBeTruthy());
    expect((dub as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText('Choose a video'));
    await screen.findByText('film.mp4');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Dub' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Dub' }));
    await waitFor(() => expect(api().start).toHaveBeenCalledWith({
      request: { video: 'C:/v/film.mp4', target: 'es', voice: { kind: 'own' }, model: { route: 'local' } },
    }));
  });

  it('V23 V24 does not start without the local model it would use, nor without the voice sample', async () => {
    api().status.mockResolvedValue({ success: true, data: { ...ready, localModel: null } });
    api().pickVideo.mockResolvedValue({ success: true, data: 'C:/v/film.mp4' });
    const view = render(<DubWidget {...props} />);
    fireEvent.click(await screen.findByText('Choose a video'));
    await screen.findByText('film.mp4');
    expect((screen.getByRole('button', { name: 'Dub' }) as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
    api().status.mockResolvedValue({ success: true, data: { ...ready, ownVoice: false } });
    render(<DubWidget {...props} />);
    fireEvent.click(await screen.findByText('Choose a video'));
    await screen.findByText('film.mp4');
    expect((screen.getByRole('button', { name: 'Dub' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('V25 the consent box is unticked once the dub started', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().pickVideo.mockResolvedValue({ success: true, data: 'C:/v/film.mp4' });
    api().start.mockResolvedValueOnce({ success: true, data: jobOf({ phase: 'audio', running: true, lines: null }) });
    render(<DubWidget {...props} />);
    fireEvent.click(await screen.findByText('Choose a video'));
    await screen.findByText('film.mp4');
    fireEvent.click(screen.getByText('The person in the video'));
    fireEvent.click(screen.getByLabelText(/I have the consent of the person/));
    fireEvent.click(screen.getByRole('button', { name: 'Dub' }));
    await waitFor(() => expect(api().start).toHaveBeenCalled());
    fireEvent.click(screen.getByText('Choose a video'));
    await screen.findByText('film.mp4');
    expect((screen.getByLabelText(/I have the consent of the person/) as HTMLInputElement).checked).toBe(false);
  });

  it('keeps the on-screen voice locked until the consent box is ticked', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().pickVideo.mockResolvedValueOnce({ success: true, data: 'C:/v/film.mp4' });
    render(<DubWidget {...props} />);
    fireEvent.click(await screen.findByText('Choose a video'));
    await screen.findByText('film.mp4');
    fireEvent.click(screen.getByText('The person in the video'));
    const dub = screen.getByRole('button', { name: 'Dub' }) as HTMLButtonElement;
    expect(dub.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/I have the consent of the person/));
    await waitFor(() => expect(dub.disabled).toBe(false));
  });

  it('blocks the start on another system even when every engine reads as ready', async () => {
    api().status.mockResolvedValue({ success: true, data: { ...ready, supported: false } });
    api().pickVideo.mockResolvedValue({ success: true, data: 'C:/v/film.mp4' });
    render(<DubWidget {...props} />);
    expect(await screen.findByText(/runs on Windows only/)).toBeTruthy();
    fireEvent.click(screen.getByText('Choose a video'));
    await screen.findByText('film.mp4');
    expect((screen.getByRole('button', { name: 'Dub' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('never tells to install an engine that cannot be installed on that system', async () => {
    api().status.mockResolvedValue({ success: true, data: { ...ready, supported: false, ffmpeg: false, qwen3: false, whisper: false } });
    render(<DubWidget {...props} />);
    expect(await screen.findByText(/runs on Windows only/)).toBeTruthy();
    expect(screen.queryByText(/Qwen3-TTS is not installed/)).toBeNull();
    expect(screen.queryByText(/ffmpeg is not installed/)).toBeNull();
    expect(screen.queryByText(/No GPU Whisper model/)).toBeNull();
  });

  it('says what is missing before a dub can start', async () => {
    api().status.mockResolvedValue({ success: true, data: { ...ready, ffmpeg: false, ownVoice: false, localModel: null } });
    render(<DubWidget {...props} />);
    expect(await screen.findByText(/ffmpeg is not installed/)).toBeTruthy();
    expect(screen.getByText('Record your voice sample first: Settings › Voice.')).toBeTruthy();
    expect(screen.getByText(/No local model is installed/)).toBeTruthy();
  });

  it('shows a dub of the list with its lines, and saves a corrected line', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().list.mockResolvedValueOnce({ success: true, data: [{ id: 'd1', title: 'film', video: 'C:/v/film.mp4', target: 'es', phase: 'done', running: false, lines: 1, tooLong: 0, updatedAt: 2, output: null }] });
    api().get.mockResolvedValueOnce({ success: true, data: jobOf() });
    api().editLine.mockResolvedValueOnce({ success: true, data: jobOf({ phase: 'review' }) });
    render(<DubWidget {...props} />);
    const box = await screen.findByLabelText('Translation of line 1');
    expect(screen.getByText('Bonjour.')).toBeTruthy();
    fireEvent.change(box, { target: { value: '¡Hola!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api().editLine).toHaveBeenCalledWith({ id: 'd1', index: 0, text: '¡Hola!' }));
  });

  it('holds the export of a dub with lines too long until the overlap box is ticked', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().list.mockResolvedValueOnce({ success: true, data: [{ id: 'd1', title: 'film', video: 'C:/v/film.mp4', target: 'es', phase: 'review', running: false, lines: 1, tooLong: 1, updatedAt: 2, output: null }] });
    api().get.mockResolvedValueOnce({ success: true, data: jobOf({ phase: 'review', tooLong: [0], lines: [lineOf({ fit: 'too-long' })] }) });
    api().render.mockResolvedValueOnce({ success: true, data: jobOf({ phase: 'mix', running: true }) });
    render(<DubWidget {...props} />);
    const make = await screen.findByRole('button', { name: 'Make the video' }) as HTMLButtonElement;
    expect(make.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Export anyway: 1 line/));
    await waitFor(() => expect(make.disabled).toBe(false));
    fireEvent.click(make);
    await waitFor(() => expect(api().render).toHaveBeenCalledWith({ id: 'd1', allowOverflow: true }));
  });

  it('names the lines with no voice and holds the export until the person accepts the gap', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().list.mockResolvedValueOnce({ success: true, data: [{ id: 'd1', title: 'film', video: 'C:/v/film.mp4', target: 'es', phase: 'review', running: false, lines: 1, tooLong: 0, updatedAt: 2, output: null }] });
    api().get.mockResolvedValueOnce({ success: true, data: jobOf({ phase: 'review', unmeasured: [0], lines: [lineOf({ translation: null, clip: null, fit: null, tempo: null })] }) });
    render(<DubWidget {...props} />);
    expect(await screen.findByText(/1 line\(s\) have no voice/)).toBeTruthy();
    const make = screen.getByRole('button', { name: 'Make the video' }) as HTMLButtonElement;
    expect(make.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/keep the original sound/));
    await waitFor(() => expect(make.disabled).toBe(false));
  });

  it('says a dub an agent prepared is translated and waits for the person to voice it', async () => {
    api().status.mockResolvedValue({ success: true, data: ready });
    api().list.mockResolvedValueOnce({ success: true, data: [{ id: 'd1', title: 'film', video: 'C:/v/film.mp4', target: 'es', phase: 'review', running: false, lines: 1, tooLong: 0, updatedAt: 2, output: null }] });
    api().get.mockResolvedValueOnce({ success: true, data: jobOf({ phase: 'review', lines: [lineOf({ clip: null, fit: null, tempo: null })] }) });
    render(<DubWidget {...props} />);
    expect(await screen.findByText(/The lines are translated/)).toBeTruthy();
    expect(screen.queryByText(/Every line has its voice/)).toBeNull();
    expect((screen.getByRole('button', { name: 'Make the video' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('replaces the open dub with each change main pushes, and unsubscribes on close', async () => {
    let push: ((s: DubJobState) => void) | null = null;
    const off = vi.fn();
    api().onJob.mockImplementationOnce((cb: (s: DubJobState) => void) => { push = cb; return off; });
    api().status.mockResolvedValue({ success: true, data: ready });
    api().list.mockResolvedValueOnce({ success: true, data: [{ id: 'd1', title: 'film', video: 'C:/v/film.mp4', target: 'es', phase: 'voice', running: true, lines: 1, tooLong: 0, updatedAt: 2, output: null }] });
    api().get.mockResolvedValueOnce({ success: true, data: jobOf({ phase: 'voice', running: true }) });
    const view = render(<DubWidget {...props} />);
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeTruthy();
    push!(jobOf({ phase: 'failed', running: false, error: 'NO_AUDIO_TRACK', updatedAt: 3 }));
    expect(await screen.findByText('This video has no sound.')).toBeTruthy();
    view.unmount();
    expect(off).toHaveBeenCalled();
  });
});
