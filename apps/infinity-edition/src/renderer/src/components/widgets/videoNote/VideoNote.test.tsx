// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VideoNote's window (doc 245 §7, §7.1, §11.1, §14): the three states, the
 * budget said before any model call, the notes listed before a cloud send, the
 * script review that blocks a film over a limit, the « skip the review »
 * setting, the Mac and missing-tools banner, the film followed to its end.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';
import VideoNotePanel from './VideoNotePanel';
import VideoNoteWidget from './VideoNoteWidget';
import VideoNoteScriptEditor from './VideoNoteScript';
import { openVideoNote } from '../../../lib/videoNoteDeepLink';
import {
  errorCode, jobProgress, keepVideoNoteJob, knownError, LIMITS, scriptProblems, scriptToSend, SKIP_REVIEW_KEY,
  type VideoNoteEnv, type VideoNoteJob, type VideoNoteScript, type VideoNoteSourceView,
} from './videoNoteModel';

vi.mock('../WidgetShell', () => ({
  default: ({ children, title }: { children: ReactNode; title: string }) => <div data-testid="shell" data-title={title}>{children}</div>,
}));
// The face thumbnails draw on a canvas; a button with its name is enough here.
vi.mock('../../onboarding/AvatarFaceTile', () => ({
  default: ({ id, label, onPick }: { id: string; label: string; onPick: (id: string) => void }) => (
    <button type="button" onClick={() => onPick(id)} data-face={id}>{label}</button>
  ),
}));

/** The English strings, as `useI18n` would give them. */
function t(key: string, params: Record<string, string | number> = {}): string {
  const v = key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), en);
  if (typeof v !== 'string') return key;
  return v.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k] ?? `{{${k}}}`));
}

type Fn = ReturnType<typeof vi.fn>;
const vn = window.mnemo.videoNote as unknown as { env: Fn; read: Fn; write: Fn; render: Fn; status: Fn };
const dialog = window.mnemo.dialog as unknown as { mediaUrl: Fn };

const ENV: VideoNoteEnv = {
  platform: 'win32', ffmpeg: true,
  local: { model: 'LFM2.5 8B', ready: true, contextTokens: 8192 },
  cloud: { provider: 'openai', model: 'gpt-4o' },
};
const VIEW: VideoNoteSourceView = {
  label: 'Idea', vaultRoot: 'C:/vault',
  notes: [{ path: 'C:/vault/idea.md', title: 'Idea', chars: 1200 }],
  chars: 1200, links: 2, images: 1, budget: { local: 8000, cloud: 60000 },
  linkNames: ['Embeddings', 'Vault Manager'], imageNames: ['schema.png'],
};
const SCRIPT: VideoNoteScript = {
  title: 'Idea', lang: 'en',
  scenes: [
    { type: 'title', kicker: 'A note', headline: 'The idea', say: 'This note holds one idea.' },
    { type: 'points', headline: 'Three points', items: ['One', 'Two'], say: 'Here are the points.' },
    { type: 'quote', headline: 'A line from it', say: 'And it ends on this line.' },
  ],
};
const velvetJob = (over: Partial<Record<string, unknown>>): VideoNoteJob => ({
  id: 'nf_1', design: 'velvet', state: 'voice', title: 'Idea', label: 'Idea', aspect: '16:9',
  scenes: 3, scenesSpoken: 1, framesDone: 0, frames: null, voice: null, seconds: null, estimateSeconds: null,
  path: null, scriptPath: null, error: null, startedAt: 1, endedAt: null, ...over,
} as VideoNoteJob);

function ready(env: Partial<VideoNoteEnv> = {}) {
  vn.env.mockResolvedValue({ success: true, data: { ...ENV, ...env } });
}

/** Mounts the panel on a note handed in by the explorer, and waits for what was read. */
async function mountOnNote(view: VideoNoteSourceView = VIEW) {
  vn.read.mockResolvedValue({ success: true, data: view });
  openVideoNote({ kind: 'note', path: 'C:/vault/idea.md' });
  render(<VideoNotePanel t={t} lang="en" />);
  await screen.findByTestId('vn-facts');
}

const writeButton = () => screen.getByRole('button', { name: 'Write the script' });
const renderButton = () => screen.getByRole('button', { name: 'Make the video' });

beforeEach(() => {
  localStorage.clear();
  keepVideoNoteJob(null);
  vn.env.mockReset();
  vn.read.mockReset();
  vn.write.mockReset();
  vn.render.mockReset();
  vn.status.mockReset();
  dialog.mediaUrl.mockReset().mockResolvedValue({ success: true, data: { url: 'mnemo-media://f/x?k=grant', kind: 'video' } });
});
afterEach(() => { localStorage.clear(); });

describe('the VideoNote model', () => {
  it('reads the code an error starts with, and knows the ones it says in words', () => {
    expect(errorCode('NO_VOICE: no voice is chosen')).toBe('NO_VOICE');
    expect(errorCode('UNKNOWN_JOB:nf_9')).toBe('UNKNOWN_JOB');
    expect(errorCode('BUSY')).toBe('BUSY');
    expect(errorCode('the model said no')).toBeNull();
    expect(knownError('FFMPEG_MISSING: install them')).toBe('FFMPEG_MISSING');
    expect(knownError('UNKNOWN_JOB:nf_9')).toBeNull();
  });

  it('counts like main: trimmed, spaces folded, empty lines dropped', () => {
    expect(scriptProblems(SCRIPT)).toEqual([]);
    const spaced = { ...SCRIPT, scenes: [{ ...SCRIPT.scenes[0]!, headline: `  ${'a'.repeat(LIMITS.headline)}   ` }, ...SCRIPT.scenes.slice(1)] };
    expect(scriptProblems(spaced)).toEqual([]);
    const blankLine = { ...SCRIPT, scenes: [SCRIPT.scenes[0]!, { ...SCRIPT.scenes[1]!, items: ['One', '', 'Two', ''] }, SCRIPT.scenes[2]!] };
    expect(scriptProblems(blankLine)).toEqual([]);
    expect(scriptToSend(blankLine).scenes[1]!.items).toEqual(['One', 'Two']);
    // Main refuses an optional field of spaces (BAD_FIELD): an emptied kicker is left out.
    const spaces = { ...SCRIPT, scenes: [{ ...SCRIPT.scenes[0]!, kicker: '   ' }, ...SCRIPT.scenes.slice(1)] };
    expect(scriptProblems(spaces)).toEqual([]);
    expect('kicker' in scriptToSend(spaces).scenes[0]!).toBe(false);
    // An emoji is one character, for main and for the grammar (doc 245 §7.2): not two.
    const emoji = { ...SCRIPT, scenes: [{ ...SCRIPT.scenes[0]!, headline: `${'a'.repeat(LIMITS.headline - 1)}📚` }, { ...SCRIPT.scenes[1]!, items: [`${'b'.repeat(LIMITS.item - 1)}📚`, 'Two'] }, SCRIPT.scenes[2]!] };
    expect(scriptProblems(emoji)).toEqual([]);
    // The total of the voice counts characters too.
    const sayEmoji = `${'s'.repeat(LIMITS.say - 1)}📚`;
    const loudEmoji = { ...SCRIPT, scenes: SCRIPT.scenes.map((s) => ({ ...s, say: sayEmoji })) };
    expect(scriptProblems(loudEmoji)).toContainEqual({ kind: 'total', count: LIMITS.say * 3, limit: LIMITS.totalSay });
  });

  it('the editor counts an emoji once (the say counter and the voice total)', () => {
    const say = `${'s'.repeat(9)}📚`;
    const one = { ...SCRIPT, scenes: [{ ...SCRIPT.scenes[0]!, say }, ...SCRIPT.scenes.slice(1)] };
    render(<VideoNoteScriptEditor script={one} problems={[]} linksDropped={[]} offer={{ images: [], links: [] }} disabled={false} t={t} onChange={() => undefined} />);
    expect(screen.getAllByText(`10/${LIMITS.say}`).length).toBeGreaterThan(0);
    const total = 10 + SCRIPT.scenes.slice(1).reduce((n, s) => n + s.say.length, 0);
    expect(screen.getByText(t('videoNote.review.sayTotal', { count: total, limit: LIMITS.totalSay }))).toBeTruthy();
  });

  it('finds what main would refuse: the scene count, the total voice, the lines, a long field, a missing figure', () => {
    const two = { ...SCRIPT, scenes: SCRIPT.scenes.slice(0, 2) };
    expect(scriptProblems(two)).toContainEqual({ kind: 'scenes', count: 2 });
    const loud = { ...SCRIPT, scenes: SCRIPT.scenes.map((s) => ({ ...s, say: 'x'.repeat(LIMITS.say) })) };
    expect(scriptProblems(loud)).toContainEqual({ kind: 'total', count: LIMITS.say * 3, limit: LIMITS.totalSay });
    const oneItem = { ...SCRIPT, scenes: [SCRIPT.scenes[0]!, { ...SCRIPT.scenes[1]!, items: ['Only'] }, SCRIPT.scenes[2]!] };
    expect(scriptProblems(oneItem)).toContainEqual({ kind: 'items', scene: 1, count: 1 });
    const figure = { ...SCRIPT, scenes: [SCRIPT.scenes[0]!, SCRIPT.scenes[1]!, { ...SCRIPT.scenes[2]!, type: 'figure' as const }] };
    expect(scriptProblems(figure)).toContainEqual({ kind: 'missing', scene: 2, field: 'figureValue' });
    // Main refuses a value with no number (FIGURE_NOT_A_NUMBER): the window says it first.
    const words = { ...SCRIPT, scenes: [SCRIPT.scenes[0]!, SCRIPT.scenes[1]!, { ...SCRIPT.scenes[2]!, type: 'figure' as const, figure: { value: 'many', label: 'notes' } }] };
    expect(scriptProblems(words)).toContainEqual({ kind: 'figureNumber', scene: 2 });
    const number = { ...words, scenes: [words.scenes[0]!, words.scenes[1]!, { ...words.scenes[2]!, figure: { value: '768', label: 'dimensions' } }] };
    expect(scriptProblems(number)).toEqual([]);
  });

  it('says in words the errors a person meets first', () => {
    for (const code of ['NOT_READABLE', 'NOT_A_NOTE', 'PROTECTED_VAULT', 'SCRIPT_REFUSED', 'IMAGE_MISSING', 'VAULT_TOO_BIG', 'NOT_FOUND']) {
      expect(knownError(`${code}: raw text`), code).toBe(code);
      expect(t(`videoNote.error.${code}`), code).not.toBe(`videoNote.error.${code}`);
    }
  });

  it('says how far a film is, whichever design makes it', () => {
    expect(jobProgress(velvetJob({ state: 'voice', scenesSpoken: 2, scenes: 5 }))).toMatchObject({ state: 'voice', done: 2, total: 5 });
    expect(jobProgress(velvetJob({ state: 'frames', framesDone: 30, frames: 120 }))).toMatchObject({ done: 30, total: 120 });
    const avatar = { id: 'af_1', design: 'avatar', state: 'voice', face: 'woman', aspect: '16:9', lines: 4, linesSpoken: 3, framesDone: 0, frames: null, voice: null, seconds: null, estimateSeconds: null, path: null, error: null, startedAt: 1, endedAt: null } as VideoNoteJob;
    expect(jobProgress(avatar)).toMatchObject({ done: 3, total: 4 });
  });
});

describe('VideoNotePanel', () => {
  it('waits for the machine, then says it could not read it, and tries again on a click', async () => {
    let answer: (v: unknown) => void = () => {};
    vn.env.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    render(<VideoNotePanel t={t} lang="en" />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    answer({ success: false, error: 'BOOM' });
    expect(await screen.findByText('VideoNote could not read this machine.')).toBeInTheDocument();
    ready();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Choose a note, a folder or a tag')).toBeInTheDocument();
    expect(vn.env).toHaveBeenCalledTimes(2);
  });

  it('reads the note the explorer handed in, says what it read, and says a read error in words', async () => {
    ready();
    await mountOnNote();
    expect(vn.read).toHaveBeenCalledWith({ source: { kind: 'note', path: 'C:/vault/idea.md' } });
    // Label then number: no "1 notes" in any language (no plural forms in the i18n layer).
    expect(screen.getByTestId('vn-facts')).toHaveTextContent('Notes: 1 · characters: 1,200 · links: 2 · images: 1');
    expect(writeButton()).toBeEnabled();
  });

  it('a read refusal with a known code is said in words', async () => {
    ready();
    vn.read.mockResolvedValue({ success: false, error: 'NO_NOTES: no note of this vault carries #x.' });
    openVideoNote({ kind: 'tag', vault: 'C:/vault', tag: 'x' });
    render(<VideoNotePanel t={t} lang="en" />);
    expect(await screen.findByText('This source holds no note.')).toBeInTheDocument();
  });

  it('refuses a source over the route budget before any model call, and lists the notes a cloud send takes', async () => {
    ready();
    await mountOnNote({ ...VIEW, chars: 9000, notes: [{ path: 'C:/vault/a.md', title: 'Alpha', chars: 5000 }, { path: 'C:/vault/b.md', title: 'Beta', chars: 4000 }] });
    expect(screen.getByTestId('vn-over-budget')).toHaveTextContent('9,000 characters, 8,000 at most');
    expect(writeButton()).toBeDisabled();
    expect(screen.queryByTestId('vn-leaves')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: /Cloud/ }));
    expect(screen.queryByTestId('vn-over-budget')).toBeNull();
    const leaves = screen.getByTestId('vn-leaves');
    expect(leaves).toHaveTextContent('These notes go to openai:');
    expect(within(leaves).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Alpha', 'Beta']);
    expect(writeButton()).toBeEnabled();
    expect(vn.write).not.toHaveBeenCalled();
  });

  it('shows the script for review by default; a field over its limit blocks the film until fixed', async () => {
    ready();
    vn.write.mockResolvedValue({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    vn.render.mockResolvedValue({ success: true, data: { job: velvetJob({}) } });
    await mountOnNote();
    fireEvent.click(writeButton());
    await screen.findByRole('region', { name: 'Script' });
    expect(vn.render).not.toHaveBeenCalled();
    expect(renderButton()).toBeEnabled();

    const scene0 = screen.getByTestId('vn-scene-0');
    fireEvent.change(within(scene0).getByLabelText('On screen'), { target: { value: 'x'.repeat(LIMITS.headline + 1) } });
    expect(screen.getByTestId('vn-problems')).toHaveTextContent(`Scene 1: On screen has ${LIMITS.headline + 1} characters, ${LIMITS.headline} at most.`);
    expect(renderButton()).toBeDisabled();

    fireEvent.change(within(scene0).getByLabelText('On screen'), { target: { value: 'A shorter line' } });
    expect(screen.queryByTestId('vn-problems')).toBeNull();
    fireEvent.click(renderButton());
    await waitFor(() => expect(vn.render).toHaveBeenCalledTimes(1));
    const req = vn.render.mock.calls[0]![0];
    expect(req).toMatchObject({ source: { kind: 'note', path: 'C:/vault/idea.md' }, design: 'velvet', aspect: '16:9', subtitles: true, music: true });
    expect(req.script.scenes[0].headline).toBe('A shorter line');
    expect(req.face).toBeUndefined();
  });

  it('a links scene picks from the notes the source links to, an image scene from its images', async () => {
    ready();
    const withLinks: VideoNoteScript = { ...SCRIPT, scenes: [...SCRIPT.scenes.slice(0, 2), { type: 'links', headline: 'Around it', say: 'It links to two notes.', links: ['Embeddings'] }] };
    vn.write.mockResolvedValue({ success: true, data: { script: withLinks, linksDropped: [], attempts: 1, route: 'local' } });
    vn.render.mockResolvedValue({ success: true, data: { job: velvetJob({}) } });
    await mountOnNote();
    fireEvent.click(writeButton());
    await screen.findByRole('region', { name: 'Script' });
    const scene2 = screen.getByTestId('vn-scene-2');
    expect(within(scene2).getByRole('button', { name: 'Embeddings' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(scene2).getByRole('button', { name: 'Vault Manager' }));
    fireEvent.click(within(scene2).getByRole('button', { name: 'Embeddings' }));
    fireEvent.change(within(screen.getByTestId('vn-scene-1')).getByLabelText('Type'), { target: { value: 'image' } });
    expect(within(screen.getByTestId('vn-scene-1')).getByRole('option', { name: 'schema.png' })).toBeInTheDocument();
    fireEvent.change(within(screen.getByTestId('vn-scene-1')).getByLabelText('Image'), { target: { value: 'schema.png' } });
    fireEvent.click(renderButton());
    await waitFor(() => expect(vn.render).toHaveBeenCalledTimes(1));
    const sent = vn.render.mock.calls[0]![0].script.scenes;
    expect(sent[2].links).toEqual(['Vault Manager']);
    expect(sent[1]).toMatchObject({ type: 'image', image: 'schema.png' });
  });

  it('removing scenes under three blocks the film, with the reason', async () => {
    ready();
    vn.write.mockResolvedValue({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    await mountOnNote();
    fireEvent.click(writeButton());
    await screen.findByRole('region', { name: 'Script' });
    fireEvent.click(within(screen.getByTestId('vn-scene-2')).getByRole('button', { name: 'Remove the scene' }));
    expect(screen.getByTestId('vn-problems')).toHaveTextContent('2 scenes: use 3 to 9.');
    expect(renderButton()).toBeDisabled();
  });

  it('« Skip the review » is remembered, and starts the film right after the script', async () => {
    ready();
    vn.write.mockResolvedValue({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    vn.render.mockResolvedValue({ success: true, data: { job: velvetJob({}) } });
    await mountOnNote();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Skip the review' }));
    expect(localStorage.getItem(SKIP_REVIEW_KEY)).toBe('1');
    fireEvent.click(writeButton());
    await waitFor(() => expect(vn.render).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Voice 1/3')).toBeInTheDocument();
  });

  it('« Skip the review » still stops on the review when the film cannot be made here', async () => {
    localStorage.setItem(SKIP_REVIEW_KEY, '1');
    ready({ ffmpeg: false });
    vn.write.mockResolvedValue({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    await mountOnNote();
    expect(screen.getByRole('checkbox', { name: 'Skip the review' })).toBeChecked();
    fireEvent.click(writeButton());
    await screen.findByRole('region', { name: 'Script' });
    expect(vn.render).not.toHaveBeenCalled();
    expect(renderButton()).toBeDisabled();
  });

  it('without a licence, locks « Write the script » and says why', async () => {
    ready({ scriptLicensed: false });
    await mountOnNote();
    expect(writeButton()).toBeDisabled();
    expect(screen.getByTestId('vn-licence')).toHaveTextContent("Writing the script with the app's model comes with a Mnemosyne OS licence.");
    expect(knownError('SCRIPT_LICENSE_REQUIRED: raw')).toBe('SCRIPT_LICENSE_REQUIRED');
  });

  it('with a licence, says nothing of it', async () => {
    ready({ scriptLicensed: true });
    await mountOnNote();
    expect(writeButton()).toBeEnabled();
    expect(screen.queryByTestId('vn-licence')).toBeNull();
  });

  it('on a Mac, says so at the top and keeps the script writing', async () => {
    ready({ platform: 'darwin' });
    await mountOnNote();
    expect(screen.getByTestId('vn-block')).toHaveTextContent('On a Mac, VideoNote writes the script only.');
    expect(writeButton()).toBeEnabled();
  });

  it('without the video tools, says where they install', async () => {
    ready({ ffmpeg: false });
    await mountOnNote();
    const banner = screen.getByTestId('vn-block');
    expect(banner).toHaveTextContent('The video tools install in Settings › Video.');
    expect(within(banner).getByRole('button', { name: 'Settings › Video' })).toBeInTheDocument();
  });

  it('a known write error is said in words with its place; another is shown as main wrote it', async () => {
    ready();
    vn.write.mockResolvedValueOnce({ success: false, error: 'NO_LOCAL_MODEL: no local model is ready.' });
    await mountOnNote();
    fireEvent.click(writeButton());
    expect(await screen.findByText('Choose a local model in Settings › AI & Models, or use the cloud.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings › AI & Models' })).toBeInTheDocument();

    vn.write.mockResolvedValueOnce({ success: false, error: 'NOT_A_SCRIPT: the reply must be one JSON object.' });
    fireEvent.click(writeButton());
    expect(await screen.findByText('NOT_A_SCRIPT: the reply must be one JSON object.')).toBeInTheDocument();
  });

  it('a script refused for want of credit says so and draws the credit packs under it', async () => {
    ready();
    vn.write.mockResolvedValueOnce({ success: false, error: 'CREDITS_EXHAUSTED: [Mnemosyne Cloud] Credit budget exhausted.' });
    await mountOnNote();
    fireEvent.click(writeButton());
    expect(await screen.findByText('Mnemosyne credits are used up. Buy some below, or write the script with the local model.')).toBeInTheDocument();
    expect(screen.getByTestId('videonote-credit-packs')).toBeInTheDocument();

    // Another refusal draws no packs.
    vn.write.mockResolvedValueOnce({ success: false, error: 'NO_LOCAL_MODEL: no local model is ready.' });
    fireEvent.click(writeButton());
    expect(await screen.findByText('Choose a local model in Settings › AI & Models, or use the cloud.')).toBeInTheDocument();
    expect(screen.queryByTestId('videonote-credit-packs')).toBeNull();
  });

  it('follows the film to its end, then plays it with its path', async () => {
    ready();
    vn.write.mockResolvedValue({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    vn.render.mockResolvedValue({ success: true, data: { job: velvetJob({ state: 'frames', framesDone: 10, frames: 100 }) } });
    vn.status.mockResolvedValue({ success: true, data: { job: velvetJob({ state: 'done', path: 'C:/u/.mnemosyne/generations/note-films/nf_1.mp4' }) } });
    await mountOnNote();
    fireEvent.click(writeButton());
    await screen.findByRole('region', { name: 'Script' });
    fireEvent.click(renderButton());
    expect(await screen.findByText('Pictures 10/100')).toBeInTheDocument();
    expect(await screen.findByText('Video ready', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(vn.status).toHaveBeenCalledWith({ jobId: 'nf_1' });
    expect(screen.getByTestId('vn-path')).toHaveTextContent('nf_1.mp4');
    expect(dialog.mediaUrl).toHaveBeenCalledWith('C:/u/.mnemosyne/generations/note-films/nf_1.mp4');
    expect(await screen.findByTestId('vn-video')).toHaveAttribute('src', 'mnemo-media://f/x?k=grant');
  });

  it('a film outlives its window: reopened, the window follows it again', async () => {
    ready();
    vn.write.mockResolvedValue({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    vn.render.mockResolvedValue({ success: true, data: { job: velvetJob({ state: 'frames', framesDone: 10, frames: 100 }) } });
    vn.status.mockResolvedValue({ success: true, data: { job: velvetJob({ state: 'frames', framesDone: 40, frames: 100 }) } });
    await mountOnNote();
    fireEvent.click(writeButton());
    await screen.findByRole('region', { name: 'Script' });
    fireEvent.click(renderButton());
    expect(await screen.findByText('Pictures 10/100')).toBeInTheDocument();
    cleanup();
    vn.status.mockClear();
    render(<VideoNotePanel t={t} lang="en" />);
    expect(await screen.findByText('Pictures 40/100', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(vn.status).toHaveBeenCalledWith({ jobId: 'nf_1' });
  });

  it('a failed status call is said and retried, never leaving the window locked on the film', async () => {
    ready();
    vn.write.mockResolvedValue({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    vn.render.mockResolvedValue({ success: true, data: { job: velvetJob({}) } });
    vn.status
      .mockResolvedValueOnce({ success: false, error: 'TIMEOUT' })
      .mockResolvedValue({ success: true, data: { job: velvetJob({ state: 'done', path: 'C:/u/nf_1.mp4' }) } });
    await mountOnNote();
    fireEvent.click(writeButton());
    await screen.findByRole('region', { name: 'Script' });
    fireEvent.click(renderButton());
    expect(await screen.findByText('The app took too long to answer.', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(await screen.findByText('Video ready', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(vn.status).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('The app took too long to answer.')).toBeNull();
    expect(renderButton()).toBeEnabled();
  });

  it('a script answered for a source the person already left is dropped', async () => {
    ready();
    let answer: (v: unknown) => void = () => {};
    vn.write.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    await mountOnNote();
    fireEvent.click(writeButton());
    // The explorer hands in another note while the model writes.
    openVideoNote({ kind: 'note', path: 'C:/vault/other.md' });
    await waitFor(() => expect(vn.read).toHaveBeenCalledWith({ source: { kind: 'note', path: 'C:/vault/other.md' } }));
    answer({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    await waitFor(() => expect(writeButton()).toBeEnabled());
    expect(screen.queryByRole('region', { name: 'Script' })).toBeNull();
  });

  it('a new source forgets the script written from the last one', async () => {
    ready();
    vn.write.mockResolvedValue({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    await mountOnNote();
    fireEvent.click(writeButton());
    await screen.findByRole('region', { name: 'Script' });
    openVideoNote({ kind: 'note', path: 'C:/vault/other.md' });
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Script' })).toBeNull());
  });

  it('a failed film says its reason', async () => {
    ready();
    vn.write.mockResolvedValue({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    vn.render.mockResolvedValue({ success: true, data: { job: velvetJob({}) } });
    vn.status.mockResolvedValue({ success: true, data: { job: velvetJob({ state: 'failed', error: 'BUSY: the film nf_0 is being made.' }) } });
    await mountOnNote();
    fireEvent.click(writeButton());
    await screen.findByRole('region', { name: 'Script' });
    fireEvent.click(renderButton());
    expect(await screen.findByText('Failed', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText('Another video is being made. One at a time.')).toBeInTheDocument();
  });

  it('the Avatar design sends the chosen face, and never music', async () => {
    ready();
    vn.write.mockResolvedValue({ success: true, data: { script: SCRIPT, linksDropped: [], attempts: 1, route: 'local' } });
    vn.render.mockResolvedValue({ success: true, data: { job: velvetJob({}) } });
    await mountOnNote();
    fireEvent.click(screen.getByRole('radio', { name: /Avatar presenter/ }));
    expect(screen.queryByRole('checkbox', { name: 'Music' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kofi' }));
    fireEvent.click(writeButton());
    await screen.findByRole('region', { name: 'Script' });
    fireEvent.click(renderButton());
    await waitFor(() => expect(vn.render).toHaveBeenCalledTimes(1));
    expect(vn.render.mock.calls[0]![0]).toMatchObject({ design: 'avatar', face: 'kofi', music: false });
  });
});

describe('VideoNoteWidget', () => {
  it('is titled VideoNote', async () => {
    ready();
    render(<VideoNoteWidget {...({} as React.ComponentProps<typeof VideoNoteWidget>)} />);
    expect(screen.getByTestId('shell').getAttribute('data-title')).toBe('VideoNote');
    await screen.findByRole('radiogroup', { name: 'Source' });
  });
});
