// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TopicDashboard — the studio's first screen: where the notes stand, in every
 * vault, and what can be decided in one gesture (doc 161 §15).
 *
 * Tony on 18/10, in front of the board: unreadable, too much noise, it would
 * lose almost everyone. The board showed 594 cards with 200 topic buttons each.
 * This screen shows, in order:
 *   1. the offer to archive the model's empty topics (TopicArchive);
 *   2. one line per vault: notes, sorted, to sort — the person picks one, the
 *      screen never does (the code vault incident, 17/10);
 *   3. in the picked vault: the topics that live there (the rest folded behind
 *      a count), then GROUPED decisions — a recurring tag or folder first
 *      (what the person wrote, counted before anything moves), then the
 *      geometry's strong proposals grouped by topic, which only exist once two
 *      topics have STRONG_MIN_EXAMPLES notes each (measured, §15.2);
 *   4. the way to the board, card by card.
 *
 * Every write is one run, undone by one button. Loading / error / data are
 * handled for the census, the rules, the signals and the geometry.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { withDeadlineCode } from '../../../../lib/ipcTimeout';
import { ArchiveOffer, type ArchiveDone } from './TopicArchive';
import { RenameField } from './RenameField';
import { sameName, takenBy } from './takenName';
import {
  dashboardLines, sortedShare, topicsHere, signalDecisions, geometryReady, geometryGroups,
  topicColor, readDismissed, writeDismissed, cachedSignals, cacheSignals, STRONG_MIN_EXAMPLES,
  type SignalDecision, type GeometryGroup,
} from './topicDashboardModel';
import type { VaultKind } from './topicStudioModel';

type T = (k: string, p?: Record<string, string | number>) => string;
type Phase = 'loading' | 'error' | 'ready';

/** Reading every note of a vault outlasts the default ceiling. */
const LONG_MS = 120_000;
/** Cards the geometry groups are computed over (the preview's own maximum). */
const GEO_PAGE = 200;

export interface CensusState { phase: Phase; data: SpineTopicCensus | null; error: string | null }

export default function TopicDashboard({
  t, say, census, onRetryCensus, vaultId, vaultName, vaultNames = {}, onPickVault, preview, previewError, onRetryPreview, draft,
  archiveDone, onArchiveDone, onOpenBoard, onChanged, onTopicsChanged,
}: {
  t: T;
  say: (code: string | undefined) => string;
  census: CensusState;
  onRetryCensus: () => void;
  vaultId: string;
  /** The picked vault's name from the vault list: a vault the census could not read still has one. */
  vaultName: string | null;
  /** Each listed vault's shown name and group (an app's or a pack's real name); absent = the census name. */
  vaultNames?: Readonly<Record<string, { label: string; kind: VaultKind }>>;
  onPickVault: (id: string) => void;
  /** The picked vault's first page: its topics, how many notes each files here, agent proposals. */
  preview: SpineTopicPreview | null;
  /** Why the picked vault's page could not be read: said, never an endless "loading". */
  previewError: string | null;
  onRetryPreview: () => void;
  /** Corrections made on the board, not applied yet: the geometry's groups are computed with them. */
  draft: Readonly<Record<string, string>>;
  /** The last archive gesture, held by the panel so its Undo survives a look at another tab. */
  archiveDone: ArchiveDone | null;
  onArchiveDone: (done: ArchiveDone | null) => void;
  onOpenBoard: () => void;
  /** After a write: the panel reloads the preview and the census. */
  onChanged: () => void;
  onTopicsChanged?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const data = census.data;
  const lines = useMemo(() => dashboardLines(data?.vaults ?? [], vaultId, expanded), [data, vaultId, expanded]);
  /** What follows a vault's name in its line: nothing for the person's own, its kind for an app's or a pack. */
  const lineSuffix = (kind: VaultKind) => (kind === 'mine' ? null
    : <span className="ts-muted"> · {t(kind === 'apps' ? 'spineTopics.dash.app' : 'spineTopics.dash.pack')}</span>);
  const line = data?.vaults.find(v => v.vaultId === vaultId) ?? null;

  return (
    <div className="ts-dash" data-testid="topic-dashboard">
      {census.phase === 'loading' && !data && <div className="ts-muted">{t('spineTopics.census.loading')}</div>}
      {census.phase === 'error' && (
        <div className="ts-error">{census.error ?? t('spineTopics.census.error')} <button className="ts-glass" onClick={onRetryCensus}>{t('spineTopics.retry')}</button></div>
      )}
      {data && (
        <>
          <ArchiveOffer t={t} say={say} census={data} done={archiveDone} onDone={onArchiveDone} onChanged={onChanged} />

          <div className="ts-subhead">{t('spineTopics.dash.vaults')}</div>
          <div className="ts-vhead ts-muted" aria-hidden>
            <span />
            <span className="ts-num">{t('spineTopics.dash.notes')}</span>
            <span className="ts-num">{t('spineTopics.dash.sorted')}</span>
            <span className="ts-num">{t('spineTopics.dash.toSort')}</span>
          </div>
          <div className="ts-vlines">
            {lines.shown.map(l => {
              const share = sortedShare(l);
              const picked = l.vaultId === vaultId;
              return (
                <button
                  key={l.vaultId}
                  className={`ts-glass ts-vline ${picked ? 'ts-chosen' : ''}`}
                  aria-pressed={picked}
                  data-testid={`topic-vault-${l.vaultId}`}
                  onClick={() => onPickVault(l.vaultId)}
                >
                  <span className="ts-vname">
                    <span>{vaultNames[l.vaultId]?.label ?? l.name}{lineSuffix(vaultNames[l.vaultId]?.kind ?? (l.isApp ? 'apps' : 'mine'))}</span>
                    <span className="ts-vbar" aria-hidden><span style={{ width: `${share ?? 0}%` }} /></span>
                  </span>
                  <span className="ts-num">{l.notes}</span>
                  <span className="ts-num">{l.sorted}</span>
                  <span className={`ts-num ${l.unsorted > 0 ? 'ts-warn' : ''}`}>{l.unsorted}</span>
                </button>
              );
            })}
          </div>
          <div className="ts-muted ts-vfold">
            {lines.folded > 0 && (
              <button className="ts-link" onClick={() => setExpanded(true)}>{t('spineTopics.dash.moreVaults', { n: lines.folded })}</button>
            )}
            {expanded && <button className="ts-link" onClick={() => setExpanded(false)}>{t('spineTopics.dash.lessVaults')}</button>}
            {lines.empty > 0 && <span>{t('spineTopics.dash.emptyVaults', { n: lines.empty })}</span>}
          </div>
          {/* An unread vault is an unknown: said here, whether or not anything is offered for archive. */}
          {data.unread.length > 0 && (
            <div className="ts-muted" data-testid="topic-unread">{t('spineTopics.dash.unread', { names: data.unread.map(u => vaultNames[u.vaultId]?.label ?? u.name).join(', ') })}</div>
          )}

          {!vaultId && <div className="ts-muted">{t('spineTopics.dash.pick')}</div>}
          {vaultId && (
            <VaultSection
              key={vaultId}
              t={t} say={say} vaultId={vaultId} vaultName={vaultName} line={line} preview={preview}
              previewError={previewError} onRetryPreview={onRetryPreview} draft={draft}
              onOpenBoard={onOpenBoard} onChanged={onChanged} onTopicsChanged={onTopicsChanged}
            />
          )}
        </>
      )}
    </div>
  );
}

// ── The picked vault ─────────────────────────────────────────────────────────

function VaultSection({ t, say, vaultId, vaultName, line, preview, previewError, onRetryPreview, draft, onOpenBoard, onChanged, onTopicsChanged }: {
  t: T;
  say: (code: string | undefined) => string;
  vaultId: string;
  vaultName: string | null;
  line: SpineTopicVaultLine | null;
  preview: SpineTopicPreview | null;
  previewError: string | null;
  onRetryPreview: () => void;
  draft: Readonly<Record<string, string>>;
  onOpenBoard: () => void;
  onChanged: () => void;
  onTopicsChanged?: () => void;
}) {
  const [tick, setTick] = useState(0);
  const [rules, setRules] = useState<SpineTopicRuleDTO[] | null>(null);
  const [signals, setSignals] = useState<{ phase: Phase; data: SpineTopicSignals | null; error: string | null }>({ phase: 'loading', data: null, error: null });
  // A "no" to a tag or folder, and to a geometry group (`geo:<topic>`): kept alike.
  const [dismissed, setDismissed] = useState<Set<string>>(() => readDismissed(vaultId));
  const [geo, setGeo] = useState<{ phase: Phase; cards: SpineTopicCard[]; error: string | null } | null>(null);
  const [decision, setDecision] = useState<{ key: string; phase: 'counting' | 'confirm' | 'applying'; files: number | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastRun, setLastRun] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  /** The topic whose chip is being renamed in place (SPINE-1). */
  const [renaming, setRenaming] = useState<string | null>(null);

  // The rules declared in this vault: a topic with a rule lives here even before a note moved.
  useEffect(() => readRules(vaultId, say, setRules, setError), [vaultId, tick, say]);

  // The tags and folders that recur: read once per vault (a write does not change a note's tags).
  useEffect(() => readSignals(vaultId, say, setSignals), [vaultId, say]);

  const topics = useMemo(() => preview?.topics ?? [], [preview]);
  const examples = useMemo(() => preview?.examplesByTopic ?? {}, [preview]);
  const { here, elsewhere } = useMemo(() => topicsHere(topics, examples, rules ?? []), [topics, examples, rules]);
  const byId = useMemo(() => new Map(topics.map(tp => [tp.id, tp])), [topics]);
  const ready = geometryReady(examples);

  // The geometry's groups exist only once two topics reach the floor; then one page of 200 is read,
  // WITH the corrections pending on the board: a note corrected to another topic is not regrouped.
  const draftKey = JSON.stringify(draft);
  useEffect(() => readGeometry(ready.ready, vaultId, draftKey, say, setGeo), [vaultId, ready.ready, tick, say, draftKey]);

  const decisions = useMemo(
    () => (signals.data && rules ? signalDecisions(signals.data, rules, topics, dismissed) : []),
    [signals.data, rules, topics, dismissed],
  );
  const groups: GeometryGroup[] = useMemo(() => geometryGroups(geo?.cards ?? [], dismissed), [geo, dismissed]);

  const after = useCallback((runId: string | null, files: number) => {
    if (runId) setLastRun(runId);
    setNotice(t('spineTopics.done.applied', { moved: files }));
    setTick(x => x + 1);
    onChanged();
  }, [t, onChanged]);

  // ── A tag or folder: count first, then the person's yes ───────────────────
  const count = async (d: SignalDecision) => {
    if (busy) return;
    setDecision({ key: d.key, phase: 'counting', files: null }); setError(null); setNotice(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.apply({
        vaultId, dryRun: true, rules: [{ kind: d.kind, match: d.value, topic: d.topic?.id ?? d.value }],
      }), 'TOPIC_TIMEOUT', LONG_MS);
      if (!res?.success || !res.data) { setDecision(null); setError(say(res?.error)); return; }
      setDecision({ key: d.key, phase: 'confirm', files: res.data.files });
    } catch (err) {
      setDecision(null);
      setError(say(err instanceof Error ? err.message : String(err)));
    }
  };
  const confirm = async (d: SignalDecision) => {
    if (busy) return;
    setBusy(true); setDecision(x => (x ? { ...x, phase: 'applying' } : x)); setError(null);
    try {
      let topic = d.topic?.id ?? '';
      if (!topic) {
        const made = await withDeadlineCode(window.mnemo.spineTopics.create({ label: d.value }), 'TOPIC_TIMEOUT');
        if (!made?.success || !made.data) { setError(say(made?.error)); return; }
        topic = made.data.id;
        onTopicsChanged?.();
      }
      const res = await withDeadlineCode(window.mnemo.spineTopics.apply({ vaultId, rules: [{ kind: d.kind, match: d.value, topic }] }), 'TOPIC_TIMEOUT', LONG_MS);
      if (!res?.success || !res.data) { setError(say(res?.error)); return; }
      after(res.data.runId, res.data.files);
    } catch (err) {
      setError(say(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
      setDecision(null);
    }
  };
  /** A "no" is kept for next time, for a tag or folder (`d.key`) as for a geometry group (`geo:<topic>`). */
  const refuseKey = (key: string) => {
    const next = new Set(dismissed); next.add(key);
    setDismissed(next); writeDismissed(vaultId, next);
  };
  const refuse = (d: SignalDecision) => refuseKey(d.key);

  // ── A geometry group: one run for the whole group ─────────────────────────
  const acceptGroup = async (g: GeometryGroup) => {
    if (busy) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.apply({
        vaultId, assignments: g.filePaths.map(filePath => ({ filePath, topic: g.topic })),
      }), 'TOPIC_TIMEOUT', LONG_MS);
      if (!res?.success || !res.data) { setError(say(res?.error)); return; }
      after(res.data.runId, res.data.files);
    } catch (err) {
      setError(say(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    if (busy || !lastRun) return;
    setBusy(true); setError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.undo({ vaultId, runId: lastRun }), 'TOPIC_TIMEOUT', LONG_MS);
      if (!res?.success) { setError(say(res?.error)); return; }
      setLastRun(null);
      setNotice(t('spineTopics.done.undone'));
      setTick(x => x + 1);
      onChanged();
    } catch (err) {
      setError(say(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    const label = name.trim();
    if (!label || busy) return;
    setError(null); setNotice(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.create({ label }), 'TOPIC_TIMEOUT');
      if (!res?.success) { setError(say(res?.error)); return; }
      // Review F3: a name that folds onto a topic renamed since gives that topic
      // back (`existed`). Said, and the name stays in the field to be changed.
      const got = res.data;
      if (got?.existed && !sameName(got.label, label)) setNotice(t('spineStudio.nameTaken', { name: label, other: got.label }));
      else setName('');
      onTopicsChanged?.();
      onChanged();
    } catch (err) {
      setError(say(err instanceof Error ? err.message : String(err)));
    }
  };

  /**
   * 2026-11-14 (SPINE-1): a topic's name could not be corrected anywhere, and
   * typing it again in another case only gave the old one back (same folded id).
   * Notes, pins and rules point at the id, so a new label moves nothing. Then
   * the page, the census and the taxonomy are read again (`onChanged`).
   *
   * Review F3: the id keeps the first name. A name that already belongs to
   * another topic here (its id or its name) would give two topics of one name:
   * refused, said under the chips, and the chip keeps its name.
   */
  const rename = async (id: string, label: string) => {
    setRenaming(null); setError(null); setNotice(null);
    // A built-in is named by the locales on the board (« Pensée »): that name is taken too.
    const taxa = topics.map(tp => {
      const shown = tp.origin === 'system' ? t(`spine.${tp.id}`) : tp.label;
      return { id: tp.id, label: shown, names: [tp.label, shown] };
    });
    const other = takenBy(label, id, taxa);
    if (other) { setError(t('spineStudio.nameTaken', { name: label, other: other.label })); return; }
    try {
      const res = await withDeadlineCode(window.mnemo.spineStudio.setLabel(id, label), 'TOPIC_TIMEOUT');
      // main refuses it too (doc 169 §11.7): a name taken in another window since this one read.
      if (res && !res.success && res.error === 'NAME_TAKEN') {
        setError(t('spineStudio.nameTaken', { name: label, other: res.detail ?? '' }));
        return;
      }
      if (!res?.success) { setError(say(res?.error)); return; }
      onChanged();
    } catch (err) {
      setError(say(err instanceof Error ? err.message : String(err)));
    }
  };

  const agentCount = preview?.agent?.proposals.length ?? 0;
  // Not known until the census or the page answers: no number rather than a zero.
  const unsorted = line?.unsorted ?? preview?.matchingFiles ?? null;
  const label = (id: string) => byId.get(id)?.label ?? id;

  const c: VaultCtx = {
    t, vaultName, line, vaultId, onRetryPreview, here, elsewhere, renaming, setRenaming, rename, name, setName, create,
    signals, decisions, decision, setDecision, busy, count, confirm, refuse, ready, preview, geo, groups, label, acceptGroup,
    onOpenBoard, refuseKey, agentCount, lastRun, undo, unsorted,
  };
  return (
    <div className="ts-glass ts-vault" data-testid="topic-vault-section">
      {vaultHead(c)}

      <div className="ts-subhead">{t('spineTopics.dash.here')}</div>
      {!preview && !previewError && <div className="ts-muted">{t('spineTopics.loading')}</div>}
      {!preview && previewError && previewFailed(c, previewError)}
      {preview && hereTiles(c)}
      {preview && elsewhere.length > 0 && elsewhereRules(c)}

      <div className="ts-subhead">{t('spineTopics.dash.decisions')}</div>
      {decisionsBlock(c)}

      {actionRow(c)}
      {notice && <div className="ts-notice" role="status">{notice}</div>}
      {error && <div className="ts-error" role="alert">{error}</div>}
    </div>
  );
}

type Setter<V> = React.Dispatch<React.SetStateAction<V>>;
type Say = (code: string | undefined) => string;
type SignalsState = { phase: Phase; data: SpineTopicSignals | null; error: string | null };
type GeoState = { phase: Phase; cards: SpineTopicCard[]; error: string | null };
type HereTopic = ReturnType<typeof topicsHere>['here'][number];
type Decision = { key: string; phase: 'counting' | 'confirm' | 'applying'; files: number | null };

/** What the picked vault's pieces read. */
interface VaultCtx {
  t: T;
  vaultName: string | null;
  line: SpineTopicVaultLine | null;
  vaultId: string;
  onRetryPreview: () => void;
  here: HereTopic[];
  elsewhere: ReturnType<typeof topicsHere>['elsewhere'];
  renaming: string | null;
  setRenaming: Setter<string | null>;
  rename: (id: string, label: string) => Promise<void>;
  name: string;
  setName: Setter<string>;
  create: () => Promise<void>;
  signals: SignalsState;
  decisions: SignalDecision[];
  decision: Decision | null;
  setDecision: Setter<Decision | null>;
  busy: boolean;
  count: (d: SignalDecision) => Promise<void>;
  confirm: (d: SignalDecision) => Promise<void>;
  refuse: (d: SignalDecision) => void;
  ready: ReturnType<typeof geometryReady>;
  preview: SpineTopicPreview | null;
  geo: GeoState | null;
  groups: GeometryGroup[];
  label: (id: string) => string;
  acceptGroup: (g: GeometryGroup) => Promise<void>;
  onOpenBoard: () => void;
  refuseKey: (key: string) => void;
  agentCount: number;
  lastRun: string | null;
  undo: () => Promise<void>;
  unsorted: number | null;
}

/** The rules declared in this vault: a topic with a rule lives here even before a note moved. */
function readRules(vaultId: string, say: Say, setRules: Setter<SpineTopicRuleDTO[] | null>, setError: Setter<string | null>): () => void {
  let alive = true;
  void (async () => {
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.rules({ vaultId, op: 'list' }), 'TOPIC_TIMEOUT');
      if (!alive) return;
      if (res?.success) setRules(res.data?.rules ?? []);
      else { setRules([]); setError(say(res?.error)); }
    } catch (err) {
      if (alive) { setRules([]); setError(say(err instanceof Error ? err.message : String(err))); }
    }
  })();
  return () => { alive = false; };
}

/** The tags and folders that recur: read once per vault (a write does not change a note's tags). */
function readSignals(vaultId: string, say: Say, setSignals: Setter<SignalsState>): () => void {
  let alive = true;
  const kept = cachedSignals(vaultId);
  if (kept) {
    setSignals({ phase: 'ready', data: kept, error: null });
    return () => { alive = false; };
  }
  setSignals({ phase: 'loading', data: null, error: null });
  void (async () => {
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.rules({ vaultId, op: 'signals' }), 'TOPIC_TIMEOUT', LONG_MS);
      if (!alive) return;
      if (res?.success && res.data) {
        const read = { tags: res.data.tags ?? [], folders: res.data.folders ?? [], filesRead: res.data.filesRead ?? 0, unreadable: res.data.unreadable ?? 0 };
        cacheSignals(vaultId, read);
        setSignals({ phase: 'ready', data: read, error: null });
      } else setSignals({ phase: 'error', data: null, error: say(res?.error) });
    } catch (err) {
      if (alive) setSignals({ phase: 'error', data: null, error: say(err instanceof Error ? err.message : String(err)) });
    }
  })();
  return () => { alive = false; };
}

/** The geometry's groups: one page read once two topics reach the floor, with the corrections pending on the board. */
function readGeometry(isReady: boolean, vaultId: string, draftKey: string, say: Say, setGeo: Setter<GeoState | null>): (() => void) | undefined {
  if (!isReady) { setGeo(null); return; }
  let alive = true;
  setGeo(g => ({ phase: 'loading', cards: g?.cards ?? [], error: null }));
  void (async () => {
    try {
      const res = await withDeadlineCode(window.mnemo.spineTopics.preview({
        vaultId, filter: 'unsorted', limit: GEO_PAGE, draft: JSON.parse(draftKey) as Record<string, string>,
      }), 'TOPIC_TIMEOUT', LONG_MS);
      if (!alive) return;
      if (res?.success && res.data) setGeo({ phase: 'ready', cards: res.data.cards, error: null });
      else setGeo({ phase: 'error', cards: [], error: say(res?.error) });
    } catch (err) {
      if (alive) setGeo({ phase: 'error', cards: [], error: say(err instanceof Error ? err.message : String(err)) });
    }
  })();
  return () => { alive = false; };
}

/** The picked vault's name, and how many notes wait in it. */
function vaultHead(c: VaultCtx): JSX.Element {
  const { t, vaultName, line, vaultId } = c;
  return (
    <div className="ts-vault-head">
      <span className="ts-vault-title">{vaultName ?? line?.name ?? vaultId}</span>
      {line && <span className="ts-muted">{t('spineTopics.dash.toSortHere', { n: line.unsorted })}</span>}
    </div>
  );
}

/** Why the vault's page could not be read, and the way to read it again. */
function previewFailed(c: VaultCtx, previewError: string): JSX.Element {
  const { t, onRetryPreview } = c;
  return (
    <div className="ts-error">{previewError} <button className="ts-glass" onClick={onRetryPreview}>{t('spineTopics.retry')}</button></div>
  );
}

/** The topics that live in this vault, and the field that makes one. */
function hereTiles(c: VaultCtx): JSX.Element {
  const { t, here, name, setName, create } = c;
  return (
    <div className="ts-tiles" data-testid="topic-here">
      {here.map(tp => hereChip(c, tp))}
      <form className="ts-new" onSubmit={e => { e.preventDefault(); void create(); }}>
        <input className="ts-glass" value={name} onChange={e => setName(e.target.value)} placeholder={t('spineTopics.studio.name')} aria-label={t('spineTopics.studio.name')} />
        <button className="ts-glass" type="submit" disabled={!name.trim()} aria-label={t('spineTopics.studio.add')} title={t('spineTopics.studio.add')}>+</button>
      </form>
    </div>
  );
}

/** One topic here: its name and count, or the field renaming it. */
function hereChip(c: VaultCtx, tp: HereTopic): JSX.Element {
  const { t, renaming, setRenaming, rename } = c;
  return (
    <span key={tp.id} className="ts-glass ts-chip" data-testid={`topic-here-${tp.id}`} style={{ ['--ts-topic' as string]: topicColor(tp) }}>
      <span className="ts-dot" aria-hidden />
      {renaming === tp.id ? (
        <RenameField
          className="ts-rename"
          initial={tp.label}
          label={t('spineStudio.newName')}
          onSave={label => { void rename(tp.id, label); }}
          onCancel={() => setRenaming(null)}
        />
      ) : (
        <>{tp.label} · {tp.notes}</>
      )}
      {/* A built-in the person adopted is named by the locales: its label is not hers to change. */}
      {tp.origin !== 'system' && renaming !== tp.id && (
        <button type="button" className="ts-link" onClick={() => setRenaming(tp.id)}>{t('spineStudio.rename')}</button>
      )}
    </span>
  );
}

/** The topics that live elsewhere, folded behind a count. */
function elsewhereRules(c: VaultCtx): JSX.Element {
  const { t, elsewhere } = c;
  return (
    <details className="ts-rules">
      <summary>{t('spineTopics.dash.elsewhere', { n: elsewhere.length })}</summary>
      <div className="ts-tiles">
        {elsewhere.map(tp => (
          <span key={tp.id} className="ts-glass ts-chip" style={{ ['--ts-topic' as string]: topicColor(tp) }}><span className="ts-dot" aria-hidden />{tp.label}</span>
        ))}
      </div>
    </details>
  );
}

/** The grouped decisions: the tags and folders first, then the geometry's groups. */
function decisionsBlock(c: VaultCtx): JSX.Element {
  const { t, signals, decisions, ready, preview, label, geo, groups } = c;
  return (
    <div className="ts-decisions">
      {signals.phase === 'loading' && <div className="ts-muted">{t('spineTopics.auto.reading')}</div>}
      {signals.phase === 'error' && <div className="ts-error">{signals.error}</div>}
      {decisions.map(d => decisionRow(c, d))}

      {!ready.ready && preview && (
        <div className="ts-hint" data-testid="topic-geo-wait">
          {t('spineTopics.dash.geoWait', { floor: STRONG_MIN_EXAMPLES })}
          {ready.top.length > 0 && ` ${t('spineTopics.dash.geoNow', { list: ready.top.map(x => `${label(x.id)} ${x.n}`).join(', ') })}`}
        </div>
      )}
      {ready.ready && geo?.phase === 'loading' && <div className="ts-muted">{t('spineTopics.loading')}</div>}
      {ready.ready && geo?.phase === 'error' && <div className="ts-error">{geo.error}</div>}
      {ready.ready && groups.map(g => geoRow(c, g))}
      {signals.phase === 'ready' && decisions.length === 0 && (!ready.ready || (geo?.phase === 'ready' && groups.length === 0)) && (
        <div className="ts-muted">{t('spineTopics.dash.noDecision')}</div>
      )}
    </div>
  );
}

/** A recurring tag or folder: counted first, then the person's yes. */
function decisionRow(c: VaultCtx, d: SignalDecision): JSX.Element {
  const { t, decision, setDecision, busy, count, confirm, refuse } = c;
  const mine = decision?.key === d.key ? decision : null;
  return (
    <div key={d.key} className="ts-glass ts-decision" data-testid={`topic-decision-${d.key}`}>
      <span className="ts-decision-icon" aria-hidden>{d.kind === 'tag' ? '#' : '▤'}</span>
      <span className="ts-decision-text">
        {t(d.kind === 'tag' ? 'spineTopics.dash.tagGroup' : 'spineTopics.dash.folderGroup', { what: d.value, n: d.files })}
        {d.topic && <span className="ts-muted"> → {d.topic.label}</span>}
      </span>
      {!mine && (
        <>
          <button className="ts-glass ts-primary" disabled={busy || decision !== null} onClick={() => void count(d)}>
            {d.topic ? t('spineTopics.dash.fileUnder', { topic: d.topic.label }) : t('spineTopics.dash.makeTopic')}
          </button>
          <button className="ts-glass" disabled={busy} onClick={() => refuse(d)}>{t('spineTopics.dash.no')}</button>
        </>
      )}
      {mine?.phase === 'counting' && <span className="ts-muted">{t('spineTopics.rule.counting')}</span>}
      {mine && mine.phase !== 'counting' && (
        <>
          <span className="ts-muted" data-testid="topic-decision-count">{t('spineTopics.auto.willMove', { n: mine.files ?? 0 })}</span>
          <button className="ts-glass" disabled={busy} onClick={() => setDecision(null)}>{t('spineTopics.rule.cancel')}</button>
          <button className="ts-glass ts-primary" disabled={busy || mine.files === 0} onClick={() => void confirm(d)}>{t('spineTopics.auto.confirm')}</button>
        </>
      )}
    </div>
  );
}

/** One group of the geometry: one run for the whole group. */
function geoRow(c: VaultCtx, g: GeometryGroup): JSX.Element {
  const { t, label, geo, busy, acceptGroup, onOpenBoard, refuseKey } = c;
  return (
    <div key={g.topic} className="ts-glass ts-decision" data-testid={`topic-geo-${g.topic}`}>
      <span className="ts-decision-icon" aria-hidden>≈</span>
      <span className="ts-decision-text">
        {t('spineTopics.dash.geoGroup', { topic: label(g.topic), n: g.filePaths.length })}
        <span className="ts-muted"> · {t('spineTopics.dash.geoScope', { n: geo?.cards.length ?? 0 })}</span>
      </span>
      <button className="ts-glass ts-primary" disabled={busy} onClick={() => void acceptGroup(g)}>{t('spineTopics.dash.yes')}</button>
      <button className="ts-glass" onClick={onOpenBoard}>{t('spineTopics.dash.see')}</button>
      <button className="ts-glass" disabled={busy} onClick={() => refuseKey(`geo:${g.topic}`)}>{t('spineTopics.dash.no')}</button>
    </div>
  );
}

/** The agent's proposals, undo, and the way to the board. */
function actionRow(c: VaultCtx): JSX.Element {
  const { t, agentCount, onOpenBoard, lastRun, busy, undo, unsorted } = c;
  return (
    <div className="ts-row" style={{ justifyContent: 'flex-start', marginTop: '12px' }}>
      {agentCount > 0 && <button className="ts-glass" onClick={onOpenBoard}>{t('spineTopics.dash.agent', { n: agentCount })}</button>}
      <span style={{ flex: 1 }} />
      {lastRun && <button className="ts-glass" disabled={busy} onClick={() => void undo()}>{t('spineTopics.done.undo')}</button>}
      <button className="ts-glass ts-primary" onClick={onOpenBoard} data-testid="topic-open-board">
        {unsorted === null ? t('spineTopics.tab.board') : t('spineTopics.dash.oneByOne', { n: unsorted })}
      </button>
    </div>
  );
}
