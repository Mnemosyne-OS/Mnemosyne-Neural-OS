// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FilmProjectsWidget.test.tsx — the Films window (doc 200), on mocked channels.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import FilmProjectsWidget from '../FilmProjectsWidget';
import { checkKey, clock, stepStates } from './filmBoardModel';
import type { FilmStatus as FilmStatusView } from '../../../../../shared/filmProject/filmStatus';
import type { FilmProjectRow as FilmProjectListRow } from '../../../../../shared/filmProject/filmStatus';
import { parseScenario } from '../../../../../shared/filmProject/scenario';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: React.ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));
const props = {} as ComponentProps<typeof FilmProjectsWidget>;

type Fn = ReturnType<typeof vi.fn>;
const api = () => window.mnemo.filmProject as unknown as { list: Fn; get: Fn; add: Fn; setSource: Fn; checkVoice: Fn; linkReview: Fn };

const row: FilmProjectListRow = { id: 'stop-aux-gadgets', dir: 'C:/wt/film', title: 'Stop aux gadgets', addedAt: 1, present: true, stage: 'render', faults: 1 };
const status = {
  dir: 'C:/wt/film', title: 'Stop aux gadgets', lang: 'fr', stage: 'render', total: 55.95,
  pieces: [
    { kind: 'script', state: 'fault', checks: [{ code: 'voiceNamed', ok: false, params: { clone: 'TO_CHOOSE_FROM_VOICE_LIST' } }, { code: 'loop', ok: null }] },
    { kind: 'voice', state: 'draft', checks: [{ code: 'pronunciation', ok: null, params: { checked: 0, total: 1, ids: '' } }] },
    { kind: 'render', state: 'missing', checks: [] },
    { kind: 'reviews', state: 'missing', checks: [] },
  ],
  lines: [{ id: 'l01', text: 'Encore une vidéo.', say: 'Encore une vidéo !', at: 0.3, end: 8.1, take: 'C:/wt/film/voice/fr/trim/l01.wav', takeSeconds: 7.8, takeMtime: 5 }],
  images: [{ path: 'C:/wt/film/props/carton.png', rel: 'props/carton.png', label: 'JARVIS EN CARTON', at: 0.5, end: 8.3, exists: true, mtime: 1793759253777, source: 'generated', generation: 'gen-1-a.png', model: 'gemini-3.1-flash-lite-image', usd: 0.04536 }],
  stills: [],
  soundtrack: { path: 'C:/wt/film/out/audio.wav', seconds: 55.95 },
  renders: [],
  reviews: [],
  cost: { knownUsd: 0.18144, unknown: 0, voiceEngine: 'qwen3', voiceLocal: true },
} as unknown as FilmStatusView;

beforeEach(() => {
  api().list.mockReset().mockResolvedValue({ success: true, data: [] });
  api().get.mockReset().mockResolvedValue({ success: false, error: 'UNKNOWN_PROJECT' });
  api().add.mockReset().mockResolvedValue({ success: false, error: 'CANCELLED' });
  window.mnemo.explorer.mediaKey = vi.fn().mockResolvedValue({ success: true, data: { key: 'k' } });
});

describe('filmBoardModel', () => {
  it('steps before the stage are done, the stage is now, the rest ahead', () => {
    const s = stepStates('render');
    expect(s.find((x) => x.step === 'montage')?.at).toBe('done');
    expect(s.find((x) => x.step === 'render')?.at).toBe('now');
    expect(s.find((x) => x.step === 'published')?.at).toBe('ahead');
  });
  it('a check that did not run has its own sentence', () => {
    expect(checkKey({ code: 'loop', ok: null })).toBe('films.check.loop.unchecked');
    expect(checkKey({ code: 'shots', ok: false })).toBe('films.check.shots.fault');
  });
  it('an unknown time is a dash, never 0', () => {
    expect(clock(null)).toBe('—');
    expect(clock(67.25)).toBe('1:07.25');
    expect(clock(55.95)).toBe('0:55.95');
  });
});

describe('FilmProjectsWidget', () => {
  it('no film: says how to add one', async () => {
    render(<FilmProjectsWidget {...props} />);
    expect(await screen.findByText(/No film yet/)).toBeTruthy();
  });

  it('a list that cannot be read: the error and a retry', async () => {
    api().list.mockResolvedValueOnce({ success: false, error: 'BOOM' }).mockResolvedValueOnce({ success: true, data: [] });
    render(<FilmProjectsWidget {...props} />);
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByText('Retry'));
    expect(await screen.findByText(/No film yet/)).toBeTruthy();
  });

  it('the board of a film: pieces, a fault, an unchecked check, the take, the picture and the cost', async () => {
    api().list.mockResolvedValue({ success: true, data: [row] });
    api().get.mockResolvedValue({ success: true, data: { project: row, status } });
    render(<FilmProjectsWidget {...props} />);
    expect(await screen.findByText('The script does not name the voice (TO_CHOOSE_FROM_VOICE_LIST)')).toBeTruthy();
    expect(api().get).toHaveBeenCalledWith({ id: 'stop-aux-gadgets' });
    expect(screen.getByText('Loop promised by the script: not checked')).toBeTruthy();
    expect(screen.getByText('Pronunciation (Whisper): 0/1 takes heard. The check uses the GPU: press it when the machine is free')).toBeTruthy();
    expect(screen.getByText('Spoken as: Encore une vidéo !')).toBeTruthy();
    expect(screen.getByText('Generated by Mnemosyne OS')).toBeTruthy();
    expect(screen.getByText(/\$0\.181/)).toBeTruthy();
    expect(screen.getByText('Voice: qwen3, on this machine, no credit')).toBeTruthy();
    expect(screen.getByText('No review for this film yet.')).toBeTruthy();
    expect(screen.getByText('No review for this film yet. An agent links one by opening it with project: "stop-aux-gadgets".')).toBeTruthy();
    // The take plays through the media protocol, with the session key.
    await waitFor(() => expect(document.querySelector('audio[aria-label="Play the take of l01"]')?.getAttribute('src')).toMatch(/^mnemo-media:\/\/f\/.+\?k=k$/));
    // The current step is marked.
    expect(document.querySelector('[aria-current="step"]')?.textContent).toBe('Render');
    // A regenerated picture gets a new thumbnail URL: its mtime is in it.
    expect(document.querySelector('img[alt="JARVIS EN CARTON"]')?.getAttribute('src')).toMatch(/&v=1793759253777$/);
  });

  it('the board is headed by the title the list shows, not the one the folder gives', async () => {
    const cafe = { ...row, id: 'cafe-productores', title: 'Café productores' };
    api().list.mockResolvedValue({ success: true, data: [cafe] });
    api().get.mockResolvedValue({ success: true, data: { project: cafe, status: { ...status, title: '2026-11-04-cafe-productores' } } });
    render(<FilmProjectsWidget {...props} />);
    const heading = await screen.findByRole('heading', { level: 2 });
    expect(heading.textContent).toBe('Café productores');
  });

  it('a film with a scenario.json shows its scenario on the board', async () => {
    const scenario = parseScenario({ parts: [{ id: 'p1', title: 'Qui est Bilawal', sequences: [{ title: 'Accroche', shots: [{ n: '1', kinds: ['cam'], seconds: 2, image: 'Les mains sur le clavier' }] }] }] });
    api().list.mockResolvedValue({ success: true, data: [row] });
    api().get.mockResolvedValue({ success: true, data: { project: row, status: { ...status, scenario } } });
    render(<FilmProjectsWidget {...props} />);
    expect(await screen.findByText('Les mains sur le clavier')).toBeTruthy();
    expect(screen.getByText('Qui est Bilawal')).toBeTruthy();
  });

  it('a camera film (scenario.json alone) shows its scenario, not a column of missing pieces', async () => {
    const scenario = parseScenario({ parts: [{ id: 'p1', title: 'Qui est Bilawal', sequences: [{ title: 'Accroche', shots: [{ n: '1', kinds: ['cam'], seconds: 2, image: 'Les mains sur le clavier' }] }] }] });
    const pieces = status.pieces.map((p) => ({ ...p, state: p.kind === 'reviews' ? p.state : 'missing' as const, checks: [] }));
    api().list.mockResolvedValue({ success: true, data: [row] });
    api().get.mockResolvedValue({ success: true, data: { project: row, status: { ...status, pieces, lines: [], scenario } } });
    render(<FilmProjectsWidget {...props} />);
    expect(await screen.findByText('Les mains sur le clavier')).toBeTruthy();
    expect(document.querySelector('.fp-steps')).toBeNull();
    expect(document.querySelector('.fp-pieces')).toBeNull();
    expect(document.querySelector('.fp-lines, .fp-two')).toBeNull();
  });

  it('the reviews of the film, newest first, with their answers', async () => {
    const reviews = [
      { id: 'rv_1', title: 'Gadgets', state: 'changes', version: 1, createdAt: 1, answers: [{ at: 2, from: 'telegram', verdict: 'changes', text: 'plus court', notes: 0 }], published: null },
      { id: 'rv_2', title: 'Gadgets', state: 'approved', version: 2, createdAt: 3, answers: [{ at: 4, from: 'desktop', verdict: null, notes: 2 }], published: 'queued' },
    ];
    api().list.mockResolvedValue({ success: true, data: [row] });
    api().get.mockResolvedValue({ success: true, data: { project: row, status: { ...status, reviews } } });
    render(<FilmProjectsWidget {...props} />);
    expect(await screen.findByText('V2 · Gadgets')).toBeTruthy();
    const items = [...document.querySelectorAll('.fp-review .fp-line-text')].map((e) => e.textContent);
    expect(items).toEqual(['V2 · Gadgets', 'V1 · Gadgets']);
    expect(screen.getByText('In Buffer')).toBeTruthy();
    expect(screen.getByText('2 frame notes')).toBeTruthy();
    expect(screen.getByText(/plus court/)).toBeTruthy();
  });

  it('a picture of unknown origin: saying "Mine" writes it, and the board shows the new status', async () => {
    const unknown = { ...status, images: [{ ...status.images[0]!, source: 'unknown', usd: null }] } as FilmStatusView;
    const mine = { ...status, images: [{ ...status.images[0]!, source: 'own', usd: null }] } as FilmStatusView;
    api().list.mockResolvedValue({ success: true, data: [row] });
    api().get.mockResolvedValue({ success: true, data: { project: row, status: unknown } });
    api().setSource.mockResolvedValue({ success: true, data: mine });
    render(<FilmProjectsWidget {...props} />);
    expect(await screen.findByText('Origin unknown')).toBeTruthy();
    fireEvent.click(screen.getByText('Mine'));
    expect(await screen.findByText('Yours')).toBeTruthy();
    expect(api().setSource).toHaveBeenCalledWith({ id: 'stop-aux-gadgets', rel: 'props/carton.png', source: 'own' });
    // Pressing it again takes the statement back.
    fireEvent.click(screen.getByText('Mine'));
    await waitFor(() => expect(api().setSource).toHaveBeenLastCalledWith({ id: 'stop-aux-gadgets', rel: 'props/carton.png', source: null }));
  });

  it('Whisper runs only on the press, and what it heard shows under the line', async () => {
    const heard = { ...status, lines: [{ ...status.lines[0]!, heard: { text: 'encore une video', match: 0.6 } }] } as FilmStatusView;
    api().list.mockResolvedValue({ success: true, data: [row] });
    api().get.mockResolvedValue({ success: true, data: { project: row, status } });
    api().checkVoice.mockResolvedValue({ success: true, data: { status: heard, failed: [] } });
    render(<FilmProjectsWidget {...props} />);
    await screen.findByText('Check pronunciation');
    expect(api().checkVoice).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Check pronunciation'));
    expect(await screen.findByText('Heard: encore une video (60 %)')).toBeTruthy();
    expect(api().checkVoice).toHaveBeenCalledWith({ id: 'stop-aux-gadgets' });
  });

  it('a review opened before it named its film is attached only by the press', async () => {
    const unlinked = [{ id: 'rv_0mw1q1vbfj95o41s', title: 'Stop aux gadgets v1', version: 1, state: 'waiting', createdAt: 1 }];
    api().list.mockResolvedValue({ success: true, data: [row] });
    api().get.mockResolvedValue({ success: true, data: { project: row, status, unlinked } });
    api().linkReview.mockResolvedValue({ success: true, data: ['rv_0mw1q1vbfj95o41s'] });
    render(<FilmProjectsWidget {...props} />);
    expect(await screen.findByText('Reviews with no film yet: 1')).toBeTruthy();
    expect(api().linkReview).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Attach to this film'));
    await waitFor(() => expect(api().linkReview).toHaveBeenCalledWith({ id: 'stop-aux-gadgets', reviewId: 'rv_0mw1q1vbfj95o41s' }));
    // The board is read again after attaching.
    await waitFor(() => expect(api().get.mock.calls.length).toBeGreaterThan(1));
  });

  it('no listening model says where to get one', async () => {
    api().list.mockResolvedValue({ success: true, data: [row] });
    api().get.mockResolvedValue({ success: true, data: { project: row, status } });
    api().checkVoice.mockResolvedValue({ success: false, error: 'NO_MODEL' });
    render(<FilmProjectsWidget {...props} />);
    fireEvent.click(await screen.findByText('Check pronunciation'));
    expect(await screen.findByText('No listening model installed: Settings › Voice')).toBeTruthy();
  });

  it('a folder that is not a film says so; closing the picker says nothing', async () => {
    api().add.mockResolvedValueOnce({ success: false, error: 'NOT_A_FILM' }).mockResolvedValueOnce({ success: false, error: 'CANCELLED' });
    render(<FilmProjectsWidget {...props} />);
    await screen.findByText(/No film yet/);
    fireEvent.click(screen.getByText('Add a film'));
    expect(await screen.findByText('This folder holds no film.json, script.*.json or scenario.json')).toBeTruthy();
    fireEvent.click(screen.getByText('Add a film'));
    await waitFor(() => expect(screen.queryByText('This folder holds no film.json, script.*.json or scenario.json')).toBeNull());
  });

  it('a film added is read again and shown', async () => {
    api().add.mockResolvedValueOnce({ success: true, data: { project: row, added: true } });
    render(<FilmProjectsWidget {...props} />);
    await screen.findByText(/No film yet/);
    api().list.mockResolvedValue({ success: true, data: [row] });
    api().get.mockResolvedValue({ success: true, data: { project: row, status } });
    fireEvent.click(screen.getByText('Add a film'));
    expect(await screen.findByRole('heading', { name: 'Stop aux gadgets' })).toBeTruthy();
  });

  it('a film whose folder has gone says where it was', async () => {
    api().list.mockResolvedValue({ success: true, data: [{ ...row, present: false, stage: null }] });
    api().get.mockResolvedValue({ success: false, error: 'MISSING_DIR' });
    render(<FilmProjectsWidget {...props} />);
    expect(await screen.findByText('The folder of this film is not there anymore: C:/wt/film')).toBeTruthy();
    expect(screen.getByText('Folder not found')).toBeTruthy();
  });
});
