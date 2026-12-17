// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultDangerZone — protection level, and destruction.
 *
 * Both hosts now carry this. The Pad used to hold a signpost to Settings instead
 * ("manage this vault"), on the doc-59 rule that irreversible gestures earn the
 * trip. The rule stands for CHEAP gestures; what it produced here was a panel
 * that could do everything except the two things a user goes looking for, and a
 * second panel elsewhere that had them under a different vocabulary. Tony,
 * 2026-08-13: unify. The protection is not the distance to the button — it is the
 * confirmation, and that one travels with the component: the vault's own NAME,
 * typed. A magic word proves you can copy; the name proves you know WHICH memory
 * dies.
 *
 * 2026-11-14 (field report: the delete button took far too long to find): the
 * confirmation is its own component, `VaultDeleteDialog`, so the panel can open
 * it from a button that is always in sight, at the top. This zone keeps its
 * own button, which opens the same dialog. The dialog did not change: the
 * name typed is still the protection. Both IPC calls stay in this file.
 *
 * @module components/vault/VaultDangerZone
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n/useI18n';
import { emitVaultTreeChanged } from '../../lib/vaultEvents';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { purgeRefusalText, sandboxImagesLine } from '../../lib/sandboxImagesLine';
import { GlyphLock } from '../ui/Glyphs';
import {
  PROTECTION_LEVELS,
  displayedProtection,
  type PanelVaultManifest,
  type VaultDescendant,
} from './vaultPanelTypes';

/** Sub-vaults named in the dialog before the rest is a count. */
const NAMED_DESCENDANTS = 6;

interface VaultDangerZoneProps {
  vault: PanelVaultManifest;
  onUpdate: () => void;
  onDeleted: () => void;
  dense?: boolean;
  /**
   * Opens the host's delete dialog. Given by the panel, which mounts the dialog
   * outside its folds (a folded section unmounts this zone). Absent, the zone
   * opens its own: it still works mounted alone.
   */
  onAskDelete?: () => void;
  /** The name the host shows for this vault (an app's own name for its sandbox). */
  name?: string;
  /** The sub-vaults deleted with it (see `descendantsOf`). */
  descendants?: VaultDescendant[];
}

interface VaultDeleteDialogProps {
  vault: PanelVaultManifest;
  /**
   * The name the host SHOWS for this vault, typed to confirm. An app sandbox is
   * shown under its app's name (« MnemoCRM ») while its folder is
   * `app-mnemo-crm`: asking for the folder name asked for a word the person
   * had never seen (audit VLT-15). Absent, the folder name.
   */
  name?: string;
  /**
   * The sub-vaults that go with it: `vault:delete` erases every vault under
   * the parent's folder. The dialog named the parent alone (audit VLT-05).
   */
  descendants?: VaultDescendant[];
  /** The vault no longer exists: the host drops its selection. */
  onDeleted: () => void;
  onClose: () => void;
}

/**
 * The delete confirmation: the vault's own name typed in full, the documents
 * option for a human vault, the pictures count for an app sandbox. Routes the
 * destruction by origin (see `handleDelete`).
 */
export function VaultDeleteDialog({ vault, name, descendants = [], onDeleted, onClose }: VaultDeleteDialogProps) {
  const { t } = useI18n();
  const [deleteDocs, setDeleteDocs] = useState(false);
  const [deleteInput, setDeleteInput] = useState('');
  const [deleting, setDeleting] = useState(false);
  // Rule 7: a refused deletion is SAID here, never only logged.
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // An app sandbox's pictures go to the OS trash with the purge: counted when
  // the confirmation opens, so it can say how many. undefined = not known (yet).
  const [sandboxImages, setSandboxImages] = useState<number | undefined>(undefined);
  const sandboxAppId = vault.appSandbox?.appId;
  useEffect(() => {
    if (!sandboxAppId) return;
    let alive = true;
    window.mnemo.vault.appSandboxInfo(sandboxAppId)
      .then(info => { if (alive) setSandboxImages(info?.success && info.exists ? info.images : undefined); })
      .catch(err => {
        console.warn('[VaultDangerZone] appSandboxInfo failed, images not counted:', err);
        if (alive) setSandboxImages(-1);
      });
    return () => { alive = false; };
  }, [sandboxAppId]);

  const deleteWord = name?.trim() ? name : vault.displayName;
  // Empty-name guard: a whitespace-only displayName (hand-edited manifest) would
  // otherwise arm the button with zero typing ('' === '').
  const deleteArmed = deleteWord.trim() !== ''
    && deleteInput.trim().toUpperCase() === deleteWord.trim().toUpperCase();

  // An app sandbox has no sub-vault: its route is purgeAppSandbox, by app id.
  const subs = vault.appSandbox ? [] : descendants;
  // One sub-vault has its own sentence: « et ses 1 sous-coffres » read wrong.
  const title = subs.length > 1
    ? t('vaultManager.deleteTitleWithSubs', { name: deleteWord, count: subs.length })
    : subs.length === 1
      ? t('vaultManager.deleteTitleWithOneSub', { name: deleteWord })
      : t('vaultManager.deleteTitle').replace('{name}', deleteWord);
  const namedSubs = subs.slice(0, NAMED_DESCENDANTS).map(d => d.name).join(', ')
    + (subs.length > NAMED_DESCENDANTS ? ` +${subs.length - NAMED_DESCENDANTS}` : '');

  /**
   * Destroys the vault, by the route its ORIGIN requires.
   *
   * An app sandbox goes through `purgeAppSandbox`, which re-derives the folder
   * from the appId and refuses anything that is not that app's own vault — the
   * hardened path of doc 58 §4c, and the only way to remove a DEV cartridge's
   * vault (it can never be uninstalled) or one orphaned by a rename. Everything
   * else goes through `vault:delete`, which also unmounts descendants and can
   * take the documents with it.
   *
   * Same confirmation either way. It used to be a two-step click on one side and
   * a typed name on the other, for the same irreversible act.
   */
  async function handleDelete() {
    if (!deleteArmed || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const appId = vault.appSandbox?.appId;
      const r = appId
        ? await window.mnemo.vault.purgeAppSandbox(appId)
        : await window.mnemo.vault.delete({ path: vault.absolutePath, deleteDocs });
      if (r?.success) {
        emitVaultTreeChanged({ reason: 'deleted', vaultId: vault.id });
        onDeleted();
        return;
      }
      console.error('[VaultDangerZone] delete failed:', r?.error);
      setDeleteError(r?.error ?? '');
    } catch (e) {
      console.error('[VaultDangerZone] delete error:', e);
      setDeleteError(e instanceof Error ? e.message : String(e));
    }
    setDeleting(false);
  }

  // PORTALED to body: on the canvas plane, a transformed ancestor turns
  // `position: fixed` into plane-relative placement (see CreateVaultModal).
  return createPortal(
    <div
      onPointerDown={e => e.stopPropagation()}
      onClick={() => { if (!deleting) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 10000,
        background: 'color-mix(in srgb, var(--bg-panel) 70%, transparent)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        style={{
          width: 'min(460px, 92vw)', padding: '24px', borderRadius: '16px',
          background: 'var(--bg-panel)',
          border: '1px solid var(--accent-danger-border)',
          boxShadow: 'var(--shadow-widget)',
          display: 'flex', flexDirection: 'column', gap: '16px',
        }}
      >
        <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 500, color: 'var(--text-primary)' }}>
          {title}
        </h3>

        {subs.length > 0 && (
          <p data-testid="delete-descendants" style={{ margin: 0, fontSize: '13px', color: 'var(--text-primary)', lineHeight: 1.55 }}>
            {t('vaultManager.deleteSubsList', { names: namedSubs })}
          </p>
        )}

        <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          ⚠ {t('vaultManager.deleteMemoryWarn')}
        </p>

        {sandboxImagesLine(t, sandboxImages) && (
          <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            {sandboxImagesLine(t, sandboxImages)}
          </p>
        )}

        {/* An app sandbox has no documents to keep or delete: its chronicles
            were written by the app, and its pictures go to the trash (the
            line above), so the option would be a checkbox over nothing. */}
        {!vault.appSandbox && (
        <button
          onClick={() => setDeleteDocs(d => !d)}
          style={{
            display: 'flex', alignItems: 'flex-start', gap: '10px',
            padding: '10px 12px', borderRadius: '8px', cursor: 'pointer', textAlign: 'left',
            background: deleteDocs ? 'var(--accent-danger-bg)' : 'var(--bg-void)',
            border: `1px solid ${deleteDocs ? 'var(--accent-danger-border)' : 'var(--border-subtle)'}`,
          }}
        >
          <span style={{
            flexShrink: 0, width: '16px', height: '16px', borderRadius: '4px', marginTop: '1px',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px',
            background: deleteDocs ? 'var(--accent-danger-text)' : 'transparent',
            border: `1.5px solid ${deleteDocs ? 'var(--accent-danger-text)' : 'var(--border-focus)'}`,
            color: 'var(--text-on-accent)',
          }}>{deleteDocs ? '✓' : ''}</span>
          <span style={{
            fontSize: '12px', lineHeight: 1.5,
            color: deleteDocs ? 'var(--accent-danger-text)' : 'var(--text-secondary)',
          }}>
            {t('vaultManager.deleteDocsOption')}
          </span>
        </button>
        )}
        {!vault.appSandbox && (
          <p style={{ margin: '-6px 0 0', fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {deleteDocs ? t('vaultManager.deleteDocsYes') : t('vaultManager.deleteDocsNo')}
          </p>
        )}
        {/* Which folder goes: the box said « the folder », never which one. */}
        {!vault.appSandbox && deleteDocs && (
          <p data-testid="delete-docs-path" style={{
            margin: '-4px 0 0', fontSize: '12px', color: 'var(--accent-danger-text)', lineHeight: 1.5,
            wordBreak: 'break-all',
          }}>
            {t('vaultManager.deleteDocsPath', { path: vault.absolutePath })}
          </p>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '7px' }}>
          <label style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
            {t('vaultManager.deleteConfirmLabel')}{' '}
            <span style={{
              fontFamily: 'monospace', fontWeight: 700, letterSpacing: '0.08em',
              color: 'var(--accent-danger-text)',
            }}>{deleteWord}</span>
          </label>
          <input
            value={deleteInput}
            onChange={e => setDeleteInput(e.target.value)}
            disabled={deleting}
            spellCheck={false}
            autoComplete="off"
            autoFocus
            placeholder={deleteWord}
            style={{
              width: '100%', maxWidth: '280px', background: 'var(--bg-void)',
              border: `1px solid ${deleteArmed ? 'var(--accent-danger-border)' : 'var(--border-subtle)'}`,
              borderRadius: '8px', padding: '9px 12px', color: 'var(--text-primary)',
              fontSize: '13px', outline: 'none', fontFamily: 'monospace', letterSpacing: '0.08em',
            }}
          />
        </div>

        {deleteError !== null && (
          <div role="alert" style={{ fontSize: '12px', lineHeight: 1.5, color: 'var(--accent-danger-text)' }}>
            {purgeRefusalText(t, deleteError ?? undefined) ?? <>{t('vaultManager.deleteFailed')}{deleteError ? ` (${deleteError})` : ''}</>}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
          <button
            onClick={onClose}
            disabled={deleting}
            style={{
              padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontSize: '13px',
              background: 'var(--bg-surface-hover)', border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {t('vaultManager.deleteCancel')}
          </button>
          <button
            onClick={handleDelete}
            disabled={!deleteArmed || deleting}
            style={{
              padding: '8px 18px', borderRadius: '8px', fontSize: '13px', fontWeight: 600,
              cursor: deleteArmed && !deleting ? 'pointer' : 'not-allowed',
              background: deleteArmed ? 'var(--accent-danger-text)' : 'var(--bg-surface)',
              border: '1px solid var(--accent-danger-border)',
              color: deleteArmed ? 'var(--text-on-accent)' : 'var(--text-muted)',
              opacity: deleting ? 0.7 : 1,
            }}
          >
            {deleting ? '…' : t('vaultManager.deleteConfirm')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Renders the protection selector and the delete button for one vault.
 */
export default function VaultDangerZone({ vault, onUpdate, onDeleted, dense = false, onAskDelete, name, descendants }: VaultDangerZoneProps) {
  const { t } = useI18n();
  const current = displayedProtection(vault.permissions?.protection);

  /** Only when no host dialog was given (`onAskDelete`): the zone mounted alone. */
  const [showDelete, setShowDelete] = useState(false);
  // Rule 7: a refused protection change is SAID here. It used to be logged
  // only, and read as done: the selector came back to the old level, silent.
  const [protectionError, setProtectionError] = useState<string | null>(null);

  // Settings text sizes in the wide host; the 320 px Pad keeps them smaller.
  const small = dense ? '10.5px' : '12px';

  async function setProtection(level: string) {
    if (level === current) return;
    setProtectionError(null);
    const call = window.mnemo.vault.updateManifest(vault.absolutePath, {
      permissions: { ...vault.permissions, protection: level },
    });
    try {
      const r = await withIpcTimeout(call, 'vault.updateManifest');
      if (r && r.success === false) {
        console.error('[VaultDangerZone] protection update refused:', r.error);
        setProtectionError(r.error ?? '');
        return;
      }
      emitVaultTreeChanged({ reason: 'protection', vaultId: vault.id });
      onUpdate();
    } catch (err) {
      console.error('[VaultDangerZone] protection update failed:', err);
      setProtectionError(err instanceof Error ? err.message : String(err));
      // The wait gave up, main did not: a late success takes the error away
      // and shows the level the vault now has.
      call.then(late => {
        if (!late || late.success === false) return;
        setProtectionError(null);
        emitVaultTreeChanged({ reason: 'protection', vaultId: vault.id });
        onUpdate();
      }).catch(() => { /* the call itself failed: reported just above */ });
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* ── Protection ── */}
      <div>
        <div style={{ fontSize: small, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '7px' }}>
          {t('vaultManager.protection')}
        </div>
        {/* A segmented choice: the chosen level wears the app's accent
            (style-cartouche §2), whatever the theme. */}
        <div role="radiogroup" aria-label={t('vaultManager.protection')} style={{ display: 'flex', gap: '6px' }}>
          {PROTECTION_LEVELS.map(level => {
            const active = current === level;
            return (
              <button
                key={level}
                role="radio"
                aria-checked={active}
                onClick={() => setProtection(level)}
                style={{
                  flex: 1, padding: dense ? '5px' : '8px', borderRadius: '8px', cursor: 'pointer',
                  fontSize: dense ? '10.5px' : '12px', fontWeight: active ? 600 : 400,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px',
                  background: active ? 'var(--accent-soft)' : 'transparent',
                  borderWidth: 1, borderStyle: 'solid',
                  borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                  transition: 'background 160ms, border-color 160ms, color 160ms',
                }}
              >
                {level === 'MAXIMUM' && <GlyphLock size={10} />}
                {level}
              </button>
            );
          })}
        </div>
        <div style={{ marginTop: '6px', fontSize: small, lineHeight: 1.45, color: 'var(--text-muted)' }}>
          {current === 'MAXIMUM' ? t('vaultManager.protectionMax') : t('vaultManager.protectionNormalHint')}
        </div>
        {protectionError !== null && (
          <div role="alert" style={{ marginTop: '6px', fontSize: small, lineHeight: 1.45, color: 'var(--accent-danger-text)' }}>
            {t('vaultManager.protectionFailed')}{protectionError ? ` (${protectionError})` : ''}
          </div>
        )}
      </div>

      {/* ── Delete ── */}
      <div style={{
        borderTop: '1px solid var(--border-subtle)', paddingTop: '10px',
        display: 'flex', flexDirection: 'column', gap: '8px',
      }}>
        <div style={{ fontSize: small, lineHeight: 1.45, color: 'var(--text-muted)' }}>
          {t('vaultManager.deleteDesc')}
        </div>
        <button
          onClick={() => { if (onAskDelete) onAskDelete(); else setShowDelete(true); }}
          style={{
            alignSelf: 'flex-start',
            padding: dense ? '5px 12px' : '7px 14px', borderRadius: '8px', cursor: 'pointer',
            fontSize: dense ? '11px' : '12.5px', fontWeight: 500,
            background: 'var(--accent-danger-bg)',
            border: '1px solid var(--accent-danger-border)',
            color: 'var(--accent-danger-text)',
          }}
        >
          {t('vaultManager.deleteVault')}
        </button>
      </div>

      {showDelete && (
        <VaultDeleteDialog vault={vault} name={name} descendants={descendants} onDeleted={onDeleted} onClose={() => setShowDelete(false)} />
      )}
    </div>
  );
}
