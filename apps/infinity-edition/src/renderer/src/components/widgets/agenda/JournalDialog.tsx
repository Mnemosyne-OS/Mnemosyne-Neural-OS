// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * JournalDialog — the evening journal, read, changed, then filed by the person
 * (doc 154 lot 6).
 *
 * 1. The PROPOSAL is assembled by code when the editor opens (journalModel):
 *    what the day left in the Agenda, the To-do, the promises, the recordings
 *    and the agent cards, each line under its source. A draft left here
 *    earlier the same day comes back first (journalDraft).
 * 2. The person edits it in a plain text field. « Rédiger avec le modèle » is
 *    one click, its cost ESTIMATED before (characters, a rough token count,
 *    one call) and MEASURED after from the app's own call journal; memory is
 *    off for that call, and it rewrites only what is on screen.
 * 3. « Écrire » files it, as a `.md`, in the vault the person picks: the
 *    capture door (doc 87) lands it in that vault's WATCHED folder, so writing
 *    the file IS the ingestion, and the click is the human gesture doc 79
 *    asks for. 🚨 Nothing is preselected; a sandbox (app sandbox, provisional
 *    vault, knowledge pack) is never offered; a MAXIMUM vault is offered,
 *    marked, never by default — a journal is what such a vault is for (doc 77).
 *
 * ⛔ Closing (✕, Annuler, Escape) writes NOTHING to a vault. Never closed by a
 * click outside: a click outside is not a decision about a day's text. While
 * « Écrire » or the model is in flight, closing is OFF (the outcome would have
 * nobody to tell); and a file that lands clears the draft and updates the card
 * whatever happened to the editor meanwhile. A text typed just before closing
 * is kept (the draft is flushed on the way out).
 *
 * 🎭 A model answer cut at its ceiling (the call journal measured `tokensOut`
 * reaching it) is NOT put in the field silently: it is shown with that sentence,
 * and the person chooses to use it.
 *
 * @module widgets/agenda/JournalDialog
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FolderInput, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useAgendaStore } from './agendaStore';
import { useTodoStore } from '../todo/todoStore';
import { buildJournal, journalMarkdown, journalPrompt, JOURNAL_MODEL_MAX_TOKENS, type JournalRecording } from './journalModel';
import { gatherJournal } from './useEveningJournal';
import { listRecordings, readFinishedAgents, restatusJournal } from './journalPublish';
import { clearJournalDraft, readJournalDraft, saveJournalDraft } from './journalDraft';
import type { StoreRead } from './briefingModel';
import { measureCost, roughTokens, type CostEntry, type MeasuredCost } from '../recorder/summaryPlan';
import { toBase64Utf8 } from '../../../lib/utf8Base64';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { creditRefusalOf } from '../../../lib/creditRefusal';
import { CreditPacksWhen } from '../wallet/CreditPacks';
import { glassBtn, glassPrimary, planBackdrop, planField, planIconBtn, planPanel } from '../../ui/planDialogStyles';

/** Rule 9. Past it, a store still loading is said unreadable in the proposal. */
const COMPOSE_WAIT_MS = 15_000;
/** One model call, bounded. */
const MODEL_TIMEOUT_MS = 120_000;
const DRAFT_SAVE_MS = 400;

interface Props { day: string; onClose: () => void }

/** `protection` null = the manifest was read but carries no level: marked « unknown », never guessed. */
type Vault = { workspaceId: string; name: string; protection: string | null };
type Vaults = { status: 'loading' } | { status: 'error' } | { status: 'ready'; list: Vault[] };

interface Inferred { success?: boolean; text?: string; error?: string; errorCode?: string }

/**
 * Whether a call made since `since` reached the output ceiling, as the call
 * journal MEASURED it (`tokensOut`). No figure, no claim: an answer without a
 * measured count is never called cut.
 */
function reachedCeiling(entries: readonly CostEntry[], since: number, ceiling: number): boolean {
  return entries.some((e) => e.ts >= since && typeof e.tokensOut === 'number' && e.tokensOut >= ceiling);
}

/** The editor. Portaled out of the plane. */
export default function JournalDialog({ day, onClose }: Props) {
  const { t, lang } = useI18n();
  const agenda = useAgendaStore();
  const todo = useTodoStore();
  const openedAt = useRef(Date.now());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const [draft] = useState(() => readJournalDraft(day));
  const [text, setText] = useState<string | null>(draft);
  const [restored, setRestored] = useState(draft !== null);
  /** The person changed the text (typed, or asked the model). Only then is a draft kept. */
  const [dirty, setDirty] = useState(false);
  const [recordings, setRecordings] = useState<StoreRead<readonly JournalRecording[]> | null>(null);
  const [waited, setWaited] = useState(false);
  const [draftLost, setDraftLost] = useState(false);
  const [running, setRunning] = useState(false);
  const [cost, setCost] = useState<MeasuredCost | null | 'unread'>(null);
  const [error, setError] = useState<string | null>(null);
  /** The error on screen is the model call refused for want of Mnemosyne credit: the packs show under it. */
  const [creditRefused, setCreditRefused] = useState(false);
  const [vaults, setVaults] = useState<Vaults>({ status: 'loading' });
  const [picked, setPicked] = useState('');
  const [filing, setFiling] = useState(false);
  const [filedIn, setFiledIn] = useState<string | null>(null);
  /** A model answer cut at its ceiling, waiting for the person to use it or not. */
  const [cutText, setCutText] = useState<string | null>(null);
  const busy = running || filing;
  const busyRef = useRef(false);
  busyRef.current = busy;

  // The draft as it stands, read on the way out: a text typed in the last
  // 400 ms before closing is kept, not lost to the pending timer.
  const latest = useRef<{ text: string | null; dirty: boolean; filed: boolean }>({ text: null, dirty: false, filed: false });
  latest.current = { text, dirty, filed: filedIn !== null };
  useEffect(() => () => {
    const l = latest.current;
    if (l.dirty && !l.filed && l.text !== null && !saveJournalDraft(day, l.text)) console.warn('[JOURNAL] draft not kept on close');
  }, [day]);

  // The recordings (one IPC), and the 15-second ceiling on the stores.
  useEffect(function readRecordingsAndWait() {
    void listRecordings().then((r) => { if (alive.current) setRecordings(r); });
    const id = window.setTimeout(() => setWaited(true), COMPOSE_WAIT_MS);
    return () => window.clearTimeout(id);
  }, []);

  // Where it may go: vaults that take Markdown, sandboxes never.
  useEffect(function readDestinations() {
    withIpcTimeout(window.mnemo.capture.destinations(), 'capture.destinations').then((res) => {
      if (!alive.current) return;
      if (!res?.success || !res.data) { console.warn('[JOURNAL] destinations unreadable:', res?.error); setVaults({ status: 'error' }); return; }
      // 🚨 Closed on the unknown: a vault whose MANIFEST could not be read is not
      // offered (it might be a protected one); one read without a level is marked.
      const list = res.data.vaults
        .filter((v) => v.manifestRead === true)
        .filter((v) => v.sandbox !== true && v.extensions.includes('.md'))
        .map((v) => ({ workspaceId: v.workspaceId, name: v.name, protection: v.protection ?? null }));
      setVaults({ status: 'ready', list });
    }).catch((err) => {
      console.warn('[JOURNAL] destinations unreadable:', err);
      if (alive.current) setVaults({ status: 'error' });
    });
  }, []);

  /** The proposal as the day reads NOW; null while something is still loading. */
  const proposal = useMemo(function proposalImpl() {
    if (!recordings && !waited) return null;
    const input = gatherJournal(
      { status: agenda.status, events: agenda.data.events }, { status: todo.status, data: todo.data },
      recordings ?? { status: 'unread' }, readFinishedAgents(), Date.now(), lang ?? 'en',
      waited ? Number.POSITIVE_INFINITY : Date.now() - openedAt.current,
    );
    return input ? journalMarkdown(buildJournal(input, t), t) : null;
  }, [agenda.status, agenda.data.events, todo.status, todo.data, recordings, waited, lang, t]);

  // No draft and nothing touched: the field follows the proposal (a store that
  // settles late updates it rather than freezing the first reading).
  useEffect(function followProposal() {
    if (!dirty && !restored && proposal !== null) setText(proposal);
  }, [proposal, dirty, restored]);

  // ⚖️ Opening the editor and touching nothing writes nothing: a draft of the
  // untouched proposal would come back later as « draft restored » and hide
  // what the day added since (the SummaryPanel rule, doc 112). Kept as it is
  // typed otherwise (rule 10: the pending write goes with the editor).
  useEffect(function keepDraft() {
    if (!dirty || text === null || filedIn !== null) return;
    const id = window.setTimeout(() => { setDraftLost(!saveJournalDraft(day, text)); }, DRAFT_SAVE_MS);
    return () => window.clearTimeout(id);
  }, [text, day, filedIn, dirty]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busyRef.current) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const prompt = useMemo(() => journalPrompt(text ?? '', (lang ?? 'en').slice(0, 2)), [text, lang]);
  const estimateChars = prompt.systemPrompt.length + prompt.prompt.length;

  const writeWithModel = useCallback(async function writeWithModelImpl() {
    if (!text) return;
    setRunning(true);
    setError(null);
    setCreditRefused(false);
    setCost(null);
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const res = await Promise.race([
        window.mnemo.model.infer({
          prompt: prompt.prompt, systemPrompt: prompt.systemPrompt, stream: false, disableRAG: true,
          temperature: 0.3, maxTokens: JOURNAL_MODEL_MAX_TOKENS,
        }) as Promise<Inferred | undefined>,
        new Promise<'timeout'>((r) => { timer = setTimeout(() => r('timeout'), MODEL_TIMEOUT_MS); }),
      ]).finally(() => clearTimeout(timer));
      if (!alive.current) return;
      if (res === 'timeout') throw new Error('TIMEOUT');
      if (!res || res.success === false || typeof res.text !== 'string' || !res.text.trim()) {
        // Read off the raw code; the line below keeps saying what main said.
        setCreditRefused(creditRefusalOf(res?.errorCode) !== null);
        throw new Error(res?.error ?? 'MODEL_FAILED');
      }
      const written = res.text.trim();
      // The cost, read from the app's own journal (never a guess, never a zero),
      // and the same journal says whether the answer reached its ceiling.
      let entries: CostEntry[] | null = null;
      try {
        const log = await withIpcTimeout(window.mnemo.model.getCallLog(200), 'model.getCallLog');
        entries = log.success && log.data ? (log.data.entries as CostEntry[]) : null;
      } catch (err) {
        console.warn('[JOURNAL] call journal unreadable:', err instanceof Error ? err.message : err);
      }
      if (!alive.current) return;
      setCost(entries ? measureCost(entries, startedAt, 1) : 'unread');
      if (entries && reachedCeiling(entries, startedAt, JOURNAL_MODEL_MAX_TOKENS)) {
        setCutText(written);
        return;
      }
      setText(written);
      setRestored(false);
      setDirty(true);
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setRunning(false);
    }
  }, [text, prompt]);

  const file = useCallback(async function fileImpl() {
    if (!text || !picked) return;
    setFiling(true);
    setError(null);
    setCreditRefused(false);
    try {
      const res = await withIpcTimeout(window.mnemo.capture.toVault({
        workspaceId: picked,
        items: [{ bytesBase64: toBase64Utf8(text), suggestedName: `journal-${day}.md`, mime: 'text/markdown' }],
      }), 'capture.toVault');
      const saved = (res?.data as { saved?: number; failed?: Array<{ error: string }> } | undefined);
      if (!res?.success || !saved || (saved.saved ?? 0) < 1) {
        if (alive.current) setError(res?.error ?? saved?.failed?.[0]?.error ?? 'FILE_FAILED');
        return;
      }
      // 🚨 The file IS in the vault: its consequences do not depend on the editor
      // still being on screen (a draft left behind would offer to write it again).
      const name = vaults.status === 'ready' ? vaults.list.find((v) => v.workspaceId === picked)?.name ?? picked : picked;
      latest.current = { ...latest.current, filed: true };
      clearJournalDraft(day);
      restatusJournal(day, t('journal.status.filed', { vault: name, time: new Date().toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) }));
      if (alive.current) setFiledIn(name);
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setFiling(false);
    }
  }, [text, picked, day, vaults, t, lang]);

  const muted: React.CSSProperties = { fontSize: 10, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' };

  return createPortal(
    <div style={planBackdrop}>
      <div role="dialog" aria-label={t('journal.editorTitle')} data-testid="journal-dialog" style={{ ...planPanel, width: 'min(720px, calc(100vw - 32px))', padding: 16, gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <strong style={{ flex: 1, fontSize: 14 }}>{t('journal.editorTitle')}</strong>
          <button type="button" data-testid="journal-close" disabled={busy} aria-label={t('routines.close')} title={t('routines.close')} onClick={onClose} style={{ ...planIconBtn, opacity: busy ? 0.4 : 1 }}><X size={15} /></button>
        </div>

        {text === null ? (
          <span data-testid="journal-loading" style={{ fontSize: 12, color: 'var(--text-muted)' }}><Loader2 size={12} className="mnemo-spin" /> {t('journal.composing')}</span>
        ) : (
          <>
            {restored && (
              <span data-testid="journal-restored" style={{ ...muted, display: 'flex', alignItems: 'center', gap: 6 }}>
                {t('journal.draftRestored')}
                {proposal !== null && (
                  <button type="button" data-testid="journal-recompose" onClick={() => { setText(proposal); setRestored(false); setDirty(false); clearJournalDraft(day); }} style={{ ...glassBtn, padding: '2px 8px', fontSize: 10 }}>
                    <RefreshCw size={10} /> {t('journal.recompose')}
                  </button>
                )}
              </span>
            )}
            <textarea
              data-testid="journal-text"
              aria-label={t('journal.editorTitle')}
              value={text}
              disabled={filedIn !== null}
              onChange={(e) => { setText(e.target.value); setDirty(true); }}
              rows={14}
              style={{ ...planField, resize: 'vertical', minHeight: 220, lineHeight: 1.5, fontFamily: 'var(--font-mono)', fontSize: 11.5 }}
            />
            {draftLost && <span role="alert" style={{ fontSize: 10, color: 'var(--accent-danger)' }}>{t('journal.draftLost')}</span>}

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" data-testid="journal-model" disabled={running || filedIn !== null || !text.trim()} onClick={() => void writeWithModel()} style={glassBtn}>
                {running ? <Loader2 size={12} className="mnemo-spin" /> : <Sparkles size={12} />} {t('journal.withModel')}
              </button>
              {/* 🎭 An ESTIMATE, in characters, said before the click. */}
              <span data-testid="journal-estimate" style={muted}>
                {t('journal.estimate', { chars: estimateChars, tokens: roughTokens(estimateChars) })}
              </span>
            </div>
            {cutText !== null && (
              <div data-testid="journal-cut" role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 11, color: 'var(--accent-danger)' }}>
                {t('journal.cut', { tokens: JOURNAL_MODEL_MAX_TOKENS })}
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" data-testid="journal-cut-use" onClick={() => { setText(cutText); setCutText(null); setRestored(false); setDirty(true); }} style={glassBtn}>{t('journal.cutUse')}</button>
                  <button type="button" data-testid="journal-cut-drop" onClick={() => setCutText(null)} style={glassBtn}>{t('journal.cutDrop')}</button>
                </div>
              </div>
            )}
            {cost !== null && (
              <JournalCost cost={cost} muted={muted} t={t} />
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border-subtle)', paddingTop: 10 }}>
              <VaultPicker filedIn={filedIn} vaults={vaults} picked={picked} setPicked={setPicked} filing={filing} text={text}
                file={file} muted={muted} t={t} />
              <span style={{ flex: 1 }} />
              <button type="button" data-testid="journal-cancel" disabled={busy} onClick={onClose} style={{ ...glassBtn, opacity: busy ? 0.5 : 1 }}>{t(filedIn !== null ? 'routines.close' : 'routines.cancel')}</button>
            </div>
            {error && <span role="alert" data-testid="journal-error" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('journal.failed', { code: error })}</span>}
            <CreditPacksWhen when={[error, creditRefused]} testId="journal-credit-packs" />
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** What the model pass cost: unread, nothing billed, or its price, with the calls made outside the app. */
function JournalCost({ cost, muted, t }: { cost: MeasuredCost | 'unread'; muted: React.CSSProperties; t: Translate }) {
  return (
    <span data-testid="journal-cost" style={muted}>
      {cost === 'unread'
        ? t('summary.costUnknown')
        : cost.usd === null
          ? t('summary.costNone', { calls: String(cost.calls) })
          : t(cost.floor ? 'summary.costFloor' : 'summary.costExact', { calls: String(cost.calls), usd: cost.usd.toFixed(4) })}
      {cost !== 'unread' && cost.foreign > 0 && ` · ${t('summary.costForeign', { n: String(cost.foreign) })}`}
    </span>
  );
}

/**
 * Where the journal is filed: said once it is, the vaults loading, unreadable
 * or absent, else the vault to pick (a protected or unknown one said so) and
 * the button that files.
 */
function VaultPicker({ filedIn, vaults, picked, setPicked, filing, text, file, muted, t }: {
  filedIn: string | null;
  vaults: Vaults;
  picked: string;
  setPicked: (id: string) => void;
  filing: boolean;
  text: string;
  file: () => Promise<void>;
  muted: React.CSSProperties;
  t: Translate;
}) {
  return filedIn !== null ? (
    <span data-testid="journal-filed" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{t('journal.filed', { vault: filedIn })}</span>
  ) : vaults.status === 'loading' ? (
    <span style={muted}>{t('summary.vaultsLoading')}</span>
  ) : vaults.status === 'error' ? (
    <span role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('journal.vaultsUnread')}</span>
  ) : vaults.list.length === 0 ? (
    <span style={muted}>{t('journal.noVault')}</span>
  ) : (
    <>
      <select aria-label={t('summary.pickVault')} data-testid="journal-vault" value={picked} onChange={(e) => setPicked(e.target.value)} style={{ ...planField, flex: '1 1 200px' }}>
        <option value="">{t('summary.pickVault')}</option>
        {vaults.list.map((v) => (
          <option key={v.workspaceId} value={v.workspaceId}>
            {v.protection === 'MAXIMUM' ? t('journal.vaultProtected', { name: v.name })
              : v.protection === null ? t('journal.vaultUnknown', { name: v.name }) : v.name}
          </option>
        ))}
      </select>
      <button type="button" data-testid="journal-file" disabled={!picked || filing || !text.trim()} onClick={() => void file()} style={{ ...glassPrimary, opacity: !picked || filing ? 0.5 : 1 }}>
        {filing ? <Loader2 size={12} className="mnemo-spin" /> : <FolderInput size={12} />} {t('journal.file')}
      </button>
    </>
  );
}
