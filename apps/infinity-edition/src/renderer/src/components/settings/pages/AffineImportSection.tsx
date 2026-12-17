// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AffineImportSection — bring a local AFFiNE workspace into a folder you choose
 * (doc 111).
 *
 * One press, one import. There is no watcher and no standing rule here: the same
 * floor doc 79 holds for every other way content enters memory. Point it at a
 * watched folder and the documents become memory; point it anywhere else and you
 * just get the files.
 *
 * ⛔ Read-only on AFFiNE's side. The database is copied before it is read and
 * nothing is ever written back — two processes writing one CRDT corrupt it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

// Read off the bridge contract (global.d.ts), never re-declared here: a local
// copy is how the `failed` field went unnoticed by tsc when main gained it.
type AffineApi = Window['mnemo']['affine'];
type Status = NonNullable<Awaited<ReturnType<AffineApi['status']>>['data']>;
type ImportResult = NonNullable<Awaited<ReturnType<AffineApi['import']>>['data']>;

/**
 * How long the screen waits for an import before it says so. The read runs
 * SYNCHRONOUSLY in main, so this cannot stop it: it only ends a spinner that
 * would otherwise turn for good if the channel never answered, and the
 * sentence says the import may still be running.
 */
const AFFINE_IMPORT_CEILING_MS = 10 * 60_000;
const IMPORT_TIMEOUT_LABEL = 'affine.import';

const card = {
  padding: '10px 12px',
  borderRadius: '8px',
  border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
  fontSize: '12px',
} as const;

/** Settings > Vaults card: list the local AFFiNE workspaces and import the ticked ones. */
interface Props {
  /** Told the folder an import just wrote into (the onboarding declares it to the vault step). */
  onImported?: (targetDir: string) => void;
}

export default function AffineImportSection({ onImported }: Props = {}): JSX.Element {
  const { t } = useI18n();
  // Re-armed on every mount, not only cleared on unmount: React can run this
  // cleanup and the effect again for a component still on screen.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [targetDir, setTargetDir] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  /** 🚨 What the human actually asked for. Importing everything found because a
   *  list was shown is a scope overrun: `userspaces` are AFFiNE's own per-account
   *  spaces, not the notes anyone means by "my workspace", so they start off.
   *  🚨 Keyed by `key` (channel/peer/id), never the id: a local copy and a
   *  synced one can share an id and are two rows, so they are two ticks. */
  const [selected, setSelected] = useState<Record<string, boolean>>({});

  const load = useCallback(async (): Promise<void> => {
    const res = await withIpcTimeout(window.mnemo.affine.status(), 'affine.status');
    if (!aliveRef.current) return;
    if (!res.success || !res.data) {
      // 🎭 A status we could not read is NOT "AFFiNE is absent". Saying so would
      // tell someone their notes are unreachable when we simply did not look.
      setError(res.error ?? 'STATUS_FAILED');
      return;
    }
    setError(null);
    setStatus(res.data);
    setSelected(
      Object.fromEntries(res.data.workspaces.map((w) => [w.key, w.kind === 'workspace'])),
    );
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        await load();
      } catch (err) {
        if (aliveRef.current) setError(String(err));
      }
    })();
  }, [load]);

  const chooseFolder = async (): Promise<void> => {
    let picked: string | null;
    try {
      picked = await window.mnemo.dialog.selectFolder({ title: t('affine.pickFolder') });
    } catch (err) {
      // An unhandled rejection here left the button looking dead: the folder
      // stayed unchosen and nothing said why.
      console.error('[AFFiNE] folder dialog failed:', err);
      setError(err instanceof Error ? err.message : String(err));
      return;
    }
    if (picked) {
      setTargetDir(picked);
      setResult(null);
    }
  };

  const chosenKeys = Object.entries(selected)
    .filter(([, on]) => on)
    .map(([key]) => key);

  const runImport = async (): Promise<void> => {
    // The list is always explicit — never "no keys means all of them", which is
    // how an unticked box ends up imported anyway.
    if (!targetDir || chosenKeys.length === 0) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await withIpcTimeout(
        window.mnemo.affine.import({ targetDir, workspaceKeys: chosenKeys }),
        IMPORT_TIMEOUT_LABEL,
        AFFINE_IMPORT_CEILING_MS,
      );
      if (!aliveRef.current) return;
      if (!res.success || !res.data) setError(res.error ?? 'IMPORT_FAILED');
      else {
        setError(null);
        setResult(res.data);
        onImported?.(res.data.targetDir);
      }
    } catch (err) {
      if (!aliveRef.current) return;
      const message = err instanceof Error ? err.message : String(err);
      setError(
        message === `${IMPORT_TIMEOUT_LABEL} timed out`
          ? t('affine.timedOut').replace('{minutes}', String(AFFINE_IMPORT_CEILING_MS / 60_000))
          : message,
      );
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const totals = result
    ? result.workspaces.reduce(
        (acc, ws) => ({
          files: acc.files + ws.filesWritten,
          blobs: acc.blobs + ws.blobsWritten,
          skipped: acc.skipped + ws.skipped.length,
          trashed: acc.trashed + ws.trashed,
          removed: acc.removed + ws.removed.length,
          removedBlobs: acc.removedBlobs + ws.removedBlobs.length,
        }),
        { files: 0, blobs: 0, skipped: 0, trashed: 0, removed: 0, removedBlobs: 0 },
      )
    : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="affine-import">
      {/* The title is its card's (Settings › Vaults). */}
      <p style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 }}>
        {t('affine.hint')}
      </p>

      {error && (
        <div
          style={{
            ...card,
            background: 'var(--accent-danger-bg, rgba(255,68,68,0.08))',
            border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.25))',
            color: 'var(--accent-danger-text, #ff6b6b)',
            fontSize: '11px',
          }}
        >
          {t('affine.error')} {error}
        </div>
      )}

      {status === null && !error && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('affine.loading')}</p>
      )}

      {/* 🎭 Not installed and installed-but-empty are different situations with
          different next steps, so they get different sentences. */}
      {status !== null && status.dataDir === null && (
        <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('affine.notInstalled')}</p>
      )}

      {status !== null && status.dataDir !== null && status.workspaces.length === 0 && (
        <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('affine.noWorkspace')}</p>
      )}

      {status !== null && status.workspaces.length > 0 && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {status.workspaces.map((workspace) => (
              <label
                key={workspace.key}
                style={{ ...card, display: 'flex', gap: '10px', alignItems: 'center', cursor: 'pointer' }}
              >
                <input
                  type="checkbox"
                  checked={selected[workspace.key] ?? false}
                  disabled={busy}
                  onChange={(e) =>
                    setSelected((prev) => ({ ...prev, [workspace.key]: e.target.checked }))
                  }
                />
                {/* The name the person gave it, with the id beside it: two rows
                    can carry one name (a local and a synced copy). No name read,
                    the id alone, as before. */}
                <span style={{ color: 'var(--text-primary)' }}>{workspace.name ?? workspace.id}</span>
                {workspace.name !== null && (
                  <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>{workspace.id}</span>
                )}
                <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                  {workspace.peer === 'local' ? t('affine.peerLocal') : workspace.peer}
                </span>
                {/* Someone can run stable and canary side by side, each with its
                    own workspaces. Naming the channel is how they tell two
                    otherwise identical rows apart. */}
                {workspace.channel && workspace.channel !== 'AFFiNE' && (
                  <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                    {workspace.channel}
                  </span>
                )}
                {workspace.kind === 'userspace' && (
                  <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>
                    {t('affine.userspace')}
                  </span>
                )}
              </label>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => void chooseFolder()} disabled={busy}>
              {t('affine.chooseFolder')}
            </button>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              {targetDir ?? t('affine.noFolderYet')}
            </span>
          </div>

          <div>
            <button
              type="button"
              onClick={() => void runImport()}
              disabled={!targetDir || busy || chosenKeys.length === 0}
            >
              {busy ? t('affine.importing') : t('affine.import')}
            </button>
          </div>
        </>
      )}

      {result && totals && (
        <div style={{ ...card, color: 'var(--text-muted)' }}>
          <div style={{ color: 'var(--text-primary)' }}>
            {t('affine.done')
              .replace('{files}', String(totals.files))
              .replace('{images}', String(totals.blobs))}
          </div>
          <div style={{ fontSize: '11px', marginTop: '4px' }}>{result.targetDir}</div>
          {/* Documents AFFiNE has in its trash were counted and left out. Saying
              so is the difference between "we skipped them" and a user counting
              their notes and finding some missing. */}
          {totals.trashed > 0 && (
            <div style={{ fontSize: '11px', marginTop: '4px' }}>
              {t('affine.trashed').replace('{n}', String(totals.trashed))}
            </div>
          )}
          {/* Files of an earlier export that this one removed: said, so a file
              gone from the folder is never a surprise. */}
          {totals.removed > 0 && (
            <div style={{ fontSize: '11px', marginTop: '4px' }}>
              {t('affine.removed').replace('{n}', String(totals.removed))}
            </div>
          )}
          {totals.removedBlobs > 0 && (
            <div style={{ fontSize: '11px', marginTop: '4px' }}>
              {t('affine.removedBlobs').replace('{n}', String(totals.removedBlobs))}
            </div>
          )}
          {/* A document the reader could not render is NAMED. Counting it as
              imported, or leaving it out silently, both read as success. Keys
              carry the workspace's place: a doc id is unique inside one only. */}
          {result.workspaces.flatMap((ws, wsIndex) =>
            ws.skipped.map((skip) => (
              <div key={`${wsIndex}/${skip.id}`} style={{ fontSize: '11px', marginTop: '4px', color: 'var(--accent-danger-text, #ff6b6b)' }}>
                {t('affine.skipped').replace('{doc}', skip.id)} {skip.reason}
              </div>
            )),
          )}
          {/* An image left out is named like a document left out: on disk, a
              missing image and one that never existed look the same. */}
          {result.workspaces.flatMap((ws, wsIndex) =>
            ws.skippedBlobs.map((skip) => (
              <div key={`${wsIndex}/${skip.key}`} style={{ fontSize: '11px', marginTop: '4px', color: 'var(--accent-danger-text, #ff6b6b)' }}>
                {t('affine.blobSkipped').replace('{key}', skip.key)} {skip.reason}
              </div>
            )),
          )}
          {result.missing.length > 0 && (
            <div style={{ fontSize: '11px', marginTop: '4px', color: 'var(--accent-danger-text, #ff6b6b)' }}>
              {t('affine.missing').replace('{ids}', result.missing.join(', '))}
            </div>
          )}
          {result.failed.map((f) => (
            <div key={`${f.peer}/${f.id}`} style={{ fontSize: '11px', marginTop: '4px', color: 'var(--accent-danger-text, #ff6b6b)' }}>
              {t('affine.failed').replace('{id}', f.id)} {f.reason}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
