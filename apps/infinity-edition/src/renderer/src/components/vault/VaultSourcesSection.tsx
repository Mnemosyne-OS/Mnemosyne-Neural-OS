// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultSourcesSection — the folders this vault reads, and what it is doing with
 * them right now.
 *
 * This is the action a vault exists for: an empty vault stays empty until a
 * source is attached to it. It used to live in a tab called "Detail" on the Pad
 * (with add/remove) and in a card called "DocWatch" in Settings (with rescan and
 * the live feed) — neither surface had both halves, and the name of the tab
 * promised metadata rather than the one thing you came to do.
 *
 * @module components/vault/VaultSourcesSection
 */
import { useEffect, useRef, useState } from 'react';
import { FileText, Pencil, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { useDocWatch } from '../../hooks/useDocWatch';
import { useIngestQueue } from '../../hooks/useIngestQueue';
import { getSpineColor } from '../../lib/spineColors';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { GlyphFolder } from '../ui/Glyphs';
import ConfigureDocWatchModal from '../settings/pages/ConfigureDocWatchModal';
import IngestedDocumentsPanel from './IngestedDocumentsPanel';
import RepoReclassifyCard from './repoTriage/RepoReclassifyCard';
import type { PanelVaultManifest, VaultWatchTarget } from './vaultPanelTypes';

/**
 * How long the screen waits for a folder to be forgotten. From here it is one
 * delete by path prefix in the vault's database, and a large folder can take
 * longer than the 15 s default. The figure is chosen, not measured. It bounds
 * the wait only (rule 9): main finishes the purge either way.
 */
const PURGE_TIMEOUT_MS = 120_000;

/** Extensions offered when attaching a brand-new folder. */
const DEFAULT_EXTENSIONS = '.md,.txt,.pdf,.docx,.xlsx,.pptx,.odt,.ts,.tsx,.py,.json,.yaml';

const EVENT_COLORS: Record<string, string> = {
  detected:  'hsla(210,70%,65%,1)',
  skipped:   'hsla(40,60%,55%,0.7)',
  embedding: 'hsla(270,70%,65%,1)',
  ingested:  'hsla(160,60%,55%,1)',
  deleted:   'hsla(10,60%,55%,0.8)',
  error:     'hsla(0,70%,55%,1)',
};

interface TargetRowProps {
  target: VaultWatchTarget;
  onRemove: (path: string) => void;
  onEdit: (path: string) => void;
  /** Open the list of files this folder actually put into memory. */
  onBrowse: (path: string) => void;
  /** The 320 px Pad: icon buttons. Settings: buttons with their words. */
  dense: boolean;
}

/** Last path segment of a watched folder — the human-scale name of a row. */
function folderName(targetPath: string): string {
  const parts = targetPath.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || targetPath;
}

/**
 * A folder in the one spelling main's count and purge compare (core-engine
 * `comparableFolder`, behind `buildFilePathPrefixMatch`): forward slashes, no
 * repeated or trailing separator, case folded. Main folds case on Windows and
 * macOS only. Folding it everywhere here can only call two Linux folders that
 * differ by case nested, which withholds a purge and never widens one.
 */
function comparableFolder(folderPath: string): string {
  return folderPath.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '').toLowerCase();
}

/**
 * Whether the memory of `removed` is also the memory of another folder this
 * vault watches: one inside the other, either way, or the same folder spelled
 * twice. Main counts and forgets by path prefix, so the count of a folder that
 * holds a watched sub-folder includes the sub-folder's files, and the count of
 * a folder inside a watched one is part of the parent's memory: forgetting it
 * would erase files a folder still watched put in the vault (finding 3,
 * 2026-11-14). A paused folder counts: it stays a source of the vault.
 * Since the main-side pass (doc 169 §11.7) main counts and forgets a folder's
 * own files only, so a caller that skipped this check would no longer take the
 * other folder's memory; the receipt still offers nothing here, because the
 * count of « its own » files would read as the folder's whole memory.
 */
function sharesFilesWithAnotherTarget(removed: string, targets: VaultWatchTarget[]): boolean {
  const gone = comparableFolder(removed);
  return targets.some(target => {
    if (target.path === removed) return false;
    const other = comparableFolder(target.path);
    return other === gone || other.startsWith(`${gone}/`) || gone.startsWith(`${other}/`);
  });
}

/**
 * One watched folder: state dot, its name, its spine chip, and three actions,
 * Documents, Edit, Remove.
 *
 * 2026-11-14 (audit VLT-08): the actions were three 11 px grey glyphs (☰ ✎ ×)
 * with no word, the × acting at once. In Settings they are buttons with their
 * word (the word is the start of each accessible name, « Remove » of « Remove
 * source »); the Pad keeps icons, at a size a finger can hit. The row names the
 * folder first, its full path under it.
 */
function TargetRow({ target, onRemove, onEdit, onBrowse, dense }: TargetRowProps) {
  const { t } = useI18n();
  const spineColor = target.customSpine ? getSpineColor(target.customSpine) : '';
  const action = (danger = false): React.CSSProperties => (dense
    ? {
        background: 'none', border: 'none', cursor: 'pointer', flexShrink: 0,
        color: danger ? 'var(--accent-danger-text)' : 'var(--text-secondary)',
        fontSize: '12px', padding: '2px 4px', lineHeight: 1, minWidth: 20, minHeight: 20,
      }
    : {
        display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0, cursor: 'pointer',
        padding: '4px 9px', borderRadius: 7, fontSize: '12px', lineHeight: 1.2,
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
        color: danger ? 'var(--accent-danger-text)' : 'var(--text-secondary)',
      });
  // The three actions. In the Pad they end the folder's own line; in Settings
  // they get a line of their own under the path, so a narrow card never
  // strands one of them on a line by itself.
  const actions = (
    <>
      {/* The one screen that says WHAT this folder put in memory. Without it
          a target shows a green dot and a counter, and the only way to check
          a file arrived was to ask the chat about it. */}
      <button
        onClick={() => onBrowse(target.path)}
        title={t('ingestedDocs.browseTitle')}
        aria-label={t('ingestedDocs.browseTitle')}
        style={action()}
      >{dense ? '☰' : <><FileText size={13} aria-hidden />{t('vaultPanel.sourceDocs')}</>}</button>
      <button
        onClick={() => onEdit(target.path)}
        title={t('vaultWidget.editSource')}
        aria-label={t('vaultWidget.editSource')}
        style={action()}
      >{dense ? '✎' : <><Pencil size={13} aria-hidden />{t('vaultPanel.sourceEdit')}</>}</button>
      <button
        onClick={() => onRemove(target.path)}
        title={t('vaultWidget.removeSource')}
        aria-label={t('vaultWidget.removeSource')}
        style={action(true)}
      >{dense ? '×' : <><X size={13} aria-hidden />{t('vaultPanel.sourceRemove')}</>}</button>
    </>
  );
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: dense ? '4px' : '5px',
      padding: dense ? '6px 8px' : '9px 10px', borderRadius: '8px',
      background: 'var(--bg-void)', marginBottom: '6px',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span style={{
          width: '7px', height: '7px', borderRadius: '50%', flexShrink: 0,
          background: target.enabled ? 'var(--accent-success-text)' : 'var(--text-muted)',
        }} />
        <span
          style={{
            color: 'var(--text-primary)', flex: 1, minWidth: 0,
            fontSize: dense ? '11px' : '13px', fontWeight: 500,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
          title={target.path}
        >
          {dense ? target.path : folderName(target.path)}
        </span>
        {target.customSpine && (
          <span style={{
            fontSize: dense ? '9px' : '11px', fontWeight: 600, padding: '1px 6px', borderRadius: '8px',
            border: `1px solid ${spineColor}`,
            color: spineColor, flexShrink: 0,
          }}>
            {target.customSpine}
          </span>
        )}
        {dense && actions}
      </div>
      {!dense && (
        <div style={{
          fontSize: '11px', color: 'var(--text-muted)', paddingLeft: '15px',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }} title={target.path}>
          {target.path}
        </div>
      )}
      {target.description && (
        <div style={{
          fontSize: dense ? '9.5px' : '11px', color: 'var(--text-muted)', paddingLeft: dense ? '11px' : '15px',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {target.description}
        </div>
      )}
      {!dense && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', paddingLeft: '15px', paddingTop: '2px' }}>
          {actions}
        </div>
      )}
    </div>
  );
}

/**
 * [QUEUE] One folder's position in the sequential ingest line: the active
 * folder shows x/y progress, the waiting ones show their size and cumulative
 * ETA — the answer to "is it frozen?" is "no, it's third in line".
 */
function QueueRow({ entry, etaText }: { entry: IngestQueueEntry; etaText: (s: number | null) => string | null }) {
  const { t } = useI18n();
  const active = entry.status === 'active';
  const color = active ? 'hsla(270,70%,65%,1)' : 'var(--text-muted)';
  const pct = entry.fileCount > 0 ? Math.round((entry.processed / entry.fileCount) * 100) : 0;
  const eta = etaText(entry.etaSeconds);
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', gap: '3px',
      padding: '5px 8px', borderRadius: '6px', background: 'var(--bg-void)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
        <span style={{
          width: '5px', height: '5px', borderRadius: '50%', flexShrink: 0,
          background: active ? 'hsla(270,70%,65%,1)' : 'var(--text-muted)',
          boxShadow: active ? '0 0 4px hsla(270,70%,65%,0.6)' : 'none',
          animation: active ? 'pulse 1s ease-in-out infinite' : 'none',
        }} />
        <span
          style={{
            fontSize: '10px', flex: 1, color: active ? 'var(--text-secondary)' : 'var(--text-muted)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
          title={entry.targetPath}
        >
          {folderName(entry.targetPath)}
        </span>
        <span style={{ fontSize: '9px', color, flexShrink: 0 }}>
          {active
            ? t('ingestQueue.progress').replace('{x}', String(entry.processed)).replace('{y}', String(entry.fileCount))
            : t('ingestQueue.waitingFiles').replace('{count}', String(entry.fileCount))}
        </span>
        {eta && (
          <span style={{ fontSize: '9px', color: 'var(--text-muted)', flexShrink: 0 }}>
            {t('ingestQueue.eta').replace('{eta}', eta)}
          </span>
        )}
      </div>
      {active && (
        <div style={{ height: '2px', borderRadius: '1px', background: 'var(--border-subtle)', overflow: 'hidden' }}>
          <div style={{
            height: '100%', width: `${pct}%`, borderRadius: '1px',
            background: 'hsla(270,70%,65%,0.8)', transition: 'width 400ms ease',
          }} />
        </div>
      )}
    </div>
  );
}

interface VaultSourcesSectionProps {
  vault: PanelVaultManifest;
  onRefresh: () => void;
  /** Narrow host (the Pad's slide-over): drop the live feed to its last rows. */
  dense?: boolean;
}

/**
 * Renders the watched-folder list, the attach action, the rescan, and the live
 * ingestion feed for one vault.
 */
export default function VaultSourcesSection({ vault, onRefresh, dense = false }: VaultSourcesSectionProps) {
  const { t } = useI18n();
  const { events, isActive } = useDocWatch({ vaultId: vault.id, maxEvents: dense ? 6 : 8 });
  const queue = useIngestQueue(vault.id);
  const [configPath, setConfigPath] = useState<string | null>(null);
  /** The watched folder whose ingested documents are being browsed. */
  const [browsePath, setBrowsePath] = useState<string | null>(null);
  const [rescanning, setRescanning] = useState(false);
  const [rescanMsg, setRescanMsg]   = useState<{ ok: boolean; text: string } | null>(null);
  /** The receipt's self-clear timer — cancelled on unmount so a closed panel
   *  never calls setState on a tree that is gone. */
  const rescanMsgTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (rescanMsgTimer.current) clearTimeout(rescanMsgTimer.current);
  }, []);

  // Same rendering rule as IngestWavePrompt / WatchedFoldersPanel.
  const etaText = (seconds: number | null): string | null => {
    if (seconds === null) return null;
    return seconds >= 90
      ? t('ingestWave.etaMin').replace('{n}', String(Math.round(seconds / 60)))
      : t('ingestWave.etaSec').replace('{n}', String(seconds));
  };

  /**
   * Rescan purges the vault's file memory and reads every folder again: the
   * memory of a file deleted from the disk does not come back. It ran at the
   * first click (audit VLT-09) while « Rebuild all », the same act on every
   * vault, asks first. Now two clicks, the second within 4 s, as « Empty ».
   */
  const [confirmingRescan, setConfirmingRescan] = useState(false);
  const rescanArmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (rescanArmTimer.current) clearTimeout(rescanArmTimer.current);
  }, []);
  function onRescanClick() {
    if (rescanning) return;
    if (!confirmingRescan) {
      setConfirmingRescan(true);
      if (rescanArmTimer.current) clearTimeout(rescanArmTimer.current);
      rescanArmTimer.current = setTimeout(() => setConfirmingRescan(false), 4000);
      return;
    }
    if (rescanArmTimer.current) clearTimeout(rescanArmTimer.current);
    setConfirmingRescan(false);
    void rescan();
  }

  async function rescan() {
    if (rescanning) return;
    setRescanning(true); setRescanMsg(null);
    try {
      const res = await window.mnemo.vault.rescan(vault.id);
      setRescanMsg(res?.success
        ? { ok: true,  text: t('vaultManager.rescanMsgSuccess').replace('{count}', String(res.purgedChronicles ?? 0)) }
        : { ok: false, text: t('vaultManager.rescanMsgError').replace('{error}', res?.error ?? '') });
    } catch (e) {
      setRescanMsg({ ok: false, text: t('vaultManager.rescanMsgError').replace('{error}', String(e)) });
    } finally {
      setRescanning(false);
      // The message is a receipt, not a state — it must not sit on screen forever.
      if (rescanMsgTimer.current) clearTimeout(rescanMsgTimer.current);
      rescanMsgTimer.current = setTimeout(() => setRescanMsg(null), 5000);
    }
  }

  /**
   * What happened to the folder just removed: removing stops the watch, it
   * does NOT forget what the folder already put in the vault (audit VLT-08:
   * the screen never said so). The receipt says how many memories stay, and
   * offers to forget them, behind a second click.
   */
  const [removal, setRemoval] = useState<Removal | null>(null);
  // A receipt on screen belongs to its vault. The receipt of a removal still in
  // flight lands nowhere: both hosts key the panel by vault id, so the section
  // that started it is gone once another vault opens.
  useEffect(() => { setRemoval(null); }, [vault.id]);
  /** « Forget N memories? » disarms after 4 s, as every two-click gesture here. */
  const forgetArmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (forgetArmTimer.current) clearTimeout(forgetArmTimer.current);
  }, []);
  /**
   * Set while the purge runs. The ref answers a second click before React has
   * drawn the disabled button; the state draws it.
   */
  const forgettingRef = useRef(false);
  const [forgetting, setForgetting] = useState(false);

  async function removeTarget(path: string) {
    setRemoval(null);
    // Read from the list the person saw, before the removal changes it.
    const shared = sharesFilesWithAnotherTarget(path, vault.docWatchTargets);
    try {
      const res = await withIpcTimeout(window.mnemo.vault.removeDocWatch(vault.absolutePath, path), 'vault.removeDocWatch');
      // Rule 8: a refusal comes back as `success: false`, never as a throw.
      if (res && res.success === false) {
        console.error('[VaultSources] removeDocWatch refused:', res.error);
        setRemoval({ path, state: 'failed', error: res.error || 'REFUSED' });
        return;
      }
      onRefresh();
      // Nested with a folder still watched: its count would include the other
      // folder's files, and « Forget them » would erase them. Neither is offered.
      if (shared) {
        setRemoval({ path, state: 'shared' });
        return;
      }
      // Counted, not removed: dryRun only reads how many memories stay.
      let remaining: number | null = null;
      try {
        const count = await withIpcTimeout(window.mnemo.vault.purgeFolderMemory(vault.id, path, { dryRun: true }), 'vault.purgeFolderMemory (count)');
        if (count?.success) remaining = count.data?.count ?? null;
        else console.warn('[VaultSources] could not count the folder\'s memories:', count?.error);
      } catch (err) {
        console.warn('[VaultSources] could not count the folder\'s memories:', err);
      }
      setRemoval({ path, state: 'done', remaining });
    } catch (err) {
      console.error('[VaultSources] removeDocWatch failed:', err);
      setRemoval({ path, state: 'failed', error: (err instanceof Error ? err.message : String(err)) || 'ERROR' });
    }
  }

  /** The second gesture: forget what the removed folder had put in the vault. */
  async function forgetRemoved() {
    if (!removal || (removal.state !== 'done' && removal.state !== 'confirm-forget')) return;
    if (removal.state === 'done') {
      if (!removal.remaining) return;
      setRemoval({ path: removal.path, state: 'confirm-forget', remaining: removal.remaining });
      if (forgetArmTimer.current) clearTimeout(forgetArmTimer.current);
      forgetArmTimer.current = setTimeout(() => {
        setRemoval(r => (r && r.state === 'confirm-forget' ? { path: r.path, state: 'done', remaining: r.remaining } : r));
      }, 4000);
      return;
    }
    // One purge at a time: a double click on the confirmation sent two, and the
    // second, finding nothing left, could end the receipt on « 0 forgotten ».
    if (forgettingRef.current) return;
    forgettingRef.current = true;
    setForgetting(true);
    if (forgetArmTimer.current) clearTimeout(forgetArmTimer.current);
    const { path } = removal;
    const call = window.mnemo.vault.purgeFolderMemory(vault.id, path);
    try {
      const res = await withIpcTimeout(call, 'vault.purgeFolderMemory', PURGE_TIMEOUT_MS);
      if (!res?.success) {
        console.error('[VaultSources] purgeFolderMemory refused:', res?.error);
        setRemoval({ path, state: 'forget-failed', error: res?.error || 'REFUSED' });
        return;
      }
      setRemoval({ path, state: 'forgotten', purged: res.data?.purged ?? 0 });
      onRefresh();
    } catch (err) {
      console.error('[VaultSources] purgeFolderMemory failed:', err);
      setRemoval({ path, state: 'forget-failed', error: (err instanceof Error ? err.message : String(err)) || 'ERROR' });
      // The wait gave up, main did not: when its answer comes and says the
      // memories are gone, the receipt says so and the list is read again. Only
      // while this row still shows the failure (the person may have moved on).
      call.then(late => {
        if (!late?.success) return;
        setRemoval(cur => (cur && cur.path === path && cur.state === 'forget-failed'
          ? { path, state: 'forgotten', purged: late.data?.purged ?? 0 } : cur));
        onRefresh();
      }).catch(() => { /* the call itself failed: reported just above */ });
    } finally {
      forgettingRef.current = false;
      setForgetting(false);
    }
  }

  async function pickFolder() {
    try {
      const picked = await window.mnemo.dialog.selectFolder();
      if (picked) setConfigPath(picked);
    } catch (err) {
      console.error('[VaultSources] folder picker failed:', err);
    }
  }

  // The header line below reads as a source row (folder glyph + path), so it must
  // never share the screen with the "no source configured" sentence — and with
  // nothing watched, a rescan has nothing to walk anyway.
  const hasSources = vault.docWatchTargets.length > 0;

  const view: SourcesView = {
    t, dense, vault, isActive, onRescanClick, rescanning, confirmingRescan, forgetRemoved, forgetting, setRemoval,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {/* Header: the vault's own folder, live indicator, rescan */}
      {hasSources && sourcesHeader(view)}

      {rescanMsg && rescanReceipt(dense, rescanMsg)}

      {/* The list — or the sentence that explains why there is none */}
      {hasSources ? (
        <div>
          {vault.docWatchTargets.map(target => (
            <TargetRow
              key={target.path} target={target} dense={dense}
              onRemove={removeTarget} onEdit={setConfigPath} onBrowse={setBrowsePath}
            />
          ))}
          {/* [RECLASSIFY] Doc 204 §8: a repo ingested whole can still be split. */}
          <RepoReclassifyCard
            vault={vault}
            onDone={notice => {
              setRescanMsg({ ok: true, text: notice });
              if (rescanMsgTimer.current) clearTimeout(rescanMsgTimer.current);
              rescanMsgTimer.current = setTimeout(() => setRescanMsg(null), 8000);
              onRefresh();
            }}
          />
        </div>
      ) : (
        <div style={{ fontSize: dense ? '10.5px' : '12px', lineHeight: 1.5, color: 'var(--text-muted)' }}>
          {t('vaultManager.docwatchEmpty')}
        </div>
      )}

      {/* What became of the folder just removed, and what stays in the vault. */}
      {removal && removalReceipt(view, removal)}

      <button
        onClick={pickFolder}
        style={{
          display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
          padding: '6px 8px', borderRadius: '7px',
          background: 'var(--bg-void)', border: '1px dashed var(--border-subtle)',
          cursor: 'pointer', color: 'var(--text-secondary)', fontSize: dense ? '11px' : '12.5px',
          transition: 'border-color 160ms, color 160ms',
        }}
        onMouseEnter={e => {
          e.currentTarget.style.borderColor = 'var(--border-active, var(--text-muted))';
          e.currentTarget.style.color = 'var(--text-secondary)';
        }}
        onMouseLeave={e => {
          e.currentTarget.style.borderColor = 'var(--border-subtle)';
          e.currentTarget.style.color = 'var(--text-muted)';
        }}
      >
        <GlyphFolder size={12} />
        <span>{t('vaultWidget.addWatchFolder')}</span>
      </button>

      {/* [QUEUE] The ingest line — this vault's folders waiting for / holding
          the one global execution slot. Hidden while the line is empty. */}
      {queue.length > 0 && queueBlock(t, dense, queue, etaText)}

      {/* Live feed — what the pipeline is doing with those folders right now */}
      {events.length > 0 && liveFeed(t, dense, events)}

      {browsePath && (
        <IngestedDocumentsPanel
          vaultId={vault.id}
          vaultName={vault.displayName}
          targetPath={browsePath}
          onClose={() => setBrowsePath(null)}
        />
      )}

      {configPath && (
        <ConfigureDocWatchModal
          vault={vault}
          initialPath={configPath}
          initialExtensions={DEFAULT_EXTENSIONS}
          onClose={() => setConfigPath(null)}
          onSuccess={() => { setConfigPath(null); onRefresh(); }}
        />
      )}
    </div>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** What became of the folder just removed (the receipt under the list). */
type Removal =
  | { path: string; state: 'done'; remaining: number | null }
  | { path: string; state: 'confirm-forget'; remaining: number }
  | { path: string; state: 'forgotten'; purged: number }
  | { path: string; state: 'failed'; error: string }
  | { path: string; state: 'forget-failed'; error: string }
  // Nested with another watched folder: no count, nothing to forget from here.
  | { path: string; state: 'shared' };

/** What the header and the removal receipt read. */
interface SourcesView {
  t: Translate;
  dense: boolean;
  vault: PanelVaultManifest;
  isActive: boolean;
  onRescanClick: () => void;
  rescanning: boolean;
  confirmingRescan: boolean;
  forgetRemoved: () => Promise<void>;
  forgetting: boolean;
  setRemoval: (v: Removal | null) => void;
}

/** Header: the vault's own folder, live indicator, rescan. */
function sourcesHeader(view: SourcesView): JSX.Element {
  const { t, dense, vault, isActive, onRescanClick, rescanning, confirmingRescan } = view;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
      <div
        style={{
          flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '6px',
          fontSize: dense ? '10px' : '12px', color: 'var(--text-muted)',
        }}
        title={vault.absolutePath}
      >
        <GlyphFolder size={11} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {vault.absolutePath}
        </span>
      </div>
      {isActive && (
        <span style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
          <span style={{
            width: '6px', height: '6px', borderRadius: '50%',
            background: 'var(--accent-success-text)',
            animation: 'pulse 1s ease-in-out infinite',
          }} />
          <span style={{ fontSize: dense ? '10px' : '12px', color: 'var(--accent-success-text)' }}>{t('vaultManager.inProgress')}</span>
        </span>
      )}
      <button
        onClick={onRescanClick}
        disabled={rescanning}
        title={t('vaultManager.rescanTooltip')}
        style={{
          padding: dense ? '3px 9px' : '5px 11px', borderRadius: '7px', flexShrink: 0,
          cursor: rescanning ? 'wait' : 'pointer', fontSize: dense ? '10px' : '12px',
          background: confirmingRescan ? 'var(--accent-danger-bg)' : 'var(--bg-void)',
          border: `1px solid ${confirmingRescan ? 'var(--accent-danger-text)' : 'var(--border-subtle)'}`,
          color: confirmingRescan ? 'var(--accent-danger-text)' : 'var(--text-secondary)',
          transition: 'color 140ms, border-color 140ms, background 140ms',
        }}
      >
        {rescanning
          ? t('vaultManager.rescanning')
          : confirmingRescan ? t('vaultManager.rescanConfirm') : `⟲ ${t('vaultManager.rescanLabel')}`}
      </button>
    </div>
  );
}

/** The rescan's receipt (or the reclassify notice). */
function rescanReceipt(dense: boolean, rescanMsg: { ok: boolean; text: string }): JSX.Element {
  return (
    <div style={{
      padding: '5px 9px', borderRadius: '7px', fontSize: dense ? '10px' : '12px', lineHeight: 1.4,
      background: rescanMsg.ok ? 'var(--accent-success-bg)' : 'var(--accent-danger-bg, rgba(220,80,80,0.08))',
      border: `1px solid ${rescanMsg.ok ? 'var(--accent-success-border)' : 'var(--accent-danger-border, rgba(220,80,80,0.25))'}`,
      color: rescanMsg.ok ? 'var(--accent-success-text)' : 'var(--accent-danger-text, hsla(0,70%,68%,1))',
    }}>
      {rescanMsg.text}
    </div>
  );
}

/** The receipt's sentence: what became of the folder, and what stays in the vault. */
function removalText(t: Translate, removal: Removal): JSX.Element {
  return (
    <>
      {removal.state === 'failed' && t('vaultPanel.sourceRemoveFailed', { name: folderName(removal.path), error: removal.error })}
      {removal.state === 'forget-failed' && t('vaultPanel.sourceForgetFailed', { error: removal.error })}
      {/* One memory has its own sentences: « Ses 1 souvenirs » read wrong. */}
      {removal.state === 'forgotten' && (removal.purged === 1
        ? t('vaultPanel.sourceForgottenOne')
        : t('vaultPanel.sourceForgotten', { count: removal.purged }))}
      {removal.state === 'shared' && t('vaultPanel.sourceRemovedShared', { name: folderName(removal.path) })}
      {(removal.state === 'done' || removal.state === 'confirm-forget') && (
        removal.remaining === 1
          ? t('vaultPanel.sourceRemovedKeptOne', { name: folderName(removal.path) })
          : removal.remaining
            ? t('vaultPanel.sourceRemovedKept', { name: folderName(removal.path), count: removal.remaining })
            : t('vaultPanel.sourceRemoved', { name: folderName(removal.path) })
      )}
    </>
  );
}

/** « Forget them », then its confirmation. */
function forgetButton(view: SourcesView, removal: Removal & { remaining: number | null }): JSX.Element {
  const { t, dense, forgetRemoved, forgetting } = view;
  return (
    <button
      onClick={() => { void forgetRemoved(); }}
      disabled={forgetting}
      style={{
        padding: '4px 10px', borderRadius: 7, cursor: forgetting ? 'wait' : 'pointer', flexShrink: 0,
        fontSize: dense ? '10.5px' : '12px',
        background: removal.state === 'confirm-forget' ? 'var(--accent-danger-bg)' : 'transparent',
        border: `1px solid ${removal.state === 'confirm-forget' ? 'var(--accent-danger-text)' : 'var(--border-subtle)'}`,
        color: removal.state === 'confirm-forget' ? 'var(--accent-danger-text)' : 'var(--text-secondary)',
      }}
    >
      {removal.state === 'confirm-forget'
        ? (removal.remaining === 1
          ? t('vaultPanel.sourceForgetConfirmOne')
          : t('vaultPanel.sourceForgetConfirm', { count: removal.remaining }))
        : (removal.remaining === 1 ? t('vaultPanel.sourceForgetOne') : t('vaultPanel.sourceForget'))}
    </button>
  );
}

/** What became of the folder just removed, and what stays in the vault. */
function removalReceipt(view: SourcesView, removal: Removal): JSX.Element {
  const { t, dense, setRemoval } = view;
  return (
    <div
      role={removal.state === 'failed' || removal.state === 'forget-failed' ? 'alert' : 'status'}
      data-testid="source-removal"
      style={{
        display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
        padding: '7px 10px', borderRadius: 8, fontSize: dense ? '10.5px' : '12px', lineHeight: 1.45,
        background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
        color: removal.state === 'failed' || removal.state === 'forget-failed'
          ? 'var(--accent-danger-text)' : 'var(--text-secondary)',
      }}
    >
      <span style={{ flex: 1, minWidth: 160 }}>
        {removalText(t, removal)}
      </span>
      {(removal.state === 'done' || removal.state === 'confirm-forget') && !!removal.remaining && forgetButton(view, removal)}
      <button
        onClick={() => setRemoval(null)}
        aria-label={t('widget.close')}
        style={{
          background: 'none', border: 'none', cursor: 'pointer', padding: 2,
          color: 'var(--text-muted)', display: 'inline-flex', flexShrink: 0,
        }}
      ><X size={13} aria-hidden /></button>
    </div>
  );
}

/**
 * [QUEUE] The ingest line — this vault's folders waiting for / holding
 * the one global execution slot.
 */
function queueBlock(
  t: Translate,
  dense: boolean,
  queue: IngestQueueEntry[],
  etaText: (s: number | null) => string | null,
): JSX.Element {
  return (
    <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '8px' }}>
      <div style={{
        fontSize: dense ? '10.5px' : '12px', fontWeight: 600, color: 'var(--text-secondary)',
        marginBottom: '6px',
      }}>
        {t('ingestQueue.title')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
        {queue.map(entry => (
          <QueueRow key={`${entry.vaultId}::${entry.targetPath}`} entry={entry} etaText={etaText} />
        ))}
      </div>
    </div>
  );
}

/** Live feed — what the pipeline is doing with those folders right now. */
function liveFeed(t: Translate, dense: boolean, events: ReturnType<typeof useDocWatch>['events']): JSX.Element {
  return (
    <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '8px' }}>
      <div style={{
        fontSize: dense ? '10.5px' : '12px', fontWeight: 600, color: 'var(--text-secondary)',
        marginBottom: '6px',
      }}>
        {t('vaultManager.recentActivity')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', maxHeight: '150px', overflowY: 'auto' }}>
        {events.map((evt, i) => (
          <div key={`${evt.timestamp}-${i}`} style={{
            display: 'flex', flexDirection: 'column', gap: '2px',
            padding: '4px 7px', borderRadius: '6px', background: 'var(--bg-void)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
              <span style={{
                fontSize: '10px', flex: 1, overflow: 'hidden',
                textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                color: EVENT_COLORS[evt.type] ?? 'var(--text-secondary)',
              }}>
                {evt.fileName}
              </span>
              {evt.vectorDim && (
                <span style={{ fontSize: '9px', color: 'var(--text-muted)', flexShrink: 0 }}>
                  {evt.vectorDim}D
                </span>
              )}
              <span style={{ fontSize: '9px', color: 'var(--text-muted)', flexShrink: 0 }}>
                {new Date(evt.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            {/* A failed ingestion says why, or it reads as a file that was simply
                never seen — the difference the user needs to act on. */}
            {evt.type === 'error' && evt.message && (
              <span style={{
                fontSize: '9px', color: EVENT_COLORS.error, paddingLeft: '2px',
                whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: 1.35,
              }}>
                {evt.message}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
