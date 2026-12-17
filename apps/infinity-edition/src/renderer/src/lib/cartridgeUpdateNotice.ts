// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cartridgeUpdateNotice — what the host tells an OPEN cartridge about its own
 * version and a newer one (doc 142 §4.1).
 *
 * The answer is the Hub's, never a second one: the signed catalog for a store
 * cartridge, the repository check (`plugins:checkUpdates`, main's
 * RepoUpdateChecker: version read where an install would take it, from the
 * source recorded at install) for the others. This module only RELAYS it to
 * the frame, as two more fields of `MNEMO_CONFIG_UPDATE`.
 *
 * Asked at most once a day from this path (Tony, 2026-10-07), across restarts:
 * the time of the last attempt is kept in localStorage, a failed one too. The
 * catalog is one call to the license gate, so its answer is shared by every
 * open cartridge, never asked per cartridge (the gate's KV quota).
 *
 * 🎭 `unknown` is never « up to date ». A dev or linked copy gets its version
 * and NO `update`: it is the creator's own source, nothing updates it.
 */
import { isNewerVersion } from '../../../shared/plugins/versionOrder';

/** The answer about a newer version (the SDK's `MnemoUpdateState`). */
export type CartridgeUpdateState =
  | { state: 'newer'; latestVersion: string; checkedAt: string; critical?: boolean }
  | { state: 'current'; checkedAt: string }
  | { state: 'unknown'; reason: string };

export interface CartridgeNotice {
  version?: string;
  update?: CartridgeUpdateState;
}

export interface InstalledFacts { id: string; version?: string; dev?: boolean; linked?: boolean }
export interface CatalogFacts { at: number; ok: boolean; apps: Record<string, { version: string; criticalSince?: string }> }
export interface RepoFacts { at: number; ok: boolean; rows: Record<string, { status: 'update' | 'current' | 'unknown'; latestVersion?: string; installedVersion?: string; reason?: string }> }

/** One day: the most this path asks the catalog or the repositories. */
export const NOTICE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** Each call to the host is bounded (rule 9). */
const CALL_TIMEOUT_MS = 15_000;
const MEMO_KEY = 'mnemo:cartridge-update-notice';

/**
 * The notice for one cartridge, from what the host knows. Pure: the tests
 * feed it every case. `catalog` and `repo` are the last answers (or null when
 * never asked).
 */
export function noticeFrom(installed: InstalledFacts | null, catalog: CatalogFacts | null, repo: RepoFacts | null): CartridgeNotice {
  if (!installed) return {};
  const version = installed.version || undefined;
  const base: CartridgeNotice = version ? { version } : {};
  if (installed.dev || installed.linked) return base;
  if (!version) return { ...base, update: { state: 'unknown', reason: 'NO_INSTALLED_VERSION' } };

  const listed = catalog?.ok ? catalog.apps[installed.id] : undefined;
  if (catalog && listed) {
    const checkedAt = new Date(catalog.at).toISOString();
    if (!isNewerVersion(listed.version, version)) return { ...base, update: { state: 'current', checkedAt } };
    const critical = !!listed.criticalSince && isNewerVersion(listed.criticalSince, version);
    return { ...base, update: { state: 'newer', latestVersion: listed.version, checkedAt, ...(critical ? { critical: true } : {}) } };
  }

  const row = repo?.ok ? repo.rows[installed.id] : undefined;
  if (!repo || !row) return { ...base, update: { state: 'unknown', reason: repo && !repo.ok ? 'CHECK_FAILED' : 'NOT_CHECKED' } };
  // A row about another installed version (an update landed since) says nothing.
  if (row.installedVersion && row.installedVersion !== version) return { ...base, update: { state: 'unknown', reason: 'STALE_CHECK' } };
  const checkedAt = new Date(repo.at).toISOString();
  if (row.status === 'update' && row.latestVersion) return { ...base, update: { state: 'newer', latestVersion: row.latestVersion, checkedAt } };
  if (row.status === 'current') return { ...base, update: { state: 'current', checkedAt } };
  return { ...base, update: { state: 'unknown', reason: row.reason ?? 'UNKNOWN' } };
}

/** True when an answer taken at `at` may still be used at `now`. */
export function isFresh(at: number | undefined, now: number): boolean {
  return typeof at === 'number' && Number.isFinite(at) && at <= now && now - at < NOTICE_MAX_AGE_MS;
}

interface Memo { catalog?: CatalogFacts; repo?: RepoFacts }

function readMemo(): Memo {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(MEMO_KEY) ?? '{}');
    return typeof raw === 'object' && raw !== null ? raw as Memo : {};
  } catch (err) {
    console.warn('[cartridgeUpdateNotice] the last answers could not be read:', err);
    return {};
  }
}

function writeMemo(memo: Memo): void {
  try {
    localStorage.setItem(MEMO_KEY, JSON.stringify(memo));
  } catch (err) {
    console.warn('[cartridgeUpdateNotice] the last answers could not be kept:', err);
  }
}

function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what}: TIMEOUT`)), CALL_TIMEOUT_MS); }),
  ]).finally(() => clearTimeout(timer));
}

// Shared by every cartridge that opens in the same minute: one call each.
let catalogInFlight: Promise<CatalogFacts> | null = null;
let repoInFlight: Promise<RepoFacts> | null = null;

async function catalogFacts(now: number): Promise<CatalogFacts> {
  const memo = readMemo();
  if (memo.catalog && isFresh(memo.catalog.at, now)) return memo.catalog;
  catalogInFlight ??= (async () => {
    // The caller's clock, so the day is measured against the same `now` it is read with.
    const at = now;
    // The attempt counts before it answers: a failure still waits a day.
    writeMemo({ ...readMemo(), catalog: { at, ok: false, apps: {} } });
    let facts: CatalogFacts = { at, ok: false, apps: {} };
    try {
      const res = await withTimeout(window.mnemo.catalog.get(), 'catalog.get');
      const data = res?.success ? res.data : undefined;
      // An empty or unverified catalog is no answer about anyone.
      if (data && data.verified && data.source !== 'empty') {
        const apps: CatalogFacts['apps'] = {};
        for (const a of data.apps) {
          const critical = (a as { criticalSince?: unknown }).criticalSince;
          apps[a.id] = { version: a.version, ...(typeof critical === 'string' ? { criticalSince: critical } : {}) };
        }
        facts = { at, ok: true, apps };
      }
    } catch (err) {
      console.warn('[cartridgeUpdateNotice] catalog check failed:', err);
    }
    writeMemo({ ...readMemo(), catalog: facts });
    return facts;
  })().finally(() => { catalogInFlight = null; });
  return catalogInFlight;
}

async function repoFacts(now: number): Promise<RepoFacts> {
  const memo = readMemo();
  if (memo.repo && isFresh(memo.repo.at, now)) return memo.repo;
  repoInFlight ??= (async () => {
    // The caller's clock, so the day is measured against the same `now` it is read with.
    const at = now;
    writeMemo({ ...readMemo(), repo: { at, ok: false, rows: {} } });
    let facts: RepoFacts = { at, ok: false, rows: {} };
    try {
      // Without `force`: main answers from its own cache when it has one.
      const res = await withTimeout(window.mnemo.plugins.checkUpdates(), 'plugins.checkUpdates');
      if (res?.success && res.data) {
        const rows: RepoFacts['rows'] = {};
        for (const r of res.data.results) {
          rows[r.id] = { status: r.status, ...(r.latestVersion ? { latestVersion: r.latestVersion } : {}), installedVersion: r.installedVersion, ...(r.reason ? { reason: r.reason } : {}) };
        }
        facts = { at, ok: true, rows };
      }
    } catch (err) {
      console.warn('[cartridgeUpdateNotice] repository check failed:', err);
    }
    writeMemo({ ...readMemo(), repo: facts });
    return facts;
  })().finally(() => { repoInFlight = null; });
  return repoInFlight;
}

/** The notice for an open cartridge. Never rejects: a failure is `unknown`. */
export async function getCartridgeNotice(pluginId: string, now: number = Date.now()): Promise<CartridgeNotice> {
  let installed: InstalledFacts | null = null;
  try {
    const res = await withTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled');
    const p = res?.plugins?.find((x) => x.id === pluginId);
    if (p) {
      const version = p.version ?? (p.manifest as { version?: unknown } | undefined)?.version;
      installed = { id: p.id, ...(typeof version === 'string' ? { version } : {}), ...(p.dev ? { dev: true } : {}), ...(p.linked ? { linked: true } : {}) };
    }
  } catch (err) {
    console.warn('[cartridgeUpdateNotice] installed cartridges could not be read:', err);
    return {};
  }
  if (!installed || installed.dev || installed.linked || !installed.version) return noticeFrom(installed, null, null);
  const catalog = await catalogFacts(now);
  if (catalog.ok && catalog.apps[pluginId]) return noticeFrom(installed, catalog, null);
  return noticeFrom(installed, catalog, await repoFacts(now));
}

/** Test seam: forget the calls in flight. */
export function __resetNoticeForTests(): void {
  catalogInFlight = null;
  repoInFlight = null;
}
