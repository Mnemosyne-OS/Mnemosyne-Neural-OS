// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AddCustomModelForm.tsx — bring your own model.
 *
 * Two ways in, because people arrive with two different things in hand:
 *
 *   - a HuggingFace LINK. Nobody copies "owner/repo" and "file.gguf" separately —
 *     they copy the address bar of the page they are looking at. The old form asked
 *     for the two halves and rejected the paste.
 *   - a FILE they already have. Plenty of people keep a models folder for another
 *     tool; asking them to re-download eight gigabytes is how you lose them.
 *
 * A Hugging Face « Use this model » link (main/openWith/modelLinks) arrives as
 * `prefill`: the form opens on the Hugging Face tab with the field filled. It
 * is never submitted for the person; Add stays their gesture.
 *
 * Errors are the main-side ERR_* codes, localized here. The previous version stored
 * whatever was typed and let the failure surface minutes later as a dead download.
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { inputStyle } from './shared.styles';

interface Props {
  onAdd: (spec: { label?: string; source?: string; filePath?: string })
    => Promise<{ success: boolean; error?: string; errorCode?: string }>;
  /** A model page handed over by a link; a new `nonce` fills the form again. */
  prefill?: { source: string; nonce: number } | null;
  /**
   * Called once the prefill is in the form. The parent drops it then: kept,
   * the next form mounted (the compact menu reopened, the view switched)
   * would open filled again after Add or Cancel.
   */
  onPrefillTaken?: () => void;
}

type Mode = 'hf' | 'file';

export function AddCustomModelForm({ onAdd, prefill, onPrefillTaken }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('hf');
  const [source, setSource] = useState('');
  const [filePath, setFilePath] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  /** The prefill last shown, so the form scrolls into view once per arrival. */
  const [shownNonce, setShownNonce] = useState(0);

  useEffect(() => {
    if (!prefill) return;
    setOpen(true);
    setMode('hf');
    setSource(prefill.source);
    setLabel('');
    setError(null);
    setShownNonce(prefill.nonce);
    onPrefillTaken?.();
  }, [prefill?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open && shownNonce) rootRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [open, shownNonce]);

  const canSubmit = !busy && (mode === 'hf' ? source.trim().length > 0 : filePath.length > 0);

  const reset = () => { setSource(''); setFilePath(''); setLabel(''); setError(null); };

  const pickFile = async () => {
    try {
      const p = await window.mnemo?.dialog?.selectFile?.([{ name: 'GGUF', extensions: ['gguf'] }]);
      // A cancelled picker returns nothing and means "cancelled" — that one stays
      // silent. A THROWN dialog does not, and used to leave an unhandled rejection.
      if (p) { setFilePath(p); setError(null); }
    } catch (e) {
      console.error('[AddCustomModelForm] the file picker failed:', e);
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true); setError(null);
    try {
      const r = await onAdd(
        mode === 'hf'
          ? { label: label.trim() || undefined, source: source.trim() }
          : { label: label.trim() || undefined, filePath },
      );
      if (r.success) { reset(); setOpen(false); return; }
      // A raw ERR_ code on screen is a bug report the user cannot act on; fall back to
      // the raw message only when the code is one we have no wording for.
      const code = r.errorCode ?? r.error ?? '';
      const localized = t(`api.col02.addModelErr.${code}`);
      // `t()` returns the key back when there is no wording, and an untranslated
      // key on screen is worse than the provider's own words.
      setError(localized.startsWith('api.col02') ? (r.error ?? t('api.col02.addModelErr.unknown')) : localized);
    } catch (e) {
      // `onAdd` is the parent's IPC wrapper. Before this catch existed a rejection
      // skipped `setBusy(false)` entirely: the button froze on "…", `canSubmit`
      // stayed false, and the form was dead for the rest of the page's life while
      // the rejection went unhandled. The only way out was closing the panel.
      console.error('[AddCustomModelForm] the model could not be added:', e);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
          padding: '9px 12px', borderRadius: '8px', cursor: 'pointer', width: '100%',
          background: 'transparent', border: '1px dashed var(--border-focus)',
          color: 'var(--text-secondary)', fontSize: '12px',
          transition: 'all 150ms ease-out',
        }}
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-surface)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
      >
        ＋ {t('api.col02.addModel')}
      </button>
    );
  }

  const tab = (m: Mode, text: string) => (
    <button
      onClick={() => { setMode(m); setError(null); }}
      style={{
        flex: 1, padding: '6px 10px', borderRadius: '6px', cursor: 'pointer', fontSize: '11px',
        background: mode === m ? 'var(--active-bg)' : 'transparent',
        border: `1px solid ${mode === m ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
        color: mode === m ? 'var(--text-primary)' : 'var(--text-muted)',
      }}
    >{text}</button>
  );

  return (
    <div ref={rootRef} style={{
      padding: '12px', borderRadius: '8px',
      background: 'var(--bg-surface)', border: '1px solid var(--border-focus)',
      display: 'flex', flexDirection: 'column', gap: '10px',
    }}>
      <p style={{ fontSize: '11px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
        {t('api.col02.addModelHint')}
      </p>

      <div style={{ display: 'flex', gap: '6px' }}>
        {tab('hf', t('api.col02.addModelSource'))}
        {tab('file', t('api.col02.addModelLocalTab'))}
      </div>

      {mode === 'hf' ? (
        <input
          value={source}
          onChange={e => { setSource(e.target.value); setError(null); }}
          placeholder="https://huggingface.co/owner/repo/blob/main/model.Q4_K_M.gguf"
          spellCheck={false}
          autoFocus
          style={{ ...inputStyle, width: '100%', fontSize: '12px' }}
        />
      ) : (
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <div style={{
            flex: 1, padding: '9px 12px', background: 'var(--bg-input)',
            border: '1px solid var(--border-subtle)', borderRadius: '8px', fontSize: '12px',
            color: filePath ? 'var(--text-secondary)' : 'var(--text-muted)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', direction: 'rtl',
          }}>{filePath || '—'}</div>
          <button
            onClick={pickFile}
            style={{ padding: '8px 12px', borderRadius: '7px', background: 'var(--bg-surface-hover)', border: '1px solid var(--border-focus)', color: 'var(--text-secondary)', fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap' }}
          >{t('api.col02.addModelPick')}</button>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
          {t('api.col02.addModelLabel')}
        </label>
        <input
          value={label}
          onChange={e => setLabel(e.target.value)}
          placeholder={t('api.col02.addModelLabel')}
          spellCheck={false}
          style={{ ...inputStyle, width: '100%', fontSize: '12px' }}
        />
      </div>

      {error && (
        <div style={{ fontSize: '11px', color: 'var(--accent-danger-text, #ff5555)', lineHeight: 1.4 }}>⚠ {error}</div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
        <button
          onClick={() => { reset(); setOpen(false); }}
          style={{ padding: '7px 14px', borderRadius: '7px', cursor: 'pointer', fontSize: '12px', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          {t('api.cancel')}
        </button>
        <button
          onClick={submit}
          disabled={!canSubmit}
          style={{
            padding: '7px 16px', borderRadius: '7px', fontSize: '12px', fontWeight: 600,
            cursor: canSubmit ? 'pointer' : 'not-allowed',
            background: canSubmit ? 'var(--active-bg)' : 'var(--bg-surface)',
            border: `1px solid ${canSubmit ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
            color: canSubmit ? 'var(--text-primary)' : 'var(--text-muted)',
          }}
        >
          {busy ? '…' : t('api.col02.addModelSubmit')}
        </button>
      </div>
    </div>
  );
}
