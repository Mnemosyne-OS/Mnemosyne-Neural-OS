// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NoteTitleProposal — the bar a note reader shows about the note's title
 * (doc 31 §14.8, §14.13): a title a writer proposes, or an offer to ask one,
 * and always the way to type it oneself.
 *
 * - A proposed title (NOTE_TITLE_PROPOSAL_EVENT): keep it, change it, dismiss it.
 * - An offer (NOTE_TITLE_OFFER_EVENT): no local model could title the note, so
 *   the person is ASKED first (Tony, 2026-10-16: « demande d'autorisation et
 *   donner options donner un titre manuellement »). The bar names where the
 *   paragraph would go; ⛔ nothing is sent without « Envoyer », a « Non » sends
 *   nothing and leaves the manual title, and no cloud set up offers the manual
 *   title alone.
 * - Nothing changes in the note until the person answers.
 *
 * The answer goes back as NOTE_TITLE_ANSWER_EVENT. The writer still writing the
 * note (the orb's listen) applies it, so the note keeps ONE writer; when nobody
 * did (the listen has ended), this bar writes the title itself — the one write
 * a reader window makes, on a gesture of the person, and never while a writer
 * holds the file.
 *
 * @module widgets/notes/NoteTitleProposal
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import {
  NOTE_TITLE_ANSWER_EVENT, NOTE_TITLE_OFFER_EVENT, NOTE_TITLE_PROPOSAL_EVENT, NOTE_WRITTEN_EVENT, sameNotePath,
  type NoteTitleAnswer, type NoteTitleOffer, type NoteTitleProposal as Proposal,
} from '../../../lib/noteDeepLink';
import { TITLE_ASK_TIMEOUT_MS, cleanProposedTitle, retitleMarkdown } from '../../../lib/noteTitle';
import { creditRefusalOf, type CreditRefusal } from '../../../lib/creditRefusal';
import { CreditPacks } from '../wallet/CreditPacks';

/**
 * One line in main's journal (a renderer warning reaches nothing there). The
 * offer's answers are written down: after the fact, they are the only proof
 * that the paragraph left on a yes and on nothing else.
 */
function journal(line: string): void {
  try {
    window.mnemo?.logs?.note?.(`[note-reader] ${line}`);
  } catch (err) {
    console.warn('[note-reader] journal line lost:', line, err instanceof Error ? err.message : err);
  }
}

type Offer = Pick<NoteTitleOffer, 'provider' | 'request'>;

type State =
  | { kind: 'none' }
  /**
   * Asking may be offered (`provider` set) or only the manual title (`provider` null). `note`: why the last ask gave nothing.
   * `credit`: that ask was refused for want of Mnemosyne credit, so the packs are drawn under the bar.
   */
  | { kind: 'offer'; offer: Offer; note?: string; credit?: CreditRefusal }
  | { kind: 'asking'; offer: Offer }
  | { kind: 'proposed'; title: string }
  | { kind: 'editing'; draft: string; back: State }
  | { kind: 'saving'; title: string }
  | { kind: 'failed'; title: string; why: string };

/** The bar, or nothing when no title is proposed or offered for `path`. */
export default function NoteTitleProposal({ path }: { path: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<State>({ kind: 'none' });
  // Bumped whenever the bar is dismissed, answered, retargeted or unmounted: an
  // answer that comes back from the cloud after that is dropped, never shown
  // over a bar the person already closed.
  const genRef = useRef(0);
  const close = () => { genRef.current += 1; setState({ kind: 'none' }); };

  useEffect(() => () => { genRef.current += 1; }, [path]);

  useEffect(() => {
    const onProposal = (e: Event) => {
      const d = (e as CustomEvent<Proposal>).detail;
      if (!d || typeof d.title !== 'string' || !d.title.trim() || typeof d.path !== 'string' || !sameNotePath(d.path, path)) return;
      genRef.current += 1;
      setState({ kind: 'proposed', title: d.title.trim() });
    };
    const onOffer = (e: Event) => {
      const d = (e as CustomEvent<NoteTitleOffer>).detail;
      if (!d || typeof d.path !== 'string' || !sameNotePath(d.path, path) || !d.request) return;
      genRef.current += 1;
      setState({ kind: 'offer', offer: { provider: d.provider, request: d.request } });
    };
    window.addEventListener(NOTE_TITLE_PROPOSAL_EVENT, onProposal);
    window.addEventListener(NOTE_TITLE_OFFER_EVENT, onOffer);
    return () => {
      window.removeEventListener(NOTE_TITLE_PROPOSAL_EVENT, onProposal);
      window.removeEventListener(NOTE_TITLE_OFFER_EVENT, onOffer);
    };
  }, [path]);

  if (state.kind === 'none') return null;

  /** The person's title: to the writer if one holds the note, else written here. */
  const answer = async (title: string) => {
    const clean = title.replace(/[\r\n]+/g, ' ').trim();
    if (!clean) return;
    const detail: NoteTitleAnswer = { path, title: clean };
    window.dispatchEvent(new CustomEvent<NoteTitleAnswer>(NOTE_TITLE_ANSWER_EVENT, { detail }));
    if (detail.handled) { close(); return; }
    const gen = ++genRef.current;
    setState({ kind: 'saving', title: clean });
    try {
      const read = await withIpcTimeout(window.mnemo.dialog.readFile(path), 'dialog.readFile');
      if (!read.success || typeof read.content !== 'string') throw new Error(read.error ?? 'unreadable');
      const res = await withIpcTimeout(window.mnemo.dialog.writeFile(path, retitleMarkdown(read.content, clean)), 'dialog.writeFile');
      if (!res.success) throw new Error(res.error ?? 'unknown');
      window.dispatchEvent(new CustomEvent(NOTE_WRITTEN_EVENT, { detail: { path } }));
      if (gen === genRef.current) close();
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      console.warn('[note-reader] the title could not be written:', why);
      if (gen === genRef.current) setState({ kind: 'failed', title: clean, why });
    }
  };

  /** The person said yes: the paragraph goes to the provider named, for a title only. */
  const ask = async (offer: Offer) => {
    const gen = ++genRef.current;
    setState({ kind: 'asking', offer });
    journal(`title: the person said yes, the first paragraph is sent to ${offer.provider}`);
    const manualOnly: Offer = { provider: null, request: offer.request };
    // Read from the RAW code before the failure becomes a sentence.
    let credit: CreditRefusal | null = null;
    try {
      const res = await withIpcTimeout(window.mnemo.model.infer({
        ...offer.request, stream: false, disableRAG: true, disableImageRecall: true,
        forceMode: 'cloud', temperature: 0.3, maxTokens: 32,
      }) as Promise<{ success?: boolean; text?: string; error?: string; errorCode?: string } | undefined>, 'model.infer', TITLE_ASK_TIMEOUT_MS);
      if (!res || res.success === false || typeof res.text !== 'string') {
        credit = creditRefusalOf(res?.errorCode);
        throw new Error(res?.error ?? 'no text');
      }
      if (gen !== genRef.current) return;
      const title = cleanProposedTitle(res.text);
      if (!title) { setState({ kind: 'offer', offer: manualOnly, note: t('notes.reader.titleProposal.askEmpty') }); return; }
      setState({ kind: 'proposed', title });
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      journal(`title: asking ${offer.provider} failed (${why}), the manual title stays offered`);
      if (gen !== genRef.current) return;
      setState({
        kind: 'offer', offer: manualOnly, note: t('notes.reader.titleProposal.askFailed', { why }),
        ...(credit ? { credit } : {}),
      });
    }
  };

  /** The person said no: nothing is sent, the manual title stays. */
  const refuse = (offer: Offer) => {
    journal(`title: the person said no, nothing was sent to ${offer.provider}`);
    setState({ kind: 'offer', offer: { provider: null, request: offer.request } });
  };

  // Typing the title is offered in every case, during an ask too: it drops the
  // answer still on its way (the generation moves), and Escape comes back to
  // the manual title, never to an ask nobody waits for anymore.
  const write = (back: State, draft = '') => {
    genRef.current += 1;
    setState({ kind: 'editing', draft, back: back.kind === 'asking' ? { kind: 'offer', offer: { provider: null, request: back.offer.request } } : back });
  };
  const button = (testId: string, label: string, onClick: () => void, disabled = false) => (
    <button type="button" data-testid={testId} disabled={disabled} onClick={onClick} style={buttonStyle}>{label}</button>
  );

  if (state.kind === 'editing') {
    return (
      <div data-testid="note-title-proposal" role="status" style={barStyle}>
        <form
          onSubmit={e => { e.preventDefault(); void answer(state.draft); }}
          style={{ display: 'flex', gap: 6, alignItems: 'center', flex: 1 }}
        >
          <input
            data-testid="note-title-input"
            autoFocus
            value={state.draft}
            placeholder={t('notes.reader.titleProposal.placeholder')}
            onChange={e => setState({ ...state, draft: e.target.value })}
            onKeyDown={e => { if (e.key === 'Escape') setState(state.back); }}
            aria-label={t('notes.reader.titleProposal.label')}
            style={inputStyle}
          />
          <button type="submit" data-testid="note-title-ok" disabled={!state.draft.trim()} style={buttonStyle}>{t('notes.reader.titleProposal.ok')}</button>
        </form>
      </div>
    );
  }

  if (state.kind === 'offer' || state.kind === 'asking') {
    const { offer } = state;
    const asking = state.kind === 'asking';
    return (
      <div data-testid="note-title-proposal" role="status" style={barStyle}>
        <span style={{ flex: 1, minWidth: 0 }}>
          {state.kind === 'offer' && state.note ? `${state.note} ` : ''}
          {asking ? t('notes.reader.titleProposal.asking', { provider: offer.provider ?? '' })
            : offer.provider ? t('notes.reader.titleProposal.offer', { provider: offer.provider })
            : t('notes.reader.titleProposal.manualOnly')}
        </span>
        {offer.provider && !asking && button('note-title-send', t('notes.reader.titleProposal.send'), () => void ask(offer))}
        {offer.provider && !asking && button('note-title-no', t('notes.reader.titleProposal.no'), () => refuse(offer))}
        {button('note-title-write', t('notes.reader.titleProposal.write'), () => write(state))}
        {button('note-title-dismiss', t('notes.reader.titleProposal.dismiss'), close)}
        {/* The ask was refused for want of credit: the packs, on a line of their own under it. */}
        {state.kind === 'offer' && state.credit && (
          <div data-testid="note-title-credit-packs" style={{ flexBasis: '100%' }}>
            <CreditPacks />
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid="note-title-proposal" role="status" style={barStyle}>
      <span style={{ flex: 1, minWidth: 0 }}>
        {state.kind === 'failed'
          ? t('notes.reader.titleProposal.failed', { why: state.why })
          : t('notes.reader.titleProposal.label')}{' '}
        <strong style={{ color: 'var(--text-primary)' }}>{t('notes.reader.titleProposal.quoted', { title: state.title })}</strong>
      </span>
      {button('note-title-keep', t('notes.reader.titleProposal.keep'), () => void answer(state.title), state.kind === 'saving')}
      {button('note-title-edit', t('notes.reader.titleProposal.edit'), () => write(state, state.title), state.kind === 'saving')}
      {button('note-title-dismiss', t('notes.reader.titleProposal.dismiss'), close)}
    </div>
  );
}

const barStyle: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
  padding: '6px 10px', fontSize: 12, color: 'var(--text-secondary)',
  borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
};

const inputStyle: CSSProperties = {
  flex: 1, minWidth: 0, padding: '4px 6px', borderRadius: 6, fontSize: 12, outline: 'none',
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

const buttonStyle: CSSProperties = {
  padding: '3px 8px', borderRadius: 6, fontSize: 11, cursor: 'pointer',
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};
