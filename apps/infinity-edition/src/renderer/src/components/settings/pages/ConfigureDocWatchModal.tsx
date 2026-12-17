// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useI18n } from '../../../i18n/useI18n';
import { getSpineColor } from '../../../lib/spineColors';
import { THEIA_IMAGE_EXT_DOTTED } from '../../../lib/imageExtensions';
import { GlyphFolder } from '../../ui/Glyphs';
import { previewReasonText } from './docwatchPreviewReason';
import { useRepoTriage } from '../../vault/repoTriage/useRepoTriage';

/** [THEIA][DOC-86 lot 2.5] Image extensions offered when image memory is ON —
 *  mirrors the core THEIA_IMAGE_EXTENSIONS set. The per-target extension list
 *  RESTRICTS, so an omitted extension silently excludes those files. */
const THEIA_IMAGE_EXT_SUFFIX = ',' + THEIA_IMAGE_EXT_DOTTED.join(',');

/** What the dialog knows about the image-memory engine (null = unanswered —
 *  render NOTHING rather than a fabricated state). */
type TheiaGlance = { enabled: boolean; ready: boolean } | null;

interface VaultManifest {
  id: string;
  displayName: string;
  absolutePath: string;
  type: string;
  docWatchTargets: Array<{
    path: string; enabled: boolean; extensions?: string[]; depth?: number;
    description?: string; customSpine?: string; ignore?: string[];
    lastSyncAt?: string | null;
    autoApprove?: { patterns: string[]; quarantineHours?: number };
  }>;
}

/** [POLICY] Default maturation quarantine (hours) — mirrors the engine constant. */
const QUARANTINE_HOURS_DEFAULT = 24;

interface ConfigureDocWatchModalProps {
  vault: VaultManifest;
  initialPath?: string;
  initialExtensions?: string;
  onClose: () => void;
  onSuccess: () => void;
  /** The vault was just created for this folder: a repo split uses it as its parent (doc 204 review T4). */
  freshVault?: boolean;
}

interface PreviewItem {
  filePath: string;
  relativePath: string;
  spineType: string;
  reason: string;
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 350,
  background: 'rgba(0, 0, 0, 0.75)',
  backdropFilter: 'blur(5px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

// Overlays sit on the OPAQUE panel background (doc 59 §1.5) — --bg-surface is a
// 4%-alpha wash and lets the page bleed through.
const modalStyle: React.CSSProperties = {
  background: 'var(--bg-panel, #1e1e1e)',
  border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
  borderRadius: '14px',
  padding: '24px',
  width: '520px',
  maxWidth: '92vw',
  boxShadow: '0 8px 32px rgba(0, 0, 0, 0.4)',
  display: 'flex',
  flexDirection: 'column',
  gap: '16px',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--bg-void, #121212)',
  border: '1px solid var(--border-subtle, rgba(255,255,255,0.1))',
  borderRadius: '8px',
  padding: '10px 12px',
  color: 'var(--text-primary, #f5f0e8)',
  fontSize: '13px',
  outline: 'none',
};

const labelStyle: React.CSSProperties = {
  fontSize: '11px',
  color: 'var(--text-muted, #8a8a8a)',
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  fontWeight: 600,
  marginBottom: '4px',
};

// Primary label ink must be a REAL dark — var(--bg-surface) is a 4%-alpha wash,
// which rendered the confirm label invisible on the cream fill.
const btnStyle = (primary = false): React.CSSProperties => ({
  padding: '10px 18px',
  borderRadius: '8px',
  cursor: 'pointer',
  fontSize: '13px',
  background: primary ? 'var(--text-primary, #f5f0e8)' : 'rgba(255, 255, 255, 0.03)',
  border: primary ? 'none' : '1px solid var(--border-subtle, rgba(255,255,255,0.1))',
  color: primary ? 'var(--bg-void, #121212)' : 'var(--text-secondary, #e0e0e0)',
  fontWeight: 500,
  transition: 'all 150ms',
});

function ConfigStep({
  path, setPath, extensions, setExtensions,
  description, setDescription, customSpine, setCustomSpine,
  autoApprovePatterns, setAutoApprovePatterns, quarantineHours, setQuarantineHours,
  onPreview, onClose, t, scanning, theia, error
}: {
  path: string; setPath: (s: string) => void;
  extensions: string; setExtensions: (s: string) => void;
  description: string; setDescription: (s: string) => void;
  customSpine: string; setCustomSpine: (s: string) => void;
  autoApprovePatterns: string; setAutoApprovePatterns: (s: string) => void;
  quarantineHours: string; setQuarantineHours: (s: string) => void;
  onPreview: () => void; onClose: () => void; t: (key: string) => string; scanning: boolean;
  theia: TheiaGlance;
  /** Why the last scan came back with nothing. `handlePreview` has always
   *  computed this — including a localized `scanError` — and the step it leaves
   *  you on never received it, so a folder that does not exist, a path outside
   *  the vault, or a permission refusal all ended as a spinner that stopped and
   *  a dialog that did not move. */
  error: string | null;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      {error && (
        <div
          data-testid="docwatch-config-error"
          style={{
            padding: '10px 12px', borderRadius: '8px', fontSize: '12px', lineHeight: 1.5,
            background: 'var(--accent-danger-bg, rgba(255,68,68,0.08))',
            border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.3))',
            color: 'var(--accent-danger-text, #ff5555)',
          }}
        >
          {error}
        </div>
      )}

      <div>
        <div style={labelStyle}>{t('vaultManager.docwatchModal.pathLabel')}</div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <input
            style={{ ...inputStyle, flex: 1 }}
            value={path}
            onChange={e => setPath(e.target.value)}
            placeholder={t('vaultWidget.folderPathPlaceholder')}
          />
          <button
            style={{ ...btnStyle(false), display: 'inline-flex', alignItems: 'center' }}
            aria-label={t('vaultManager.docwatchModal.pathLabel')}
            onClick={async () => {
              const picked = await window.mnemo.dialog.selectFolder();
              if (picked) setPath(picked);
            }}
          ><GlyphFolder size={13} /></button>
        </div>
      </div>

      <div>
        <div style={labelStyle}>{t('vaultManager.docwatchModal.extensionsLabel')}</div>
        <input
          style={inputStyle}
          value={extensions}
          onChange={e => setExtensions(e.target.value)}
          placeholder=".md,.txt,.pdf"
        />
        {/* [THEIA][DOC-86 lot 2.5] The engine's status, told where the folder is
            attached — never a promise for an engine that is not there. null
            (status unanswered) renders NOTHING: absent, not fabricated. */}
        {theia !== null && (
          <div style={{
            fontSize: '11px', marginTop: '6px', lineHeight: 1.45,
            color: !theia.enabled ? 'var(--text-muted)'
              : theia.ready ? 'var(--accent-success-text, #7dd3a0)'
              : 'var(--accent-warning-text, #e0a030)',
          }}>
            {!theia.enabled ? t('theia.docwatch.disabled')
              : theia.ready ? t('theia.docwatch.ready')
              : t('theia.docwatch.engineMissing')}
          </div>
        )}
      </div>

      <div>
        <div style={labelStyle}>{t('vaultManager.docwatchModal.descLabel')}</div>
        <textarea
          style={{ ...inputStyle, minHeight: '60px', resize: 'vertical' }}
          value={description}
          onChange={e => setDescription(e.target.value)}
          placeholder={t('vaultManager.docwatchModal.descPlaceholder')}
        />
      </div>

      <div>
        <div style={labelStyle}>{t('vaultManager.docwatchModal.forceSpineLabel')}</div>
        <input
          style={inputStyle}
          value={customSpine}
          onChange={e => setCustomSpine(e.target.value)}
          placeholder={t('vaultManager.docwatchModal.forceSpinePlaceholder')}
        />
      </div>

      {/* [POLICY] Standing consent: matching + mature files skip the wave gate. */}
      <div>
        <div style={labelStyle}>{t('vaultManager.docwatchModal.autoApproveLabel')}</div>
        <input
          style={inputStyle}
          value={autoApprovePatterns}
          onChange={e => setAutoApprovePatterns(e.target.value)}
          placeholder={t('vaultManager.docwatchModal.autoApprovePlaceholder')}
        />
        {autoApprovePatterns.trim() && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px' }}>
            <div style={{ ...labelStyle, marginBottom: 0, textTransform: 'none', letterSpacing: 0 }}>
              {t('vaultManager.docwatchModal.quarantineLabel')}
            </div>
            <input
              style={{ ...inputStyle, width: '90px' }}
              type="number"
              min={0}
              value={quarantineHours}
              onChange={e => setQuarantineHours(e.target.value)}
              placeholder={String(QUARANTINE_HOURS_DEFAULT)}
            />
          </div>
        )}
        {autoApprovePatterns.trim() && (
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '6px', lineHeight: 1.45 }}>
            {t('vaultManager.docwatchModal.autoApproveHint')
              .replace('{hours}', quarantineHours.trim() || String(QUARANTINE_HOURS_DEFAULT))}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
        <button style={btnStyle(false)} onClick={onClose}>{t('vaultManager.cancel')}</button>
        <button
          style={btnStyle(true)}
          onClick={onPreview}
          disabled={!path.trim() || scanning}
        >
          {scanning ? t('vaultManager.docwatchModal.scanning') : t('vaultManager.docwatchModal.scanPreview')}
        </button>
      </div>
    </div>
  );
}

function PreviewStep({
  items, saving, onSave, onBack, error, t
}: {
  items: PreviewItem[]; saving: boolean; onSave: () => void; onBack: () => void; error: string | null;
  t: (key: string, params?: Record<string, string | number>) => string;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
        {t('vaultManager.docwatchModal.detectedFiles')}
      </div>

      {error && (
        <div style={{ padding: '10px', borderRadius: '8px', background: 'rgba(255, 23, 68, 0.1)', border: '1px solid #ff1744', color: '#ff1744', fontSize: '12px' }}>
          {error}
        </div>
      )}

      <div style={{
        maxHeight: '260px',
        overflowY: 'auto',
        border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
        borderRadius: '8px',
        background: 'var(--bg-void, #121212)',
      }}>
        {items.length === 0 ? (
          <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '12px' }}>
            {t('vaultManager.docwatchModal.noFilesMatch')}
          </div>
        ) : (
          items.map((item, idx) => {
            const color = getSpineColor(item.spineType);
            // The engine writes this reason in English: shown in the app's language.
            const why = previewReasonText(item.reason);
            return (
              <div key={idx} style={{
                padding: '10px 12px',
                borderBottom: idx < items.length - 1 ? '1px solid rgba(255,255,255,0.03)' : 'none',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                    {item.relativePath}
                  </span>
                  <span style={{
                    fontSize: '10px',
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: '12px',
                    background: `${color}20`,
                    border: `1px solid ${color}`,
                    color: color,
                    flexShrink: 0,
                  }}>
                    {item.spineType}
                  </span>
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                  {'raw' in why ? why.raw : t(why.key, why.params)}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
        <button style={btnStyle(false)} onClick={onBack} disabled={saving}>
          {t('vaultManager.docwatchModal.back')}
        </button>
        <button style={btnStyle(true)} onClick={onSave} disabled={saving}>
          {saving ? t('vaultManager.docwatchModal.saving') : t('vaultManager.docwatchModal.saveWatch')}
        </button>
      </div>
    </div>
  );
}

export default function ConfigureDocWatchModal({
  vault, initialPath = '', initialExtensions = '.md,.txt,.pdf,.docx,.xlsx,.pptx,.odt,.csv', onClose, onSuccess, freshVault = false,
}: ConfigureDocWatchModalProps) {
  const { t } = useI18n();
  const [step, setStep] = useState<'config' | 'preview'>('config');
  // Reconfiguring an existing target replaces the WHOLE target object
  // (vault:setDocWatch matches by path) — prefill EVERY field the target
  // already carries, so the edit flow (✎ on a target row) never silently
  // wipes extensions, description, spine, or the standing auto-approve rule.
  // Depth and ignore have no inputs here; they are carried through on save.
  const findTarget = (p: string) => vault.docWatchTargets.find(
    tgt => tgt.path.replace(/\\/g, '/').toLowerCase() === p.trim().replace(/\\/g, '/').toLowerCase(),
  );
  const existing = findTarget(initialPath);
  const [path, setPath] = useState(initialPath);
  const [extensions, setExtensions] = useState(
    existing?.extensions?.length ? existing.extensions.join(',') : initialExtensions,
  );
  const [description, setDescription] = useState(existing?.description ?? '');
  const [customSpine, setCustomSpine] = useState(existing?.customSpine ?? '');
  const [autoApprovePatterns, setAutoApprovePatterns] = useState(
    existing?.autoApprove?.patterns.join(', ') ?? '',
  );
  const [quarantineHours, setQuarantineHours] = useState(
    existing?.autoApprove?.quarantineHours !== undefined ? String(existing.autoApprove.quarantineHours) : '',
  );

  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<PreviewItem[]>([]);

  // [REPO-TRIAGE] Doc 204: a NEW folder that is a git repo is offered a split
  // into sub-vaults of this one before anything is watched. Asked when the
  // dialog opens on a picked folder, and again at save if the path changed.
  // An existing target (the ✎ edit flow) is never re-triaged.
  const triage = useRepoTriage();
  const triagedPath = useRef<string | null>(null);
  const askTriage = async (folder: string): Promise<'split' | 'cancel' | 'go'> => {
    const outcome = await triage.ask(folder, freshVault
      ? { into: { id: vault.id, absolutePath: vault.absolutePath, name: vault.displayName } }
      : { under: { id: vault.id, absolutePath: vault.absolutePath } });
    if (outcome.kind === 'split') { onSuccess(); onClose(); return 'split'; }
    if (outcome.kind === 'cancel') return 'cancel';
    triagedPath.current = folder;
    return 'go';
  };
  useEffect(() => {
    if (!existing && initialPath.trim()) {
      // Cancel on the folder just picked = the person does not want it: close.
      void askTriage(initialPath.trim()).then(next => { if (next === 'cancel') onClose(); });
    }
    // Mount-only: the picked folder is asked once; a later edit is asked at save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // [THEIA][DOC-86 lot 2.5] One status glance when the dialog opens. When image
  // memory is ON and this is a NEW, untouched target, the image extensions join
  // the default — the per-target list RESTRICTS, and a default without images
  // silently excluded every photo (field report 2026-08-23). An edited field or
  // an existing target is never rewritten under the user's hands.
  const [theia, setTheia] = useState<TheiaGlance>(null);
  useEffect(() => {
    let mounted = true;
    window.mnemo.theia.status().then(res => {
      if (!mounted || !res?.success || !res.data) return;
      const enabled = res.data.config.enabled;
      setTheia({ enabled, ready: res.data.engineReady && res.data.modelReady });
      if (enabled && !existing) {
        setExtensions(prev => (prev === initialExtensions ? prev + THEIA_IMAGE_EXT_SUFFIX : prev));
      }
    }).catch(err => {
      console.warn('[ConfigureDocWatch] theia status unavailable (row hidden):', err);
    });
    return () => { mounted = false; };
    // Mount-only: a status change mid-dialog must not rewrite the field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handlePreview() {
    setScanning(true);
    setError(null);
    try {
      const exts = extensions.split(',').map(e => e.trim()).filter(Boolean);
      // Carried-through fields follow the CURRENT path — a path edited to a
      // new folder must not inherit the original target's depth/ignore.
      const carried = findTarget(path);
      const res = await window.mnemo.vault.previewDocWatch(vault.absolutePath, {
        path: path.trim(),
        extensions: exts,
        depth: carried?.depth ?? 3,
        description: description.trim() || undefined,
        customSpine: customSpine.trim() || undefined,
      });
      if (res?.success && res.items) {
        setItems(res.items);
        setStep('preview');
      } else {
        setError(res?.error || t('vaultManager.docwatchModal.scanError'));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      if (!findTarget(path) && triagedPath.current !== path.trim()) {
        // Cancel here keeps the dialog open on its form.
        if (await askTriage(path.trim()) !== 'go') return;
      }
      const exts = extensions.split(',').map(e => e.trim()).filter(Boolean);
      const patterns = autoApprovePatterns.split(',').map(p => p.trim()).filter(Boolean);
      const parsedHours = Number(quarantineHours.trim());
      const res = await window.mnemo.vault.setDocWatch(vault.absolutePath, {
        path: path.trim(),
        extensions: exts,
        depth: existing?.depth ?? 3,
        enabled: true,
        lastSyncAt: existing?.lastSyncAt ?? null,
        ...(existing?.ignore?.length ? { ignore: existing.ignore } : {}),
        description: description.trim() || undefined,
        customSpine: customSpine.trim() || undefined,
        autoApprove: patterns.length
          ? {
              patterns,
              ...(quarantineHours.trim() && Number.isFinite(parsedHours) && parsedHours >= 0
                ? { quarantineHours: parsedHours }
                : {}),
            }
          : undefined,
      });
      if (res?.success) {
        onSuccess();
        onClose();
      } else if (res?.error === 'TARGET_OVERLAP') {
        // [OVERLAP-GUARD] Name the folder it collides with — a bare refusal
        // reads as a broken save.
        const overlapPath = (res as { overlapPath?: string }).overlapPath ?? '';
        setError(t('vaultManager.docwatchModal.overlapError').replace('{path}', overlapPath));
      } else {
        setError(res?.error || t('vaultManager.docwatchModal.saveError'));
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  // PORTALED to body: on the canvas plane, a transformed ancestor turns
  // `position: fixed` into plane-relative placement (see CreateVaultModal).
  return createPortal(
    <>
    <div style={overlayStyle} onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        style={modalStyle}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-subtle, rgba(255,255,255,0.08))', paddingBottom: '12px' }}>
          <h3 style={{ fontSize: '15px', fontWeight: 500, color: 'var(--text-primary)', margin: 0 }}>
            {t('vaultManager.docwatchModal.title')} · {vault.displayName}
          </h3>
          <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: '18px' }} onClick={onClose}>
            ×
          </button>
        </div>

        {step === 'config' ? (
          <ConfigStep
            path={path} setPath={setPath}
            extensions={extensions} setExtensions={setExtensions}
            description={description} setDescription={setDescription}
            customSpine={customSpine} setCustomSpine={setCustomSpine}
            autoApprovePatterns={autoApprovePatterns} setAutoApprovePatterns={setAutoApprovePatterns}
            quarantineHours={quarantineHours} setQuarantineHours={setQuarantineHours}
            onPreview={handlePreview} onClose={onClose} t={t} scanning={scanning}
            theia={theia} error={error}
          />
        ) : (
          <PreviewStep
            items={items} saving={saving} onSave={handleSave}
            onBack={() => setStep('config')} error={error} t={t}
          />
        )}
      </motion.div>
    </div>
    {/* Outside the overlay: a portal still bubbles React clicks to its parents,
        and the overlay's click closes this dialog. */}
    {triage.modal}
    </>,
    document.body,
  );
}
