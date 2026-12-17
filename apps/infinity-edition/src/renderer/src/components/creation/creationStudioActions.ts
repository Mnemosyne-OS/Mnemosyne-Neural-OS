// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * creationStudioActions — what the Création screen DOES (doc 270 §5.3): the
 * reads, the starts, the board opening, the list's pin and delete, the missing
 * model's download, each a named step with what it touches passed in. Moved
 * out of CreationStudio unchanged (CONVENTIONS §4.3); the screen keeps its
 * hooks in their order and calls these from them.
 *
 * @module components/creation/creationStudioActions
 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type { LiveJob, LiveSnapshot } from '../../../../shared/types/creation/creationLive';
import type { CreationListing } from '../../../../shared/types/creation/creationStore';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { localizeModelError } from '../../lib/modelErrors';
import { launchAppById } from '../widgets/launchApp';
import { createdAppId } from './creationLiveModel';
import { dockCreation, undockCreation } from './creationDock';
import { cloudArg, modelsLine, type AdviceLine, type CloudPick } from './creationCloudModel';

type T = (key: string, vars?: Record<string, string | number>) => string;
type Setter<V> = Dispatch<SetStateAction<V>>;

/**
 * A refusal of `start` or `build`, in words; `models`: the fix is in Settings › Models;
 * `download`: the registry id of a missing local model, fetched from here with one click.
 */
export interface StartError { text: string; models: boolean; download?: string }

/** Where opening an app on the board stands. */
export interface Opening { text: string; failed: boolean }

/** The creations on disk, as read. */
export type PastState = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'data'; creations: CreationListing[] };

/** A finished app being changed by a sentence; `cloud`: its routes' provider when it bills (cloudOfRoutes). */
export interface Evolving { slug: string; name: string; cloud: string | null }

/** A checked page framed in the app's pane (`section` null = the whole page). */
export type Framed = { section: string | null } | null;

/** The words of a refusal, by its code. */
export function startErrorOf(t: T, error: string, labelOf: (id: string) => string): StartError {
  const cut = error.indexOf(':');
  const code = cut < 0 ? error : error.slice(0, cut);
  const arg = cut < 0 ? '' : error.slice(cut + 1);
  if (code === 'MODEL_NOT_DOWNLOADED') {
    return arg
      ? { text: t('creation.error.modelMissing', { model: labelOf(arg) }), models: false, download: arg }
      : { text: t('creation.error.other', { error }), models: true };
  }
  if (code === 'CREATION_NO_MODEL') return { text: t('creation.error.noModel', { role: t(`creation.role.${arg}`) }), models: true };
  if (code === 'CREATION_BUSY') return { text: t('creation.error.busy'), models: false };
  if (code === 'CREATION_NO_CLOUD') return { text: t('creation.error.noCloud'), models: false };
  if (code === 'CREATION_CLOUD_PROVIDER_CHANGED') return { text: t('creation.error.cloudProviderChanged', { provider: arg }), models: false };
  return { text: t('creation.error.other', { error }), models: false };
}

/** The models line says what each role will really use: a role ticked for the cloud shows the cloud model. */
export function modelsText(adviceLines: AdviceLine[], cloudPick: CloudPick, cloudProvider: string | null, t: T): string | null {
  return modelsLine(adviceLines, cloudPick, cloudProvider)
    .map(({ label, roles }) => `${label} · ${roles.map((r) => t(`creation.role.${r}`)).join(', ')}`)
    .join('  —  ') || null;
}

// ── The missing model ───────────────────────────────────────────────────────

interface ModelDownload { id: string; pct: number | null }

interface ProgressDeps {
  setModelDl: Setter<ModelDownload | null>;
  setStartError: Setter<StartError | null>;
  setModelDlDone: Setter<string | null>;
  labelOf: (id: string) => string;
}

type DownloadProgress = Parameters<Parameters<Window['mnemo']['model']['onDownloadProgress']>[0]>[0];

/** One percent of the missing model's download, also when it was started from Settings › Models. */
export function onMissingModelProgress(p: DownloadProgress, missingId: string, d: ProgressDeps): void {
  const { setModelDl, setStartError, setModelDlDone, labelOf } = d;
  if (p.modelId !== missingId) return;
  if (p.status === 'ready') {
    setModelDl(null);
    setStartError((e) => (e?.download === missingId ? null : e));
    setModelDlDone(labelOf(missingId));
    return;
  }
  // A cancel ends the download too: the button must not stay parked at a percent.
  if (p.status === 'error' || p.status === 'cancelled') { setModelDl(null); return; }
  setModelDl({ id: missingId, pct: p.bytesTotal > 0 ? Math.round((p.bytesReceived / p.bytesTotal) * 100) : null });
}

interface DownloadDeps extends ProgressDeps {
  setModelDlError: Setter<string | null>;
  aliveRef: MutableRefObject<boolean>;
  t: T;
}

/** Fetches the model a refusal named; on success the refusal goes, and the next start finds it. */
export async function downloadMissingModel(id: string, d: DownloadDeps): Promise<void> {
  const { setModelDl, setModelDlError, setStartError, setModelDlDone, aliveRef, labelOf, t } = d;
  setModelDl({ id, pct: null });
  setModelDlError(null);
  try {
    // No deadline on purpose: ~22 GB take a long while, and the percent says it is alive.
    const res = await window.mnemo.model.download(id);
    if (!aliveRef.current) return;
    if (res?.success) {
      setStartError(null);
      setModelDlDone(labelOf(id));
    } else {
      setModelDlError(res?.error?.trim() ? localizeModelError(res.error.trim(), t) : t('common.errNoReason'));
    }
  } catch (err) {
    console.error('[CREATION] model download failed:', err);
    if (aliveRef.current) setModelDlError(err instanceof Error ? err.message : String(err));
  } finally {
    if (aliveRef.current) setModelDl(null);
  }
}

// ── Following the job ───────────────────────────────────────────────────────

/** The last check that passed with a page, or null. */
export function lastPassedOf(checks: LiveSnapshot['checks'] | undefined): { n: number; section: string } | null {
  const list = checks ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const c = list[i];
    if (c && c.ok === true && c.section !== null && c.page) return { n: c.n, section: c.section };
  }
  return null;
}

interface FollowDeps {
  followFrom: MutableRefObject<{ key: string | null; n: number }>;
  following: MutableRefObject<boolean>;
  jobKey: string | null;
  running: boolean;
  lastPassed: { n: number; section: string } | null;
  setFramed: Setter<Framed>;
}

/** Only a pass seen live is followed: a screen opened in the middle of a job shows the app first. */
export function followLastPassed(d: FollowDeps): void {
  const { followFrom, following, jobKey, running, lastPassed, setFramed } = d;
  if (followFrom.current.key !== jobKey) {
    followFrom.current = { key: jobKey, n: lastPassed?.n ?? 0 };
    return;
  }
  if (!running || !following.current || !lastPassed || lastPassed.n <= followFrom.current.n) return;
  const section = lastPassed.section;
  setFramed((f) => (f && f.section === section ? f : { section }));
}

// ── Reads ───────────────────────────────────────────────────────────────────

interface AdviceDeps {
  setAdviceError: Setter<string | null>;
  setCloudProvider: Setter<string | null>;
  setLabels: Setter<Record<string, string>>;
  setAdviceLines: Setter<AdviceLine[]>;
}

/** The models this machine would use, for the line under the prompt. Returns the effect's clean-up. */
export function readAdvice(d: AdviceDeps): () => void {
  const { setAdviceError, setCloudProvider, setLabels, setAdviceLines } = d;
  let alive = true;
  withIpcTimeout(window.mnemo.creation.advice(), 'creation.advice')
    .then((res) => {
      if (!alive) return;
      if (!res.success || !res.data) {
        setAdviceError(res.error ?? 'unknown');
        return;
      }
      setAdviceError(null);
      setCloudProvider(res.data.cloudProvider ?? null);
      const names: Record<string, string> = {};
      for (const l of res.data.lines) if (l.id) names[l.id] = l.label;
      setLabels(names);
      setAdviceLines(res.data.lines);
    })
    .catch((err: unknown) => {
      console.warn('[CREATION] advice unreadable:', err);
      if (alive) setAdviceError(err instanceof Error ? err.message : String(err));
    });
  return () => { alive = false; };
}

/** The creations on disk. Returns the effect's clean-up. */
export function readPast(setPast: Setter<PastState>): () => void {
  let alive = true;
  withIpcTimeout(window.mnemo.creation.list(), 'creation.list')
    .then((res) => {
      if (!alive) return;
      if (!res?.success || !res.data) setPast({ kind: 'error', error: res?.error ?? 'unknown' });
      else setPast({ kind: 'data', creations: res.data.creations });
    })
    .catch((err: unknown) => {
      console.warn('[CREATION] creations unreadable:', err);
      if (alive) setPast({ kind: 'error', error: err instanceof Error ? err.message : String(err) });
    });
  return () => { alive = false; };
}

// ── Starting, stopping, resuming ────────────────────────────────────────────

interface LaunchDeps {
  t: T;
  labelOf: (id: string) => string;
  cloudPick: CloudPick;
  cloudProvider: string | null;
  reModel: boolean;
  setStarting: Setter<boolean>;
  setStartError: Setter<StartError | null>;
  setModelDlDone: Setter<string | null>;
  setDeckNote: Setter<string | null>;
  setDraft: Setter<string>;
  setBrief: Setter<{ kind: 'new' | 'change'; id?: string; wish: string } | null>;
  setEvolve: Setter<Evolving | null>;
  setView: Setter<'home' | 'job' | null>;
}

/** Starts a new app (`creation:start`) or a phase of `target` (`creation:change`); true once started. */
export async function launchCreation(request: string, target: { slug: string } | null, d: LaunchDeps): Promise<boolean> {
  const { t, labelOf, cloudPick, cloudProvider, reModel, setStarting, setStartError, setModelDlDone, setDeckNote, setDraft, setBrief, setEvolve, setView } = d;
  const text = request.trim();
  if (!text) return false;
  setStarting(true);
  setStartError(null);
  setModelDlDone(null);
  setDeckNote(null);
  try {
    const res = target
      ? await withIpcTimeout(window.mnemo.creation.change({ id: target.slug, sentence: text, ...(reModel ? { models: cloudArg(cloudPick, cloudProvider) ?? null } : {}) }), 'creation.change', 30_000)
      : await withIpcTimeout(window.mnemo.creation.start({ request: text, cloud: cloudArg(cloudPick, cloudProvider) }), 'creation.start', 30_000);
    // Started: the prompt empties, so the end of this creation offers a new one, not the same again.
    if (res.success) {
      setDraft('');
      setBrief(null);
      setEvolve(null);
      setView('job');
      return true;
    }
    setStartError(startErrorOf(t, res.error ?? 'unknown', labelOf));
  } catch (err) {
    console.error('[CREATION] start failed:', err);
    setStartError(startErrorOf(t, err instanceof Error ? err.message : String(err), labelOf));
  } finally {
    setStarting(false);
  }
  return false;
}

/** Stops the job on screen, by its id. */
export async function stopJob(job: LiveJob | null | undefined): Promise<void> {
  if (!job) return;
  try {
    await withIpcTimeout(window.mnemo.creation.stop({ id: job.id }), 'creation.stop');
  } catch (err) {
    console.error('[CREATION] stop failed:', err);
  }
}

interface ResumeDeps { t: T; labelOf: (id: string) => string; setStartError: Setter<StartError | null>; setView: Setter<'home' | 'job' | null> }

/** Builds creation `id` again from where it stopped: the shown one, or one of the list. */
export async function resumeCreation(id: string, d: ResumeDeps): Promise<void> {
  const { t, labelOf, setStartError, setView } = d;
  setStartError(null);
  try {
    const res = await withIpcTimeout(window.mnemo.creation.build({ id }), 'creation.build');
    if (!res.success) setStartError(startErrorOf(t, res.error ?? 'unknown', labelOf));
    else setView('job');
  } catch (err) {
    console.error('[CREATION] resume failed:', err);
    setStartError(startErrorOf(t, err instanceof Error ? err.message : String(err), labelOf));
  }
}

// ── The board ───────────────────────────────────────────────────────────────

interface BoardDeps { t: T; setOpening: Setter<Opening | null>; closeTimer: MutableRefObject<number | null>; onClose: () => void }

/** Opens a finished app on the board: linked once as a cartridge of this machine, then launched. */
export async function openCreationOnBoard(app: { slug: string; appDir: string | null; pinned?: boolean; name?: string }, d: BoardDeps): Promise<void> {
  const { t, setOpening, closeTimer, onClose } = d;
  const appDir = app.appDir;
  if (!appDir) return;
  setOpening({ text: t('creation.opening'), failed: false });
  const id = createdAppId(app.slug);
  const failed = (text: string) => setOpening({ text, failed: true });
  try {
    let res = await launchAppById(id);
    if (!res.success && res.error === 'NOT_INSTALLED') {
      const link = await withIpcTimeout(window.mnemo.plugins.linkDev(appDir), 'plugins.linkDev');
      if (!link.success && link.error !== 'ALREADY_LINKED') {
        failed(link.error === 'DEV_LINK_LICENSE_REQUIRED' ? t('creation.error.linkLicence') : t('creation.error.other', { error: link.error ?? '' }));
        return;
      }
      res = await launchAppById(link.id ?? id);
    }
    if (!res.success) {
      failed(t('creation.error.other', { error: `${res.error}${res.detail ? ` (${res.detail})` : ''}` }));
      return;
    }
    // Pinned before it was ever a cartridge: now that it is one, it joins the dock (creationDock).
    if (app.pinned) dockCreation(id, app.name ?? app.slug);
    setOpening({ text: t('creation.opened'), failed: false });
    closeTimer.current = window.setTimeout(onClose, 1_200);
  } catch (err) {
    console.error('[CREATION] the app could not be opened on the board:', err);
    failed(t('creation.error.other', { error: err instanceof Error ? err.message : String(err) }));
  }
}

// ── The list: pin and delete ────────────────────────────────────────────────

interface ListDeps { t: T; setPastError: Setter<string | null>; setPastTick: Setter<number> }

/**
 * Pins a creation to the top of the list. A finished one already installed as a cartridge goes in
 * the dock too (creationDock); unpinned, it leaves the dock.
 */
export async function pinPastCreation(slug: string, pinned: boolean, past: PastState, d: ListDeps): Promise<void> {
  const { t, setPastError, setPastTick } = d;
  setPastError(null);
  try {
    const res = await withIpcTimeout(window.mnemo.creation.pin({ id: slug, pinned }), 'creation.pin');
    if (!res.success) { setPastError(t('creation.past.pinFailed', { error: res.error ?? 'unknown' })); return; }
    const id = createdAppId(slug);
    if (!pinned) undockCreation(id);
    else {
      const installed = await withIpcTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled');
      const app = installed.success ? installed.plugins?.find((p) => p.id === id) : undefined;
      const name = past.kind === 'data' ? past.creations.find((c) => c.slug === slug)?.name : undefined;
      if (app) dockCreation(id, name ?? app.name ?? slug, app.iconUrl);
    }
  } catch (err) {
    console.error('[CREATION] pin failed:', err);
    setPastError(t('creation.past.pinFailed', { error: err instanceof Error ? err.message : String(err) }));
  } finally {
    setPastTick((n) => n + 1);
  }
}

interface DeleteDeps extends ListDeps {
  shownSlug: string | undefined;
  setEvolve: Setter<Evolving | null>;
  setReview: Setter<Evolving | null>;
  setView: Setter<'home' | 'job' | null>;
}

/** Deletes a creation for good (the person said yes in its row): main unlinks its cartridge first. */
export async function deletePastCreation(app: { slug: string; name: string }, d: DeleteDeps): Promise<void> {
  const { t, setPastError, setPastTick, shownSlug, setEvolve, setReview, setView } = d;
  setPastError(null);
  try {
    const res = await withIpcTimeout(window.mnemo.creation.remove({ id: app.slug }), 'creation.remove');
    if (!res.success) {
      const error = res.error ?? 'unknown';
      setPastError(error.startsWith('CREATION_BUSY:') ? t('creation.past.deleteBusy', { name: app.name }) : t('creation.past.deleteFailed', { error }));
      return;
    }
    undockCreation(createdAppId(app.slug));
    // The creation gone, nothing on screen may still point at it.
    setEvolve((e) => (e?.slug === app.slug ? null : e));
    setReview((r) => (r?.slug === app.slug ? null : r));
    if (shownSlug === app.slug) setView('home');
  } catch (err) {
    console.error('[CREATION] delete failed:', err);
    setPastError(t('creation.past.deleteFailed', { error: err instanceof Error ? err.message : String(err) }));
  } finally {
    setPastTick((n) => n + 1);
  }
}

// ── Keys ────────────────────────────────────────────────────────────────────

interface EscapeDeps { betaOpen: boolean; review: Evolving | null; setBetaOpen: Setter<boolean>; setReview: Setter<Evolving | null>; onClose: () => void }

/**
 * Escape closes the beta note first, then the enlarged view, then the screen; the job, if one
 * runs, goes on (it is reopened from Ctrl+K). Returns the effect's clean-up.
 */
export function listenEscape(d: EscapeDeps): () => void {
  const { betaOpen, review, setBetaOpen, setReview, onClose } = d;
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    if (betaOpen) setBetaOpen(false);
    else if (review) setReview(null);
    else onClose();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
