// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * Modal for creating a root vault or sub-vault.
 */
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useI18n } from '../../../../i18n/useI18n';
import { emitVaultTreeChanged } from '../../../../lib/vaultEvents';
import AttachSourceStep, { type CreatedVaultRef } from '../../../vault/AttachSourceStep';
import { btn, card, input, TYPE_META, type VaultType } from './vaultTypes';

interface CreateVaultModalProps {
  /** Directory in which the new vault folder is created */
  parentDir: string;
  /** Parent vault id (null for a root vault) */
  parentId: string | null;
  /** Closes the dialog; the id is the vault just created, when there is one. */
  onCreated: (vaultId?: string) => void;
  onClose: () => void;
}

/**
 * Renders the create-vault dialog (name, description, type picker).
 */
export function CreateVaultModal({ parentDir, parentId, onCreated, onClose }: CreateVaultModalProps) {
  const { t } = useI18n();
  const [name, setName]     = useState('');
  const [type, setType]     = useState<VaultType>('CUSTOM');
  const [color, setColor]   = useState(TYPE_META.CUSTOM.color);
  const [icon, setIcon]     = useState('📦');
  const [desc, setDesc]     = useState('');
  const [provisional, setProvisional] = useState(false);
  const [busy, setBusy]     = useState(false);
  const [err,  setErr]      = useState<string | null>(null);
  // Step 2: the vault exists, and now gets offered a folder to read.
  const [created, setCreated] = useState<CreatedVaultRef | null>(null);

  async function create() {
    if (!name.trim()) return;
    setBusy(true); setErr(null);
    try {
      const res = await window.mnemo.vault.create({
        parentDir, parentId, displayName: name.trim(),
        type, color, icon, description: desc, provisional,
      });
      if (res?.success === false) { setErr(res.error ?? null); setBusy(false); return; }
      // Same broadcast as the Pad's quick-create: a vault born in Settings must
      // reach an already-open chat widget too.
      emitVaultTreeChanged({ reason: 'created' });
      const m = res?.manifest;
      // No path back means no folder to attach to — close rather than offer a
      // dead step (same guard as the Pad's quick-create).
      if (!m?.absolutePath) { onCreated(); return; }
      setCreated({ id: m.id, displayName: m.displayName, absolutePath: m.absolutePath, type: m.type });
      setBusy(false);
    } catch (e) { setErr(String(e)); setBusy(false); }
  }

  // Same hand-over as the Pad's quick-create: one attach step, both hosts.
  if (created) return <AttachSourceStep vault={created} onDone={onCreated} />;

  // PORTALED to body (the ChatModelPill pattern): Settings now lives ON the
  // canvas plane, whose translate/scale transform makes any descendant
  // `position: fixed` resolve against the PLANE, not the viewport — the
  // backdrop opened offset and scaled with the zoom, and ate the wheel
  // (field report 2026-08-23: "création de coffre → canvas bloqué").
  return createPortal(
    <div style={{
      position: 'fixed', inset: 0, zIndex: 300,
      background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }} onClick={() => {
      // A click beside the dialog closes it only while nothing is typed: a
      // name half-written was lost to a stray click (audit VLT-14).
      if (!name.trim() && !desc.trim()) onClose();
    }}>
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
        style={{ ...card, width: '420px', maxWidth: '90vw' }}
        onClick={e => e.stopPropagation()}
      >
        <h3 style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-primary)', marginBottom: '16px' }}>
          {parentId ? t('vaultManager.addSubVault') : t('vaultManager.addVault')}
        </h3>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
          <input style={input} placeholder={t('vaultManager.vaultName')} value={name} onChange={e => setName(e.target.value)} autoFocus />
          <textarea
            style={{ ...input, resize: 'vertical', minHeight: '56px' }}
            placeholder={t('vaultManager.vaultDesc')} value={desc} onChange={e => setDesc(e.target.value)}
          />

          {/* Type picker. Named in the app's language, as the Pad names them
              (it showed DEV, RESEARCH, CUSTOM), and the chosen one wears the
              app's accent with a check (style-cartouche §2). */}
          <div role="radiogroup" aria-label={t('vaultManager.typeLabel')} style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
            {(Object.entries(TYPE_META) as [VaultType, { icon: string; color: string }][]).map(([t2, m]) => {
              const chosen = type === t2;
              return (
                <button key={t2} role="radio" aria-checked={chosen}
                  onClick={() => { setType(t2); setIcon(m.icon); setColor(m.color); }}
                  style={{
                    position: 'relative',
                    padding: '8px 4px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px',
                    background: chosen ? 'var(--accent-soft)' : 'transparent',
                    borderWidth: 1, borderStyle: 'solid',
                    borderColor: chosen ? 'var(--accent)' : 'var(--border-subtle)',
                    color: chosen ? 'var(--text-primary)' : 'var(--text-secondary)',
                    transition: 'background 160ms, border-color 160ms, color 160ms',
                  }}>
                  {chosen && (
                    <span aria-hidden style={{
                      position: 'absolute', top: -7, right: -7, width: 16, height: 16, borderRadius: '50%',
                      display: 'grid', placeItems: 'center', fontSize: 10, fontWeight: 700,
                      background: 'var(--accent)', color: 'var(--text-on-accent)',
                    }}>✓</span>
                  )}
                  <div style={{ fontSize: '16px', marginBottom: '2px' }}>{m.icon}</div>
                  {t(`vaultWidget.typeLabels.${t2}`)}
                </button>
              );
            })}
          </div>

          {/* Provisional — same option the Pad's quick-create offers, same words:
              a scratch vault, emptiable in one gesture and out of default-scope
              answers until promoted. */}
          <button
            onClick={() => setProvisional(v => !v)}
            style={{
              display: 'flex', alignItems: 'flex-start', gap: '9px', textAlign: 'left',
              padding: '9px 11px', borderRadius: '8px', cursor: 'pointer',
              background: provisional ? 'var(--bg-surface-hover)' : 'var(--bg-void)',
              border: `1px solid ${provisional ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
              transition: 'background 160ms, border-color 160ms',
            }}
          >
            <span style={{
              flexShrink: 0, width: '16px', height: '16px', borderRadius: '4px', marginTop: '1px',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '11px',
              background: provisional ? 'var(--accent-violet, #7c4dff)' : 'transparent',
              border: `1.5px solid ${provisional ? 'var(--accent-violet, #7c4dff)' : 'var(--border-focus)'}`,
              color: 'var(--text-on-accent, #fff)',
            }}>{provisional ? '✓' : ''}</span>
            <span style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
              <span style={{ fontSize: '12.5px', color: 'var(--text-primary)' }}>
                {t('vaultPanel.createProvisional')}
              </span>
              <span style={{ fontSize: '11px', lineHeight: 1.45, color: 'var(--text-muted)' }}>
                {t('vaultPanel.createProvisionalHint')}
              </span>
            </span>
          </button>
        </div>

        {err && <div role="alert" style={{ padding: '8px 12px', borderRadius: '6px', marginBottom: '12px',
          background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-border)',
          fontSize: '12px', color: 'var(--accent-danger-text)' }}>⚠ {err}</div>}

        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button style={btn()} onClick={onClose}>{t('vaultManager.cancel')}</button>
          <button style={btn(true)} onClick={create} disabled={!name.trim() || busy}>
            {busy ? '…' : t('vaultManager.createVault')}
          </button>
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}
