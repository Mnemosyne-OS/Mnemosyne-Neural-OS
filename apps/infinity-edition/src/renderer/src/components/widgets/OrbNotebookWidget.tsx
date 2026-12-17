// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbNotebookWidget — the orb's notebook (doc 207 §6).
 *
 * Three zones in one window:
 *  1. the queue: each sentence the decision model flagged, with what the rule
 *     router did and what d1 read; the person labels it « command » or « no »,
 *     may rewrite it, may mark it « never share »;
 *  2. the notebook: numbers computed by main, each with what it rests on;
 *  3. share: the ticked lines, a pseudonym or nothing, the exact file shown
 *     before anything leaves, then a pull request on the common dataset.
 *
 * On a confirmed command the person may teach the orb the word that names
 * the window (OrbTeachWord), and sees every learned word with a Remove
 * button (OrbLearnedWords), doc 207 §14.
 *
 * Above them, the cross-check itself: install (a 445 MB download, only on a
 * click), on/off, remove. Every call runs under the 15 s deadline except the
 * install, which owns its progress bar. Three states each (rule 11).
 *
 * 2026-11-14 (voix-retirer-modele-verif): « Remove the model » asks twice, as
 * it does in Settings › Voice › Orb. One click here still deleted the 440 MB
 * download after the Settings button had learned to ask.
 *
 * @module widgets/OrbNotebookWidget
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { withDeadline } from './review/reviewPanelModel';
import {
  canShare, COMMAND_KINDS, filterCounts, FILTERS, inFilter, needsDownload, percent, tickedIds,
  type NotebookEntryView, type NotebookFilter,
} from './orbNotebook/orbNotebookModel';
import OrbReviewFar from './orbNotebook/OrbReviewFar';
import OrbTeachWord from './orbNotebook/OrbTeachWord';
import OrbLearnedWords from './orbNotebook/OrbLearnedWords';
import type { LearnedWord } from '../../lib/intentCatalogue';
import { useFarView } from '../../hooks/useFarView';
import './orbNotebook/orbNotebook.css';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;
type Status = NonNullable<Awaited<ReturnType<typeof window.mnemo.orbNotebook.status>>['data']>;
type Stats = Status['stats'];
type Load<T> = { state: 'reading' } | { state: 'error'; error: string } | { state: 'ready'; value: T };
type Preview = NonNullable<Awaited<ReturnType<typeof window.mnemo.orbNotebook.preview>>['data']>;
type ListValue = { entries: NotebookEntryView[]; stats: Stats; learned: LearnedWord[] };
/** The kinds a word can be taught for: opening a window, or an operation on one. */
const TEACHABLE = new Set(['action', 'window']);

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const mb = (bytes: number) => Math.round(bytes / 1_000_000);
/** How long « Remove the model » stays armed after its first click (the house two-step, as in Settings). */
const REMOVE_ARM_MS = 4000;
/** « Remove the model » armed, waiting for its second click. */
const armedRemove: React.CSSProperties = {
  color: 'var(--accent-danger-text)',
  borderColor: 'var(--accent-danger-text)',
  background: 'var(--accent-danger-bg)',
};

/** The orb's notebook window. */
export default function OrbNotebookWidget(props: Props) {
  const { t, lang } = useI18n();
  // [doc 207 §11.8] From afar the window shows the orb's turns live (OrbReviewFar).
  const far = useFarView(props.id);
  const [status, setStatus] = useState<Load<Status>>({ state: 'reading' });
  const [list, setList] = useState<Load<ListValue>>({ state: 'reading' });
  const [filter, setFilter] = useState<NotebookFilter>('todo');
  const [installPct, setInstallPct] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [contributor, setContributor] = useState('');
  const [preview, setPreview] = useState<Load<Preview> | null>(null);
  const [sent, setSent] = useState<{ pr: string } | { error: string } | null>(null);
  const [sending, setSending] = useState(false);
  // The first click on « Remove the model » arms it; the second, within
  // REMOVE_ARM_MS, removes. The timer never outlives the window.
  const [removeArmed, setRemoveArmed] = useState(false);
  const removeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (removeTimer.current) clearTimeout(removeTimer.current);
  }, []);

  const refresh = useCallback(async function refreshImpl() {
    try {
      const [s, l] = await Promise.all([withDeadline(window.mnemo.orbNotebook.status()), withDeadline(window.mnemo.orbNotebook.list())]);
      setStatus(s.success && s.data ? { state: 'ready', value: s.data } : { state: 'error', error: s.error ?? 'UNKNOWN' });
      setList(l.success && l.data ? { state: 'ready', value: { ...l.data, learned: l.data.learned ?? [] } as ListValue } : { state: 'error', error: l.error ?? 'UNKNOWN' });
    } catch (err) {
      setStatus({ state: 'error', error: errorOf(err) });
      setList({ state: 'error', error: errorOf(err) });
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const offChanged = window.mnemo.orbNotebook.onChanged(() => { void refresh(); });
    const offProgress = window.mnemo.orbNotebook.onInstallProgress((p) => setInstallPct(p.pct));
    return () => { offChanged(); offProgress(); };
  }, [refresh]);

  const entries = useMemo(() => (list.state === 'ready' ? list.value.entries : []), [list]);
  const counts = useMemo(() => filterCounts(entries), [entries]);
  const shown = useMemo(() => entries.filter((e) => inFilter(e, filter)), [entries, filter]);
  const toShare = useMemo(() => tickedIds(entries, ticked), [entries, ticked]);
  const learned = useMemo(() => (list.state === 'ready' ? list.value.learned : []), [list]);
  const noSentences = useMemo(() => entries.filter((e) => e.label?.verdict === 'no').map((e) => e.text), [entries]);

  /** Runs one notebook call; a refusal is shown, never swallowed. */
  const act = async (call: () => Promise<{ success: boolean; error?: string }>) => {
    setActionError(null);
    try {
      const r = await withDeadline(call());
      if (!r.success) setActionError(r.error ?? 'UNKNOWN');
    } catch (err) {
      setActionError(errorOf(err));
    }
  };

  /** Two clicks: the model is a 440 MB download that one slip of the pointer used to delete. */
  const onRemoveClick = () => {
    if (!removeArmed) {
      setRemoveArmed(true);
      if (removeTimer.current) clearTimeout(removeTimer.current);
      removeTimer.current = setTimeout(() => setRemoveArmed(false), REMOVE_ARM_MS);
      return;
    }
    if (removeTimer.current) clearTimeout(removeTimer.current);
    removeTimer.current = null;
    setRemoveArmed(false);
    void act(() => window.mnemo.orbNotebook.remove());
  };

  const install = async () => {
    setActionError(null);
    setInstallPct(0);
    try {
      const r = await window.mnemo.orbNotebook.install();
      if (!r.success) setActionError(r.error ?? 'UNKNOWN');
    } catch (err) {
      setActionError(errorOf(err));
    } finally {
      setInstallPct(null);
      void refresh();
    }
  };

  const toggleTick = (id: string) => {
    setPreview(null);
    setSent(null);
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const askPreview = async () => {
    setSent(null);
    setPreview({ state: 'reading' });
    try {
      const r = await withDeadline(window.mnemo.orbNotebook.preview(toShare, contributor));
      setPreview(r.success && r.data ? { state: 'ready', value: r.data } : { state: 'error', error: r.error ?? 'UNKNOWN' });
    } catch (err) {
      setPreview({ state: 'error', error: errorOf(err) });
    }
  };

  const send = async () => {
    if (preview?.state !== 'ready') return;
    setSending(true);
    try {
      const r = await withDeadline(window.mnemo.orbNotebook.share(preview.value.ids, preview.value.content, contributor));
      if (r.success && r.data) { setSent({ pr: r.data.pr }); setTicked(new Set()); setPreview(null); }
      else setSent({ error: r.error ?? 'UNKNOWN' });
    } catch (err) {
      setSent({ error: errorOf(err) });
    } finally {
      setSending(false);
    }
  };

  const openPr = async (url: string) => {
    if (!url.startsWith('https://huggingface.co/')) return;
    await act(() => window.mnemo.openExternal(url));
  };

  const shareError = (code: string) => {
    const known = ['NO_TOKEN', 'NOTHING_TO_SHARE', 'PREVIEW_CHANGED', 'DATASET_MISSING', 'TOKEN_REJECTED', 'NO_WRITE_ACCESS', 'HUB_UNREACHABLE', 'HUB_REFUSED'];
    return known.includes(code) ? t(`orbNotebook.shareError.${code}`) : t('orbNotebook.error', { error: code });
  };

  const st = status.state === 'ready' ? status.value : null;
  // A window opened (or reopened) during the download follows it: main says how far it is.
  const shownPct = installPct ?? st?.installing?.pct ?? null;
  /** What the router did, in words: `ask` is « answered as a question », never the code name. */
  const routerWords = (kind: string) => (kind === 'ask' ? t('orbNotebook.routerAsk') : t(`orbNotebook.kind.${kind}`));
  /** Why no account is shown: no token, a refused one, or a Hub that did not answer (never one for the other). */
  const noAccountWhy = (verdict: string) =>
    verdict === 'rejected' ? t('orbNotebook.shareError.TOKEN_REJECTED')
      : verdict === 'unreachable' ? t('orbNotebook.accountUnreachable')
        : t('orbNotebook.noAccount');
  const stats = list.state === 'ready' ? list.value.stats : null;

  return (
    <WidgetShell {...props} icon="🎯" title={t('orbNotebook.title')} initW={1180} initH={780} minW={420} minH={420} canMaximize hasFarView>
      {far ? (
        <OrbReviewFar enabled={st ? st.enabled : null} needsDownload={needsDownload(st)} threshold={st?.threshold ?? 0.8} t={t} />
      ) : (
      <div className="on-root">
        <NotebookHeader act={act} actionError={actionError} install={install} onRemoveClick={onRemoveClick} refresh={refresh} removeArmed={removeArmed} shownPct={shownPct} st={st} status={status} t={t} />

        <div className="on-body">
          <section className="on-queue" aria-label={t('orbNotebook.queueLabel')}>
            <NotebookQueueHead counts={counts} entries={entries} filter={filter} list={list} refresh={refresh} setFilter={setFilter} shown={shown} t={t} />
            {list.state === 'ready' && shown.map((e) => (
              <NotebookEntry key={e.id} act={act} e={e} editing={editing} learned={learned} noSentences={noSentences} openPr={openPr} routerWords={routerWords} setEditing={setEditing} t={t} ticked={ticked} toggleTick={toggleTick} />
            ))}
          </section>

          <aside className="on-side">
            {list.state === 'ready' && (
              <OrbLearnedWords learned={learned} lang={lang} t={t} onRemove={(id) => void act(() => window.mnemo.orbNotebook.unlearn(id))} />
            )}
            <NotebookStats stats={stats} t={t} />

            <NotebookShare askPreview={askPreview} contributor={contributor} noAccountWhy={noAccountWhy} openPr={openPr} preview={preview} send={send} sending={sending} sent={sent} setContributor={setContributor} setPreview={setPreview} shareError={shareError} st={st} t={t} toShare={toShare} />
          </aside>
        </div>
      </div>
      )}
    </WidgetShell>
  );
}

type Editing = { id: string; text: string };
type Sent = { pr: string } | { error: string };

/** The engine: reading it, installing it, on or off, removing it; and the last refused call. */
function NotebookHeader({ act, actionError, install, onRemoveClick, refresh, removeArmed, shownPct, st, status, t }: {
  act: (call: () => Promise<{ success: boolean; error?: string }>) => Promise<void>;
  actionError: string | null;
  install: () => Promise<void>;
  onRemoveClick: () => void;
  refresh: () => Promise<void>;
  removeArmed: boolean;
  shownPct: number | null;
  st: Status | null;
  status: Load<Status>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <header className="on-top">
      {status.state === 'reading' && <p className="lab">{t('orbNotebook.loading')}</p>}
      {status.state === 'error' && (
        <p className="on-error" role="alert">{t('orbNotebook.error', { error: status.error })}
          <button onClick={() => void refresh()}>{t('orbNotebook.retry')}</button>
        </p>
      )}
      {st && !st.supported && <p className="on-muted">{t('orbNotebook.unsupported')}</p>}
      {st && st.supported && !st.ready && (
        <div className="on-engine card">
          <p>{t('orbNotebook.engineIntro')}</p>
          {needsDownload(st) && shownPct === null && <p className="on-warn" role="status">{t('orbNotebook.needsDownload')}</p>}
          {shownPct === null
            ? <button className="primary" onClick={() => void install()}>{t('orbNotebook.install', { mb: mb(st.bytes) })}</button>
            : <p className="lab" role="status">{t('orbNotebook.installing', { pct: Math.round(shownPct) })}</p>}
        </div>
      )}
      {st && st.ready && <p className="on-muted">{t('orbNotebook.engineIntro')}</p>}
      {st && st.ready && (
        <div className="on-engine-row">
          <button
            className={st.enabled ? 'chosen' : ''}
            aria-pressed={st.enabled}
            onClick={() => void act(() => window.mnemo.orbNotebook.setEnabled(!st.enabled))}
          >{st.enabled ? t('orbNotebook.on') : t('orbNotebook.off')}</button>
          <span className="on-muted">{st.enabled ? t('orbNotebook.onHint', { pct: Math.round(st.threshold * 100) }) : t('orbNotebook.offHint')}</span>
          <button data-testid="orb-notebook-remove" onClick={onRemoveClick} style={removeArmed ? armedRemove : undefined}>
            {removeArmed ? t('orbNotebook.removeConfirm') : t('orbNotebook.remove')}
          </button>
        </div>
      )}
      {actionError && <p className="on-error" role="alert">{t('orbNotebook.error', { error: actionError })}</p>}
    </header>
  );
}

/** The filters of the queue and what the list is: reading, failed or empty. */
function NotebookQueueHead({ counts, entries, filter, list, refresh, setFilter, shown, t }: {
  counts: ReturnType<typeof filterCounts>;
  entries: NotebookEntryView[];
  filter: NotebookFilter;
  list: Load<ListValue>;
  refresh: () => Promise<void>;
  setFilter: Dispatch<SetStateAction<NotebookFilter>>;
  shown: NotebookEntryView[];
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <>
      <div className="on-chips" role="tablist">
        {FILTERS.map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'chosen' : ''} onClick={() => setFilter(f)}>
            {t(`orbNotebook.filter.${f}`)} <span className="count">{counts[f]}</span>
          </button>
        ))}
      </div>
      {list.state === 'reading' && <p className="lab on-pad">{t('orbNotebook.loading')}</p>}
      {list.state === 'error' && (
        <p className="on-error on-pad" role="alert">{t('orbNotebook.error', { error: list.error })}
          <button onClick={() => void refresh()}>{t('orbNotebook.retry')}</button>
        </p>
      )}
      {list.state === 'ready' && shown.length === 0 && (
        <p className="on-muted on-pad">{entries.length === 0 ? t('orbNotebook.empty') : t('orbNotebook.emptyFilter')}</p>
      )}
    </>
  );
}

/** One sentence the orb heard: what the router and D1 made of it, its label, its rewrite, its share. */
function NotebookEntry({ act, e, editing, learned, noSentences, openPr, routerWords, setEditing, t, ticked, toggleTick }: {
  act: (call: () => Promise<{ success: boolean; error?: string }>) => Promise<void>;
  e: NotebookEntryView;
  editing: Editing | null;
  learned: LearnedWord[];
  noSentences: string[];
  openPr: (url: string) => Promise<void>;
  routerWords: (kind: string) => string;
  setEditing: Dispatch<SetStateAction<Editing | null>>;
  t: ReturnType<typeof useI18n>['t'];
  ticked: Set<string>;
  toggleTick: (id: string) => void;
}) {
  return (
    <article key={e.id} className={`on-entry card${e.label ? ' labelled' : ''}`} data-testid="orb-notebook-entry">
      <p className="on-text">{t('orbNotebook.quoted', { text: e.rewrite ?? e.text })}</p>
      {e.rewrite && <p className="lab on-heard">{t('orbNotebook.heard', { text: e.text })}</p>}
      <p className="lab">
        {new Date(e.at).toLocaleString()} · {t('orbNotebook.routerDid', { kind: routerWords(e.router) })} · {t('orbNotebook.d1Read', { kind: t(`orbNotebook.kind.${e.d1}`), pct: Math.round(e.confidence * 100) })}
      </p>
      {e.share?.state === 'shared'
        ? <p className="lab on-shared">{t('orbNotebook.sharedIn')} <button className="on-link" onClick={() => void openPr(e.share?.state === 'shared' ? e.share.pr : '')}>{e.share.pr}</button></p>
        : (
          <div className="on-actions">
            <button className={e.label?.verdict === 'command' ? 'chosen' : ''} onClick={() => void act(() => window.mnemo.orbNotebook.label(e.id, e.label?.verdict === 'command' ? null : 'command', e.label?.kind))}>
              {t('orbNotebook.command')}
            </button>
            {e.label?.verdict === 'command' && (
              <select aria-label={t('orbNotebook.kindLabel')} value={e.label.kind ?? e.d1} onChange={(ev) => void act(() => window.mnemo.orbNotebook.label(e.id, 'command', ev.target.value))}>
                {COMMAND_KINDS.map((k) => <option key={k} value={k}>{t(`orbNotebook.kind.${k}`)}</option>)}
              </select>
            )}
            <button className={e.label?.verdict === 'no' ? 'chosen' : ''} onClick={() => void act(() => window.mnemo.orbNotebook.label(e.id, e.label?.verdict === 'no' ? null : 'no'))}>
              {t('orbNotebook.no')}
            </button>
            <button onClick={() => setEditing({ id: e.id, text: e.rewrite ?? e.text })}>{t('orbNotebook.rewrite')}</button>
            <label className="on-check">
              <input type="checkbox" checked={e.share?.state === 'never'} onChange={(ev) => void act(() => window.mnemo.orbNotebook.never(e.id, ev.target.checked))} />
              {t('orbNotebook.never')}
            </label>
            {canShare(e) && (
              <label className="on-check">
                <input type="checkbox" checked={ticked.has(e.id)} onChange={() => toggleTick(e.id)} />
                {t('orbNotebook.tick')}
              </label>
            )}
          </div>
        )}
      {e.label?.verdict === 'command' && e.share?.state !== 'shared' && TEACHABLE.has(e.label.kind ?? e.d1) && (
        <OrbTeachWord entry={e} learned={learned} noSentences={noSentences} t={t} />
      )}
      {editing?.id === e.id && (
        <div className="on-rewrite">
          <textarea aria-label={t('orbNotebook.rewrite')} value={editing.text} onChange={(ev) => setEditing({ id: e.id, text: ev.target.value })} rows={2} />
          <button className="primary" onClick={() => { const text = editing.text; setEditing(null); void act(() => window.mnemo.orbNotebook.rewrite(e.id, text)); }}>{t('orbNotebook.save')}</button>
          <button onClick={() => setEditing(null)}>{t('orbNotebook.cancel')}</button>
        </div>
      )}
    </article>
  );
}

/** What the notebook counts: read, flagged, labelled, and how often D1 was right. */
function NotebookStats({ stats, t }: {
  stats: Stats | null;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <section className="on-stats card" aria-label={t('orbNotebook.statsLabel')}>
      <h3>{t('orbNotebook.statsLabel')}</h3>
      {!stats && <p className="lab">{t('orbNotebook.loading')}</p>}
      {stats && (
        <dl>
          <dt>{t('orbNotebook.stat.read')}</dt><dd>{stats.read}</dd>
          <dt>{t('orbNotebook.stat.flags')}</dt><dd>{stats.flags}</dd>
          <dt>{t('orbNotebook.stat.perDay')}</dt><dd>{stats.flagsPerDayMedian ?? t('orbNotebook.stat.none')}</dd>
          <dt>{t('orbNotebook.stat.labelled')}</dt><dd>{stats.labelled}</dd>
          <dt>{t('orbNotebook.stat.precision')}</dt>
          <dd>{percent(stats.precision) === null ? t('orbNotebook.stat.none') : t('orbNotebook.stat.onLines', { pct: percent(stats.precision) ?? 0, n: stats.labelled })}</dd>
          <dt>{t('orbNotebook.stat.kindAgreement')}</dt>
          <dd>{percent(stats.kindAgreement) === null ? t('orbNotebook.stat.none') : t('orbNotebook.stat.onLines', { pct: percent(stats.kindAgreement) ?? 0, n: stats.commands })}</dd>
          <dt>{t('orbNotebook.stat.shared')}</dt><dd>{stats.shared}</dd>
        </dl>
      )}
    </section>
  );
}

/** Sharing the ticked sentences: who, a preview of what leaves, the send and its answer. */
function NotebookShare({ askPreview, contributor, noAccountWhy, openPr, preview, send, sending, sent, setContributor, setPreview, shareError, st, t, toShare }: {
  askPreview: () => Promise<void>;
  contributor: string;
  noAccountWhy: (verdict: string) => string;
  openPr: (url: string) => Promise<void>;
  preview: Load<Preview> | null;
  send: () => Promise<void>;
  sending: boolean;
  sent: Sent | null;
  setContributor: Dispatch<SetStateAction<string>>;
  setPreview: Dispatch<SetStateAction<Load<Preview> | null>>;
  shareError: (code: string) => string;
  st: Status | null;
  t: ReturnType<typeof useI18n>['t'];
  toShare: ReturnType<typeof tickedIds>;
}) {
  return (
    <section className="on-share card" aria-label={t('orbNotebook.shareLabel')}>
      <h3>{t('orbNotebook.shareLabel')}</h3>
      <p className="on-muted">{t('orbNotebook.shareIntro', { dataset: st?.dataset ?? '' })}</p>
      <label className="on-field">
        <span className="lab">{t('orbNotebook.contributor')}</span>
        <input value={contributor} maxLength={40} onChange={(ev) => { setContributor(ev.target.value); setPreview(null); }} placeholder={t('orbNotebook.contributorPlaceholder')} />
      </label>
      <button disabled={toShare.length === 0} onClick={() => void askPreview()}>{t('orbNotebook.preview', { count: toShare.length })}</button>
      {preview?.state === 'reading' && <p className="lab">{t('orbNotebook.loading')}</p>}
      {preview?.state === 'error' && <p className="on-error" role="alert">{t('orbNotebook.error', { error: preview.error })}</p>}
      {preview?.state === 'ready' && (
        <div className="on-preview">
          <p className="lab">{preview.value.account ? t('orbNotebook.account', { account: preview.value.account, dataset: preview.value.dataset }) : noAccountWhy(preview.value.tokenVerdict)}</p>
          <pre data-testid="orb-notebook-preview">{preview.value.content}</pre>
          <button className="primary" disabled={sending || !preview.value.account || preview.value.ids.length === 0} onClick={() => void send()}>
            {sending ? t('orbNotebook.sending') : t('orbNotebook.send')}
          </button>
        </div>
      )}
      {sent && 'pr' in sent && <p className="on-ok" role="status">{t('orbNotebook.sent')} <button className="on-link" onClick={() => void openPr(sent.pr)}>{sent.pr}</button></p>}
      {sent && 'error' in sent && <p className="on-error" role="alert">{shareError(sent.error)}</p>}
    </section>
  );
}
