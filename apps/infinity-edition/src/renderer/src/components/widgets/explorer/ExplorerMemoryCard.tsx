// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExplorerMemoryCard — what memory does with the folder on screen, and the two
 * gestures that change it (doc 174 §4.1, lot 2).
 *
 *  - « Mémoriser ce dossier » attaches the folder to a vault as a DocWatch
 *    target: `vault.setDocWatch` on an existing vault, or a new vault through
 *    the house brick `createWatchedVault` (create, attach, roll back). The wave
 *    of ingestion then goes through the doc 79 gate like any other.
 *  - « Ne jamais mémoriser » writes the targets' `ignore[]` inside the vaults
 *    that hold the folder, or a line of the places file outside every vault.
 *    Its way back restarts the vaults' watchers, which read the folder again.
 *  - On an excluded folder, « Les oublier » forgets what it memorized before
 *    the exclusion (`explorer.forgetExcluded`), counted first, on a second click.
 *
 * 🚨 « Mémoriser » is not offered on a folder that holds a watched folder or
 * sits inside one: two targets over the same files ingest every file twice
 * (the incident of 2026-08-24), and `vault:setDocWatch` only refuses an
 * overlap inside the vault it is given.
 *
 * 🚨 The card says what memory READS: documents and images. A folder of videos
 * memorized is a folder whose videos stay out, and the card says so before
 * the click, not after.
 *
 * @module components/widgets/explorer/ExplorerMemoryCard
 */
import { useEffect, useRef, useState } from 'react';
import { Eraser, EyeOff, Loader2 } from 'lucide-react';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { createWatchedVault } from '../../../lib/createWatchedVault';
import { useRepoTriage, type RepoTriageAskOptions } from '../../vault/repoTriage/useRepoTriage';
import type { ExplorerListing, ExplorerPlaces } from './explorerTypes';
import { sayError } from './explorerView';
import { glass, glassButton, MEMORY, NEVER, primaryButton } from './explorerStyles';

interface Props {
  listing: ExplorerListing;
  places: ExplorerPlaces;
  t: (key: string, params?: Record<string, string | number>) => string;
  /** Re-read places and listing after a change; the line is said to the person. */
  onChanged: (notice: string) => void;
}

type Busy = null | 'memorize' | 'never' | 'allow' | 'forget';

const NEW_VAULT = '__new__';
const SET_WATCH_TIMEOUT_MS = 30_000;
/** A purge of a large folder runs file by file in main: longer than the 15 s default. */
const FORGET_TIMEOUT_MS = 60_000;

export default function ExplorerMemoryCard({ listing, places, t, onChanged }: Props) {
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<{ vault: string; name: string } | null>(null);
  const aliveRef = useRef(true);
  /** [REPO-TRIAGE] Doc 204: a git repo is offered its split before it is memorized. */
  const triage = useRepoTriage();
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);
  // A new folder on screen starts with a closed form and no stale error.
  useEffect(() => { setForm(null); setError(null); }, [listing.path]);

  /**
   * An excluded folder may still have memories written before its exclusion
   * (doc 174 §4.1). They are counted first, and forgotten only on a second,
   * explicit click that names the number. null = not counted (or unknown).
   */
  const [leftover, setLeftover] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    setLeftover(null);
    setConfirming(false);
    if (listing.memory !== 'excluded') return;
    let cancelled = false;
    withIpcTimeout(window.mnemo.explorer.forgetExcluded({ path: listing.path, dryRun: true }), 'explorer.forgetExcluded (count)')
      .then(res => {
        if (cancelled) return;
        // NOT_EXCLUDED is an exclusion from the places file: nothing was ever memorized there.
        if (res?.success && res.data) setLeftover(res.data.count);
        else if (res?.error !== 'NOT_EXCLUDED') console.warn('[Explorer] forget count refused:', res?.error);
      })
      .catch(err => { if (!cancelled) console.warn('[Explorer] forget count failed:', err); });
    return () => { cancelled = true; };
  }, [listing.path, listing.memory]);

  const forget = async () => {
    setBusy('forget');
    setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.explorer.forgetExcluded({ path: listing.path }), 'explorer.forgetExcluded', FORGET_TIMEOUT_MS);
      if (!aliveRef.current) return;
      if (!res?.success || !res.data) { setError(sayError(t, res?.error)); return; }
      setLeftover(0);
      setConfirming(false);
      onChanged(t('explorer.forgotDone', { count: res.data.count }));
    } catch (err) {
      console.error('[Explorer] forget failed:', err);
      if (aliveRef.current) setError(sayError(t, err instanceof Error ? err.message : String(err)));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  const setNever = async (never: boolean) => {
    setBusy(never ? 'never' : 'allow');
    setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.explorer.setNever({ path: listing.path, never }), 'explorer.setNever', SET_WATCH_TIMEOUT_MS);
      if (!aliveRef.current) return;
      if (!res?.success || !res.data) { setError(sayError(t, res?.error)); return; }
      const d = res.data;
      // Four different truths: excluded now, or written for the next launch;
      // back outside every vault (only memorizable again), or the watchers
      // restarted, or they did not and the folder is read at the next launch.
      onChanged(never
        ? t(d.applied ? 'explorer.neverDone' : 'explorer.neverSaved')
        : t(d.scope === 'places' ? 'explorer.allowPlaces' : d.rewatched ? 'explorer.allowDone' : 'explorer.allowSaved'));
    } catch (err) {
      console.error('[Explorer] setNever failed:', err);
      if (aliveRef.current) setError(sayError(t, err instanceof Error ? err.message : String(err)));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  const memorize = async () => {
    if (!form) return;
    const target = {
      path: listing.path, extensions: places.defaultExtensions, depth: 5, enabled: true, lastSyncAt: null,
    };
    setBusy('memorize');
    setError(null);
    try {
      // [REPO-TRIAGE] The split hangs under the vault chosen in the form, or at the root.
      const chosen = form.vault === NEW_VAULT ? null : places.vaults.find(x => x.workspaceId === form.vault);
      const askOpts: RepoTriageAskOptions = {};
      if (chosen) {
        const m = await withIpcTimeout(window.mnemo.vault.getManifest(chosen.workspacePath), 'vault.getManifest');
        const id = (m?.manifest as { id?: string } | null | undefined)?.id;
        if (id) askOpts.under = { id, absolutePath: chosen.workspacePath };
        else console.warn('[Explorer] vault manifest unread, a split would hang at the root:', chosen.workspacePath);
      }
      const outcome = await triage.ask(listing.path, askOpts);
      if (!aliveRef.current) return;
      if (outcome.kind === 'cancel') return;
      if (outcome.kind === 'split') {
        setForm(null);
        onChanged(t('explorer.memorized', { name: outcome.applied.parent.name }));
        return;
      }
      let vaultName: string;
      if (form.vault === NEW_VAULT) {
        const name = form.name.trim();
        if (!name) { setError(t('explorer.vaultNameEmpty')); return; }
        await createWatchedVault({ name, target, icon: '🗂', caller: 'Explorer' });
        vaultName = name;
      } else {
        const v = places.vaults.find(x => x.workspaceId === form.vault);
        if (!v) throw new Error('TARGET_NOT_FOUND');
        const dw = await withIpcTimeout(window.mnemo.vault.setDocWatch(v.workspacePath, target), 'vault.setDocWatch', SET_WATCH_TIMEOUT_MS);
        if (!dw?.success) throw new Error(dw?.error ?? 'setDocWatch failed');
        vaultName = v.name;
      }
      if (!aliveRef.current) return;
      setForm(null);
      onChanged(t('explorer.memorized', { name: vaultName }));
    } catch (err) {
      console.error('[Explorer] memorize failed:', err);
      if (aliveRef.current) setError(sayError(t, err instanceof Error ? err.message : String(err)));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  const mediaCount = listing.counts.video + listing.counts.audio;
  const state = listing.memory;
  const overlaps = state === 'none' && listing.overlapping > 0;

  return (
    <div style={{ ...glass, borderRadius: 14, padding: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13 }}>
        {state === 'mem' && <span style={{ color: MEMORY, fontSize: 15 }}>∞</span>}
        {state === 'excluded' && <EyeOff size={14} style={{ color: NEVER }} />}
        {state === 'none' && <span aria-hidden="true" style={{ width: 9, height: 9, borderRadius: 5, border: '1.5px solid var(--text-muted)' }} />}
        {t(`explorer.mem.${state}`)}
      </div>
      {state === 'mem' && listing.vaultName && (
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('explorer.memVault', { name: listing.vaultName })}</div>
      )}
      {state !== 'excluded' && !overlaps && mediaCount > 0 && (
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('explorer.memReadsNote')}</div>
      )}
      {state === 'none' && !overlaps && !places.imageIngest && listing.counts.image > 0 && (
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('explorer.imagesOffNote')}</div>
      )}
      {overlaps && (
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('explorer.overlapNote', { count: listing.overlapping })}</div>
      )}

      {state === 'none' && !form && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {!overlaps && (
            <button type="button" style={primaryButton} disabled={!!busy}
              onClick={() => setForm({ vault: places.vaults[0]?.workspaceId ?? NEW_VAULT, name: listing.name })}>
              <span style={{ color: MEMORY }}>∞</span>{t('explorer.memorize')}
            </button>
          )}
          <button type="button" style={glassButton} disabled={!!busy} onClick={() => { void setNever(true); }}>
            {busy === 'never' ? <Loader2 size={13} className="mnemo-spin" /> : <EyeOff size={13} />}{t('explorer.never')}
          </button>
        </div>
      )}

      {state === 'none' && form && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          <label style={{ fontSize: 11.5, color: 'var(--text-muted)' }} htmlFor="explorer-memorize-vault">{t('explorer.memorizeIn')}</label>
          <select
            id="explorer-memorize-vault"
            value={form.vault}
            onChange={(e) => setForm({ ...form, vault: e.target.value })}
            style={{ ...glass, height: 32, borderRadius: 9, padding: '0 8px', fontSize: 12 }}
          >
            <option value={NEW_VAULT}>{t('explorer.newVault')}</option>
            {places.vaults.map(v => (
              <option key={v.workspaceId} value={v.workspaceId}>{v.private ? `${v.name} ${t('explorer.vaultPrivate')}` : v.name}</option>
            ))}
          </select>
          {form.vault === NEW_VAULT && (
            <input
              aria-label={t('explorer.vaultName')}
              placeholder={t('explorer.vaultName')}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              style={{ ...glass, height: 32, borderRadius: 9, padding: '0 10px', fontSize: 12 }}
            />
          )}
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" style={primaryButton} disabled={!!busy} onClick={() => { void memorize(); }}>
              {busy === 'memorize' ? <Loader2 size={13} className="mnemo-spin" /> : <span style={{ color: MEMORY }}>∞</span>}
              {t('explorer.memorizeGo')}
            </button>
            <button type="button" style={glassButton} disabled={!!busy} onClick={() => setForm(null)}>{t('explorer.cancel')}</button>
          </div>
        </div>
      )}

      {state === 'mem' && !listing.watchedRoot && (
        <button type="button" style={{ ...glassButton, alignSelf: 'flex-start' }} disabled={!!busy} onClick={() => { void setNever(true); }}>
          {busy === 'never' ? <Loader2 size={13} className="mnemo-spin" /> : <EyeOff size={13} />}{t('explorer.never')}
        </button>
      )}
      {state === 'mem' && listing.watchedRoot && (
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('explorer.watchedRootNote')}</div>
      )}

      {state === 'excluded' && (
        <button type="button" style={{ ...glassButton, alignSelf: 'flex-start' }} disabled={!!busy} onClick={() => { void setNever(false); }}>
          {busy === 'allow' ? <Loader2 size={13} className="mnemo-spin" /> : <span style={{ color: MEMORY }}>∞</span>}{t('explorer.allow')}
        </button>
      )}
      {state === 'excluded' && leftover !== null && leftover > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{t('explorer.forgetCount', { count: leftover })}</div>
          <button type="button" style={{ ...glassButton, alignSelf: 'flex-start' }} disabled={!!busy}
            onClick={() => { if (confirming) void forget(); else setConfirming(true); }}>
            {busy === 'forget' ? <Loader2 size={13} className="mnemo-spin" /> : <Eraser size={13} />}
            {confirming ? t('explorer.forgetConfirm', { count: leftover }) : t('explorer.forget')}
          </button>
        </div>
      )}

      {error && <div role="alert" style={{ fontSize: 11.5, color: 'var(--accent-danger-text)' }}>{error}</div>}
      {triage.modal}
    </div>
  );
}
