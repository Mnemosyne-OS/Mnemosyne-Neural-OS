// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BatchVaultPicker — where a batch's transcripts are filed (doc 112 §13).
 *
 * Choosing here IS the consent: from now on every transcript of this batch is
 * written into the vault's folder, and the ones already made are written in
 * the same gesture. The panel says how many, and says that copies already in
 * another vault stay there.
 *
 * Only vaults that read Markdown are offered (a transcript written where the
 * watcher ignores `.md` never becomes memory), and never a sandbox or a vault
 * whose manifest could not be read: a conversation is personal, and a closed
 * door on the unknown is the rule for personal text (doc 154 lot 6).
 *
 * « New vault » creates one on a folder the person picks, through the shared
 * recipe (`createWatchedVault`, rollback included).
 *
 * @module widgets/recorder/BatchVaultPicker
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { FolderOpen, Loader2, Plus } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { createWatchedVault } from '../../../lib/createWatchedVault';
import { documentLabels } from './transcriptDocument';

interface Destination { workspaceId: string; name: string }

interface Props {
  batch: RecorderBatch;
  /** The batch's name as the header shows it: the default name of a new vault. */
  displayName: string;
  /** Files in the batch, to size the wait for filing them all. */
  files: number;
  /** One sentence for the header once something was done; the panel closes. */
  onDone: (message: string) => void;
  onClose: () => void;
}

/** Extensions a vault created here watches: what this panel writes, and plain text. */
const TRANSCRIPT_EXTENSIONS = ['.md', '.txt'];

export default function BatchVaultPicker({ batch, displayName, files, onDone, onClose }: Props) {
  const { t } = useI18n();
  /** null = still reading. Rule 11: loading is a state of its own. */
  const [dests, setDests] = useState<Destination[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState<{ folder: string; name: string } | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  /** Vaults that can take a transcript, as main lists them right now. */
  const readDestinations = useCallback(async function readDestinationsImpl(): Promise<Destination[]> {
    const res = await withIpcTimeout(window.mnemo.capture.destinations(), 'capture.destinations');
    if (!res?.success || !res.data) throw new Error(res?.error ?? 'DESTINATIONS_FAILED');
    return res.data.vaults
      .filter(v => v.extensions.includes('.md') && !v.sandbox && v.manifestRead)
      .map(v => ({ workspaceId: v.workspaceId, name: v.name }));
  }, []);

  useEffect(function loadDestinationsOnOpen() {
    let cancelled = false;
    readDestinations()
      .then((list) => { if (!cancelled) setDests(list); })
      .catch((err: unknown) => {
        // 🎭 An unread list is an ERROR line, never « no vault »: telling
        // somebody they have no vault is how they go and create a second one.
        if (cancelled) return;
        setDests([]);
        setError(err instanceof Error ? err.message : String(err));
      });
    return () => { cancelled = true; };
  }, [readDestinations]);

  /** Give the batch its vault; main files what is already transcribed. */
  const choose = useCallback(async function chooseImpl(d: Destination | null) {
    setBusy(true);
    setError(null);
    try {
      const res = await withIpcTimeout(
        window.mnemo.recorder.batchUpdate(d
          ? { id: batch.id, vault: d, labels: documentLabels(t) }
          : { id: batch.id, vault: null }),
        'recorder.batchUpdate',
        // Filing writes one small file per transcript; a big batch takes a while.
        30_000 + files * 2_000,
      );
      if (!alive.current) return;
      if (!res.success || !res.data) { setError(res.error ?? 'BATCH_UPDATE_FAILED'); return; }
      if (!d) { onDone(t('recorder.vaultPicker.stopped')); return; }
      const parts = [t('recorder.vaultPicker.filed', { n: String(res.data.filed), vault: d.name })];
      const [firstFailure] = res.data.fileFailed;
      if (firstFailure) {
        parts.push(t('recorder.vaultPicker.fileFailed', {
          n: String(res.data.fileFailed.length),
          error: firstFailure.error,
        }));
      }
      if (batch.vault && batch.vault.workspaceId !== d.workspaceId) parts.push(t('recorder.vaultPicker.oldStays'));
      onDone(parts.join(' '));
    } catch (err) {
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [batch.id, batch.vault, files, onDone, t]);

  const pickFolder = useCallback(async function pickFolderImpl() {
    const folder = await window.mnemo.dialog.selectFolder();
    // Cancelling the picker is an answer, not a failure: nothing is said.
    if (!folder || !alive.current) return;
    setCreating({ folder, name: displayName });
  }, [displayName]);

  const createAndChoose = useCallback(async function createAndChooseImpl() {
    if (!creating || !creating.name.trim()) return;
    const name = creating.name.trim();
    setBusy(true);
    setError(null);
    try {
      const before = new Set((dests ?? []).map(d => d.workspaceId));
      await createWatchedVault({
        name, caller: 'BatchVaultPicker',
        target: { path: creating.folder, extensions: TRANSCRIPT_EXTENSIONS, depth: 5, enabled: true, lastSyncAt: null },
      });
      // The new vault is the one that was not there and wears the name. Its
      // watcher starts a moment after creation, so the list is asked again.
      let mine: Destination | null = null;
      for (let tries = 0; tries < 5 && !mine; tries++) {
        const list = await readDestinations();
        if (!alive.current) return;
        setDests(list);
        mine = list.find(d => !before.has(d.workspaceId) && d.name === name) ?? null;
        if (!mine) await new Promise(r => setTimeout(r, 400));
      }
      if (!alive.current) return;
      setCreating(null);
      // 🎭 The vault EXISTS: only the choice is left to the person, and the
      // panel never claims a failure that did not happen.
      if (!mine) { setError(t('recorder.vaultPicker.notReady')); return; }
      setBusy(false);
      await choose(mine);
    } catch (err) {
      if (!alive.current) return;
      const message = err instanceof Error ? err.message : String(err);
      setError(message === 'TARGET_OVERLAP' ? t('theia.gallery.addOverlap') : message);
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [choose, creating, dests, readDestinations, t]);

  const row = {
    display: 'flex', alignItems: 'center', gap: 6, width: '100%', textAlign: 'left' as const,
    background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 6,
    padding: '5px 8px', fontSize: 11, color: 'var(--text-primary)', cursor: busy ? 'default' : 'pointer',
  };

  return (
    <div
      data-testid={`vault-picker-${batch.id}`}
      style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: 8, margin: '4px 0 8px',
        borderRadius: 8, border: '1px solid var(--border-subtle)' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-secondary)' }}>
        <span style={{ flex: 1 }}>{t('recorder.vaultPicker.title')}</span>
        <button type="button" onClick={onClose} style={{ fontSize: 11 }}>{t('recorder.vaultPicker.close')}</button>
      </div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t('recorder.vaultPicker.how')}</div>

      {dests === null ? (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', gap: 6, alignItems: 'center' }}>
          <Loader2 size={12} className="mnemo-spin" /> {t('recorder.vaultPicker.loading')}
        </div>
      ) : dests.length === 0 && !error ? (
        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('recorder.vaultPicker.none')}</div>
      ) : (
        dests.map(d => (
          <button
            key={d.workspaceId}
            type="button"
            data-testid={`vault-option-${d.workspaceId}`}
            disabled={busy}
            onClick={() => void choose(d)}
            style={{ ...row, borderColor: batch.vault?.workspaceId === d.workspaceId ? 'var(--accent)' : 'var(--border-subtle)' }}
          >
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span>
          </button>
        ))
      )}

      {creating ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', display: 'flex', gap: 4, alignItems: 'center' }}>
            <FolderOpen size={11} /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{creating.folder}</span>
          </div>
          <label style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {t('recorder.vaultPicker.nameLabel')}
            <input
              data-testid="new-vault-name"
              value={creating.name}
              disabled={busy}
              onChange={(e) => setCreating({ ...creating, name: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') void createAndChoose(); }}
              style={{ display: 'block', width: '100%', marginTop: 2, fontSize: 12 }}
            />
          </label>
          <button
            type="button"
            data-testid="new-vault-create"
            disabled={busy || !creating.name.trim()}
            onClick={() => void createAndChoose()}
            style={{ fontSize: 11 }}
          >
            {busy ? <Loader2 size={11} className="mnemo-spin" /> : null} {t('recorder.vaultPicker.create')}
          </button>
        </div>
      ) : (
        <button type="button" data-testid="new-vault" disabled={busy} onClick={() => void pickFolder()} style={row}>
          <Plus size={12} /> {t('recorder.vaultPicker.new')}
        </button>
      )}

      {batch.vault && (
        <button type="button" data-testid="vault-stop" disabled={busy} onClick={() => void choose(null)}
          style={{ ...row, color: 'var(--text-muted)' }}>
          {t('recorder.vaultPicker.stop')}
        </button>
      )}

      {error && (
        <div style={{ fontSize: 10, color: 'var(--accent-danger)' }} data-testid="vault-picker-error">
          {t('recorder.vaultPicker.error')} <code>{error}</code>
        </div>
      )}
    </div>
  );
}
