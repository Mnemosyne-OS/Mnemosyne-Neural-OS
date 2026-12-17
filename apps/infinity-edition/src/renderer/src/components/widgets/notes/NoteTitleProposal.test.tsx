// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteTitleProposal — a proposed title, kept, changed or dismissed (doc 31
 * §14.8). The writer still writing the note applies the answer; when none
 * did, the bar writes it itself.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import NoteTitleProposal from './NoteTitleProposal';
import { NOTE_TITLE_ANSWER_EVENT, NOTE_TITLE_OFFER_EVENT, NOTE_TITLE_PROPOSAL_EVENT, NOTE_WRITTEN_EVENT, type NoteTitleAnswer } from '../../../lib/noteDeepLink';

const PATH = 'C:/ws/notes/Écoute 2026-10-16 00h22.md';
let disk = '';

beforeEach(() => {
  disk = '---\ntitle: Écoute 2026-10-16 00h22\ntags: []\n---\n# Écoute 2026-10-16 00h22\n\nla phrase\n';
  window.mnemo.dialog.readFile = vi.fn().mockImplementation(async () => ({ success: true, content: disk }));
  window.mnemo.dialog.writeFile = vi.fn().mockImplementation(async (_p: string, c: string) => { disk = c; return { success: true }; });
});

const propose = (path: string, title: string) => act(() => {
  window.dispatchEvent(new CustomEvent(NOTE_TITLE_PROPOSAL_EVENT, { detail: { path, title } }));
});

describe('NoteTitleProposal', () => {
  it('nothing until a title is proposed for THIS note', () => {
    render(<NoteTitleProposal path={PATH} />);
    expect(screen.queryByTestId('note-title-proposal')).toBeNull();
    propose('C:/ws/notes/other.md', 'Autre');
    expect(screen.queryByTestId('note-title-proposal')).toBeNull();
    propose('c:\\ws\\notes\\Écoute 2026-10-16 00h22.md', 'Moteur Ferrari');
    expect(screen.getByTestId('note-title-proposal').textContent).toContain('Moteur Ferrari');
  });

  it('kept while a writer holds the note: the writer applies it, the bar writes nothing', async () => {
    const holder = (e: Event) => { (e as CustomEvent<NoteTitleAnswer>).detail.handled = true; };
    window.addEventListener(NOTE_TITLE_ANSWER_EVENT, holder);
    render(<NoteTitleProposal path={PATH} />);
    propose(PATH, 'Moteur Ferrari');
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-keep')); });
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
    expect(screen.queryByTestId('note-title-proposal')).toBeNull();
    window.removeEventListener(NOTE_TITLE_ANSWER_EVENT, holder);
  });

  it('kept once nobody writes the note: the bar writes the title and tells the reader', async () => {
    const written = vi.fn();
    window.addEventListener(NOTE_WRITTEN_EVENT, written);
    render(<NoteTitleProposal path={PATH} />);
    propose(PATH, 'Moteur Ferrari');
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-keep')); });
    await waitFor(() => expect(disk).toContain('# Moteur Ferrari\n'));
    expect(disk).toContain('title: Moteur Ferrari\n');
    expect(written).toHaveBeenCalled();
    window.removeEventListener(NOTE_WRITTEN_EVENT, written);
  });

  it('changed: the person\'s words, not the proposal', async () => {
    render(<NoteTitleProposal path={PATH} />);
    propose(PATH, 'Moteur Ferrari');
    fireEvent.click(screen.getByTestId('note-title-edit'));
    fireEvent.change(screen.getByTestId('note-title-input'), { target: { value: 'Ferrari 250, la culasse' } });
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-ok')); });
    await waitFor(() => expect(disk).toContain('# Ferrari 250, la culasse\n'));
  });

  it('dismissed: gone, nothing written', () => {
    render(<NoteTitleProposal path={PATH} />);
    propose(PATH, 'Moteur Ferrari');
    fireEvent.click(screen.getByTestId('note-title-dismiss'));
    expect(screen.queryByTestId('note-title-proposal')).toBeNull();
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('a write that fails is said, with the reason, and the proposal stays', async () => {
    window.mnemo.dialog.writeFile = vi.fn().mockResolvedValue({ success: false, error: 'EACCES' });
    render(<NoteTitleProposal path={PATH} />);
    propose(PATH, 'Moteur Ferrari');
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-keep')); });
    await waitFor(() => expect(screen.getByTestId('note-title-proposal').textContent).toContain('EACCES'));
  });
});

describe('an offer: the person is asked before anything leaves (doc 31 §14.13)', () => {
  const REQUEST = { systemPrompt: 'Title it.', prompt: 'Transcript: la phrase. Title:' };
  const offer = (provider: string | null) => act(() => {
    window.dispatchEvent(new CustomEvent(NOTE_TITLE_OFFER_EVENT, { detail: { path: PATH, provider, request: REQUEST } }));
  });
  let infer = vi.fn();
  const journal = () => vi.mocked(window.mnemo.logs.note);
  beforeEach(() => {
    infer = vi.fn().mockResolvedValue({ success: true, text: 'La culasse' });
    window.mnemo.model.infer = infer;
    journal().mockClear();
  });

  it('names where the paragraph would go, and sends NOTHING until « Envoyer »', async () => {
    render(<NoteTitleProposal path={PATH} />);
    offer('Google Gemini');
    expect(screen.getByTestId('note-title-proposal').textContent).toContain('Google Gemini');
    expect(screen.getByTestId('note-title-send')).toBeTruthy();
    expect(screen.getByTestId('note-title-write')).toBeTruthy();
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    expect(infer).not.toHaveBeenCalled();
  });

  it('⛔ « Non »: nothing sent, the manual title stays, and the refusal is written down', async () => {
    render(<NoteTitleProposal path={PATH} />);
    offer('Google Gemini');
    fireEvent.click(screen.getByTestId('note-title-no'));
    expect(screen.queryByTestId('note-title-send')).toBeNull();
    expect(journal()).toHaveBeenCalledWith(expect.stringMatching(/said no, nothing was sent to Google Gemini/));
    fireEvent.click(screen.getByTestId('note-title-write'));
    fireEvent.change(screen.getByTestId('note-title-input'), { target: { value: 'Ferrari 250' } });
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-ok')); });
    await waitFor(() => expect(disk).toContain('# Ferrari 250\n'));
    expect(infer).not.toHaveBeenCalled();
  });

  it('« Envoyer »: one call, on the CLOUD, with exactly the offered request, then a proposal', async () => {
    render(<NoteTitleProposal path={PATH} />);
    offer('Google Gemini');
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-send')); });
    await waitFor(() => expect(screen.getByTestId('note-title-proposal').textContent).toContain('La culasse'));
    expect(infer).toHaveBeenCalledTimes(1);
    expect(infer).toHaveBeenCalledWith(expect.objectContaining({ ...REQUEST, forceMode: 'cloud', disableRAG: true, disableImageRecall: true }));
    expect(journal()).toHaveBeenCalledWith(expect.stringMatching(/said yes, the first paragraph is sent to Google Gemini/));
    expect(window.mnemo.dialog.writeFile).not.toHaveBeenCalled();
  });

  it('no cloud set up: only the manual title, nothing to send', () => {
    render(<NoteTitleProposal path={PATH} />);
    offer(null);
    expect(screen.queryByTestId('note-title-send')).toBeNull();
    expect(screen.queryByTestId('note-title-no')).toBeNull();
    expect(screen.getByTestId('note-title-write')).toBeTruthy();
  });

  it('the cloud fails: said with its reason, the manual title stays, and no second send is offered', async () => {
    infer.mockResolvedValue({ success: false, error: 'HTTP 401' });
    render(<NoteTitleProposal path={PATH} />);
    offer('OpenAI');
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-send')); });
    await waitFor(() => expect(screen.getByTestId('note-title-proposal').textContent).toContain('HTTP 401'));
    expect(screen.queryByTestId('note-title-send')).toBeNull();
    expect(screen.getByTestId('note-title-write')).toBeTruthy();
  });

  it('an ask refused for want of credit shows the packs under the bar; another refusal does not', async () => {
    infer.mockResolvedValue({ success: false, error: '[Mnemosyne Cloud] no credit grant', errorCode: 'no_account' });
    const { unmount } = render(<NoteTitleProposal path={PATH} />);
    offer('Mnemosyne Cloud');
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-send')); });
    expect(await screen.findByTestId('note-title-credit-packs')).toBeTruthy();
    unmount();

    infer.mockResolvedValue({ success: false, error: 'HTTP 401', errorCode: 'CLOUD_AUTH_FAILED' });
    render(<NoteTitleProposal path={PATH} />);
    offer('OpenAI');
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-send')); });
    await waitFor(() => expect(screen.getByTestId('note-title-proposal').textContent).toContain('HTTP 401'));
    expect(screen.queryByTestId('note-title-credit-packs')).toBeNull();
  });

  it('typing the title during an ask: the late answer never replaces what the person types', async () => {
    let resolve: (v: unknown) => void = () => {};
    infer.mockImplementation(() => new Promise(r => { resolve = r; }));
    render(<NoteTitleProposal path={PATH} />);
    offer('Google Gemini');
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-send')); });
    fireEvent.click(screen.getByTestId('note-title-write'));
    fireEvent.change(screen.getByTestId('note-title-input'), { target: { value: 'Ma culasse' } });
    await act(async () => { resolve({ success: true, text: 'Trop tard' }); await new Promise(r => setTimeout(r, 0)); });
    expect((screen.getByTestId('note-title-input') as HTMLInputElement).value).toBe('Ma culasse');
    fireEvent.keyDown(screen.getByTestId('note-title-input'), { key: 'Escape' });
    expect(screen.queryByTestId('note-title-send')).toBeNull();
    expect(screen.getByTestId('note-title-write')).toBeTruthy();
  });

  it('dismissed while asking: the late answer never brings the bar back', async () => {
    let resolve: (v: unknown) => void = () => {};
    infer.mockImplementation(() => new Promise(r => { resolve = r; }));
    render(<NoteTitleProposal path={PATH} />);
    offer('Google Gemini');
    await act(async () => { fireEvent.click(screen.getByTestId('note-title-send')); });
    fireEvent.click(screen.getByTestId('note-title-dismiss'));
    expect(screen.queryByTestId('note-title-proposal')).toBeNull();
    await act(async () => { resolve({ success: true, text: 'Trop tard' }); await new Promise(r => setTimeout(r, 0)); });
    expect(screen.queryByTestId('note-title-proposal')).toBeNull();
  });
});
