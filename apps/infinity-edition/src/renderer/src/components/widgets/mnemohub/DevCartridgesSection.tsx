// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DevCartridgesSection — the one list of a creator's apps (My apps tab).
 *
 * One row per app: every linked local cartridge, plus every app the creator
 * submitted that is not linked on this machine. Each row carries its store
 * state (coloured, sorted: what needs an action first) and the one action that
 * state calls for. It replaced three overlapping lists (My apps cards, the Dev
 * Dashboard CRM, the submit form's « My dev apps » tab), 2026-10-08.
 *
 * Lets a creator link a LOCAL cartridge folder (their working copy) so the app
 * loads it like a dev plugin, independent of the store. The first slot is free;
 * linking more requires an active Engramm license — the quota is enforced
 * main-side (plugins:linkDev), this UI only translates the errors.
 *
 * @module widgets/mnemohub/DevCartridgesSection
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { type DevListView, type LinkedDev, type PendingUnlink, type RepoCheck } from './devCartridgesView';
import {
  DevCard, DevListHeader, DevListNotices, DevRow, RemoteCard, RemoteRow, UnlinkMemoryDialog, type DevListCtx,
} from './DevCartridgesParts';
import { ExternalLink, GitCommitHorizontal, Info, ListTodo, Play, RefreshCw, Unlink } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { useHubLicense } from './useHubLicense';
import { isNewerVersion, isStoreCategory, DEFAULT_SUBMIT_CATEGORY } from './appCatalog';
import { explainPluginError, LAUNCH_ACTION_KEYS } from './pluginErrors';
import type { SubmissionInput } from './SubmitAppForm';
import { useSubmissions } from './submissionsStore';
import { devPublishState, approvedServerId, fromGateRecords, publishGap, DEV_PUBLISH_COLOR, DEV_PUBLISH_RANK, type DevPublishState, type GateSubmissionRecord, type PublishGap } from './devPublishState';
import { type Submission, groupRoles } from './submissionShared';
import { OFF_CATALOG_APPS } from './offCatalog';
import { purgeRefusalText } from '../../../lib/sandboxImagesLine';
import { openTasksByApp, useBoardState } from './devBoardStore';
import { commitAge } from './devCommitAge';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

/**
 * How long the screen waits for a repository read. Main downloads the tarball,
 * extracts it and reads its manifest, and bounds each step itself: 60 s for the
 * releases API, up to 15 min for a release asset (cartridgeUrls.ts), 30 s per
 * tar call. This wait sits above their sum, so it never cuts a read main would
 * finish. It is the backstop for a main that does not answer at all (rule 9).
 */
const REPO_CHECK_TIMEOUT_MS = 18 * 60_000;

/** One linked folder's last commit, as main read it (`plugins:devGitActivity`). */
type DevGitActivity = { state: 'ok'; at: string; subject: string } | { state: 'none' } | { state: 'error'; error: string };

/** Apps the Hub lists as GitHub tiles, outside the signed catalog. */
const GITHUB_TILE_IDS: ReadonlySet<string> = new Set(OFF_CATALOG_APPS.map(a => a.id));


/** A square icon action on a linked card; its name lives in `title` and `aria-label`. */
function iconBtn(disabled: boolean, border = 'var(--border-subtle)'): CSSProperties {
  return {
    width: 28, height: 28, padding: 0, flexShrink: 0, display: 'inline-grid', placeItems: 'center',
    background: 'transparent', border: `1px solid ${border}`, borderRadius: '6px',
    color: 'var(--text-primary)', cursor: disabled ? 'default' : 'pointer', outline: 'none', opacity: disabled ? 0.5 : 1,
  };
}

/**
 * States where « Publish » would only send the app back to review: already in
 * the store, waiting for the validator, or approved and waiting to go live.
 * Everywhere else it is the next step (field, 07/11: a Publish button on every
 * live row read as « something is left to do »).
 */
const NO_PUBLISH: ReadonlySet<DevPublishState> = new Set<DevPublishState>(['live', 'in_review', 'to_publish']);

const VIEW_KEY = 'mnemohub.devlink.view';

/** The remembered view is a convenience: an unreadable store falls back to rows. */
function readView(): DevListView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'cards' ? 'cards' : 'rows';
  } catch (err) {
    console.error('[MnemoHub] could not read the dev list view:', err);
    return 'rows';
  }
}

function saveView(v: DevListView): void {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch (err) {
    console.error('[MnemoHub] could not remember the dev list view:', err);
  }
}

interface Props {
  onPublish?: (seed: SubmissionInput) => void;
  /** The creator's submission records grouped per app (the widget's store). */
  groups?: Submission[][];
  /** Opens an app's submission page (history, reviewer note, remove). */
  onOpenDetail?: (group: Submission[]) => void;
  onResubmit?: (sub: Submission) => void;
  resubmittingId?: string | null;
  /** Opens the « add my app » form: drawn beside « link a local cartridge », the two ways in. */
  onAdd?: () => void;
}

/** What the actions of a linked row read from the section: its state, its answers, its handlers. */
interface ActionsRead {
  t: ReturnType<typeof useI18n>['t'];
  busy: boolean;
  launchingPath: string | null;
  goingLive: string | null;
  isFounder: boolean;
  submissions: Submission[];
  gaps: ReadonlyMap<string, PublishGap>;
  repoChecks: Record<string, { state: 'checking' | 'ok' | 'error'; text: string }>;
  groupByApp: ReadonlyMap<string, Submission[]>;
  onPublish?: (seed: SubmissionInput) => void;
  onOpenDetail?: (group: Submission[]) => void;
  launch: (c: LinkedDev) => Promise<void>;
  goLive: (c: LinkedDev) => Promise<void>;
  syncLive: (c: LinkedDev) => Promise<void>;
  publish: (c: LinkedDev) => Promise<void>;
  checkRepo: (c: LinkedDev) => Promise<void>;
  requestUnlink: (c: LinkedDev) => Promise<void>;
}

/**
 * Every action of a linked app on ONE line, shared by the cards and the rows:
 * the publish action keeps its words and its state colour, the others are
 * icons whose name is in the tooltip and the accessible label.
 */
function linkedActions(r: ActionsRead, c: LinkedDev, st: DevPublishState, tone: string) {
  const { t, busy, launchingPath, groupByApp, onOpenDetail, launch, requestUnlink } = r;
  return (
    <>
      {c.valid && c.id && (
        <button
          onClick={() => void launch(c)}
          disabled={busy || launchingPath === c.path}
          className="hub-action-btn"
          title={`${t('hub.devlink.launch')} · ${t('hub.devlink.launchHint')}`}
          aria-label={t('hub.devlink.launch')}
          style={iconBtn(busy || launchingPath === c.path, 'var(--active-border)')}
        >
          <Play size={14} aria-hidden />
        </button>
      )}
      {publishAction(r, c, st, tone)}
      {repoActions(r, c)}
      {c.id && groupByApp.has(c.id) && onOpenDetail && (
        <button
          onClick={() => { const g = c.id ? groupByApp.get(c.id) : undefined; if (g) onOpenDetail(g); }}
          className="hub-action-btn"
          title={`${t('hub.devlink.details')} · ${t('hub.myApps.detail.open')}`}
          aria-label={t('hub.devlink.details')}
          style={iconBtn(false)}
        >
          <Info size={14} aria-hidden />
        </button>
      )}
      <button
        onClick={() => void requestUnlink(c)}
        disabled={busy}
        className="hub-action-btn"
        title={t('hub.devlink.unlink')}
        aria-label={t('hub.devlink.unlink')}
        style={{ ...iconBtn(busy), marginLeft: 'auto' }}
      >
        <Unlink size={14} aria-hidden />
      </button>
    </>
  );
}

/** The one step the store state calls for: go live, update online, or publish; nothing when none is due. */
function publishAction(r: ActionsRead, c: LinkedDev, st: DevPublishState, tone: string) {
  const { isFounder, submissions, gaps, onPublish } = r;
  return c.valid && st === 'to_publish' && isFounder && approvedServerId(c.id, submissions) ? (
    goLiveButton(r, c)
  ) : c.valid && st === 'live_update' && isFounder && gaps.get(c.path)?.kind !== 'push_repo' ? (
    syncLiveButton(r, c)
  ) : c.valid && onPublish && !NO_PUBLISH.has(st) && (
    publishButton(r, c, st, tone)
  );
}

/** An approved app goes live in one click (founder only). */
function goLiveButton({ t, busy, goingLive, goLive }: ActionsRead, c: LinkedDev) {
  return (
    <button
      onClick={() => void goLive(c)}
      disabled={busy || goingLive !== null}
      className="hub-action-btn"
      title={t('hub.devlink.goLiveHint')}
      style={{ background: `color-mix(in srgb, ${DEV_PUBLISH_COLOR.to_publish} 22%, transparent)`, border: `1px solid ${DEV_PUBLISH_COLOR.to_publish}`, color: 'var(--text-primary)', borderRadius: '6px', padding: '5px 14px', fontSize: '0.74rem', fontWeight: 600, cursor: busy || goingLive !== null ? 'default' : 'pointer', outline: 'none', opacity: busy || goingLive !== null ? 0.5 : 1, flexShrink: 0 }}
    >
      {goingLive === c.path ? t('hub.devlink.goLiveRunning') : `🌐 ${t('hub.devlink.goLive')}`}
    </button>
  );
}

/** A live app whose repo moved: re-sign the catalog (founder only). */
function syncLiveButton({ t, busy, goingLive, syncLive }: ActionsRead, c: LinkedDev) {
  return (
    <button
      onClick={() => void syncLive(c)}
      disabled={busy || goingLive !== null}
      className="hub-action-btn"
      title={t('hub.devlink.syncHint')}
      style={{ background: `color-mix(in srgb, ${DEV_PUBLISH_COLOR.live_update} 18%, transparent)`, border: `1px solid ${DEV_PUBLISH_COLOR.live_update}`, color: 'var(--text-primary)', borderRadius: '6px', padding: '5px 14px', fontSize: '0.74rem', fontWeight: 600, cursor: busy || goingLive !== null ? 'default' : 'pointer', outline: 'none', opacity: busy || goingLive !== null ? 0.5 : 1, flexShrink: 0 }}
    >
      {goingLive === c.path ? t('hub.devlink.goLiveRunning') : `🔁 ${t('hub.devlink.syncLive')}`}
    </button>
  );
}

/** Publish: the manifest seeds the submit form. */
function publishButton({ t, busy, publish }: ActionsRead, c: LinkedDev, st: DevPublishState, tone: string) {
  return (
    <button
      onClick={() => void publish(c)}
      disabled={busy}
      className="hub-action-btn"
      title={t('hub.devlink.publishHint')}
      style={{ background: st === 'unknown' ? 'var(--active-bg)' : `color-mix(in srgb, ${tone} 16%, transparent)`, border: `1px solid ${st === 'unknown' ? 'var(--active-border)' : tone}`, color: 'var(--text-primary)', borderRadius: '6px', padding: '5px 14px', fontSize: '0.74rem', fontWeight: 500, cursor: busy ? 'default' : 'pointer', outline: 'none', opacity: busy ? 0.5 : 1, flexShrink: 0 }}
    >
      🚀 {t('hub.devlink.publish')}
    </button>
  );
}

/** The repository: its page, and the dry run of the store install. */
function repoActions({ t, repoChecks, checkRepo }: ActionsRead, c: LinkedDev) {
  const check = repoChecks[c.path];
  const repoUrl = c.repository;
  return c.valid && repoUrl && (
    <>
      <button
        onClick={() => { try { window.mnemo?.openExternal?.(repoUrl); } catch (err) { console.error('[MnemoHub] openExternal failed:', err); } }}
        className="hub-action-btn"
        title={`${t('hub.devlink.repoLink')} · ${repoUrl}`}
        aria-label={t('hub.devlink.repoLink')}
        style={iconBtn(false)}
      >
        <ExternalLink size={14} aria-hidden />
      </button>
      <button
        onClick={() => void checkRepo(c)}
        disabled={check?.state === 'checking'}
        className="hub-action-btn"
        title={t('hub.devlink.repoTest')}
        aria-label={t('hub.devlink.repoTest')}
        style={iconBtn(check?.state === 'checking')}
      >
        <RefreshCw size={14} aria-hidden style={{ animation: check?.state === 'checking' ? 'mnemo-spin 0.9s linear infinite' : 'none' }} />
      </button>
    </>
  );
}

export function DevCartridgesSection({ onPublish, groups = [], onOpenDetail, onResubmit, resubmittingId = null, onAdd }: Props) {
  const { t, lang } = useI18n();
  const [linked, setLinked] = useState<LinkedDev[] | null>(null); // null = loading
  /**
   * The same quota main enforces (pluginHandlers `plugins:linkDev`): the first
   * local cartridge is free, a second needs an active Engramm. Mirrored here so
   * the limit is READABLE before it is hit — clicking through to a raw
   * DEV_LINK_LICENSE_REQUIRED taught nothing and looked like a failure.
   *
   * A mirror, not the gate. Main re-checks and is the only authority; flipping
   * this in devtools buys a clickable button and the same refusal underneath.
   */
  const { licensed, isFounder } = useHubLicense();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Per-path repo-check outcome: 'checking' while running, then a display string. */
  const [repoChecks, setRepoChecks] = useState<Record<string, RepoCheck>>({});
  const [view, setView] = useState<DevListView>(readView);
  const pickView = (v: DevListView) => { setView(v); saveView(v); };
  // Open kanban tasks per app tag; `null` when the board could not be read.
  const board = useBoardState();
  const openTasks = useMemo(() => (board.unreadable ? null : openTasksByApp(board.cards)), [board]);

  const refresh = useCallback(async function refreshImpl(alive?: () => boolean) {
    try {
      const res = await window.mnemo.plugins.getLinkedDev();
      if (alive && !alive()) return;
      if (res.success) {
        setLinked(res.data ?? []);
        setLoadError(null);
      } else {
        setLoadError(res.error ?? 'unknown');
      }
    } catch (err) {
      if (alive && !alive()) return;
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void refresh(() => alive);
    return () => { alive = false; };
  }, [refresh]);

  /**
   * Last commit per linked folder. `null` = not read yet; `'error'` = the
   * whole read failed. Re-read whenever the linked list is (re)loaded, so the
   * refresh button and a new link both bring it up to date.
   */
  const [gitActivity, setGitActivity] = useState<Record<string, DevGitActivity> | 'error' | null>(null);
  useEffect(function readLastCommits() {
    if (linked === null || linked.length === 0) return;
    let alive = true;
    (async () => {
      try {
        const res = await window.mnemo.plugins.devGitActivity();
        if (!alive) return;
        if (res.success && res.data) setGitActivity(res.data);
        else { console.warn('[MnemoHub] dev list: last commits unread:', res.error); setGitActivity('error'); }
      } catch (err) {
        console.error('[MnemoHub] dev list: last commits read failed:', err);
        if (alive) setGitActivity('error');
      }
    })();
    return () => { alive = false; };
  }, [linked]);

  // Store standing of each card: the signed catalog (what users can install)
  // plus the submission records. `null` = catalog unread, never « absent ».
  const localSubmissions = useSubmissions();
  // The gate's list when it was read; the local store only as a fallback.
  const [gateSubmissions, setGateSubmissions] = useState<Submission[] | null>(null);
  const submissions = gateSubmissions ?? localSubmissions;
  const [catalog, setCatalog] = useState<Map<string, string> | null>(null);
  // A refresh shows it is working, then when it last answered: a click with no
  // visible effect reads as a dead button.
  const [storeLoading, setStoreLoading] = useState(false);
  const [storeReadAt, setStoreReadAt] = useState<Date | null>(null);
  const loadStore = useCallback(async function loadStoreImpl(alive: () => boolean = () => true, fresh = false) {
    setStoreLoading(true);
    try {
      try {
        const res = await window.mnemo.catalog.get(fresh ? { fresh: true } : undefined);
        if (!alive()) return;
        const apps = (res.success ? (res.data as { apps?: Array<{ id: string; version: string }> } | undefined)?.apps : undefined);
        if (Array.isArray(apps)) setCatalog(new Map(apps.map(a => [a.id, a.version])));
        else console.warn('[MnemoHub] dev list: catalog unread:', res.error);
        const mine = await window.mnemo.submissions.myList() as { success: boolean; data?: { submissions?: GateSubmissionRecord[] }; error?: string };
        if (!alive()) return;
        if (mine.success && Array.isArray(mine.data?.submissions)) setGateSubmissions(fromGateRecords(mine.data.submissions));
        else console.warn('[MnemoHub] dev list: gate submissions unread, local records shown:', mine.error);
      } catch (err) {
        console.warn('[MnemoHub] dev list: catalog read failed:', err);
      }
    } finally {
      if (alive()) { setStoreLoading(false); setStoreReadAt(new Date()); }
    }
  }, []);
  useEffect(() => {
    let alive = true;
    void loadStore(() => alive);
    return () => { alive = false; };
  }, [loadStore]);

  /**
   * An approved submission goes live from here, in one click: the same signed
   * publish as « Publish now » in My apps (founder only, the gate re-checks).
   * The submit form would only send it back to review.
   */
  const [goingLive, setGoingLive] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /**
   * A live app whose local copy is newer: the store follows the version its
   * public repo serves at HEAD, so updating is re-signing the catalog with
   * those versions (catalog:syncVersions), never a new submission. It syncs
   * EVERY live app whose repo moved, and says which ones.
   */
  const syncLive = async (c: LinkedDev) => {
    setActionError(null);
    setNotice(null);
    setGoingLive(c.path);
    try {
      const res = await window.mnemo.submissions.syncCatalogVersions() as { success: boolean; data?: { changed?: Array<{ id: string; from: string; to: string }> }; error?: string };
      if (!res.success) setActionError(`${t('hub.devlink.syncFailed')} ${res.error ?? 'UNKNOWN'}`);
      else {
        const changed = res.data?.changed ?? [];
        setNotice(changed.length === 0
          ? t('hub.devlink.syncNothing')
          : `${t('hub.devlink.syncDone')} ${changed.map(x => `${x.id.replace(/^@[^/]+\//, '')} ${x.from} → ${x.to}`).join(', ')}`);
      }
      await loadStore(undefined, true);
    } catch (err) {
      setActionError(`${t('hub.devlink.syncFailed')} ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGoingLive(null);
    }
  };
  const goLive = async (c: LinkedDev) => {
    const serverId = approvedServerId(c.id, submissions);
    if (!serverId) return;
    setActionError(null);
    setGoingLive(c.path);
    try {
      const res = await window.mnemo.submissions.publish(serverId);
      if (!res.success) setActionError(`${t('hub.devlink.goLiveFailed')} ${res.error ?? 'UNKNOWN'}`);
      await loadStore(undefined, true);
    } catch (err) {
      setActionError(`${t('hub.devlink.goLiveFailed')} ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGoingLive(null);
    }
  };

  /**
   * The version each public repo serves, read on its own for every live app
   * whose local copy is newer than the store: that is the only case where the
   * missing step (push the repo, or re-sign the catalog) cannot be told from
   * the two numbers on screen. `null` = the read failed. One read at a time,
   * because each one downloads the repo's tarball.
   */
  const [repoVersions, setRepoVersions] = useState<Record<string, string | null>>({});
  useEffect(function readNextRepoVersion() {
    if (!linked || !catalog) return;
    const toRead = linked.filter(c => {
      const live = c.id ? catalog.get(c.id) : undefined;
      return c.valid && !!c.repository && !!c.version && !!live && isNewerVersion(c.version, live) && !(c.path in repoVersions);
    });
    // One repo per run: storing its answer re-runs this effect for the next.
    const c = toRead[0];
    if (!c) return;
    let alive = true;
    (async () => {
      let version: string | null = null;
      try {
        const res = await withIpcTimeout(window.mnemo.plugins.checkRepo(c.repository as string), 'plugins.checkRepo', REPO_CHECK_TIMEOUT_MS);
        if (res.success && res.data) version = res.data.version;
        else console.warn(`[MnemoHub] dev list: repo of ${c.id} unread:`, res.error);
      } catch (err) {
        console.warn(`[MnemoHub] dev list: repo of ${c.id} read failed:`, err);
      }
      if (alive) setRepoVersions(prev => ({ ...prev, [c.path]: version }));
    })();
    return () => { alive = false; };
  }, [linked, catalog, repoVersions]);

  /** The missing step per linked row, when the store already lists the app. */
  const gaps = useMemo(function gapsImpl() {
    const m = new Map<string, PublishGap>();
    for (const c of linked ?? []) {
      const live = c.valid && c.id ? catalog?.get(c.id) : undefined;
      const gap = publishGap(c.version, repoVersions[c.path], live);
      if (gap) m.set(c.path, gap);
    }
    return m;
  }, [linked, catalog, repoVersions]);
  /** Rows whose update does not reach people yet (code behind the store is a warning, not a block). */
  const blockedCount = useMemo(() => [...gaps.values()].filter(g => g.kind !== 'code_behind').length, [gaps]);

  const gapText = (g: PublishGap): string => {
    const fill = (key: string) => t(`hub.devlink.gap.${key}`)
      .replace('{local}', 'local' in g ? g.local : '')
      .replace('{repo}', 'repo' in g ? g.repo : '')
      .replace('{live}', 'live' in g ? g.live : '');
    return fill(g.kind);
  };

  /** The gap line under a linked row: what is missing, in the warning colour. */
  const gapLine = (c: LinkedDev, indent: string) => {
    const g = gaps.get(c.path);
    const live = c.valid && c.id ? catalog?.get(c.id) : undefined;
    const reading = !g && !!c.repository && !!c.version && !!live && isNewerVersion(c.version, live) && !(c.path in repoVersions);
    if (!g && !reading) return null;
    return (
      <span
        data-publish-gap={g?.kind ?? 'reading'}
        style={{ flexBasis: '100%', paddingLeft: indent, fontSize: '0.7rem', lineHeight: 1.45, color: g && g.kind !== 'code_behind' ? 'var(--accent-warning-text)' : 'var(--text-muted)' }}
      >
        {g ? `⚠️ ${gapText(g)}` : t('hub.devlink.gap.reading')}
      </span>
    );
  };

  const stateOf = useCallback((c: LinkedDev): DevPublishState =>
    c.valid ? devPublishState(c.id, c.version, catalog, submissions, GITHUB_TILE_IDS) : 'unknown', [catalog, submissions]);
  const sorted = useMemo(() => (linked ?? [])
    .map((c, i) => ({ c, i, st: stateOf(c) }))
    .sort((a, b) => DEV_PUBLISH_RANK[a.st] - DEV_PUBLISH_RANK[b.st] || a.i - b.i), [linked, stateOf]);

  /** Submission groups by appId, so a linked row can open its history. */
  const groupByApp = useMemo(function groupByAppImpl() {
    const m = new Map<string, Submission[]>();
    for (const g of groups) { const id = g[0]?.appId; if (id) m.set(id, g); }
    return m;
  }, [groups]);

  /** Apps submitted from this wallet that are not linked on this machine. */
  const remote = useMemo(function remoteImpl() {
    const linkedIds = new Set((linked ?? []).map(c => c.id).filter(Boolean));
    return groups
      .map((g, i) => ({ g, i, roles: groupRoles(g) }))
      .filter(({ roles }) => !!roles.primary && !linkedIds.has(roles.primary.appId))
      .map(({ g, i, roles }) => ({ g, i, roles, st: devPublishState(roles.primary?.appId, undefined, catalog, submissions, GITHUB_TILE_IDS) }))
      .sort((a, b) => DEV_PUBLISH_RANK[a.st] - DEV_PUBLISH_RANK[b.st] || a.i - b.i);
  }, [groups, linked, catalog, submissions]);

  /**
   * Wording lives in pluginErrors, shared with the store and external doors.
   * The fallback keeps main's own prose visible behind "Link failed:" rather
   * than swallowing it, because that prose is the only thing said about the
   * failures no code covers (a bad path, an unparsable manifest).
   */
  const explainError = (code: string | undefined): string =>
    explainPluginError(code, t, c => `${t('hub.devlink.errGeneric')} ${c}`);

  const linkFolder = async () => {
    setActionError(null);
    setBusy(true);
    try {
      const dir = await window.mnemo.dialog.selectFolder();
      if (dir) {
        const res = await window.mnemo.plugins.linkDev(dir);
        if (!res.success) setActionError(explainError(res.error));
        await refresh();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  /** Dry-run the store install path for the cartridge's declared repository. */
  const checkRepo = async (c: LinkedDev) => {
    if (!c.repository) return;
    setRepoChecks(prev => ({ ...prev, [c.path]: { state: 'checking', text: t('hub.devlink.repoChecking') } }));
    try {
      const res = await withIpcTimeout(window.mnemo.plugins.checkRepo(c.repository), 'plugins.checkRepo', REPO_CHECK_TIMEOUT_MS);
      if (res.success && res.data) {
        const remote = res.data.version;
        const local = c.version;
        setRepoVersions(prev => ({ ...prev, [c.path]: remote }));
        // 🎭 An unread local version is not « 0 »: compared against an invented
        // zero, every repository read as « users would get this update ».
        const verdict = !local
          ? t('hub.devlink.repoLocalUnread')
          : isNewerVersion(remote, local)
          ? t('hub.devlink.repoNewer')
          : isNewerVersion(local, remote)
            ? t('hub.devlink.repoOlder')
            : t('hub.devlink.repoSame');
        const idNote = res.data.id !== c.id ? ` — ${t('hub.devlink.repoIdMismatch')} (${res.data.id})` : '';
        setRepoChecks(prev => ({ ...prev, [c.path]: { state: idNote ? 'error' : 'ok', text: `v${remote} ${verdict}${idNote}` } }));
      } else {
        setRepoChecks(prev => ({ ...prev, [c.path]: { state: 'error', text: `${t('hub.devlink.repoFail')} ${res.error ?? 'unknown'}` } }));
      }
    } catch (err) {
      setRepoChecks(prev => ({ ...prev, [c.path]: { state: 'error', text: `${t('hub.devlink.repoFail')} ${err instanceof Error ? err.message : String(err)}` } }));
    }
  };

  /**
   * One-click "Publish" of a linked cartridge: everything the store needs is
   * already in the manifest (name, id, category, description) — pull it and hand
   * a ready-to-sign seed to the publish form. The icon is auto-detected there
   * from the cartridge's own asset; repoUrl comes from manifest.repository.
   */
  const publish = async (c: LinkedDev) => {
    setActionError(null);
    let category: string = DEFAULT_SUBMIT_CATEGORY;
    let description = '';
    try {
      const res = await window.mnemo.plugins.getInstalled();
      const found = res.success && res.plugins ? res.plugins.find(p => p.id === c.id) : undefined;
      const m = found?.manifest as { category?: string; description?: string; descriptionI18n?: Record<string, string> } | undefined;
      if (isStoreCategory(m?.category)) category = m.category;
      // Prefill the description in the current UI language when the cartridge
      // ships localized store copy; the full set reaches the catalog at publish.
      description = m?.descriptionI18n?.[lang] ?? (typeof m?.description === 'string' ? m.description : '');
    } catch (err) {
      // A prefill lookup must never block publishing — fall back to defaults.
      console.error('[MnemoHub] publish prefill lookup failed:', err);
    }
    onPublish?.({
      path: 'link',
      name: c.displayName ?? c.id ?? '',
      appId: c.id ?? '',
      category,
      icon: '🧩',
      description,
      repoUrl: c.repository ?? '',
    });
  };

  /**
   * Launch the DEV version in its own window. While a cartridge is linked, its
   * entry wins the registry over a store install of the same id (linked paths
   * are scanned last) — so this button IS the door back to the working copy
   * after installing one's own published app (the exact door Tony lost).
   */
  const [launchingPath, setLaunchingPath] = useState<string | null>(null);
  const launch = async (c: LinkedDev) => {
    if (!c.id) return;
    setActionError(null);
    setLaunchingPath(c.path);
    try {
      const res = await window.mnemo.plugins.launchWindow(c.id);
      if (!res.success) {
        setActionError(explainPluginError(
          res.error, t, code => `${t('hub.err.launchFailed')}: ${code}`, LAUNCH_ACTION_KEYS));
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setLaunchingPath(null);
    }
  };

  // A cartridge being unlinked that still owns memory — the human decides its
  // fate before anything is removed (null = no pending question). Mirrors the
  // store uninstall flow in MnemohubWidget.
  const [pendingUnlink, setPendingUnlink] = useState<PendingUnlink | null>(null);

  /**
   * Unlinking removes the cartridge; its sandbox vault is a separate thing the
   * human owns. Ask first — but only when there is something to lose. A
   * cartridge that never wrote anything (or an invalid link with no id) is
   * unlinked straight away.
   */
  const requestUnlink = async (c: LinkedDev) => {
    setActionError(null);
    if (c.valid && c.id) {
      try {
        const info = await window.mnemo.vault.appSandboxInfo(c.id);
        if (info?.success && info.exists) {
          setPendingUnlink({ cart: c, chronicles: info.chronicles ?? -1, images: info.images });
          return;
        }
      } catch (err) {
        // Never block an unlink on the memory question: fall through and
        // unlink, leaving the vault behind (purgeable later from its panel).
        console.warn('[MnemoHub] appSandboxInfo failed, unlinking without asking:', err);
      }
    }
    await doUnlink(c, false);
  };

  /**
   * Unlink, then purge only if the human asked AND the unlink succeeded.
   * Erasing the memory of a cartridge that is still linked (because the unlink
   * failed) would be the one unrecoverable mistake here; the reverse leaves an
   * orphan vault, which its panel can purge.
   */
  const doUnlink = async (c: LinkedDev, purgeMemory: boolean) => {
    setPendingUnlink(null);
    setBusy(true);
    try {
      const res = await window.mnemo.plugins.unlinkDev(c.path);
      if (!res.success) {
        setActionError(explainError(res.error));
      } else if (purgeMemory && c.id) {
        const purged = await window.mnemo.vault.purgeAppSandbox(c.id);
        // The cartridge IS unlinked at this point; only its memory survived. The
        // store's purgeFailed says "uninstalled", which is not what happened here.
        if (!purged?.success) setActionError(purgeRefusalText(t, purged?.error) ?? `${t('hub.devlink.errPurgeFailed')}: ${purged?.error}`);
      }
      await refresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  /** The actions of one linked row, drawn by {@link linkedActions}. */
  const renderActions = (c: LinkedDev, st: DevPublishState, tone: string) => linkedActions({
    t, busy, launchingPath, goingLive, isFounder, submissions, gaps, repoChecks, groupByApp, onPublish, onOpenDetail,
    launch, goLive, syncLive, publish, checkRepo, requestUnlink,
  }, c, st, tone);

  /** The actions of a submitted app that is not linked here (resubmit, details). */
  const renderRemoteActions = (g: Submission[], actionable: Submission) => (
    <>
      {actionable.status === 'changes_requested' && actionable.serverId && onResubmit && (
        <button
          onClick={() => onResubmit(actionable)}
          disabled={resubmittingId === actionable.id}
          className="hub-action-btn"
          style={{ background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', borderRadius: '6px', padding: '5px 12px', fontSize: '0.74rem', cursor: resubmittingId === actionable.id ? 'default' : 'pointer', outline: 'none', flexShrink: 0 }}
        >
          {resubmittingId === actionable.id ? t('hub.submit.resubmitting') : `↻ ${t('hub.submit.resubmit')}`}
        </button>
      )}
      {onOpenDetail && (
        <button
          onClick={() => onOpenDetail(g)}
          className="hub-action-btn"
          title={t('hub.myApps.detail.open')}
          style={{ background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)', borderRadius: '6px', padding: '5px 12px', fontSize: '0.74rem', cursor: 'pointer', outline: 'none', flexShrink: 0 }}
        >
          {t('hub.devlink.details')}
        </button>
      )}
    </>
  );

  /** Open kanban tasks for one app: `—` when the board is unreadable, never an invented 0. */
  const tasksCell = (tag: string | undefined) => {
    const n = openTasks === null || tag === undefined ? null : (openTasks.get(tag) ?? 0);
    return (
      <span
        data-open-tasks={n ?? ''}
        title={t('hub.devlink.row.openTasks')}
        aria-label={`${t('hub.devlink.row.openTasks')}: ${n ?? '—'}`}
        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flexShrink: 0, minWidth: '36px', fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums', color: n ? 'var(--text-primary)' : 'var(--text-muted)' }}
      >
        <ListTodo size={13} aria-hidden />
        {n ?? '—'}
      </span>
    );
  };

  /** The last commit of one linked folder: age on screen, subject and date in the tooltip. */
  const commitCell = (path: string | undefined) => {
    const entry = path === undefined || gitActivity === null || gitActivity === 'error' ? undefined : gitActivity[path];
    let text = '—';
    let title = t('hub.devlink.row.lastCommit');
    if (path !== undefined && gitActivity === null) text = '…';
    else if (path !== undefined && gitActivity === 'error') { text = '?'; title = t('hub.devlink.row.commitUnread'); }
    else if (entry?.state === 'ok') {
      text = commitAge(entry.at, new Date(), lang) ?? '?';
      const when = Number.isNaN(Date.parse(entry.at)) ? entry.at : new Date(entry.at).toLocaleString(lang);
      title = `${entry.subject} · ${when}`;
    } else if (entry?.state === 'none') title = t('hub.devlink.row.noCommit');
    else if (entry?.state === 'error') { text = '?'; title = `${t('hub.devlink.row.commitUnread')} ${entry.error}`; }
    return (
      <span
        data-last-commit={entry?.state ?? ''}
        title={title}
        aria-label={`${t('hub.devlink.row.lastCommit')}: ${text}`}
        style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', flex: '0 0 104px', fontSize: '0.7rem', fontVariantNumeric: 'tabular-nums', color: entry?.state === 'ok' ? 'var(--text-secondary)' : 'var(--text-muted)', whiteSpace: 'nowrap' }}
      >
        <GitCommitHorizontal size={13} aria-hidden />
        {text}
      </span>
    );
  };

  const quotaReached = licensed === false && (linked?.length ?? 0) >= 1;
  const linkBlocked = busy || quotaReached;

  const ctx: DevListCtx = {
    busy, goingLive, lang, linkBlocked, linkFolder, linked, loadError, loadStore, pickView, quotaReached, refresh,
    setRepoVersions, storeLoading, storeReadAt, t, view, onAdd, actionError, blockedCount, notice, setLinked,
    setLoadError, doUnlink, pendingUnlink, setPendingUnlink, catalog, commitCell, gapLine, renderActions, repoChecks,
    tasksCell, renderRemoteActions,
  };

  return (
    <div id="hub-my-apps-list" style={{ marginTop: '14px' }}>
      <DevListHeader ctx={ctx} />

      <DevListNotices ctx={ctx} />

      {/* Rows: one line per app, the project follow-up (field, 07/11). Every
          fact the card holds sits on that line; the path is in the tooltip. */}
      {linked !== null && !loadError && view === 'rows' && (
        <div data-dev-view="rows" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          {linked.length === 0 && (
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', padding: '4px 2px' }}>{t('hub.devlink.empty')}</div>
          )}
          {sorted.map((entry) => <DevRow key={entry.c.path} entry={entry} ctx={ctx} />)}
          {remote.map((entry) => <RemoteRow key={`remote-${(entry.roles.primary as Submission).id}`} entry={entry} ctx={ctx} />)}
        </div>
      )}

      {linked !== null && !loadError && view === 'cards' && (
        <div data-dev-view="cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: '10px', alignItems: 'stretch' }}>
          {linked.length === 0 && (
            <div style={{ gridColumn: '1 / -1', fontSize: '0.74rem', color: 'var(--text-muted)', padding: '4px 2px' }}>{t('hub.devlink.empty')}</div>
          )}
          {sorted.map((entry) => <DevCard key={entry.c.path} entry={entry} ctx={ctx} />)}
          {remote.map((entry) => <RemoteCard key={`remote-${(entry.roles.primary as Submission).id}`} entry={entry} ctx={ctx} />)}
        </div>
      )}

      <UnlinkMemoryDialog ctx={ctx} />
    </div>
  );
}
