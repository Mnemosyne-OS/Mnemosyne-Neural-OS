// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LinkDialog — the form behind "add a shortcut" and "edit this shortcut".
 *
 * Portalled to the body: it is opened from the canvas, which is a translated and
 * scaled plane, and a fixed child of a transformed ancestor is positioned
 * against that ancestor — a dialog rendered in place would drift and zoom with
 * the board (the lesson OrnamentMenu carries).
 *
 * Escape and Cancel close it; a press OUTSIDE does not. There is typed content
 * in here, and losing it to a stray click on the plane is the failure CaptureReview
 * already chose against.
 *
 * 🚨 It refuses, and it says why. An address that is not an address cannot be
 * saved — but the button must never be the kind that looks pressed and does
 * nothing, so the reason is on screen and the field keeps what was typed.
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Link2, Aperture, Globe } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import {
  normalizeLinkUrl, defaultLinkLabel, LINK_LABEL_MAX, CADENCE_PRESETS_H,
  type LinkTarget,
} from './linkOrnamentModel';
import LinkIconField from './LinkIconField';

export interface LinkDraft {
  url: string;
  label: string;
  target: LinkTarget;
  iconPath: string | null;
  /** What the icon showed before a background cut (see LinkItem.iconOrigPath). */
  iconOrigPath: string | null;
  /** null = no cadence. See LinkItem.cadenceMs — declared, never deduced. */
  cadenceMs: number | null;
}

const HOUR_MS = 3_600_000;

/** What the caller could not do, as an i18n key — null when it worked. */
export type LinkSubmitError = string | null;

export default function LinkDialog({ initial, onSubmit, onClose }: {
  /** Absent = a new shortcut; present = editing that one. */
  initial?: LinkDraft;
  /** Returns null on success, or an i18n key naming what stopped it. */
  onSubmit: (draft: LinkDraft) => LinkSubmitError;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [url, setUrl] = useState(initial?.url ?? '');
  const [label, setLabel] = useState(initial?.label ?? '');
  const [target, setTarget] = useState<LinkTarget>(initial?.target ?? 'os');
  const [iconPath, setIconPath] = useState<string | null>(initial?.iconPath ?? null);
  const [iconOrigPath, setIconOrigPath] = useState<string | null>(initial?.iconOrigPath ?? null);
  const [cadenceMs, setCadenceMs] = useState<number | null>(initial?.cadenceMs ?? null);
  const [error, setError] = useState<string | null>(null);
  /**
   * Whether the human has taken the label over. Until they do, it follows the
   * address — which is a seed, not a name. Once they type in it, we stop
   * rewriting it: a field that keeps changing under the cursor is unusable.
   */
  const labelTouched = useRef(Boolean(initial?.label));
  const urlRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => { urlRef.current?.focus(); }, []);

  // Escape closes. Capture phase, because the canvas listens for Escape too
  // (it clears the ornament selection) and this dialog is the one on top.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const onUrlChange = useCallback((next: string) => {
    setUrl(next);
    setError(null);
    if (labelTouched.current) return;
    const normalized = normalizeLinkUrl(next);
    setLabel(normalized ? defaultLinkLabel(normalized) : '');
  }, []);

  const submit = useCallback(() => {
    const normalized = normalizeLinkUrl(url);
    if (!normalized) { setError('appearance.linkBadUrl'); return; }
    const failure = onSubmit({ url: normalized, label, target, iconPath, iconOrigPath, cadenceMs });
    if (failure) { setError(failure); return; }
    onClose();
  }, [url, label, target, iconPath, iconOrigPath, cadenceMs, onSubmit, onClose]);

  const targetRow = (value: LinkTarget, icon: React.ReactNode, titleKey: string, hintKey: string) => (
    <button
      type="button"
      onClick={() => setTarget(value)}
      aria-pressed={target === value}
      style={{
        display: 'flex', alignItems: 'flex-start', gap: 9, width: '100%',
        padding: '9px 10px', borderRadius: 9, textAlign: 'left', cursor: 'pointer',
        color: 'var(--text-primary)',
        background: target === value
          ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 12%, transparent)'
          : 'transparent',
        border: `1px solid ${target === value
          ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 55%, transparent)'
          : 'var(--border-subtle)'}`,
      }}
    >
      <span style={{ display: 'flex', marginTop: 1, color: 'var(--text-secondary)' }}>{icon}</span>
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 12.5 }}>{t(titleKey)}</span>
        <span style={{ display: 'block', fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
          {t(hintKey)}
        </span>
      </span>
    </button>
  );

  return createPortal(
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 12_100,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        // The shell's scrim reads a token like everything else: a bare #000
        // stays black under the light theme, where the void is not black.
        background: 'color-mix(in srgb, var(--bg-void, #000) 42%, transparent)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t(initial ? 'appearance.linkEditTitle' : 'appearance.linkAddTitle')}
        style={{
          width: 'min(420px, calc(100vw - 32px))',
          maxHeight: 'calc(100vh - 48px)', overflowY: 'auto',
          padding: 18, borderRadius: 14,
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
          boxShadow: 'var(--shadow-widget)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <Link2 size={15} strokeWidth={1.8} style={{ color: 'var(--text-secondary)' }} />
          <span style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>
            {t(initial ? 'appearance.linkEditTitle' : 'appearance.linkAddTitle')}
          </span>
        </div>

        <label style={fieldLabel} htmlFor="mnemo-link-url">{t('appearance.linkUrl')}</label>
        <input
          id="mnemo-link-url"
          ref={urlRef}
          value={url}
          onChange={e => onUrlChange(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') submit(); }}
          placeholder={t('appearance.linkUrlPlaceholder')}
          spellCheck={false}
          style={inputStyle}
        />

        <label style={{ ...fieldLabel, marginTop: 12 }} htmlFor="mnemo-link-label">
          {t('appearance.linkLabel')}
        </label>
        <input
          id="mnemo-link-label"
          value={label}
          onChange={e => { labelTouched.current = true; setLabel(e.target.value); }}
          onKeyDown={e => { if (e.key === 'Enter') submit(); }}
          maxLength={LINK_LABEL_MAX}
          placeholder={t('appearance.linkLabelPlaceholder')}
          style={inputStyle}
        />

        <div style={{ ...fieldLabel, marginTop: 14 }}>{t('appearance.linkIcon')}</div>
        <LinkIconField
          value={iconPath}
          origValue={iconOrigPath}
          onChange={next => {
            setIconPath(next.path);
            // Only a caller that SAYS so changes the remembered original; an
            // absent field must not quietly forget a cut.
            if (next.origPath !== undefined) setIconOrigPath(next.origPath);
          }}
        />

        <div style={{ ...fieldLabel, marginTop: 14 }}>{t('appearance.linkCadence')}</div>
        {/* A rhythm the human DECLARES. The details view reports where the chip
            sits against it and never refuses a click — see linkTiming. */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {[null, ...CADENCE_PRESETS_H].map(h => {
            const ms = h === null ? null : h * HOUR_MS;
            const on = cadenceMs === ms;
            return (
              <button
                key={h ?? 'none'}
                type="button"
                onClick={() => setCadenceMs(ms)}
                aria-pressed={on}
                style={{
                  padding: '5px 10px', borderRadius: 999, fontSize: 11.5, cursor: 'pointer',
                  color: on ? 'var(--text-primary)' : 'var(--text-muted)',
                  background: on
                    ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)'
                    : 'transparent',
                  border: `1px solid ${on
                    ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 55%, transparent)'
                    : 'var(--border-subtle)'}`,
                }}
              >
                {h === null
                  ? t('appearance.linkCadenceNone')
                  : h % 24 === 0
                    ? t('appearance.linkCadenceDays', { n: String(h / 24) })
                    : t('appearance.linkCadenceHours', { n: String(h) })}
              </button>
            );
          })}
        </div>

        <div style={{ ...fieldLabel, marginTop: 14 }}>{t('appearance.linkTarget')}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {targetRow('os', <Globe size={14} strokeWidth={1.8} />, 'appearance.linkTargetOs', 'appearance.linkTargetOsHint')}
          {targetRow('capture', <Aperture size={14} strokeWidth={1.8} />, 'appearance.linkTargetCapture', 'appearance.linkTargetCaptureHint')}
        </div>

        {error && (
          <div role="alert" style={{ marginTop: 12, fontSize: 11.5, color: 'var(--accent-danger)' }}>
            {t(error)}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <button type="button" onClick={onClose} style={ghostButton}>
            {t('common.cancel')}
          </button>
          <button type="button" onClick={submit} style={primaryButton}>
            {t(initial ? 'appearance.linkSaveAction' : 'appearance.linkAddAction')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const fieldLabel: React.CSSProperties = {
  display: 'block', fontSize: 11, color: 'var(--text-muted)', marginBottom: 5,
};

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '8px 10px', borderRadius: 8, fontSize: 12.5,
  color: 'var(--text-primary)', background: 'var(--bg-input)',
  border: '1px solid var(--border-subtle)',
};

const ghostButton: React.CSSProperties = {
  padding: '7px 13px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
  color: 'var(--text-secondary)', background: 'transparent',
  border: '1px solid var(--border-subtle)',
};

const primaryButton: React.CSSProperties = {
  padding: '7px 13px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
  color: '#fff', border: 'none',
  background: 'var(--accent-violet, #7c4dff)',
};
