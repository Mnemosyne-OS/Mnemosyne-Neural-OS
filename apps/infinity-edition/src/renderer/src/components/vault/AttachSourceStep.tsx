// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AttachSourceStep — the step right after a vault is born: point it at a folder.
 *
 * A vault created from either host used to close on "Create" and leave the user
 * in front of an EMPTY vault, with no hint that nothing happens until a source
 * is attached — the one gesture a vault exists for lived three clicks away, in a
 * panel you had to know about. Asking here is the moment the intent is still in
 * the user's hands: pick a folder and the DocWatch engine hot-wires on save, so
 * reading and vectorising start now rather than at the next launch.
 *
 * "Later" is a first-class answer, not a dismissal: the same attach flow stays
 * in the vault's Sources section, and this screen never attaches anything the
 * person did not pick.
 *
 * A picked folder is ATTACHED at once (2026-11-10), with the defaults the
 * configure modal would save untouched: its extensions (images added when image
 * memory is on), depth 3, no standing auto-approve rule. The modal used to open
 * on top and save only on its own button; closing it any other way left the
 * vault watching nothing, without a word — the folder had to be given twice.
 * The modal stays one click away (« Set it up first ») for extensions, spine
 * and the doc-79 policy, and everything stays editable in the vault's Sources.
 * A git repository still gets the doc-204 split question before anything.
 * Closing that modal without saving says so here: nothing was added.
 *
 * @module components/vault/AttachSourceStep
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useI18n } from '../../i18n/useI18n';
import { GlyphFolder } from '../ui/Glyphs';
import ConfigureDocWatchModal from '../settings/pages/ConfigureDocWatchModal';
import { useRepoTriage } from './repoTriage/useRepoTriage';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { THEIA_IMAGE_EXT_DOTTED } from '../../lib/imageExtensions';

/** What the configure modal saves for a new folder nobody edited (keep the two alike). */
const DEFAULT_ATTACH_EXTENSIONS = ['.md', '.txt', '.pdf', '.docx', '.xlsx', '.pptx', '.odt', '.csv'];

/** The freshly created vault, as `vault:create` hands it back. */
export interface CreatedVaultRef {
  id: string;
  displayName: string;
  absolutePath: string;
  type: string;
}

interface AttachSourceStepProps {
  vault: CreatedVaultRef;
  /**
   * Called once, whichever way the step ends (attached, skipped, closed), with
   * the vault's id so the host can point at the tile it just added.
   */
  onDone: (vaultId: string) => void;
}

/**
 * Renders the post-creation "feed this vault now?" step.
 */
export default function AttachSourceStep({ vault, onDone }: AttachSourceStepProps): JSX.Element {
  const { t } = useI18n();
  const [picking, setPicking] = useState(false);
  const [pickError, setPickError] = useState<string | null>(null);
  const [configPath, setConfigPath] = useState<string | null>(null);
  const [attaching, setAttaching] = useState(false);
  // Set when the configure modal closed without saving: said, never silent.
  const [nothingAdded, setNothingAdded] = useState(false);
  const saved = useRef(false);
  const triage = useRepoTriage();
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  // The configure modal calls onSuccess() then onClose() on save, and onClose()
  // alone on cancel — one exit either way, and never two refreshes.
  const finished = useRef(false);
  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    onDone(vault.id);
  }, [onDone, vault.id]);

  /** The folder picker; null when the person closed it or it failed (said). */
  async function pick(): Promise<string | null> {
    setPicking(true);
    setPickError(null);
    setNothingAdded(false);
    try {
      return (await window.mnemo.dialog.selectFolder()) || null;
    } catch (err) {
      console.error('[AttachSourceStep] folder picker failed:', err);
      setPickError(t('vaultPanel.attachNow.pickFailed'));
      return null;
    } finally {
      if (alive.current) setPicking(false);
    }
  }

  /** « Choose a folder »: picked = attached, with the modal's own defaults. */
  async function pickAndAttach() {
    const folder = await pick();
    if (!folder) return;
    setAttaching(true);
    try {
      // Doc 204: a git repository is offered a split into sub-vaults first.
      const outcome = await triage.ask(folder, { into: { id: vault.id, absolutePath: vault.absolutePath, name: vault.displayName } });
      if (outcome.kind === 'split') { finish(); return; }
      if (outcome.kind === 'cancel') { if (alive.current) setNothingAdded(true); return; }
      const extensions = [...DEFAULT_ATTACH_EXTENSIONS];
      try {
        const theia = await withIpcTimeout(window.mnemo.theia.status(), 'theia.status');
        if (theia?.success && theia.data?.config.enabled) extensions.push(...THEIA_IMAGE_EXT_DOTTED);
      } catch (err) {
        // Images stay out, as in the modal when the status cannot be read.
        console.warn('[AttachSourceStep] image memory status unavailable:', err);
      }
      const res = await withIpcTimeout(
        window.mnemo.vault.setDocWatch(vault.absolutePath, { path: folder, extensions, depth: 3, enabled: true, lastSyncAt: null }),
        'vault.setDocWatch',
      );
      if (res?.success) { finish(); return; }
      if (!alive.current) return;
      if (res?.error === 'TARGET_OVERLAP') {
        const overlapPath = (res as { overlapPath?: string }).overlapPath ?? '';
        setPickError(t('vaultManager.docwatchModal.overlapError').replace('{path}', overlapPath));
      } else {
        setPickError(res?.error || t('vaultManager.docwatchModal.saveError'));
      }
    } catch (err) {
      console.error('[AttachSourceStep] attach failed:', err);
      if (alive.current) setPickError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setAttaching(false);
    }
  }

  /** « Set it up first »: the full configure modal, for extensions, spine, policy. */
  async function pickAndConfigure() {
    const folder = await pick();
    if (folder) { saved.current = false; setConfigPath(folder); }
  }

  // ConfigureDocWatchModal is a full-screen overlay of its own (zIndex 350), so
  // it REPLACES this one rather than stacking under our backdrop at 9999.
  if (configPath) {
    return (
      <ConfigureDocWatchModal
        vault={{
          id: vault.id,
          displayName: vault.displayName,
          absolutePath: vault.absolutePath,
          type: vault.type,
          // Brand-new vault: no target can pre-exist, so the modal has nothing
          // to prefill from and nothing to overwrite.
          docWatchTargets: [],
        }}
        initialPath={configPath}
        freshVault
        onSuccess={() => { saved.current = true; finish(); }}
        // Closed without saving: back here, and said (the folder had to be
        // given twice, and the vault was left empty without a word).
        onClose={() => { if (saved.current) return; setConfigPath(null); setNothingAdded(true); }}
      />
    );
  }

  // PORTALED to body: on the canvas plane, a transformed ancestor turns
  // `position: fixed` into plane-relative placement (see CreateVaultModal).
  // The repo question sits BESIDE the backdrop, never inside it: a click on
  // it would bubble to the backdrop and close the step mid-question.
  return (<>{createPortal(
    <div
      onPointerDown={e => e.stopPropagation()}
      onClick={finish}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
        onClick={e => e.stopPropagation()}
        style={{
          width: '340px', padding: '20px',
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '14px',
          boxShadow: 'var(--shadow-widget)',
          display: 'flex', flexDirection: 'column', gap: '12px',
        }}
      >
        <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>
          {t('vaultPanel.attachNow.title').replace('{name}', vault.displayName)}
        </div>

        <div style={{ fontSize: '11px', lineHeight: 1.5, color: 'var(--text-muted)' }}>
          {t('vaultPanel.attachNow.body')}
        </div>

        <button
          onClick={() => void pickAndAttach()}
          disabled={picking || attaching}
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '7px',
            width: '100%', padding: '9px 10px', borderRadius: '8px',
            background: 'var(--bg-surface)', border: '1px dashed var(--border-focus)',
            cursor: picking || attaching ? 'wait' : 'pointer',
            color: 'var(--text-primary)', fontSize: '12px',
            transition: 'background 160ms, border-color 160ms',
          }}
        >
          <GlyphFolder size={12} />
          <span>{picking || attaching ? '…' : t('vaultPanel.attachNow.pick')}</span>
        </button>

        <button
          onClick={() => void pickAndConfigure()}
          disabled={picking || attaching}
          style={{
            alignSelf: 'flex-start', padding: 0, background: 'none', border: 'none',
            color: 'var(--text-muted)', fontSize: '11px', textDecoration: 'underline', cursor: 'pointer',
          }}
        >{t('vaultPanel.attachNow.configure')}</button>

        {nothingAdded && (
          <div role="status" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
            {t('vaultPanel.attachNow.nothingAdded')}
          </div>
        )}

        {pickError && (
          <div style={{
            padding: '7px 10px', borderRadius: '6px',
            background: 'rgba(220,80,80,0.1)', border: '1px solid rgba(220,80,80,0.3)',
            fontSize: '11px', color: 'rgba(220,120,120,1)',
          }}>⚠ {pickError}</div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button onClick={finish} style={{
            padding: '7px 14px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px',
            background: 'transparent', border: '1px solid var(--border-subtle)',
            color: 'var(--text-muted)',
          }}>{t('vaultPanel.attachNow.later')}</button>
        </div>
      </motion.div>
    </div>,
    document.body,
  )}{triage.modal}</>);
}
