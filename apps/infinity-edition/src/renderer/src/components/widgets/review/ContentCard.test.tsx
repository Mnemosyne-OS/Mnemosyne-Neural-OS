// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ContentCard } from './ContentCard';
import { PreparePanel } from './PreparePanel';
import { buildAssistPrompt, buildThumbPrompt, cutTranscript, parseAssistAnswer, parseThumbAnswer, splitIdea, withoutDashes } from './contentAssist';
import { buildFilms } from './reviewFilms';
import type { PanelReview } from './reviewPanelModel';

const t = (key: string, params?: Record<string, string | number>) => (params ? `${key} ${JSON.stringify(params)}` : key);

const r = (over: Partial<PanelReview> = {}): PanelReview => ({
  id: 'rv_0000000000000001', file: 'C:\\g\\film-fr.mp4', title: 'Film FR v3, 4 corrections', askedBy: { appId: 'm', label: 'Cursor' },
  createdAt: 1, state: 'approved', version: 1, answers: [], lang: 'fr', platforms: ['youtube'], ...over,
});
const videoOf = (review: PanelReview) => buildFilms([review])[0]!.videos[0]!;

const transcript = { source: 'agent' as const, lang: 'fr', text: 'Bonjour.\nVotre mémoire reste chez vous.', file: 'C:\\g\\film-fr.mp4', size: 9, mtimeMs: 1, at: 2 };
// Proposals kept before doc 244 §18: the ideas are one sentence each, and no `ideas`.
const assist = { titles: ['Votre mémoire reste chez vous', 'Sans cloud'], description: 'Une mémoire locale.', thumbs: ['Irina devant un coffre, “Chez vous”'], model: 'auto', transcriptAt: 2, at: 3 };
const ideas = [
  { picture: 'A steel safe on the right, door ajar, warm light inside, dark calm ground, left half empty.', words: 'Rien ne *sort*', template: 'studio', accent: 'teal' },
  { picture: 'A cut network cable on a dark desk, lower third empty.', words: 'Câble *coupé*', template: 'band', accent: 'red' },
];
const assistNow = { ...assist, thumbs: [], ideas };

type Fn = ReturnType<typeof vi.fn>;
const api = window.mnemo.review as unknown as { transcript: Fn };
const model = window.mnemo.model as unknown as { infer: Fn; abort: Fn };

beforeEach(() => {
  api.transcript = vi.fn().mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist: null } });
  model.infer = vi.fn();
  model.abort = vi.fn().mockResolvedValue(undefined);
});

describe('the proposals, pure (doc 244 §16.3)', () => {
  it('ask in the VIDEO language, with the platforms, and say when the transcript was cut', () => {
    const p = buildAssistPrompt({ transcript: 'a\n'.repeat(20_000), language: 'French', workingTitle: 'Film FR v3', platforms: ['YouTube'] });
    expect(p.systemPrompt).toContain('Write everything in French');
    expect(p.prompt).toContain('Platforms: YouTube');
    expect(p.cut).toBe(true);
    expect(p.prompt).toContain('beginning of the video only');
    expect(cutTranscript('court').cut).toBe(false);
  });
  it('no em or en dash reaches a proposal (house rule, Tony 2026-11-18); a hyphen inside a word stays', () => {
    expect(withoutDashes('your data—notes, photos—into a vault')).toBe('your data, notes, photos, into a vault');
    expect(withoutDashes('Local – private – yours.')).toBe('Local, private, yours.');
    expect(withoutDashes('— A list line\nsandboxed app')).toBe('A list line\nsandboxed app');
    expect(withoutDashes('end —.')).toBe('end.');
    expect(withoutDashes('local-first')).toBe('local-first');
    const parsed = parseAssistAnswer(JSON.stringify({ titles: ['Mnemosyne OS — your memory'], description: 'A vault—on your machine.', thumbs: ['A vault – glowing'] }));
    expect(JSON.stringify(parsed)).not.toMatch(/[—–]/);
    expect(parsed?.titles).toEqual(['Mnemosyne OS, your memory']);
  });

  it('a thumbnail idea splits into the picture to draw and the words for the template', () => {
    expect(splitIdea('A laptop on a dark desk, three chips glowing, \u201cEvery chip alone\u201d')).toEqual({ picture: 'A laptop on a dark desk, three chips glowing', words: 'Every chip alone' });
    expect(splitIdea('Un coffre lumineux \u00ab Chez vous \u00bb')).toEqual({ picture: 'Un coffre lumineux', words: 'Chez vous' });
    expect(splitIdea('No words here')).toEqual({ picture: 'No words here', words: '' });
    // As the first proposals were kept: the closing quote was taken off at reading.
    expect(splitIdea('Un bureau minimaliste avec des dossiers. "Votre mémoire numérique')).toEqual({ picture: 'Un bureau minimaliste avec des dossiers.', words: 'Votre mémoire numérique' });
  });

  it('read a fenced JSON answer; drop a title over 100 characters; refuse an answer with no description', () => {
    const raw = '```json\n{"titles": ["« Un »", "' + 'x'.repeat(120) + '"], "description": " D "}\n```';
    expect(parseAssistAnswer(raw)).toEqual({ titles: ['Un'], description: 'D' });
    expect(parseAssistAnswer('{"titles": ["a"], "description": " "}')).toBeNull();
    expect(parseAssistAnswer('pas de JSON')).toBeNull();
  });

  it('the first call no longer asks for thumbnail ideas: they are their own call (doc 244 §18)', () => {
    const p = buildAssistPrompt({ transcript: 'a', language: 'French', workingTitle: 'Film', platforms: [] });
    expect(p.systemPrompt).not.toMatch(/thumb/i);
  });

  it('the thumbnail call carries the title, the shape, the house rules and what the templates draw', () => {
    const p = buildThumbPrompt({ transcript: 'Votre mémoire reste chez vous.', language: 'French', title: 'Sans cloud', shape: 'portrait', rules: 'Mnemosyne, never Nemosyne.' });
    expect(p.prompt).toContain('Title of the video: Sans cloud');
    expect(p.prompt).toContain('Shape of the thumbnail: portrait');
    expect(p.systemPrompt).toContain('The "words" are in French');
    expect(p.systemPrompt).toContain('ONE subject');
    // The picture model writes the words: the call never asks for a picture without text.
    expect(p.systemPrompt).toContain('writes your words on it itself');
    expect(p.systemPrompt).not.toMatch(/NO text|background/i);
    expect(p.systemPrompt).toContain('floating folders');
    expect(p.systemPrompt).toContain('"studio", "band", "center"');
    expect(p.systemPrompt).toContain('"amber", "teal", "red", "purple", "green"');
    expect(p.systemPrompt).toContain('<<<RULES\nMnemosyne, never Nemosyne.\nRULES>>>');
  });

  it('read the ideas: an idea with no words is dropped, an unknown template falls back, quotes, dashes and a final dot go', () => {
    const raw = '```json\n' + JSON.stringify({ ideas: [
      { picture: 'A safe — on the right.', words: '« Rien ne *sort*. »', template: 'poster', accent: 'teal' },
      { picture: 'No words here', words: ' ', template: 'band', accent: 'red' },
      { picture: 'A cut cable.', words: 'Sans cloud', template: 'band', accent: 'pink' },
    ] }) + '\n```';
    expect(parseThumbAnswer(raw)).toEqual([
      { picture: 'A safe, on the right.', words: 'Rien ne *sort*', template: 'studio', accent: 'teal' },
      { picture: 'A cut cable.', words: 'Sans cloud', template: 'band', accent: 'amber' },
    ]);
    expect(parseThumbAnswer('{"ideas": []}')).toBeNull();
    expect(parseThumbAnswer('{"thumbs": ["a"]}')).toBeNull();
    expect(parseThumbAnswer('rien')).toBeNull();
  });
});

describe('the Content card (doc 244 §16)', () => {
  it('asks the transcript of the LAST version in the video language, and offers Whisper when there is none', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'none', assist: null } });
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    await screen.findByText('review.assist.none');
    expect(api.transcript).toHaveBeenCalledWith({ id: 'rv_0000000000000001', action: 'get', lang: 'fr' });
    api.transcript.mockResolvedValue({ success: true, data: { state: 'running', atS: null, totalS: null, assist: null } });
    fireEvent.click(screen.getByText('review.assist.transcribe'));
    await waitFor(() => expect(api.transcript).toHaveBeenCalledWith({ id: 'rv_0000000000000001', action: 'run', lang: 'fr' }));
    await screen.findByText('review.assist.runningStart');
  });

  it('a stale transcript is said, and offers to transcribe again; no proposal from it', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'stale', transcript, assist: null } });
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    await screen.findByText('review.assist.stale');
    expect(screen.getByText('review.assist.transcribeAgain')).toBeTruthy();
    expect(screen.queryByText('review.assist.propose')).toBeNull();
  });

  it('two model calls without memory, the thumbnail one given the first title, both kept at once; then a title click sets the public title', async () => {
    model.infer
      .mockResolvedValueOnce({ success: true, text: JSON.stringify({ titles: assist.titles, description: assist.description }) })
      .mockResolvedValueOnce({ success: true, text: JSON.stringify({ ideas }) });
    api.transcript.mockResolvedValueOnce({ success: true, data: { state: 'ready', transcript, assist: null } })
      .mockResolvedValueOnce({ success: true, data: { state: 'ready', transcript, assist: assistNow } });
    const onMarkVideo = vi.fn().mockResolvedValue(true);
    const onThumbIdea = vi.fn();
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={onMarkVideo} onThumbIdea={onThumbIdea} />);
    fireEvent.change(await screen.findByLabelText('review.assist.engine'), { target: { value: 'local' } });
    fireEvent.click(screen.getByText('review.assist.propose'));
    await screen.findByText('Sans cloud');
    expect(model.infer).toHaveBeenCalledTimes(2);
    for (const call of model.infer.mock.calls) expect(call[0]).toEqual(expect.objectContaining({ disableRAG: true, disableImageRecall: true, stream: false, forceMode: 'local' }));
    const second = model.infer.mock.calls[1]![0] as { systemPrompt: string; prompt: string };
    expect(second.systemPrompt).toContain('The rules of a thumbnail');
    expect(second.prompt).toContain('Title of the video: Votre mémoire reste chez vous');
    expect(api.transcript).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'assist', assist: expect.objectContaining({ titles: assist.titles, ideas }) }));
    // An idea shows its words without the asterisks, and leaves whole for the generator.
    expect(screen.getByText('Rien ne sort')).toBeTruthy();
    fireEvent.click(screen.getAllByText('review.assist.toGenerator')[0]!);
    expect(onThumbIdea).toHaveBeenCalledWith(ideas[0]);
    fireEvent.click(screen.getByText('Sans cloud'));
    await waitFor(() => expect(onMarkVideo).toHaveBeenCalledWith({ postTitle: 'Sans cloud' }));
  });

  it('🚨 a thumbnail call that fails loses nothing of the first: titles and description kept, the failure said', async () => {
    model.infer
      .mockResolvedValueOnce({ success: true, text: JSON.stringify({ titles: assist.titles, description: assist.description }) })
      .mockResolvedValueOnce({ success: false, error: 'QUOTA' });
    api.transcript.mockResolvedValueOnce({ success: true, data: { state: 'ready', transcript, assist: null } })
      .mockResolvedValueOnce({ success: true, data: { state: 'ready', transcript, assist: { ...assist, thumbs: [], ideas: [] } } });
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.propose'));
    await screen.findByText('review.assist.ideasFailed {"error":"QUOTA"}');
    expect(api.transcript).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'assist', assist: expect.objectContaining({ titles: assist.titles, ideas: [] }) }));
    expect(screen.getByText('Sans cloud')).toBeTruthy();
    // The ideas can be asked alone, without paying for the titles again.
    expect(screen.getByText('review.assist.ideasFirst')).toBeTruthy();
  });

  it('« New ideas » is the thumbnail call alone, for the public title as it stands; titles and description are kept as they were', async () => {
    api.transcript.mockResolvedValueOnce({ success: true, data: { state: 'ready', transcript, assist: assistNow } })
      .mockResolvedValueOnce({ success: true, data: { state: 'ready', transcript, assist: { ...assistNow, ideas: [ideas[1]] } } });
    model.infer.mockResolvedValueOnce({ success: true, text: JSON.stringify({ ideas: [ideas[1]] }) });
    render(<ContentCard video={videoOf(r({ postTitle: 'Sans cloud' }))} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.ideasAgain'));
    await waitFor(() => expect(screen.queryByText('Rien ne sort')).toBeNull());
    expect(model.infer).toHaveBeenCalledTimes(1);
    const sent = model.infer.mock.calls[0]![0] as { systemPrompt: string; prompt: string };
    expect(sent.systemPrompt).toContain('The rules of a thumbnail');
    expect(sent.prompt).toContain('Title of the video: Sans cloud');
    expect(api.transcript).toHaveBeenLastCalledWith(expect.objectContaining({
      action: 'assist', assist: { titles: assist.titles, description: assist.description, ideas: [ideas[1]], model: 'auto' },
    }));
  });

  it('🚨 the description never replaces a text already written without asking; an idea goes to the generator, nothing paid', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist } });
    const onMarkVideo = vi.fn().mockResolvedValue(true);
    const onThumbIdea = vi.fn();
    render(<ContentCard video={videoOf(r({ caption: 'Mon texte' }))} t={t} lang="fr" onMarkVideo={onMarkVideo} onThumbIdea={onThumbIdea} />);
    fireEvent.click(await screen.findByText('review.assist.useDescription'));
    expect(onMarkVideo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('review.assist.replaceNo'));
    expect(onMarkVideo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('review.assist.useDescription'));
    fireEvent.click(screen.getByText('review.assist.replaceYes'));
    await waitFor(() => expect(onMarkVideo).toHaveBeenCalledWith({ caption: 'Une mémoire locale.' }));
    fireEvent.click(screen.getByText('review.assist.toGenerator'));
    // Kept before doc 244 §18: the sentence is read as an idea, on the first template and accent.
    expect(onThumbIdea).toHaveBeenCalledWith({ picture: 'Irina devant un coffre', words: 'Chez vous', template: 'studio', accent: 'amber' });
    expect(model.infer).not.toHaveBeenCalled();
  });

  it('in Prepare, an idea opens the thumbnail generator with its sentence, and nothing is paid', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist } });
    const video = videoOf(r({ postTitle: 'Votre mémoire reste chez vous' }));
    render(<PreparePanel video={video} t={t} lang="fr" mkey={null} onMarkVideo={vi.fn().mockResolvedValue(true)} onReview={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.toGenerator'));
    await waitFor(() => expect(screen.getByDisplayValue(/^review\.thumb\.ideaPromptNoKey .*Irina devant un coffre/)).toBeTruthy());
    expect(model.infer).not.toHaveBeenCalled();
  });

  it('a public title chosen while Prepare is open becomes the title of the thumbnail sentence, unless the person typed their own', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist } });
    const props = { t, lang: 'fr', mkey: null, onMarkVideo: vi.fn().mockResolvedValue(true), onReview: vi.fn() };
    const { rerender } = render(<PreparePanel video={videoOf(r())} {...props} />);
    fireEvent.click(await screen.findByText('review.thumb.way.generate'));
    const field = () => screen.getByDisplayValue(/review\.thumb\.prompt/) as HTMLTextAreaElement;
    await waitFor(() => expect(field().value).toContain('Film FR'));
    rerender(<PreparePanel video={videoOf(r({ postTitle: 'Sans cloud' }))} {...props} />);
    await waitFor(() => expect(field().value).toContain('Sans cloud'));
    fireEvent.change(field(), { target: { value: 'review.thumb.prompt mine' } });
    rerender(<PreparePanel video={videoOf(r({ postTitle: 'Autre titre' }))} {...props} />);
    expect(field().value).toBe('review.thumb.prompt mine');
  });

  it('writing rules imported from a file ride with the call, and win over the transcript spelling (doc 244 §16.8)', async () => {
    const rulesApi = window.mnemo.review as unknown as { writingRules: Fn };
    const dialog = window.mnemo.dialog as unknown as { selectFile: Fn };
    rulesApi.writingRules = vi.fn().mockImplementation(async (req: { kind?: string; action: string }) => ({
      success: true,
      data: { rules: !req.kind && req.action === 'import' ? { name: 'style.md', from: 'C:\\u\\style.md', text: 'Mnemosyne, never Nemosyne.', at: 1 } : null },
    }));
    dialog.selectFile = vi.fn().mockResolvedValue('C:\\u\\style.md');
    model.infer.mockResolvedValue({ success: true, text: 'nothing' });
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    await screen.findByText('review.assist.rulesNone');
    // Two rows import a file: the writing rules first, the thumbnail rules under them.
    fireEvent.click(screen.getAllByText('review.assist.rulesImport')[0]!);
    await screen.findByText('review.assist.rulesOn {"name":"style.md"}');
    expect(rulesApi.writingRules).toHaveBeenLastCalledWith({ action: 'import', path: 'C:\\u\\style.md' });
    fireEvent.click(screen.getByText('review.assist.propose'));
    await waitFor(() => expect(model.infer).toHaveBeenCalled());
    const sent = model.infer.mock.calls[0]![0] as { systemPrompt: string };
    expect(sent.systemPrompt).toContain('<<<RULES\nMnemosyne, never Nemosyne.\nRULES>>>');
  });

  it('the person\u2019s own thumbnail rules stand in place of the house rules, read again at the call; \u00ab Edit \u00bb starts the file from the house rules (doc 244 \u00a718.9)', async () => {
    const rulesApi = window.mnemo.review as unknown as { writingRules: Fn };
    const before = rulesApi.writingRules;
    // The file changes between the opening of the card and the ask: an IDE's agent rewrote it.
    let text = 'Always a face.';
    rulesApi.writingRules = vi.fn().mockImplementation(async (req: { kind?: string; action: string }) => ({
      success: true,
      data: { rules: req.kind === 'thumb' ? { name: 'review-thumbnail-rules.md', from: 'C:\\m\\review-thumbnail-rules.md', text, at: 1 } : null },
    }));
    try {
      api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist: assistNow } });
      model.infer.mockResolvedValue({ success: true, text: JSON.stringify({ ideas }) });
      render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
      await screen.findByText('review.assist.thumbRulesOn {"name":"review-thumbnail-rules.md"}');
      text = 'Never a desk. Always the channel mascot.';
      fireEvent.click(screen.getByText('review.assist.ideasAgain'));
      await waitFor(() => expect(model.infer).toHaveBeenCalled());
      const sent = model.infer.mock.calls[0]![0] as { systemPrompt: string };
      expect(sent.systemPrompt).toContain('<<<THUMBNAIL_RULES\nNever a desk. Always the channel mascot.\nTHUMBNAIL_RULES>>>');
      expect(sent.systemPrompt).not.toContain('ONE subject');
      // The shape of the answer is not theirs to change.
      expect(sent.systemPrompt).toContain('{"ideas": [');
      fireEvent.click(screen.getByText('review.assist.thumbRulesEdit'));
      await waitFor(() => expect(rulesApi.writingRules).toHaveBeenLastCalledWith({ kind: 'thumb', action: 'edit', seed: expect.stringContaining('- ONE subject, large, off centre.') }));
      await screen.findByText('review.assist.thumbRulesOpened');
      // « House rules » would delete what the person wrote: asked first, and « keep » deletes nothing.
      fireEvent.click(screen.getByText('review.assist.thumbRulesClear'));
      expect(screen.getByRole('alertdialog', { name: 'review.assist.thumbRulesAskClear' })).toBeTruthy();
      fireEvent.click(screen.getByText('review.assist.thumbRulesKeep'));
      expect(screen.queryByRole('alertdialog', { name: 'review.assist.thumbRulesAskClear' })).toBeNull();
      expect(rulesApi.writingRules).not.toHaveBeenCalledWith({ kind: 'thumb', action: 'clear' });
      fireEvent.click(screen.getByText('review.assist.thumbRulesClear'));
      fireEvent.click(screen.getByText('review.assist.thumbRulesYesClear'));
      await waitFor(() => expect(rulesApi.writingRules).toHaveBeenLastCalledWith({ kind: 'thumb', action: 'clear' }));
    } finally {
      rulesApi.writingRules = before;
    }
  });

  it('the thumbnail rules speak for themselves: a file read cut or too big is said at every read, an import and a failure name thumbnail rules', async () => {
    const rulesApi = window.mnemo.review as unknown as { writingRules: Fn };
    const dialog = window.mnemo.dialog as unknown as { selectFile: Fn };
    const before = rulesApi.writingRules;
    const kept = { name: 'review-thumbnail-rules.md', from: 'C:\\m\\review-thumbnail-rules.md', text: 'Always a face.', at: 1 };
    let thumb: unknown = { success: true, data: { rules: kept, cut: true } };
    rulesApi.writingRules = vi.fn().mockImplementation(async (req: { kind?: string }) => (req.kind === 'thumb' ? thumb : { success: true, data: { rules: null } }));
    dialog.selectFile = vi.fn().mockResolvedValue('C:\\u\\thumbs.md');
    try {
      render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
      // The file grew in the editor, or an agent rewrote it: no import was made, and the cut is said.
      await screen.findByText('review.assist.thumbRulesCut');
      thumb = { success: true, data: { rules: kept, cut: false } };
      // A file is already there: the import asks before it replaces it, and « keep » imports nothing.
      fireEvent.click(screen.getByText('review.assist.thumbRulesImport'));
      await screen.findByRole('alertdialog', { name: 'review.assist.thumbRulesAskImport' });
      expect(rulesApi.writingRules).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'import' }));
      fireEvent.click(screen.getByText('review.assist.thumbRulesKeep'));
      expect(rulesApi.writingRules).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'import' }));
      fireEvent.click(screen.getByText('review.assist.thumbRulesImport'));
      await screen.findByRole('alertdialog', { name: 'review.assist.thumbRulesAskImport' });
      fireEvent.click(screen.getByText('review.assist.replaceYes'));
      await screen.findByText('review.assist.thumbRulesImported');
      expect(rulesApi.writingRules).toHaveBeenLastCalledWith({ kind: 'thumb', action: 'import', path: 'C:\\u\\thumbs.md' });
      expect(screen.queryByText('review.assist.rulesImported')).toBeNull();
      expect(screen.queryByText('review.assist.thumbRulesCut')).toBeNull();
      // Too big to be read: said, the file can still be removed from here, and replacing it is asked too.
      thumb = { success: true, data: { rules: null, cut: false, tooBig: true } };
      fireEvent.click(screen.getByText('review.assist.thumbRulesImport'));
      await screen.findByText('review.assist.thumbRulesTooBig');
      expect(screen.getByText('review.assist.thumbRulesClear')).toBeTruthy();
      await screen.findByRole('alertdialog', { name: 'review.assist.thumbRulesAskImport' });
      fireEvent.click(screen.getByText('review.assist.thumbRulesKeep'));
      thumb = { success: false, error: 'EMPTY' };
      fireEvent.click(screen.getByText('review.assist.thumbRulesImport'));
      await screen.findByText('review.assist.thumbRulesFailed {"error":"review.assist.rulesErr.EMPTY"}');
      expect(screen.queryByText(/^review\.assist\.rulesFailed/)).toBeNull();
    } finally {
      rulesApi.writingRules = before;
    }
  });

  it('with no rules file there is nothing to lose: the import is made without a question, unless a file appeared since the card opened', async () => {
    const rulesApi = window.mnemo.review as unknown as { writingRules: Fn };
    const dialog = window.mnemo.dialog as unknown as { selectFile: Fn };
    const before = rulesApi.writingRules;
    const kept = { name: 'review-thumbnail-rules.md', from: 'C:\\m\\review-thumbnail-rules.md', text: 'Always a face.', at: 1 };
    let onDisk: unknown = null;
    rulesApi.writingRules = vi.fn().mockImplementation(async (req: { kind?: string; action: string }) => {
      if (req.kind !== 'thumb') return { success: true, data: { rules: null } };
      if (req.action === 'import') onDisk = kept;
      return { success: true, data: { rules: onDisk, cut: false } };
    });
    dialog.selectFile = vi.fn().mockResolvedValue('C:\\u\\thumbs.md');
    try {
      const { unmount } = render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
      await screen.findByText('review.assist.thumbRulesHouse');
      fireEvent.click(screen.getByText('review.assist.thumbRulesImport'));
      await screen.findByText('review.assist.thumbRulesImported');
      expect(screen.queryByRole('alertdialog', { name: 'review.assist.thumbRulesAskImport' })).toBeNull();
      unmount();
      // The card shows the house rules, then an agent of the IDE writes the file: the import reads again, and asks.
      onDisk = null;
      render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
      await screen.findByText('review.assist.thumbRulesHouse');
      onDisk = kept;
      (rulesApi.writingRules as ReturnType<typeof vi.fn>).mockClear();
      fireEvent.click(screen.getByText('review.assist.thumbRulesImport'));
      await screen.findByRole('alertdialog', { name: 'review.assist.thumbRulesAskImport' });
      expect(rulesApi.writingRules).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'import' }));
    } finally {
      rulesApi.writingRules = before;
    }
  });

  it('\ud83d\udea8 proposals paid for are kept when the card closes during the call, and shown when it opens again', async () => {
    let answerFirst: (v: unknown) => void = () => {};
    model.infer.mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve; }));
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist: null } });
    const { unmount } = render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.propose'));
    await waitFor(() => expect(model.infer).toHaveBeenCalledTimes(1));
    // The person moves to another step while the model writes.
    unmount();
    answerFirst({ success: true, text: JSON.stringify({ titles: assist.titles, description: assist.description }) });
    await waitFor(() => expect(api.transcript).toHaveBeenCalledWith(expect.objectContaining({ action: 'assist', assist: expect.objectContaining({ titles: assist.titles, ideas: [] }) })));
    // Nobody is there to read ideas: the second call is not made.
    expect(model.infer).toHaveBeenCalledTimes(1);
  });

  it('\u00ab Propose again \u00bb whose thumbnail call fails keeps the ideas already there, never replaces them by none', async () => {
    model.infer
      .mockResolvedValueOnce({ success: true, text: JSON.stringify({ titles: ['Autre titre'], description: 'Autre texte.' }) })
      .mockResolvedValueOnce({ success: false, error: 'QUOTA' });
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist: assistNow } });
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.proposeAgain'));
    await screen.findByText('review.assist.ideasFailed {"error":"QUOTA"}');
    expect(api.transcript).toHaveBeenCalledWith(expect.objectContaining({ action: 'assist', assist: expect.objectContaining({ titles: ['Autre titre'], ideas }) }));
  });

  it('\u00ab New ideas \u00bb says when the transcript was read at its beginning only, as \u00ab Propose \u00bb does', async () => {
    const long = { ...transcript, text: 'mot\n'.repeat(12_000) };
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript: long, assist: assistNow } });
    model.infer.mockResolvedValueOnce({ success: true, text: JSON.stringify({ ideas }) });
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.ideasAgain'));
    await screen.findByText('review.assist.cut');
    expect((model.infer.mock.calls[0]![0] as { prompt: string }).prompt).toContain('beginning of the video only');
  });

  it('an old idea with no words, on a video with no public title, sends the working title cleaned, never a raw file name', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist: { ...assist, thumbs: ['Un coffre lumineux'] } } });
    render(<PreparePanel video={videoOf(r({ title: 'Vectorisation 768D (FR, 2m56s)' }))} t={t} lang="fr" mkey={null} onMarkVideo={vi.fn().mockResolvedValue(true)} onReview={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.toGenerator'));
    await waitFor(() => expect(screen.getByDisplayValue(/^review\.thumb\.ideaPrompt/)).toBeTruthy());
    const prompt = (screen.getByDisplayValue(/^review\.thumb\.ideaPrompt/) as HTMLTextAreaElement).value;
    expect(prompt).toContain('"words":"Vectorisation 768D"');
  });

  it('Whisper gets the VIDEO language, never the app\u2019s; the card reads the LAST version (M78, M79)', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'none', assist: null } });
    const v1 = r({ id: 'rv_0000000000000001', lang: 'es', version: 1 });
    const v2 = r({ id: 'rv_0000000000000002', parentId: v1.id, version: 2, file: 'C:\\g\\film-es-v2.mp4', createdAt: 5 });
    render(<ContentCard video={buildFilms([v1, v2])[0]!.videos[0]!} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    await screen.findByText('review.assist.none');
    expect(api.transcript).toHaveBeenCalledWith({ id: 'rv_0000000000000002', action: 'get', lang: 'es' });
  });

  it('proposals kept before the dash rule lose their dashes when shown and taken; the engine choice is never shown as a model', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist: { ...assist, description: 'Une m\u00e9moire\u2014locale.', model: 'cloud' } } });
    const onMarkVideo = vi.fn().mockResolvedValue(true);
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={onMarkVideo} onThumbIdea={vi.fn()} />);
    expect(await screen.findByText('Une m\u00e9moire, locale.')).toBeTruthy();
    expect(screen.queryByText('cloud')).toBeNull();
    fireEvent.click(screen.getByText('review.assist.useDescription'));
    await waitFor(() => expect(onMarkVideo).toHaveBeenCalledWith({ caption: 'Une m\u00e9moire, locale.' }));
  });

  it('in Prepare, an idea sends the generator its picture AND its words: the picture model writes them itself (Tony, 2026-11-18)', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist: assistNow } });
    render(<PreparePanel video={videoOf(r())} t={t} lang="fr" mkey={null} onMarkVideo={vi.fn().mockResolvedValue(true)} onReview={vi.fn()} />);
    fireEvent.click((await screen.findAllByText('review.assist.toGenerator'))[0]!);
    await waitFor(() => expect(screen.getByDisplayValue(/^review\.thumb\.ideaPrompt/)).toBeTruthy());
    const prompt = (screen.getByDisplayValue(/^review\.thumb\.ideaPrompt/) as HTMLTextAreaElement).value;
    // The words ride without the asterisks of the accent, and the picture without its final dot.
    // The accent of the idea rides too: its colour by name, and the word it starred.
    expect(prompt).toBe(`review.thumb.ideaPrompt ${JSON.stringify({ idea: 'A steel safe on the right, door ajar, warm light inside, dark calm ground, left half empty', words: 'Rien ne sort', accent: 'review.thumb.accents.teal', key: 'sort' })}`);
  });

  it('an idea with no starred word still names its colour, and leaves the key word to the picture model', async () => {
    const plain = [{ picture: 'A cut network cable on a dark desk.', words: 'Sans cloud', template: 'band', accent: 'red' }];
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist: { ...assist, thumbs: [], ideas: plain } } });
    render(<PreparePanel video={videoOf(r())} t={t} lang="fr" mkey={null} onMarkVideo={vi.fn().mockResolvedValue(true)} onReview={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.toGenerator'));
    await waitFor(() => expect(screen.getByDisplayValue(/^review\.thumb\.ideaPromptNoKey/)).toBeTruthy());
    expect((screen.getByDisplayValue(/^review\.thumb\.ideaPromptNoKey/) as HTMLTextAreaElement).value)
      .toBe(`review.thumb.ideaPromptNoKey ${JSON.stringify({ idea: 'A cut network cable on a dark desk', words: 'Sans cloud', accent: 'review.thumb.accents.red' })}`);
  });

  it('an idea kept with no words sends the public title as the words to write', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist: { ...assist, thumbs: ['Un coffre lumineux'] } } });
    render(<PreparePanel video={videoOf(r({ postTitle: 'Sans cloud' }))} t={t} lang="fr" mkey={null} onMarkVideo={vi.fn().mockResolvedValue(true)} onReview={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.toGenerator'));
    await waitFor(() => expect((screen.getByDisplayValue(/^review\.thumb\.ideaPrompt/) as HTMLTextAreaElement).value).toContain('"words":"Sans cloud"'));
  });

  it('a still picture in Prepare has no Content card: it has no words to transcribe', async () => {
    render(<PreparePanel video={videoOf(r({ file: 'C:\\g\\visuel.png' }))} t={t} lang="fr" mkey={null} onMarkVideo={vi.fn()} onReview={vi.fn()} />);
    await waitFor(() => expect(screen.queryByText('review.assist.label')).toBeNull());
  });

  it('« Propose » refused for want of credit shows the packs under its line, read off errorCode; another refusal does not', async () => {
    model.infer.mockResolvedValueOnce({ success: false, error: 'No Mnemosyne account.', errorCode: 'no_account' });
    const { unmount } = render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.propose'));
    await screen.findByText('review.assist.modelFailed {"error":"No Mnemosyne account."}');
    expect(screen.getByTestId('review-credit-packs')).toBeTruthy();
    unmount();

    model.infer.mockResolvedValueOnce({ success: false, error: 'Key refused.', errorCode: 'CLOUD_AUTH_FAILED' });
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.propose'));
    await screen.findByText('review.assist.modelFailed {"error":"Key refused."}');
    expect(screen.queryByTestId('review-credit-packs')).toBeNull();
  });

  it('« New ideas » refused for want of credit shows the packs too', async () => {
    api.transcript.mockResolvedValue({ success: true, data: { state: 'ready', transcript, assist: assistNow } });
    model.infer.mockResolvedValueOnce({ success: false, error: 'Credits spent.', errorCode: 'CLOUD_CREDITS_EXHAUSTED' });
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.ideasAgain'));
    await screen.findByText('review.assist.ideasFailed {"error":"Credits spent."}');
    expect(screen.getByTestId('review-credit-packs')).toBeTruthy();
  });

  it('an unreadable answer is said and nothing is kept', async () => {
    model.infer.mockResolvedValue({ success: true, text: 'Voici des idées !' });
    render(<ContentCard video={videoOf(r())} t={t} lang="fr" onMarkVideo={vi.fn()} onThumbIdea={vi.fn()} />);
    fireEvent.click(await screen.findByText('review.assist.propose'));
    await screen.findByText('review.assist.unreadable');
    expect(api.transcript).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'assist' }));
  });
});
