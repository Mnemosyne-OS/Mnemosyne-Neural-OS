// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TopicStudioPanel — what a note is ABOUT, shown, corrected and applied (doc 161).
 *
 * Two doors when a vault has no topic yet: "sort for me" (turn the tags and
 * folders that recur into topics, the person ticks which) and "I know my notes"
 * (name the topics). Both lead to the board: one card per note with the topic
 * it would get and WHERE that comes from, corrected by a click or a drag.
 *
 * What it refuses:
 *   - applying a proposal nobody saw: geometry and model proposals only become
 *     drafts through a gesture (a click on a card, "accept the model's");
 *   - accepting the geometry in bulk: there is no "accept the sure ones" (Tony,
 *     18/10). Measured (doc 161 §15.2), a "strong" proposal stays a coin flip
 *     in a vault that holds notes about none of the topics; the dashboard
 *     offers the geometry only as groups the person answers one by one;
 *   - a "working…" with nothing behind it: the model run shows a running clock
 *     and the calls it costs, said before the button;
 *   - deciding for the person: no tag is pre-ticked in the "sort for me" door.
 *
 * Coding agents (doc 161 §14) leave proposals through the SDK: they appear as
 * a fourth kind of card reading and as a strip of proposed rules and topics.
 * An agent never applies anything — accepting is the person's gesture, and a
 * topic an agent proposes is created by the person's click.
 *
 * Three views, the tab held by the host page (doc 161 §15): the DASHBOARD
 * (every vault's line, the archive offer, grouped decisions — TopicDashboard),
 * the BOARD (card by card, below), and ADVANCED (rules, history, archived
 * topics; the host adds the taxonomy and the sorters under it). The panel
 * stays mounted across the three, so a correction not yet applied survives a
 * look at the dashboard. Without a `view` it shows the board.
 *
 * Every applied act is one run, undone by one button. Strings via t(); colors
 * are CSS variables (topic colors are taxonomy data, like the Spine Studio's;
 * one still at the default grey is drawn in a colour derived from its id).
 * Loading / error / data are handled for the vault list, the census and the board.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { explainIpcError } from '../../../../lib/ipcErrors';
import { withDeadlineCode } from '../../../../lib/ipcTimeout';
import { formatElapsed } from '../../../../lib/formatElapsed';
import {
  acceptable, cardTopic, countKinds, withDraft, agentByFile, canAccept, acceptableAgentCount, TOPIC_ERRORS,
  groupVaults, labelVaults, undecidedPaths, type CardTopicKind, type ModelVerdicts, type AgentByFile, type VaultRow, type VaultKind,
  topicIdOf, defaultTopicName, ruleText,
} from './topicStudioModel';
import { topicColor } from './topicDashboardModel';
import TopicDashboard, { type CensusState } from './TopicDashboard';
import { TopicPicker } from './TopicPicker';
import { ArchivedTopics, type ArchiveDone } from './TopicArchive';
import { TOPIC_STUDIO_CSS } from './topicStudioCss';
import { NoteTopicWriter } from './NoteTopicWriter';
import { SpineSortModelLine } from './SpineSortModelLine';
import { useObsidianVaults } from '../../../widgets/chat/obsidianVaults';
import { useSettingsLeaveGuard } from '../../settingsLeaveGuard';
import {
  PAGE, TOPIC_LONG_MS, rememberVault, thrownCode, readVaults, readCensus, readBoard, watchOffer, serveOpenAuto,
  dismissAgentProposals, applyDraft, undoLastRun, createStudioTopic, countRule, applyComposedRule, stopLeftRun,
  estimateAsk, runModelAsk, stopModelAsk,
  type Phase, type LastRun, type RuleKind, type RuleState, type AskState, type StudioDoorName,
} from './topicStudioActions';

/** The panel's three views; the host page holds which one is shown. */
export type TopicStudioView = 'dashboard' | 'board' | 'advanced';

/** Corrections are sent back for fresh proposals after the person pauses. */
const DRAFT_DEBOUNCE_MS = 300;
/** Cards stagger in at most this many steps, so a long page never crawls. */
const MAX_STAGGER = 16;

type T = (k: string, p?: Record<string, string | number>) => string;
type Say = (code: string | undefined) => string;
type Setter<S> = Dispatch<SetStateAction<S>>;
type CardTopic = ReturnType<typeof cardTopic>;
type PendingOffer = { vaultId: string; names: string[] };
const IDLE_ASK: AskState = { phase: 'idle', calls: 0, startedAt: 0, paths: [] };

/**
 * Which of the studio's doors shows. The two doors only while the vault has no
 * topic; the board as soon as it has one. « Sort for me » stays reachable once
 * the vault has topics: the property offer (doc 213) opens it on a vault that
 * may already be sorted by tags.
 */
function doorOf(vaultHasTopics: boolean, studioDoor: StudioDoorName, topicCount: number): StudioDoorName {
  return !vaultHasTopics
    ? (studioDoor === 'board' && topicCount > 0 ? 'board' : studioDoor === 'board' ? 'choose' : studioDoor)
    : (studioDoor === 'studio' ? 'studio' : studioDoor === 'auto' ? 'auto' : 'board');
}

/**
 * A built-in sub-spine (Thought, Person…) is a target too (field 2026-10-21):
 * named by the app's own spine labels, never the seed's English one.
 */
function shownTopics(data: SpineTopicPreview | null, t: T): SpineTopicDTO[] {
  return (data?.topics ?? []).map(tp => tp.origin === 'system' ? { ...tp, label: t(`spine.${tp.id}`) } : tp);
}

/**
 * The topics that live in this vault: a note filed here, or one in use on the page.
 * The card picker lists them first; the topic bar draws only them (the rest are one click away).
 */
function topicsHereIdsOf(data: SpineTopicPreview | null, cards: SpineTopicCard[], verdicts: ModelVerdicts, agents: AgentByFile): Set<string> {
  const ids = new Set(Object.entries(data?.examplesByTopic ?? {}).filter(([, n]) => n > 0).map(([id]) => id));
  for (const c of cards) {
    const ct = cardTopic(c, verdicts, agents);
    if (ct.topic) ids.add(ct.topic);
  }
  return ids;
}

/** Most used first: the card's search field shows the first few of them before anything is typed. */
function topicsHereOf(topics: SpineTopicDTO[], ids: Set<string>, data: SpineTopicPreview | null): SpineTopicDTO[] {
  const n = data?.examplesByTopic ?? {};
  return topics.filter(tp => ids.has(tp.id)).sort((a, b) => (n[b.id] ?? 0) - (n[a.id] ?? 0) || a.label.localeCompare(b.label));
}

export default function TopicStudioPanel({ onTopicsChanged, view = 'board', onView, openAuto = null, taxonomyTick = 0 }: {
  onTopicsChanged?: () => void;
  view?: TopicStudioView;
  onView?: (v: TopicStudioView) => void;
  /** Open « sort for me » on this vault: the property offer card's button (doc 213 §5). */
  openAuto?: { vaultId: string; at: number } | null;
  /** Bumped by the host when the taxonomy changed under the studio (a rename, a removal): the page is read again. */
  taxonomyTick?: number;
} = {}) {
  const { t } = useI18n();
  // Empty unless the person declared Obsidian at onboarding (obsidianVaults.ts).
  const obsidianVaults = useObsidianVaults();
  const say = useCallback(
    (code: string | undefined) => explainIpcError(code, t, c => (c ? `${t('spineTopics.err.generic')} (${c})` : t('common.errNoReason')), TOPIC_ERRORS),
    [t],
  );

  // ── Vaults ────────────────────────────────────────────────────────────────
  const [vaults, setVaults] = useState<VaultRow[]>([]);
  /** Every listed vault's shown name and group, active or not: the dashboard names the ones it counted. */
  const [vaultNames, setVaultNames] = useState<Record<string, { label: string; kind: VaultKind }>>({});
  const [appNames, setAppNames] = useState<Record<string, string>>({});
  const [vaultPhase, setVaultPhase] = useState<Phase>('loading');
  const [vaultId, setVaultId] = useState('');

  const loadVaults = useCallback(() => readVaults({ setVaultPhase, setAppNames, setVaultNames, setVaults, setVaultId }), []);
  useEffect(() => { void loadVaults(); }, [loadVaults]);
  const vaultGroups = useMemo(() => groupVaults(labelVaults(vaults, appNames)), [vaults, appNames]);

  // ── The census: every vault counted at once (doc 161 §15) ─────────────────
  // Read by the dashboard and the Advanced view only: the board never needs it.
  const [census, setCensus] = useState<CensusState>({ phase: 'loading', data: null, error: null });
  const censusRef = useRef(0);
  const loadCensus = useCallback((fresh: boolean) => readCensus(fresh, { censusRef, setCensus, say }), [say]);
  const wantsCensus = view !== 'board';
  useEffect(() => { if (wantsCensus) void loadCensus(false); }, [wantsCensus, loadCensus]);

  // ── Board data ────────────────────────────────────────────────────────────
  const [phase, setPhase] = useState<Phase>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [data, setData] = useState<SpineTopicPreview | null>(null);
  /** The vault `data` was read for: a page of the previous vault is never shown as this one's. */
  const [dataFor, setDataFor] = useState('');
  const [filter, setFilter] = useState<'unsorted' | 'all'>('unsorted');
  const [offset, setOffset] = useState(0);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [verdicts, setVerdicts] = useState<ModelVerdicts>({});
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  /** The last archive gesture: held here so its Undo survives a look at another tab. */
  const [archiveDone, setArchiveDone] = useState<ArchiveDone | null>(null);
  const [studioDoor, setStudioDoor] = useState<StudioDoorName>('choose');
  /** Bumped by a correction made on screen — the only thing that asks for fresh proposals. */
  const [draftTick, setDraftTick] = useState(0);
  const requestRef = useRef(0);

  const load = useCallback(
    (draftNow: Record<string, string>, quiet: boolean) => readBoard(draftNow, quiet, {
      vaultId, filter, offset, requestRef, setRefreshing, setPhase, setActionError, setLoadError, setData, setDataFor, setNotice, say, t,
    }),
    [vaultId, filter, offset, say, t],
  );
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const loadRef = useRef(load);
  loadRef.current = load;

  // A new vault: a fresh board, nothing carried over.
  useEffect(() => {
    setDraft({}); setVerdicts({}); setLastRun(null); setNotice(null); setActionError(null);
  }, [vaultId]);

  // A new vault, filter or page: load it. The draft is KEPT across pages and
  // filters — correcting three cards then turning the page must not quietly
  // drop the three corrections (doc 161 review, T7).
  useEffect(() => {
    void loadRef.current(draftRef.current, false);
  }, [load]);

  // An agent proposed something while the studio is open: redraw, keeping the
  // person's corrections. Without it the cards would only appear on reopening.
  useEffect(() => {
    const off = window.mnemo.spineTopics.onProposalsChanged?.(() => { void loadRef.current(draftRef.current, true); });
    return () => { off?.(); };
  }, []);

  // A correction: fresh proposals for the others, after a pause. Keyed on the
  // tick, not on `draft`: a board reset also replaces the draft, and must not
  // fire a second load behind the one it already makes.
  useEffect(() => {
    if (draftTick === 0) return;
    const id = window.setTimeout(() => { void loadRef.current(draftRef.current, true); }, DRAFT_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [draftTick]);

  // 2026-11-14 (SPINE-1): a topic renamed or removed in the taxonomy fold keeps its
  // old name on this page until it is read again. The person's corrections are kept.
  useEffect(() => {
    if (taxonomyTick === 0) return;
    void loadRef.current(draftRef.current, true);
  }, [taxonomyTick]);

  const topics = useMemo(() => shownTopics(data, t), [data, t]);
  // The built-ins the person named on the "I know my notes" door: shown there
  // with their own topics. The other built-ins are offered on the board only.
  const [namedBuiltins, setNamedBuiltins] = useState<ReadonlySet<string>>(() => new Set());
  const doorTopics = useMemo(
    () => topics.filter(tp => tp.origin !== 'system' || namedBuiltins.has(tp.id)),
    [topics, namedBuiltins],
  );
  const topicById = useMemo(() => new Map(topics.map(tp => [tp.id, tp])), [topics]);
  // The screen's own draft is what a card shows, at once: waiting for the
  // refreshed preview made a click look ignored for a beat, and for good if
  // that preview failed — while the Apply count already said one.
  const cards = useMemo(
    () => (data?.cards ?? []).map(c => ({ ...c, draft: draft[c.filePath] ?? null })),
    [data, draft],
  );
  const agents: AgentByFile = useMemo(() => agentByFile(data?.agent?.proposals), [data]);
  const kinds = useMemo(() => countKinds(cards, verdicts, agents), [cards, verdicts, agents]);
  const agentAcceptable = useMemo(() => acceptableAgentCount(cards, verdicts, agents), [cards, verdicts, agents]);
  const draftCount = Object.keys(draft).length;

  const vaultHasTopics = Object.keys(data?.examplesByTopic ?? {}).length > 0;
  const door = doorOf(vaultHasTopics, studioDoor, topics.length);

  const setCardTopic = (filePath: string, topic: string | null) => { setDraft(d => withDraft(d, filePath, topic)); setDraftTick(x => x + 1); };

  /** The person picks a vault — from the dashboard's lines or the selector. Remembered. */
  const pickVault = (id: string) => { setOffset(0); setStudioDoor('choose'); setVaultId(id); rememberVault(id); };

  // The studio's reminder of the property offer (doc 213 §5 and §8.2: shown
  // after the scan, then recalled here until answered).
  const [pendingOffer, setPendingOffer] = useState<PendingOffer | null>(null);
  useEffect(() => watchOffer(view, vaultId, setPendingOffer), [view, vaultId]);

  // The offer card's « choose » lands here once the vault list is known. A
  // vault no longer mounted is left alone: the studio stays where it was.
  const servedAuto = useRef(0);
  useEffect(() => {
    serveOpenAuto({ openAuto, servedAuto, vaultPhase, vaults, pickVault, setStudioDoor });
    // pickVault is rebuilt every render; the link is served once per click.
  }, [openAuto, vaultPhase, vaults]);

  /** After a write made from the dashboard or the archive: the board and every count are stale. */
  const changed = () => {
    void load(draftRef.current, true);
    void loadCensus(true);
    onTopicsChanged?.();
  };

  const topicsHereIds = useMemo(() => topicsHereIdsOf(data, cards, verdicts, agents), [data, cards, verdicts, agents]);
  const topicsHere = useMemo(() => topicsHereOf(topics, topicsHereIds, data), [topics, topicsHereIds, data]);
  const acceptKinds = (k: CardTopicKind) => { setDraft(d => ({ ...d, ...acceptable(cards, verdicts, new Set([k]), agents) })); setDraftTick(x => x + 1); };

  // ── Agent proposals: dismissing is the only act on them besides accepting ──
  const dismissProposals = (ids: number[]) => dismissAgentProposals(ids, { vaultId, setActionError, say, load, draftRef });

  // ── Apply / undo ──────────────────────────────────────────────────────────
  const [busy, setBusy] = useState(false);
  /**
   * The run applying the draft, while it is out. Review F4: the leave guard's
   * « Save » pressed during an Apply answered `false` in silence; it now waits
   * for that same run (never a second one over the same corrections).
   */
  const applying = useRef<Promise<boolean> | null>(null);
  /** Applies the corrections as one run. `true` once applied (or nothing to apply), `false` when refused. */
  const apply = (): Promise<boolean> => applyDraft({
    draftCount, applying, busy, vaultId, draft, setBusy, setActionError, setNotice, setLastRun, setDraft, setVerdicts, load, say, t,
  });

  // 2026-11-14 (SPINE-7): corrections chosen card by card stay a draft until
  // « Apply ». Leaving the page (the rail, ←, ✕, a deep link) dropped them
  // without a word; the Settings container now asks first, and its « Save »
  // applies them as one run. The board is shown first: a refusal, or a run that
  // outlasts the container's wait, is said there, where the person stays.
  // Another run in progress (a rule, an undo) is said too (review F4).
  useSettingsLeaveGuard(draftCount > 0, async () => {
    onView?.('board');
    if (busy && !applying.current) {
      setActionError(t('spineTopics.leaveBusy'));
      return false;
    }
    return apply();
  });

  const undo = () => undoLastRun({ lastRun, busy, vaultId, draft, setBusy, setActionError, setNotice, setLastRun, load, say, t });

  // ── Topic creation ────────────────────────────────────────────────────────
  const createTopic = (label: string): Promise<SpineTopicDTO | null> => createStudioTopic(label, {
    topics, draft, setActionError, setNotice, setNamedBuiltins, onTopicsChanged, load, say, t,
  });

  // ── Rule composer (from a tag or folder chip on a card) ───────────────────
  const [rule, setRule] = useState<RuleState | null>(null);
  const openRule = (kind: RuleKind, match: string, topic: string) => countRule(kind, match, topic, { vaultId, setRule, setActionError, say });
  const applyRule = () => applyComposedRule({ rule, busy, vaultId, draft, setBusy, setActionError, setNotice, setLastRun, setRule, load, say, t });

  // ── The model ─────────────────────────────────────────────────────────────
  const [ask, setAsk] = useState<AskState>(IDLE_ASK);
  const [now, setNow] = useState(() => Date.now());
  // A run left behind keeps calling — and billing — the model. Closing the
  // panel, or the screen's own deadline firing, sends `stop`.
  const askRunning = useRef<{ vaultId: string } | null>(null);
  useEffect(() => () => stopLeftRun(askRunning), []);
  useEffect(() => {
    if (ask.phase !== 'running') return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [ask.phase]);

  const prepareAsk = () => estimateAsk({ cards, vaultId, setActionError, setAsk, say });
  const runAsk = () => runModelAsk({ ask, vaultId, askRunning, setAsk, setNow, setActionError, setNotice, setVerdicts, say, t });
  const stopAsk = () => stopModelAsk({ vaultId, setActionError, say });

  // ── Drag a card onto a topic ──────────────────────────────────────────────
  const [dragOver, setDragOver] = useState<string | null>(null);

  // ── Render ────────────────────────────────────────────────────────────────
  const boardProps: BoardProps = {
    t, say, vaultId, data: data as SpineTopicPreview, topics, doorTopics, topicById, topicsHere, cards, verdicts, agents, kinds,
    agentAcceptable, draftCount, door, busy, rule, ask, now, offset, refreshing, notice, actionError, lastRun, dragOver,
    obsidianVaults, onTopicsChanged, setStudioDoor, setPendingOffer, setLastRun, setNotice, setRule, setAsk, setOffset,
    setDragOver, setCardTopic, acceptKinds, createTopic, openRule, applyRule, dismissProposals, prepareAsk, runAsk, stopAsk,
    apply, undo, load, draftRef,
  };
  return (
    <section className="ts-root" data-testid="topic-studio" style={{ marginBottom: '18px' }}>
      <style>{TOPIC_STUDIO_CSS}</style>

      <StudioHead
        t={t} view={view} vaultPhase={vaultPhase} vaults={vaults} vaultId={vaultId} vaultGroups={vaultGroups}
        pickVault={pickVault} door={door} filter={filter} setOffset={setOffset} setFilter={setFilter}
      />

      {view === 'dashboard' && (
        <DashboardView
          t={t} say={say} census={census} loadCensus={loadCensus} vaultId={vaultId} vaultNames={vaultNames} pickVault={pickVault}
          data={data} dataFor={dataFor} phase={phase} loadError={loadError} load={load} draftRef={draftRef} draft={draft}
          archiveDone={archiveDone} setArchiveDone={setArchiveDone} onView={onView} changed={changed} onTopicsChanged={onTopicsChanged}
          pendingOffer={pendingOffer} setPendingOffer={setPendingOffer} setStudioDoor={setStudioDoor}
        />
      )}

      {view === 'advanced' && (
        <AdvancedView
          t={t} say={say} census={census} loadCensus={loadCensus} vaultPhase={vaultPhase} vaultId={vaultId} topicById={topicById}
          lastRun={lastRun} data={data} notice={notice} changed={changed} setNotice={setNotice} setLastRun={setLastRun}
        />
      )}

      <BoardStatus
        t={t} view={view} vaultPhase={vaultPhase} vaults={vaults} vaultId={vaultId} phase={phase} data={data} loadError={loadError}
        loadVaults={loadVaults} load={load} draft={draft}
      />

      {view === 'board' && vaultPhase === 'ready' && vaultId && data && phase !== 'error' && <BoardBody {...boardProps} />}
    </section>
  );
}

// ── The head: the vault selector and the board's filter ─────────────────────

function StudioHead({ t, view, vaultPhase, vaults, vaultId, vaultGroups, pickVault, door, filter, setOffset, setFilter }: {
  t: T; view: TopicStudioView; vaultPhase: Phase; vaults: VaultRow[]; vaultId: string;
  vaultGroups: ReturnType<typeof groupVaults<VaultRow>>; pickVault: (id: string) => void; door: StudioDoorName;
  filter: 'unsorted' | 'all'; setOffset: Setter<number>; setFilter: Setter<'unsorted' | 'all'>;
}) {
  return (
    <div className="ts-head">
      <h2 style={{ fontSize: '16px', fontWeight: 500, margin: 0 }}>{t('spineTopics.title')}</h2>
      {view !== 'dashboard' && vaultPhase === 'ready' && vaults.length > 0 && (
        <select
          className="ts-glass"
          aria-label={t('spineTopics.vault')}
          value={vaultId}
          onChange={e => pickVault(e.target.value)}
        >
          {!vaultId && <option value="">{t('spineTopics.pickVault')}</option>}
          {vaultGroups.map(g => (
            <optgroup key={g.kind} label={t(`spineTopics.group.${g.kind}`)}>
              {g.vaults.map(({ vault: v, label }) => (
                <option key={v.id} value={v.id}>{typeof v.chronicleCount === 'number' ? `${label} · ${v.chronicleCount}` : label}</option>
              ))}
            </optgroup>
          ))}
        </select>
      )}
      {view === 'board' && door === 'board' && (
        <div className="ts-segmented" role="group" aria-label={t('spineTopics.filter')}>
          {(['unsorted', 'all'] as const).map(f => (
            <button
              key={f}
              className={`ts-glass ${filter === f ? 'ts-chosen' : ''}`}
              aria-pressed={filter === f}
              onClick={() => { setOffset(0); setFilter(f); }}
            >{t(f === 'unsorted' ? 'spineTopics.filterUnsorted' : 'spineTopics.filterAll')}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── The dashboard view: the offer reminder, then every vault's line ─────────

function DashboardView({
  t, say, census, loadCensus, vaultId, vaultNames, pickVault, data, dataFor, phase, loadError, load, draftRef, draft,
  archiveDone, setArchiveDone, onView, changed, onTopicsChanged, pendingOffer, setPendingOffer, setStudioDoor,
}: {
  t: T; say: Say; census: CensusState; loadCensus: (fresh: boolean) => Promise<void>; vaultId: string;
  vaultNames: Record<string, { label: string; kind: VaultKind }>; pickVault: (id: string) => void;
  data: SpineTopicPreview | null; dataFor: string; phase: Phase; loadError: string | null;
  load: (draftNow: Record<string, string>, quiet: boolean) => Promise<void>;
  draftRef: { current: Record<string, string> }; draft: Record<string, string>;
  archiveDone: ArchiveDone | null; setArchiveDone: Setter<ArchiveDone | null>; onView?: (v: TopicStudioView) => void;
  changed: () => void; onTopicsChanged?: () => void; pendingOffer: PendingOffer | null; setPendingOffer: Setter<PendingOffer | null>;
  setStudioDoor: Setter<StudioDoorName>;
}) {
  return (
    <>
      {pendingOffer && pendingOffer.vaultId === vaultId && (
        <div className="ts-row" data-testid="topic-property-reminder">
          <span className="ts-muted">{t('spineTopics.auto.reminder', { names: pendingOffer.names.join(', ') })}</span>
          <button className="ts-glass ts-primary" onClick={() => { setPendingOffer(null); onView?.('board'); pickVault(vaultId); setStudioDoor('auto'); }}>
            {t('spineTopics.door.auto')}
          </button>
        </div>
      )}
      <TopicDashboard
        t={t} say={say} census={census} onRetryCensus={() => void loadCensus(true)}
        vaultId={vaultId} vaultName={vaultNames[vaultId]?.label ?? null} vaultNames={vaultNames} onPickVault={pickVault}
        preview={data && dataFor === vaultId && phase !== 'error' ? data : null}
        previewError={phase === 'error' ? loadError ?? t('common.errNoReason') : null}
        onRetryPreview={() => void load(draftRef.current, false)}
        draft={draft} archiveDone={archiveDone} onArchiveDone={setArchiveDone}
        onOpenBoard={() => onView?.('board')} onChanged={changed} onTopicsChanged={onTopicsChanged}
      />
    </>
  );
}

// ── The Advanced view: archived topics, rules, history ──────────────────────

function AdvancedView({ t, say, census, loadCensus, vaultPhase, vaultId, topicById, lastRun, data, notice, changed, setNotice, setLastRun }: {
  t: T; say: Say; census: CensusState; loadCensus: (fresh: boolean) => Promise<void>; vaultPhase: Phase; vaultId: string;
  topicById: Map<string, SpineTopicDTO>; lastRun: LastRun | null; data: SpineTopicPreview | null; notice: string | null;
  changed: () => void; setNotice: Setter<string | null>; setLastRun: Setter<LastRun | null>;
}) {
  return (
    <>
      {census.phase === 'loading' && !census.data && <div className="ts-muted">{t('spineTopics.census.loading')}</div>}
      {census.data && <ArchivedTopics t={t} say={say} archived={census.data.archived} onChanged={changed} />}
      {census.phase === 'error' && <div className="ts-error">{census.error} <button className="ts-glass" onClick={() => void loadCensus(true)}>{t('spineTopics.retry')}</button></div>}
      {vaultPhase === 'ready' && !vaultId && <div className="ts-muted">{t('spineTopics.dash.pick')}</div>}
      {vaultPhase === 'ready' && vaultId && (
        <>
          <RulesList
            vaultId={vaultId} t={t} say={say} topics={topicById} refreshKey={lastRun?.runId ?? ''} onChanged={changed}
            onRemoved={n => setNotice(t('spineTopics.ruleRemoved', { n }))}
          />
          <RunsList
            vaultId={vaultId} t={t} say={say} refreshKey={`${lastRun?.runId ?? ''}:${data?.totalFiles ?? 0}:${notice ?? ''}`}
            onUndone={() => { setLastRun(null); setNotice(t('spineTopics.done.undone')); changed(); }}
          />
        </>
      )}
      {notice && <div className="ts-notice" role="status">{notice}</div>}
    </>
  );
}

// ── The board's own states before it can be drawn ───────────────────────────

function BoardStatus({ t, view, vaultPhase, vaults, vaultId, phase, data, loadError, loadVaults, load, draft }: {
  t: T; view: TopicStudioView; vaultPhase: Phase; vaults: VaultRow[]; vaultId: string; phase: Phase;
  data: SpineTopicPreview | null; loadError: string | null; loadVaults: () => Promise<void>;
  load: (draftNow: Record<string, string>, quiet: boolean) => Promise<void>; draft: Record<string, string>;
}) {
  const boardReady = view === 'board' && vaultPhase === 'ready';
  return (
    <>
      {view === 'board' && vaultPhase === 'loading' && <div className="ts-muted">{t('spineTopics.loading')}</div>}
      {view !== 'dashboard' && vaultPhase === 'error' && (
        <div className="ts-error">{t('spineTopics.err.vaultList')} <button className="ts-glass" onClick={() => void loadVaults()}>{t('spineTopics.retry')}</button></div>
      )}
      {boardReady && vaults.length === 0 && <div className="ts-muted">{t('spineTopics.noVault')}</div>}

      {boardReady && vaultId && phase === 'loading' && !data && <div className="ts-muted">{t('spineTopics.loading')}</div>}
      {boardReady && vaultId && phase === 'error' && (
        <div className="ts-error">{loadError} <button className="ts-glass" onClick={() => void load(draft, false)}>{t('spineTopics.retry')}</button></div>
      )}
    </>
  );
}

// ── The board: agents, doors, cards and the action bar ──────────────────────

interface BoardProps {
  t: T; say: Say; vaultId: string; data: SpineTopicPreview; topics: SpineTopicDTO[]; doorTopics: SpineTopicDTO[];
  topicById: Map<string, SpineTopicDTO>; topicsHere: SpineTopicDTO[]; cards: SpineTopicCard[]; verdicts: ModelVerdicts;
  agents: AgentByFile; kinds: ReturnType<typeof countKinds>; agentAcceptable: number; draftCount: number; door: StudioDoorName;
  busy: boolean; rule: RuleState | null; ask: AskState; now: number; offset: number; refreshing: boolean;
  notice: string | null; actionError: string | null; lastRun: LastRun | null; dragOver: string | null;
  obsidianVaults: ReturnType<typeof useObsidianVaults>; onTopicsChanged?: () => void;
  setStudioDoor: Setter<StudioDoorName>; setPendingOffer: Setter<PendingOffer | null>; setLastRun: Setter<LastRun | null>;
  setNotice: Setter<string | null>; setRule: Setter<RuleState | null>; setAsk: Setter<AskState>; setOffset: Setter<number>;
  setDragOver: Setter<string | null>; setCardTopic: (filePath: string, topic: string | null) => void;
  acceptKinds: (k: CardTopicKind) => void; createTopic: (label: string) => Promise<SpineTopicDTO | null>;
  openRule: (kind: RuleKind, match: string, topic: string) => Promise<void>; applyRule: () => Promise<void>;
  dismissProposals: (ids: number[]) => Promise<void>; prepareAsk: () => Promise<void>; runAsk: () => Promise<void>;
  stopAsk: () => Promise<void>; apply: () => Promise<boolean>; undo: () => Promise<void>;
  load: (draftNow: Record<string, string>, quiet: boolean) => Promise<void>; draftRef: { current: Record<string, string> };
}

function BoardBody(p: BoardProps) {
  const { t, data, door, topics, vaultId, setStudioDoor } = p;
  return (
    <>
      {data.totalFiles === 0 && <div className="ts-muted">{t('spineTopics.empty')}</div>}

      {(data.agent?.proposals.length ?? 0) > 0 && (
        <AgentProposals
          t={t} proposals={data.agent?.proposals ?? []} topics={p.topicById} busy={p.busy}
          onCreate={label => void p.createTopic(label)}
          onReviewRule={(kind, match, topic) => { setStudioDoor('board'); void p.openRule(kind, match, topic); }}
          onShowCards={topics.length > 0 ? () => setStudioDoor('board') : null}
          onDismiss={ids => void p.dismissProposals(ids)}
        />
      )}

      {data.totalFiles > 0 && door === 'choose' && (
        <div className="ts-doors">
          <button className="ts-glass ts-door" onClick={() => setStudioDoor('auto')}>
            <span className="ts-door-icon" aria-hidden>✦</span>{t('spineTopics.door.auto')}
          </button>
          <button className="ts-glass ts-door" onClick={() => setStudioDoor('studio')}>
            <span className="ts-door-icon" aria-hidden>✎</span>{t('spineTopics.door.studio')}
          </button>
        </div>
      )}

      {data.totalFiles > 0 && door === 'auto' && (
        <AutoDoor
          vaultId={vaultId} t={t} say={p.say} onBack={() => setStudioDoor('choose')}
          onDone={async (run) => {
            p.onTopicsChanged?.();
            // A sort was made from the door: the reminder would name a key already answered (review F6).
            p.setPendingOffer(null);
            if (run) { p.setLastRun({ runId: run.runId, moved: run.moved }); p.setNotice(t('spineTopics.done.applied', { moved: run.files })); }
            setStudioDoor('board');
            await p.load(p.draftRef.current, true);
          }}
        />
      )}

      {data.totalFiles > 0 && door === 'studio' && (
        <StudioDoor
          vaultId={vaultId} t={t} topics={p.doorTopics} onCreate={p.createTopic}
          onStart={() => setStudioDoor('board')} onBack={() => setStudioDoor('choose')}
        />
      )}

      {data.totalFiles > 0 && door === 'board' && <BoardCards {...p} />}

      {p.notice && <div className="ts-notice" role="status">{p.notice}</div>}
      {p.actionError && <div className="ts-error" role="alert">{p.actionError}</div>}
    </>
  );
}

function BoardCards(p: BoardProps) {
  const { t, data, topics, cards, verdicts, agents, offset } = p;
  return (
    <>
      <TopicBar
        t={t} topics={topics} here={p.topicsHere} examples={data.examplesByTopic} dragOver={p.dragOver}
        onCreate={p.createTopic}
        onDropCard={(topic, filePath) => { p.setDragOver(null); p.setCardTopic(filePath, topic); }}
        onDragOverTopic={p.setDragOver}
      />

      {p.rule && <RuleComposer t={t} rule={p.rule} topics={topics} busy={p.busy} setRule={p.setRule} applyRule={p.applyRule} />}

      {cards.length === 0 && <div className="ts-muted">{t('spineTopics.allSorted')}</div>}

      <div className={`ts-grid ${p.refreshing ? 'ts-refreshing' : ''}`}>
        {cards.map((card, i) => {
          const ct = cardTopic(card, verdicts, agents);
          return <TopicCard key={`${card.fileKey}:${ct.kind}:${ct.topic ?? ''}`} p={p} card={card} ct={ct} i={i} />;
        })}
      </div>

      {data.matchingFiles > PAGE && (
        <div className="ts-pager">
          <button className="ts-glass" disabled={offset === 0} onClick={() => p.setOffset(o => Math.max(0, o - PAGE))} aria-label={t('spineTopics.bar.prev')} title={t('spineTopics.bar.prev')}>‹</button>
          <span className="ts-muted">{t('spineTopics.bar.page', { from: offset + 1, to: Math.min(offset + PAGE, data.matchingFiles), total: data.matchingFiles })}</span>
          <button className="ts-glass" disabled={offset + PAGE >= data.matchingFiles} onClick={() => p.setOffset(o => o + PAGE)} aria-label={t('spineTopics.bar.more')} title={t('spineTopics.bar.more')}>›</button>
        </div>
      )}

      <ActionBar {...p} />
    </>
  );
}

function RuleComposer({ t, rule, topics, busy, setRule, applyRule }: {
  t: T; rule: RuleState; topics: SpineTopicDTO[]; busy: boolean; setRule: Setter<RuleState | null>; applyRule: () => Promise<void>;
}) {
  return (
    <div className="ts-glass ts-rule" data-testid="topic-rule">
      <span>{t('spineTopics.rule.title', { what: ruleText(rule.kind, rule.match) })}</span>
      <span aria-hidden>→</span>
      <select className="ts-glass" value={rule.topic} aria-label={t('spineTopics.rule.topic')} onChange={e => setRule(r => (r ? { ...r, topic: e.target.value } : r))}>
        {topics.map(tp => <option key={tp.id} value={tp.id}>{tp.label}</option>)}
      </select>
      <span className="ts-muted">{rule.files === null ? t('spineTopics.rule.counting') : t('spineTopics.rule.count', { n: rule.files })}{rule.unreadable > 0 ? ` · ${t('spineTopics.rule.unreadable', { n: rule.unreadable })}` : ''}</span>
      <button className="ts-glass ts-primary" disabled={busy || rule.files === null || rule.files === 0} onClick={() => void applyRule()}>{t('spineTopics.rule.apply')}</button>
      <button className="ts-glass" onClick={() => setRule(null)}>{t('spineTopics.rule.cancel')}</button>
    </div>
  );
}

function TopicCard({ p, card, ct, i }: { p: BoardProps; card: SpineTopicCard; ct: CardTopic; i: number }) {
  const { t, topics } = p;
  const tp = ct.topic ? p.topicById.get(ct.topic) : undefined;
  return (
    <article
      className={`ts-glass ts-card ts-k-${ct.kind}`}
      style={{ ['--ts-topic' as string]: tp ? topicColor(tp) : 'var(--border-subtle)', animationDelay: `${Math.min(i, MAX_STAGGER) * 35}ms` }}
      draggable
      onDragStart={e => { e.dataTransfer.setData('text/x-mnemo-topic-card', card.filePath); e.dataTransfer.effectAllowed = 'move'; }}
      data-testid={`topic-card-${card.title}`}
    >
      <header className="ts-card-head">
        <span className="ts-card-title" title={card.filePath}>{card.title}</span>
        {ct.kind === 'draft' && <span className="ts-check" aria-hidden>✓</span>}
      </header>
      {card.pictures
        ? <p className="ts-excerpt">{t('spineTopics.card.pictures', { n: card.pictures })}</p>
        : card.excerpt && <p className="ts-excerpt">{card.excerpt}</p>}
      {ct.kind === 'agent' && ct.agent?.why && <p className="ts-agent-why">{ct.agent.why}</p>}

      <CardTopicLine p={p} card={card} ct={ct} tp={tp} />

      {/* A filed note in an Obsidian vault: its topic can live in its own header (doc 174 §19). */}
      {ct.kind === 'declared' && ct.source !== 'frontmatter' && ct.topic && (
        <NoteTopicWriter t={t} filePath={card.filePath} topic={ct.topic} vaults={p.obsidianVaults} />
      )}

      {topics.length > 0 && (
        <TopicPicker t={t} here={p.topicsHere} all={topics} onPick={id => p.setCardTopic(card.filePath, id)} />
      )}

      <CardSignals p={p} card={card} ct={ct} />
    </article>
  );
}

function CardTopicLine({ p, card, ct, tp }: { p: BoardProps; card: SpineTopicCard; ct: CardTopic; tp: SpineTopicDTO | undefined }) {
  const { t } = p;
  return (
    <div className="ts-card-topic">
      <span className="ts-dot" aria-hidden />
      <span>{tp?.label ?? ct.agent?.topicLabel ?? (ct.topic ?? t('spineTopics.card.none'))}</span>
      <span className="ts-why">{whyLabel(ct, card, t)}</span>
      {/* 2026-11-14 (SPINE-10): words, not ✓ and ✕ of 11 px. The
          dismissal keeps its full sentence as its accessible name. */}
      {canAccept(ct) && ct.topic && (
        <button className="ts-glass ts-mini" onClick={() => p.setCardTopic(card.filePath, ct.topic)}>{t('spineTopics.card.accept')}</button>
      )}
      {ct.kind === 'agent' && ct.agent && (
        <button className="ts-glass ts-mini" onClick={() => { const id = ct.agent?.id; if (id) void p.dismissProposals([id]); }} title={t('spineTopics.card.dismiss')} aria-label={t('spineTopics.card.dismiss')}>{t('spineTopics.dismissShort')}</button>
      )}
      {ct.kind === 'draft' && (
        <button className="ts-glass ts-mini" onClick={() => p.setCardTopic(card.filePath, null)}>{t('spineTopics.card.clear')}</button>
      )}
    </div>
  );
}

function CardSignals({ p, card, ct }: { p: BoardProps; card: SpineTopicCard; ct: CardTopic }) {
  const { t, topics } = p;
  if (!(card.tags.length > 0 || card.folders.length > 0)) return null;
  return (
    <div className="ts-signals">
      {card.tags.slice(0, 6).map(tag => (
        <button key={`t:${tag}`} className="ts-signal" disabled={topics.length === 0}
          title={t('spineTopics.card.ruleFrom')}
          onClick={() => void p.openRule('tag', tag, ct.topic ?? topics[0]?.id ?? '')}>#{tag}</button>
      ))}
      {card.folders.slice(-1).map(f => (
        <button key={`f:${f}`} className="ts-signal" disabled={topics.length === 0}
          title={t('spineTopics.card.ruleFrom')}
          onClick={() => void p.openRule('folder', f, ct.topic ?? topics[0]?.id ?? '')}>{f}/</button>
      ))}
    </div>
  );
}

function ActionBar(p: BoardProps) {
  const { t, kinds, agentAcceptable, ask, cards, lastRun, busy, draftCount } = p;
  return (
    <div className="ts-glass ts-bar" data-testid="topic-actions">
      {kinds.model > 0 && <button className="ts-glass" onClick={() => p.acceptKinds('model')}>{t('spineTopics.bar.acceptModel', { n: kinds.model })}</button>}
      {agentAcceptable > 0 && <button className="ts-glass" onClick={() => p.acceptKinds('agent')}>{t('spineTopics.bar.acceptAgent', { n: agentAcceptable })}</button>}
      {ask.phase === 'idle' && undecidedPaths(cards).length > 0 && (
        <button className="ts-glass" onClick={() => void p.prepareAsk()}>{t('spineTopics.bar.ask')}</button>
      )}
      {ask.phase === 'confirm' && (
        <>
          <button className="ts-glass" onClick={() => void p.runAsk()}>{t('spineTopics.bar.askConfirm', { n: ask.calls })}</button>
          <button className="ts-glass" onClick={() => p.setAsk({ phase: 'idle', calls: 0, startedAt: 0, paths: [] })}>{t('spineTopics.rule.cancel')}</button>
          {/* 2026-11-14 (SPINE-9): which model the calls go to, local or
              cloud, said before « Run », and where it is chosen. */}
          <SpineSortModelLine t={t} className="ts-muted" />
        </>
      )}
      {ask.phase === 'running' && (
        <>
          <span className="ts-muted" data-testid="topic-ask-clock">{t('spineTopics.bar.asking', { s: formatElapsed(Math.max(0, p.now - ask.startedAt), { s: t('cockpit.unit.s'), m: t('cockpit.unit.m'), h: t('cockpit.unit.h'), d: t('cockpit.unit.d') }) })}</span>
          <button className="ts-glass" onClick={() => void p.stopAsk()}>{t('spineTopics.bar.stop')}</button>
        </>
      )}
      <span style={{ flex: 1 }} />
      {lastRun && <button className="ts-glass" disabled={busy} onClick={() => void p.undo()}>{t('spineTopics.done.undo')}</button>}
      <button className="ts-glass ts-primary" disabled={busy || draftCount === 0} onClick={() => void p.apply()}>{t('spineTopics.bar.apply', { n: draftCount })}</button>
    </div>
  );
}

/** Where a card's topic comes from, in two or three words. */
function whyLabel(ct: ReturnType<typeof cardTopic>, card: SpineTopicCard, t: (k: string, p?: Record<string, string | number>) => string): string {
  switch (ct.kind) {
    case 'declared':
      if (ct.source === 'tag') return t('spineTopics.card.tag', { match: ct.match ?? '' });
      if (ct.source === 'folder') return t('spineTopics.card.folder', { match: ct.match ?? '' });
      if (ct.source === 'property') return t('spineTopics.card.property', { match: ruleText('property', ct.match ?? '') });
      if (ct.source === 'frontmatter') return t('spineTopics.card.frontmatter');
      return t('spineTopics.card.pin');
    case 'draft': return t('spineTopics.card.draft');
    case 'model': return t('spineTopics.card.model');
    case 'agent': return ct.agent
      ? t('spineTopics.card.agent', { name: agentName(ct.agent, t) }) + (ct.agent.topicLabel ? ` · ${t('spineTopics.card.agentNew')}` : '')
      : '';
    case 'model-none': return t('spineTopics.card.modelNone');
    case 'strong': return t('spineTopics.card.strong', { n: card.proposal?.examples ?? 0 });
    case 'weak': return t('spineTopics.card.weak');
    default: return '';
  }
}

/**
 * Who proposed, as the person reads it. The agent's own name is its word; the
 * app it came through is the host's. Neither known → said as unknown, never
 * a name made up from an id.
 */
function agentName(p: SpineTopicAgentProposal, t: (k: string, p?: Record<string, string | number>) => string): string {
  if (p.agent && p.source && p.agent !== p.source) return t('spineTopics.agent.via', { agent: p.agent, app: p.source });
  return p.agent ?? p.source ?? t('spineTopics.agent.unknown');
}

// ── What agents proposed besides notes: rules and new topics ────────────────

function AgentProposals({ t, proposals, topics, busy, onCreate, onReviewRule, onShowCards, onDismiss }: {
  t: (k: string, p?: Record<string, string | number>) => string;
  proposals: SpineTopicAgentProposal[];
  topics: Map<string, SpineTopicDTO>;
  busy: boolean;
  onCreate: (label: string) => void;
  onReviewRule: (kind: 'tag' | 'folder' | 'property', match: string, topic: string) => void;
  /** Null while the vault has no topic: the board cannot open, a button would do nothing. */
  onShowCards: (() => void) | null;
  onDismiss: (ids: number[]) => void;
}) {
  const newTopics = proposals.filter(p => p.kind === 'topic' && p.topicLabel);
  const rules = proposals.filter(p => p.kind === 'rule' && p.ruleKind && p.match);
  const files = proposals.filter(p => p.kind === 'file').length;
  const label = (p: SpineTopicAgentProposal) => topics.get(p.topic)?.label ?? p.topicLabel ?? p.topic;
  return (
    <div className="ts-glass ts-agent" data-testid="topic-agent">
      <div className="ts-agent-head">
        <span>{t('spineTopics.agent.title', { n: proposals.length })}</span>
        <span className="ts-muted">{t('spineTopics.agent.hint')}</span>
        <button className="ts-glass ts-agent-all" disabled={busy} onClick={() => onDismiss(proposals.map(p => p.id))}>{t('spineTopics.agent.dismissAll')}</button>
      </div>
      {newTopics.map(p => (
        <div key={p.id} className="ts-agent-row" data-testid={`topic-agent-topic-${p.topic}`}>
          <span>{t('spineTopics.agent.newTopic', { label: p.topicLabel ?? p.topic })}</span>
          <span className="ts-muted">{t('spineTopics.agent.by', { name: agentName(p, t) })}</span>
          {p.why && <span className="ts-agent-why">{p.why}</span>}
          <button className="ts-glass ts-primary" disabled={busy} onClick={() => onCreate(p.topicLabel ?? p.topic)}>{t('spineTopics.agent.create')}</button>
          <button className="ts-glass" onClick={() => onDismiss([p.id])} aria-label={t('spineTopics.card.dismiss')} title={t('spineTopics.card.dismiss')}>✕</button>
        </div>
      ))}
      {rules.map(p => {
        const what = p.ruleKind ? ruleText(p.ruleKind, p.match ?? '') : `${p.match}/`;
        const pending = !topics.has(p.topic);
        return (
          <div key={p.id} className="ts-agent-row" data-testid={`topic-agent-rule-${p.match}`}>
            <span>{t('spineTopics.agent.rule', { what, topic: label(p) })}</span>
            <span className="ts-muted">{t('spineTopics.agent.by', { name: agentName(p, t) })}</span>
            {p.why && <span className="ts-agent-why">{p.why}</span>}
            {/* The count comes BEFORE any apply: the composer counts, then offers Apply. */}
            <button
              className="ts-glass" disabled={busy || pending}
              title={pending ? t('spineTopics.agent.createFirst') : undefined}
              onClick={() => onReviewRule(p.ruleKind === 'tag' ? 'tag' : 'folder', p.match ?? '', p.topic)}
            >{t('spineTopics.agent.review')}</button>
            <button className="ts-glass" onClick={() => onDismiss([p.id])} aria-label={t('spineTopics.card.dismiss')} title={t('spineTopics.card.dismiss')}>✕</button>
          </div>
        );
      })}
      {files > 0 && onShowCards && (
        <button className="ts-glass ts-agent-cards" onClick={onShowCards}>{t('spineTopics.agent.cards', { n: files })}</button>
      )}
    </div>
  );
}

// ── The topic bar: chips, drop targets, "+" ──────────────────────────────────

function TopicBar({ t, topics, here, examples, dragOver, onCreate, onDropCard, onDragOverTopic }: {
  t: (k: string, p?: Record<string, string | number>) => string;
  topics: SpineTopicDTO[];
  /** The topics that live in this vault: drawn first; the rest behind one click. */
  here: SpineTopicDTO[];
  examples: Record<string, number>;
  dragOver: string | null;
  onCreate: (label: string) => Promise<SpineTopicDTO | null>;
  onDropCard: (topic: string, filePath: string) => void;
  onDragOverTopic: (topic: string | null) => void;
}) {
  const [name, setName] = useState('');
  const [all, setAll] = useState(false);
  const submit = async () => {
    const label = name.trim();
    if (!label) return;
    if (await onCreate(label)) setName('');
  };
  const shown = all ? topics : here;
  const hidden = topics.length - here.length;
  return (
    <div className="ts-topics" data-testid="topic-bar">
      {shown.map(tp => (
        <div
          key={tp.id}
          className={`ts-glass ts-topic ${dragOver === tp.id ? 'ts-drop' : ''}`}
          style={{ ['--ts-topic' as string]: topicColor(tp) }}
          onDragOver={e => { if (e.dataTransfer.types.includes('text/x-mnemo-topic-card')) { e.preventDefault(); onDragOverTopic(tp.id); } }}
          onDragLeave={() => onDragOverTopic(null)}
          onDrop={e => { const fp = e.dataTransfer.getData('text/x-mnemo-topic-card'); if (fp) { e.preventDefault(); onDropCard(tp.id, fp); } }}
        >
          <span className="ts-dot" aria-hidden />
          <span>{tp.label}</span>
          <span className="ts-count">{examples[tp.id] ?? 0}</span>
        </div>
      ))}
      {hidden > 0 && (
        <button className="ts-link" aria-expanded={all} onClick={() => setAll(a => !a)}>
          {all ? t('spineTopics.bar.topicsLess') : t('spineTopics.bar.topicsMore', { n: hidden })}
        </button>
      )}
      <form className="ts-new" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <input className="ts-glass" value={name} onChange={e => setName(e.target.value)} placeholder={t('spineTopics.studio.name')} aria-label={t('spineTopics.studio.name')} />
        <button className="ts-glass" type="submit" disabled={!name.trim()} aria-label={t('spineTopics.studio.add')} title={t('spineTopics.studio.add')}>+</button>
      </form>
    </div>
  );
}
// ── Door 1: "sort for me" — the tags and folders that recur ─────────────────

type AutoItem = { kind: 'tag' | 'folder' | 'property'; value: string; label: string };
type AutoRun = { runId: string; moved: number; files: number };

/** The recurring tags, folders and properties of the vault, read once per vault. */
function watchSignals(vaultId: string, say: Say, setSignals: Setter<SpineTopicSignals | null>, setPhase: Setter<Phase>, setError: Setter<string | null>): () => void {
  const live = { alive: true };
  void (async () => {
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.rules({ vaultId, op: 'signals' }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
      if (!live.alive) return;
      if (res?.success && res.data) {
        setSignals({
          tags: res.data.tags ?? [], folders: res.data.folders ?? [],
          properties: res.data.properties ?? [], pendingProperties: res.data.pendingProperties ?? [],
          filesRead: res.data.filesRead ?? 0, unreadable: res.data.unreadable ?? 0,
        });
        setPhase('ready');
      } else { setError(say(res?.error)); setPhase('error'); }
    } catch (err) {
      if (live.alive) { setError(thrownCode(err)); setPhase('error'); }
    }
  })();
  return () => { live.alive = false; };
}

/** Each property value's default topic name: the value as written, the key in front when the value alone makes no topic. */
function propertyNamesOf(signals: SpineTopicSignals | null): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of signals?.properties ?? []) for (const v of p.values) m.set(`${p.key}=${v.value}`, defaultTopicName(p.label, v.label));
  return m;
}

/** The ticks as rules to be; a property tick (`p:status=read`) is named by the person's field. */
function tickedOf(picked: Set<string>, nameOf: (match: string) => string): AutoItem[] {
  return [...picked].map(k => {
    const value = k.slice(2);
    if (k.startsWith('p:')) return { kind: 'property' as const, value, label: nameOf(value).trim() };
    return { kind: k.startsWith('t:') ? 'tag' as const : 'folder' as const, value, label: value };
  });
}

/** Names that `create` would refuse, said before anything is created. */
function badNamesOf(items: AutoItem[]): string[] {
  return items.filter(it => it.kind === 'property' && !topicIdOf(it.label)).map(it => it.label || '∅');
}

async function dismissPropertyKey(key: string, d: { vaultId: string; say: Say; setError: Setter<string | null>; setPendingKeys: Setter<ReadonlySet<string>> }): Promise<void> {
  try {
    const res = await withDeadlineCode(window.mnemo.spineTopics.rules({ vaultId: d.vaultId, op: 'answer', key, answer: 'dismissed' }), 'TOPIC_TIMEOUT');
    if (!res?.success) { d.setError(d.say(res?.error)); return; }
    d.setPendingKeys(s => { const n = new Set(s); n.delete(key); return n; });
  } catch (err) {
    d.setError(d.say(thrownCode(err)));
  }
}

interface AutoActs {
  vaultId: string; t: T; say: Say; busy: boolean; picked: Set<string>; ticked: () => AutoItem[]; badNames: () => string[];
  setBusy: Setter<boolean>; setError: Setter<string | null>;
}

async function measureAuto(d: AutoActs & { setPending: Setter<{ files: number } | null> }): Promise<void> {
  if (d.busy || d.picked.size === 0) return;
  const bad = d.badNames();
  if (bad.length > 0) { d.setError(d.t('spineTopics.auto.badName', { names: bad.join(', ') })); return; }
  d.setBusy(true); d.setError(null);
  try {
    const dry = await withDeadlineCode(window.mnemo.spineTopics.apply({
      vaultId: d.vaultId, dryRun: true, rules: d.ticked().map(it => ({ kind: it.kind, match: it.value, topic: it.label })),
    }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
    if (!dry?.success || !dry.data) { d.setError(d.say(dry?.error)); return; }
    d.setPending({ files: dry.data.files });
  } catch (err) {
    d.setError(d.say(thrownCode(err)));
  } finally {
    d.setBusy(false);
  }
}

/** Creates the ticked topics one by one; the rules for the ones made, the failures said. */
async function createTicked(items: AutoItem[], d: AutoActs & { setProgress: Setter<{ done: number; total: number } | null> }) {
  const rules: Array<{ kind: 'tag' | 'folder' | 'property'; match: string; topic: string }> = [];
  const failures: string[] = [];
  for (const [i, it] of items.entries()) {
    const created = await withDeadlineCode(window.mnemo.spineTopics.create({ label: it.label }), 'TOPIC_TIMEOUT');
    if (created?.success && created.data) rules.push({ kind: it.kind, match: it.value, topic: created.data.id });
    else failures.push(`${it.label}: ${d.say(created?.error)}`);
    d.setProgress({ done: i + 1, total: items.length + 1 });
  }
  return { rules, failures };
}

async function createAuto(d: AutoActs & {
  setProgress: Setter<{ done: number; total: number } | null>; onDone: (run: AutoRun | null) => Promise<void>;
}): Promise<void> {
  if (d.busy || d.picked.size === 0) return;
  // Every name checked BEFORE the first topic exists: a refusal half-way left
  // topics with no rule and no run to undo (review F1).
  const bad = d.badNames();
  if (bad.length > 0) { d.setError(d.t('spineTopics.auto.badName', { names: bad.join(', ') })); return; }
  d.setBusy(true); d.setError(null);
  const items = d.ticked();
  d.setProgress({ done: 0, total: items.length + 1 });
  try {
    const { rules, failures } = await createTicked(items, d);
    if (failures.length > 0) { d.setError(failures.join(' · ')); return; }
    const applied = await withDeadlineCode(window.mnemo.spineTopics.apply({ vaultId: d.vaultId, rules }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
    if (!applied?.success || !applied.data) { d.setError(d.say(applied?.error)); return; }
    await d.onDone(applied.data);
  } catch (err) {
    d.setError(d.say(thrownCode(err)));
  } finally {
    d.setBusy(false);
    d.setProgress(null);
  }
}

function AutoDoor({ vaultId, t, say, onDone, onBack }: {
  vaultId: string;
  t: (k: string, p?: Record<string, string | number>) => string;
  say: (code: string | undefined) => string;
  onDone: (run: AutoRun | null) => Promise<void>;
  onBack: () => void;
}) {
  const [signals, setSignals] = useState<SpineTopicSignals | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => watchSignals(vaultId, say, setSignals, setPhase, setError), [vaultId, say]);

  const toggle = (key: string) => setPicked(p => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  /**
   * The ticks as rules; topic ids are only known once the topics exist. A
   * property tick (`p:status=read`) matches `key=value` and names its topic
   * after the value as written (« Read »), the key in front when the value
   * alone makes no topic (« Rating 5 »), and the person may rename it before
   * confirming (doc 213 §5, review F1).
   */
  const propertyNames = useMemo(() => propertyNamesOf(signals), [signals]);
  const [names, setNames] = useState<Record<string, string>>({});
  const nameOf = (match: string): string => names[match] ?? propertyNames.get(match) ?? match;
  const ticked = (): AutoItem[] => tickedOf(picked, nameOf);
  const badNames = (): string[] => badNamesOf(ticked());

  // « Not this one »: the offer card stops asking about this key (doc 213 §5).
  // The tiles stay: the person may still sort by it later.
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { setPendingKeys(new Set(signals?.pendingProperties ?? [])); }, [signals]);
  const dismissKey = (key: string) => dismissPropertyKey(key, { vaultId, say, setError, setPendingKeys });

  // Step 1: a dry run. The person sees how many notes would change topic
  // BEFORE any topic or rule exists — the first real use moved 8 417 files
  // without a number on screen (17/10).
  const [pending, setPending] = useState<{ files: number } | null>(null);
  useEffect(() => { setPending(null); }, [picked]);
  const acts: AutoActs = { vaultId, t, say, busy, picked, ticked, badNames, setBusy, setError };
  const measure = () => measureAuto({ ...acts, setPending });

  // Step 2, on the person's yes: topics first (a name already yours is reused),
  // then ONE apply for every rule — the whole door is one run, one Undo.
  const create = () => createAuto({ ...acts, setProgress, onDone });

  if (phase === 'loading') return <div className="ts-muted">{t('spineTopics.auto.reading')}</div>;
  if (phase === 'error') return <div className="ts-error">{error} <button className="ts-glass" onClick={onBack}>{t('spineTopics.back')}</button></div>;
  const empty = (signals?.tags.length ?? 0) + (signals?.folders.length ?? 0) + (signals?.properties?.length ?? 0) === 0;
  return (
    <div className="ts-door-body" data-testid="topic-auto">
      <div className="ts-subhead">{t('spineTopics.auto.pick')}</div>
      {empty && <div className="ts-muted">{t('spineTopics.auto.none')}</div>}
      {(signals?.properties ?? []).map(p => (
        <AutoProperty
          key={`p:${p.key}`} t={t} p={p} pendingKeys={pendingKeys} picked={picked} toggle={toggle} nameOf={nameOf}
          dismissKey={dismissKey} setNames={setNames} setPending={setPending}
        />
      ))}
      <div className="ts-tiles">
        {signals?.tags.map(s => (
          <TileButton key={`t:${s.value}`} chosen={picked.has(`t:${s.value}`)} onClick={() => toggle(`t:${s.value}`)} label={`#${s.value}`} count={t('spineTopics.auto.notes', { n: s.files })} />
        ))}
        {signals?.folders.map(s => (
          <TileButton key={`f:${s.value}`} chosen={picked.has(`f:${s.value}`)} onClick={() => toggle(`f:${s.value}`)} label={`${s.value}/`} count={t('spineTopics.auto.notes', { n: s.files })} />
        ))}
      </div>
      {signals && signals.unreadable > 0 && <div className="ts-muted">{t('spineTopics.auto.unreadable', { n: signals.unreadable })}</div>}
      <AutoActions t={t} busy={busy} picked={picked} pending={pending} progress={progress} onBack={onBack} measure={measure} create={create} setPending={setPending} />
      {error && <div className="ts-error" role="alert">{error}</div>}
    </div>
  );
}

function AutoProperty({ t, p, pendingKeys, picked, toggle, nameOf, dismissKey, setNames, setPending }: {
  t: T; p: NonNullable<SpineTopicSignals['properties']>[number]; pendingKeys: ReadonlySet<string>; picked: Set<string>;
  toggle: (key: string) => void; nameOf: (match: string) => string; dismissKey: (key: string) => Promise<void>;
  setNames: Setter<Record<string, string>>; setPending: Setter<{ files: number } | null>;
}) {
  return (
    <div className="ts-door-body" data-testid="topic-auto-property">
      <div className="ts-row">
        <span className="ts-subhead">{t('spineTopics.auto.property', { name: p.label, n: p.files })}</span>
        {pendingKeys.has(p.key) && (
          <button className="ts-glass" onClick={() => void dismissKey(p.key)}>{t('spineTopics.auto.propertyNo')}</button>
        )}
      </div>
      <div className="ts-tiles">
        {p.values.map(v => {
          const k = `p:${p.key}=${v.value}`;
          return <TileButton key={k} chosen={picked.has(k)} onClick={() => toggle(k)} label={v.label} count={t('spineTopics.auto.notes', { n: v.files })} />;
        })}
      </div>
      {p.values.filter(v => picked.has(`p:${p.key}=${v.value}`)).map(v => {
        const match = `${p.key}=${v.value}`;
        return (
          <label key={`n:${match}`} className="ts-row">
            <span className="ts-muted">{t('spineTopics.auto.nameFor', { value: v.label })}</span>
            <input
              className="ts-glass"
              value={nameOf(match)}
              maxLength={60}
              onChange={e => { const name = e.target.value; setNames(n => ({ ...n, [match]: name })); setPending(null); }}
            />
          </label>
        );
      })}
    </div>
  );
}

function AutoActions({ t, busy, picked, pending, progress, onBack, measure, create, setPending }: {
  t: T; busy: boolean; picked: Set<string>; pending: { files: number } | null; progress: { done: number; total: number } | null;
  onBack: () => void; measure: () => Promise<void>; create: () => Promise<void>; setPending: Setter<{ files: number } | null>;
}) {
  return (
    <div className="ts-row">
      <button className="ts-glass" onClick={onBack}>{t('spineTopics.back')}</button>
      {pending === null ? (
        <button className="ts-glass ts-primary" disabled={busy || picked.size === 0} onClick={() => void measure()}>
          {busy ? t('spineTopics.rule.counting') : t('spineTopics.auto.create', { n: picked.size })}
        </button>
      ) : (
        <>
          <span className="ts-muted" data-testid="topic-auto-count">{t('spineTopics.auto.willMove', { n: pending.files })}</span>
          <button className="ts-glass" disabled={busy} onClick={() => setPending(null)}>{t('spineTopics.rule.cancel')}</button>
          <button className="ts-glass ts-primary" disabled={busy || pending.files === 0} onClick={() => void create()}>
            {progress && busy ? `${progress.done} / ${progress.total}` : t('spineTopics.auto.confirm')}
          </button>
        </>
      )}
    </div>
  );
}

function TileButton({ chosen, onClick, label, count }: { chosen: boolean; onClick: () => void; label: string; count: string }) {
  return (
    <button className={`ts-glass ts-tile ${chosen ? 'ts-chosen' : ''}`} aria-pressed={chosen} onClick={onClick}>
      {chosen && <span className="ts-badge" aria-hidden>✓</span>}
      <span className="ts-tile-label">{label}</span>
      <span className="ts-muted">{count}</span>
    </button>
  );
}

// ── Door 2: "I know my notes" — name the topics ──────────────────────────────

function StudioDoor({ vaultId, t, topics, onCreate, onStart, onBack }: {
  vaultId: string;
  t: (k: string, p?: Record<string, string | number>) => string;
  topics: SpineTopicDTO[];
  onCreate: (label: string) => Promise<SpineTopicDTO | null>;
  onStart: () => void;
  onBack: () => void;
}) {
  const [name, setName] = useState('');
  const [suggest, setSuggest] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await withDeadlineCode(window.mnemo.spineTopics.rules({ vaultId, op: 'signals' }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
        if (alive && res?.success) setSuggest((res.data?.tags ?? []).slice(0, 10).map(s => s.value));
      } catch (err) {
        // Suggestions are a convenience: the door works without them.
        console.warn('[TopicStudio] tag suggestions unavailable:', err);
      }
    })();
    return () => { alive = false; };
  }, [vaultId]);

  const add = async (label: string) => {
    if (!label.trim()) return;
    if (await onCreate(label.trim())) setName('');
  };
  const have = new Set(topics.map(tp => tp.label.toLowerCase()));
  return (
    <div className="ts-door-body" data-testid="topic-studio-door">
      <form className="ts-new" onSubmit={e => { e.preventDefault(); void add(name); }}>
        <input className="ts-glass" value={name} onChange={e => setName(e.target.value)} placeholder={t('spineTopics.studio.name')} aria-label={t('spineTopics.studio.name')} autoFocus />
        <button className="ts-glass" type="submit" disabled={!name.trim()} aria-label={t('spineTopics.studio.add')} title={t('spineTopics.studio.add')}>+</button>
      </form>
      {topics.length > 0 && (
        <div className="ts-tiles">
          {topics.map(tp => <span key={tp.id} className="ts-glass ts-chip ts-chosen" style={{ ['--ts-topic' as string]: topicColor(tp) }}><span className="ts-dot" aria-hidden />{tp.label}</span>)}
        </div>
      )}
      {suggest.filter(s => !have.has(s)).length > 0 && (
        <>
          <div className="ts-subhead">{t('spineTopics.studio.suggest')}</div>
          <div className="ts-tiles">
            {suggest.filter(s => !have.has(s)).map(s => (
              <button key={s} className="ts-glass ts-chip" onClick={() => void add(s)}>+ #{s}</button>
            ))}
          </div>
        </>
      )}
      <div className="ts-row">
        <button className="ts-glass" onClick={onBack}>{t('spineTopics.back')}</button>
        <button className="ts-glass ts-primary" disabled={topics.length === 0} onClick={onStart}>{t('spineTopics.studio.start')}</button>
      </div>
    </div>
  );
}

// ── The acts in force, each undoable ────────────────────────────────────────

function RunsList({ vaultId, t, say, refreshKey, onUndone }: {
  vaultId: string;
  t: (k: string, p?: Record<string, string | number>) => string;
  say: (code: string | undefined) => string;
  refreshKey: string;
  onUndone: () => void;
}) {
  const [runs, setRuns] = useState<SpineTopicRunDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await withDeadlineCode(window.mnemo.spineTopics.undo({ vaultId, op: 'list' }), 'TOPIC_TIMEOUT');
        if (!alive) return;
        if (res?.success) { setRuns(res.data?.runs ?? []); setError(null); }
        else setError(say(res?.error));
      } catch (err) {
        if (alive) setError(say(err instanceof Error ? err.message : String(err)));
      }
    })();
    return () => { alive = false; };
  }, [vaultId, refreshKey, tick, say]);

  const undo = async (runId: string) => {
    setBusy(runId); setError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.undo({ vaultId, runId }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
      if (!res?.success) { setError(say(res?.error)); return; }
      setTick(x => x + 1);
      onUndone();
    } catch (err) {
      setError(say(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(null);
    }
  };

  if (error) return <div className="ts-error">{error} <button className="ts-glass" onClick={() => { setError(null); setTick(x => x + 1); }}>{t('spineTopics.retry')}</button></div>;
  if (runs === null) return <div className="ts-muted">{t('spineTopics.loading')}</div>;
  if (runs.length === 0) return null;
  return (
    <details className="ts-rules" data-testid="topic-runs">
      <summary>{t('spineTopics.runs.title', { n: runs.length })}</summary>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {runs.map(r => (
          <div key={r.runId} className="ts-glass ts-run">
            <span className="ts-muted">{r.at.slice(0, 16)}</span>
            <span>{t('spineTopics.runs.line', { moves: r.moves, pins: r.pins, rules: r.rules })}</span>
            {r.ruleList.length > 0 && (
              <span className="ts-muted ts-run-rules">{r.ruleList.slice(0, 6).map(x => ruleText(x.kind, x.match)).join(' · ')}{r.ruleList.length > 6 ? ' …' : ''}</span>
            )}
            <button className="ts-glass" disabled={busy !== null} onClick={() => void undo(r.runId)}>
              {busy === r.runId ? t('spineTopics.rule.counting') : t('spineTopics.done.undo')}
            </button>
          </div>
        ))}
      </div>
    </details>
  );
}

// ── The rules in force ───────────────────────────────────────────────────────

function RulesList({ vaultId, t, say, topics, refreshKey, onChanged, onRemoved }: {
  vaultId: string;
  t: (k: string, p?: Record<string, string | number>) => string;
  say: (code: string | undefined) => string;
  topics: Map<string, SpineTopicDTO>;
  refreshKey: string;
  onChanged: () => void;
  /** Said by the host, which outlives this list when its last rule goes. */
  onRemoved: (reapplied: number) => void;
}) {
  const [rules, setRules] = useState<SpineTopicRuleDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  /**
   * 2026-11-14 (SPINE-6): a ✕ of 11 px removed a rule at once, with no count and
   * no Undo (a removal is not a run, so it never reaches the History). Now the
   * rule is counted first, as when it was made, and removed on a second click.
   */
  const [asking, setAsking] = useState<{ key: string; files: number | null; unreadable: number } | null>(null);
  const [removing, setRemoving] = useState(false);
  const keyOf = (r: SpineTopicRuleDTO) => `${r.kind}:${r.match}`;

  const ask = async (r: SpineTopicRuleDTO) => {
    const key = keyOf(r);
    setAsking({ key, files: null, unreadable: 0 });
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.rules({ vaultId, op: 'count', kind: r.kind, match: r.match }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
      const files = res?.success ? res.data?.files : undefined;
      if (typeof files !== 'number') { setAsking(null); setError(say(res?.error)); return; }
      const unreadable = res?.data?.unreadable ?? 0;
      setAsking(a => (a?.key === key ? { key, files, unreadable } : a));
    } catch (err) {
      setAsking(null);
      setError(say(err instanceof Error ? err.message : String(err)));
    }
  };
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await withDeadlineCode(window.mnemo.spineTopics.rules({ vaultId, op: 'list' }), 'TOPIC_TIMEOUT');
        if (!alive) return;
        if (res?.success) { setRules(res.data?.rules ?? []); setError(null); }
        else setError(say(res?.error));
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => { alive = false; };
  }, [vaultId, refreshKey, tick, say]);

  const remove = async (r: SpineTopicRuleDTO) => {
    setRemoving(true);
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.rules({ vaultId, op: 'remove', kind: r.kind, match: r.match }), 'TOPIC_TIMEOUT', TOPIC_LONG_MS);
      if (!res?.success) { setError(say(res?.error)); return; }
      setAsking(null);
      // The notes another rule or a pin now files: the count main returns, said once the rule is gone.
      onRemoved(res.data?.reapplied ?? 0);
      setTick(x => x + 1);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRemoving(false);
    }
  };

  if (error) return <div className="ts-error">{error} <button className="ts-glass" onClick={() => { setError(null); setAsking(null); setTick(x => x + 1); }}>{t('spineTopics.retry')}</button></div>;
  if (rules === null) return <div className="ts-muted">{t('spineTopics.loading')}</div>;
  if (rules.length === 0) return null;
  // A rule that left the list while it was being asked about (an Undo in the
  // History) closes the question: the other rules must not stay locked behind it.
  const asked = asking ? rules.find(r => keyOf(r) === asking.key) ?? null : null;
  const question = asked ? asking : null;
  return (
    <details className="ts-rules">
      <summary>{t('spineTopics.rules.title', { n: rules.length })}</summary>
      <div className="ts-tiles">
        {rules.map(r => {
          const tp = topics.get(r.spineId);
          return (
            <span key={keyOf(r)} className="ts-glass ts-chip" style={{ ['--ts-topic' as string]: tp ? topicColor(tp) : 'var(--border-subtle)' }}>
              <span className="ts-dot" aria-hidden />
              {ruleText(r.kind, r.match)} → {tp?.label ?? r.spineId}
              <button
                className="ts-x" disabled={question !== null || removing}
                onClick={() => void ask(r)}
                aria-label={`${t('spineTopics.rules.remove')} ${ruleText(r.kind, r.match)}`}
              >{t('spineTopics.card.clear')}</button>
            </span>
          );
        })}
      </div>
      {question && asked && (
        <div className="ts-glass ts-decision" data-testid="topic-rule-remove" style={{ marginTop: '8px' }}>
          <span className="ts-decision-text">
            {question.files === null
              ? t('spineTopics.rule.counting')
              : t('spineTopics.ruleRemoveAsk', { what: ruleText(asked.kind, asked.match), n: question.files })}
            {question.unreadable > 0 && <span className="ts-muted"> · {t('spineTopics.rule.unreadable', { n: question.unreadable })}</span>}
          </span>
          <button className="ts-glass" disabled={removing} onClick={() => setAsking(null)}>{t('spineTopics.rule.cancel')}</button>
          <button className="ts-glass ts-primary" disabled={removing || question.files === null} onClick={() => void remove(asked)}>
            {t('spineTopics.rules.remove')}
          </button>
        </div>
      )}
    </details>
  );
}
