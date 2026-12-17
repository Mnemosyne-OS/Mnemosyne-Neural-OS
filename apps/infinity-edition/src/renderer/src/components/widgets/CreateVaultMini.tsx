// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useI18n } from '../../i18n/useI18n';
import { emitVaultTreeChanged } from '../../lib/vaultEvents';
import AttachSourceStep, { type CreatedVaultRef } from '../vault/AttachSourceStep';

export type VaultType = 'DEV' | 'RESEARCH' | 'SOCIAL' | 'PERSONAL' | 'CREATIVE' | 'DREAM' | 'CUSTOM';

/**
 * Icon per vault type. The LABEL is not here on purpose: it used to be, hardcoded
 * in French ('Personnel', 'Créatif'), so an English or Spanish install picked half
 * its vault types out of a French menu. Labels come from `vaultWidget.typeLabels`.
 */
const TYPE_META: Record<VaultType, { icon: string }> = {
  DEV:      { icon: '⚙️' },
  RESEARCH: { icon: '🔬' },
  SOCIAL:   { icon: '🌐' },
  PERSONAL: { icon: '🌙' },
  CREATIVE: { icon: '✨' },
  DREAM:    { icon: '💭' },
  CUSTOM:   { icon: '📦' },
};

interface CreateVaultMiniProps {
  parentDir: string;
  parentId: string | null;
  /** Closes the dialog; the id is the vault just created, when there is one. */
  onCreated: (vaultId?: string) => void;
  onClose: () => void;
}

export default function CreateVaultMini({
  parentDir,
  parentId,
  onCreated,
  onClose,
}: CreateVaultMiniProps) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [type, setType] = useState<VaultType>('CUSTOM');
  const [provisional, setProvisional] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err,  setErr]  = useState<string | null>(null);
  // Step 2: the vault exists, and now gets offered a folder to read.
  const [created, setCreated] = useState<CreatedVaultRef | null>(null);

  async function create() {
    if (!name.trim()) return;
    setBusy(true); setErr(null);
    try {
      const res = await window.mnemo.vault.create({
        parentDir, parentId,
        displayName: name.trim(),
        type,
        color: '#888',
        icon: TYPE_META[type]?.icon ?? '📦',
        provisional,
      });
      if (res?.success === false) { setErr(res.error ?? null); setBusy(false); return; }
      // Every surface that reads the vault list (chat scope picker, neural map,
      // the Settings manager) re-reads on this — not just the pad that hosts us,
      // and NOW, while step 2 is still open: the vault already exists on disk.
      emitVaultTreeChanged({ reason: 'created' });
      const m = res?.manifest;
      // No path back (older main process, or a manifest that could not be read)
      // means no folder to attach to — close rather than offer a dead step.
      if (!m?.absolutePath) { onCreated(); return; }
      setCreated({ id: m.id, displayName: m.displayName, absolutePath: m.absolutePath, type: m.type });
      setBusy(false);
    } catch (e) { setErr(String(e)); setBusy(false); }
  }

  // The vault is created; the mini-modal hands over to the attach step. Its
  // parent keeps us mounted (onCreated is what closes us), so the step stays up
  // instead of flashing past.
  if (created) return <AttachSourceStep vault={created} onDone={onCreated} />;

  // PORTALED to body: on the canvas plane, a transformed ancestor turns
  // `position: fixed` into plane-relative placement (see CreateVaultModal).
  return createPortal(
    // Backdrop — click outside to close, stopPropagation so drag doesn't fire
    <div
      onPointerDown={e => e.stopPropagation()}
      onClick={onClose}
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
          {parentId ? t('vaultWidget.newSubVault') : t('vaultWidget.newVault')}
        </div>

        <input
          autoFocus
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && create()}
          placeholder={t('vaultWidget.vaultNamePlaceholder')}
          style={{
            width: '100%', background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)', borderRadius: '8px',
            padding: '9px 12px', color: 'var(--text-primary)',
            fontSize: '13px', outline: 'none', boxSizing: 'border-box',
          }}
        />

        {/* Type grid */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '5px' }}>
          {(Object.entries(TYPE_META) as [VaultType, { icon: string }][]).map(([vt, m]) => (
            <button key={vt} onClick={() => setType(vt)} style={{
              padding: '6px 4px', borderRadius: '7px', cursor: 'pointer', fontSize: '10px',
              background: type === vt ? 'var(--bg-surface-hover)' : 'transparent',
              border: `1px solid ${type === vt ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
              color: 'var(--text-secondary)', transition: 'all 160ms',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px',
            }}>
              <span style={{ fontSize: '14px' }}>{m.icon}</span>
              {t(`vaultWidget.typeLabels.${vt}`)}
            </button>
          ))}
        </div>

        {/* Provisional — a scratch vault: emptiable in one gesture, and out of
            default-scope answers, the neural map and the dream layer until you
            promote it. Opt-in and reversible, so it stays a checkbox. */}
        <button
          onClick={() => setProvisional(v => !v)}
          style={{
            display: 'flex', alignItems: 'flex-start', gap: '9px', textAlign: 'left',
            padding: '8px 10px', borderRadius: '8px', cursor: 'pointer',
            background: provisional ? 'var(--bg-surface-hover)' : 'var(--bg-surface)',
            border: `1px solid ${provisional ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
            transition: 'background 160ms, border-color 160ms',
          }}
        >
          <span style={{
            flexShrink: 0, width: '15px', height: '15px', borderRadius: '4px', marginTop: '1px',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '10px',
            background: provisional ? 'var(--accent-violet, #7c4dff)' : 'transparent',
            border: `1.5px solid ${provisional ? 'var(--accent-violet, #7c4dff)' : 'var(--border-focus)'}`,
            color: 'var(--text-on-accent, #fff)',
          }}>{provisional ? '✓' : ''}</span>
          <span style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <span style={{ fontSize: '11.5px', color: 'var(--text-primary)' }}>
              {t('vaultPanel.createProvisional')}
            </span>
            <span style={{ fontSize: '10px', lineHeight: 1.4, color: 'var(--text-muted)' }}>
              {t('vaultPanel.createProvisionalHint')}
            </span>
          </span>
        </button>

        {err && (
          <div style={{ padding: '7px 10px', borderRadius: '6px',
            background: 'rgba(220,80,80,0.1)', border: '1px solid rgba(220,80,80,0.3)',
            fontSize: '11px', color: 'rgba(220,120,120,1)' }}>⚠ {err}</div>
        )}

        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={{
            padding: '7px 14px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px',
            background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
          }}>{t('vaultWidget.cancel')}</button>
          <button onClick={create} disabled={!name.trim() || busy} style={{
            padding: '7px 14px', borderRadius: '8px', cursor: name.trim() ? 'pointer' : 'not-allowed',
            fontSize: '12px',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
            color: 'var(--text-primary)', opacity: name.trim() ? 1 : 0.4,
            transition: 'all 180ms',
          }}>
            {busy ? '…' : t('vaultWidget.create')}
          </button>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
