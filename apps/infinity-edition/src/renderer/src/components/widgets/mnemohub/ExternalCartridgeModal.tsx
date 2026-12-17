// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ExternalCartridgeModal — bringing in a cartridge that is not from the store.
 *
 * Two doors, one act: a folder on this machine, or a public repo. Both spend the
 * same free slot (main enforces it in pluginHandlers — a folder link and an
 * arbitrary repo install are indistinguishable from the user's side, so gating
 * one and not the other only made the limit look real).
 *
 * The repo path reads the manifest BEFORE installing (plugins.checkRepo) so the
 * user confirms a name and a version rather than a URL they pasted. A URL is not
 * something anyone can verify by looking at it.
 *
 * This is the USER-facing door. Creators publishing their own work go through
 * the dev dashboard, which is a different job with a different gate.
 *
 * @module mnemohub/ExternalCartridgeModal
 */
import { useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { explainPluginError, INSTALL_ACTION_KEYS } from './pluginErrors';
import type { SlotVerdict } from './offCatalog';
import { OPAQUE_PANEL_BG } from '../widgetShellStyles';
import { requestLicensePurchase } from '../../../lib/licensePurchaseIntent';

/**
 * `already` is not a failure, and that is the whole reason it is its own phase.
 * Field, 2026-09-17: a second press on a cartridge that had just installed
 * answered with a red "It did not go through" over an absolute Windows path,
 * about something that was on the machine and working. When the state a person
 * asked for is already true, the app has no business reporting a failure.
 */
type Phase = 'choose' | 'repoInput' | 'repoConfirm' | 'working' | 'done' | 'already' | 'error';

/**
 * Installing is the only act this modal performs, so LICENSE_REQUIRED is said
 * about an install. The quota is said in the user's terms on top: the person
 * here is not a creator who used their dev slot, they are a user who spent
 * their one free cartridge.
 */
const EXTERNAL_OVERRIDES: Readonly<Record<string, string>> = {
  ...INSTALL_ACTION_KEYS,
  DEV_LINK_LICENSE_REQUIRED: 'hub.external.errQuota',
};

interface Props {
  onClose: () => void;
  /** Refresh the caller's lists once something actually landed. */
  onInstalled: () => void;
  /**
   * A repository URL handed in by the caller (the off-catalog rail), which opens
   * the repo door with it already filled.
   *
   * It does NOT skip a step: the manifest is still read and confirmed on a name
   * and a version before anything installs. All this saves is the paste — and
   * the transcription errors that come with typing a URL by hand.
   */
  initialUrl?: string;
  /** Main's measured slot verdict: free/unknown puts the "next ones are blocked" line under the doors. */
  slot?: SlotVerdict;
}

interface RepoInfo {
  id: string;
  displayName?: string;
  version: string;
}

const inputStyle: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: '10px',
  border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)',
  color: 'var(--text-primary)', fontSize: '0.82rem', outline: 'none',
};

export function ExternalCartridgeModal({ onClose, onInstalled, initialUrl, slot }: Props) {
  const { t } = useI18n();
  // A URL was handed in → the chooser has nothing left to ask: the door is
  // already picked. Without one this is exactly the modal it has always been.
  const [phase, setPhase] = useState<Phase>(initialUrl ? 'repoInput' : 'choose');
  const [repoUrl, setRepoUrl] = useState(initialUrl ?? '');
  const [repo, setRepo] = useState<RepoInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * Whether the failure was the quota. The 'get a license' button used to
   * render under EVERY failure — harmless while the message was a raw code,
   * misleading now that a wrong folder says so in words and still offered to
   * sell a license as the way out.
   */
  const [quotaHit, setQuotaHit] = useState(false);

  /**
   * Main answers in codes. Every one it words lives in pluginErrors, shared with
   * the store and creator doors — this modal used to know only the quota, so
   * picking `dist/` printed a literal "MANIFEST_IN_PARENT" under "It did not go
   * through", and its repo path did the same with the install gates.
   * What is left over is main's own prose (an untrusted URL, a dead download, a
   * `GATE_*` code minted at runtime): still information, so it is shown rather
   * than flattened into "Unknown error".
   */
  const explain = (code: string | undefined): string =>
    explainPluginError(code, t, c => c ?? t('hub.external.errGeneric'), EXTERNAL_OVERRIDES);

  /** One place where a refused call becomes the error screen. */
  const fail = (code: string | undefined) => {
    // Already there → the desired state holds, so this is an outcome and not a
    // refusal. It also means the caller's list is stale (that is how the same
    // press arrived twice), so the refresh is pushed from here.
    if (code === 'ALREADY_INSTALLED') {
      setQuotaHit(false);
      setError(null);
      setPhase('already');
      onInstalled();
      return;
    }
    setQuotaHit(code === 'DEV_LINK_LICENSE_REQUIRED');
    setError(explain(code));
    setPhase('error');
  };

  const pickFolder = async () => {
    try {
      const dir = await window.mnemo.dialog.selectFolder();
      if (!dir) return; // cancelled — stay on the chooser, say nothing
      setPhase('working');
      const res = await window.mnemo.plugins.linkDev(dir);
      if (res?.success) { setPhase('done'); onInstalled(); }
      else fail(res?.error);
    } catch (err) {
      console.error('[ExternalCartridgeModal] folder link failed:', err);
      setQuotaHit(false);
      setError(String(err));
      setPhase('error');
    }
  };

  const inspectRepo = async () => {
    const url = repoUrl.trim();
    if (!url) return;
    setPhase('working');
    try {
      const res = await window.mnemo.plugins.checkRepo(url);
      if (res?.success && res.data) { setRepo(res.data); setPhase('repoConfirm'); }
      else fail(res?.error);
    } catch (err) {
      console.error('[ExternalCartridgeModal] repo check failed:', err);
      setQuotaHit(false);
      setError(String(err));
      setPhase('error');
    }
  };

  const installRepo = async () => {
    if (!repo) return;
    setPhase('working');
    try {
      const res = await window.mnemo.plugins.install(repo.id, repoUrl.trim());
      if (res?.success) { setPhase('done'); onInstalled(); }
      else fail(res?.error);
    } catch (err) {
      console.error('[ExternalCartridgeModal] repo install failed:', err);
      setQuotaHit(false);
      setError(String(err));
      setPhase('error');
    }
  };

  return (
    <div style={{
      position: 'absolute', inset: 0, zIndex: 120, background: OPAQUE_PANEL_BG,
      borderRadius: '14px', padding: '18px', display: 'flex', flexDirection: 'column',
      gap: '14px', boxShadow: 'var(--shadow-widget)', boxSizing: 'border-box', overflowY: 'auto',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          📦 {t('hub.external.title')}
        </span>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.9rem' }}>✕</button>
      </div>

      {/* The chooser keeps its two doors close together in the middle of the
          store, with a way back to it under them. */}
      {phase === 'choose' && (
        <div style={{ width: '100%', maxWidth: '620px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            {t('hub.external.subtitle')}
          </span>
          <div className="hub-glass-stage" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px', padding: '6px 0' }}>
            <button
              onClick={() => { void pickFolder(); }}
              className="hub-glass-door"
              style={{ '--glass-tint': 'var(--hub-accent)' } as React.CSSProperties}
            >
              <span className="hub-glass-icon" aria-hidden="true">📁</span>
              <span style={{ fontSize: '0.98rem', fontWeight: 700 }}>{t('hub.external.folder')}</span>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>{t('hub.external.folderHint')}</span>
              <span className="hub-glass-go" aria-hidden="true">{t('hub.external.folderGo')} →</span>
            </button>
            <button
              onClick={() => setPhase('repoInput')}
              className="hub-glass-door"
              style={{ '--glass-tint': 'var(--accent-violet)' } as React.CSSProperties}
            >
              <span className="hub-glass-icon" aria-hidden="true">🌐</span>
              <span style={{ fontSize: '0.98rem', fontWeight: 700 }}>{t('hub.external.repo')}</span>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>{t('hub.external.repoHint')}</span>
              <span className="hub-glass-go" aria-hidden="true">{t('hub.external.repoGo')} →</span>
            </button>
          </div>
          {/* Without a license this door spends the only free slot: said here
              too, next to the two presses, and not only in the question before. */}
          {(slot === 'free' || slot === 'unknown') && (
            <div style={{
              display: 'flex', gap: '10px', alignItems: 'flex-start',
              padding: '11px 13px', borderRadius: '14px', fontSize: '0.78rem', lineHeight: 1.5,
              color: 'var(--accent-warning-text)', background: 'var(--accent-warning-bg)',
              border: '1px solid var(--accent-warning-border)',
            }}>
              <span aria-hidden="true">🔒</span>
              <span>{t('hub.slotConfirm.blocksNext')}</span>
            </div>
          )}
          <button onClick={onClose} className="hub-action-btn" style={{ ...inputStyle, width: 'auto', alignSelf: 'center', cursor: 'pointer', color: 'var(--text-secondary)' }}>
            ← {t('hub.external.back')}
          </button>
        </div>
      )}

      {phase === 'repoInput' && (
        <>
          <label style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{t('hub.external.repoLabel')}</label>
          <input
            value={repoUrl}
            onChange={e => setRepoUrl(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') void inspectRepo(); }}
            placeholder="https://github.com/user/my-cartridge"
            autoFocus
            style={inputStyle}
          />
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={() => setPhase('choose')} className="hub-action-btn" style={{ ...inputStyle, width: 'auto', cursor: 'pointer', color: 'var(--text-secondary)' }}>
              {t('hub.external.back')}
            </button>
            <button
              onClick={() => { void inspectRepo(); }}
              disabled={!repoUrl.trim()}
              className="hub-action-btn"
              style={{ ...inputStyle, width: 'auto', cursor: repoUrl.trim() ? 'pointer' : 'not-allowed', fontWeight: 700, opacity: repoUrl.trim() ? 1 : 0.5 }}
            >
              {t('hub.external.inspect')}
            </button>
          </div>
        </>
      )}

      {/* A URL tells you nothing. The manifest does — so the confirmation is on
          the name and version, not on what was pasted. */}
      {phase === 'repoConfirm' && repo && (
        <>
          <div style={{ padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)' }}>
            <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              {repo.displayName ?? repo.id} · v{repo.version}
            </div>
            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '3px', wordBreak: 'break-all' }}>{repo.id}</div>
          </div>
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            {t('hub.external.confirmHint')}
          </span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={() => setPhase('repoInput')} className="hub-action-btn" style={{ ...inputStyle, width: 'auto', cursor: 'pointer', color: 'var(--text-secondary)' }}>
              {t('hub.external.back')}
            </button>
            <button onClick={() => { void installRepo(); }} className="hub-action-btn" style={{ ...inputStyle, width: 'auto', cursor: 'pointer', fontWeight: 700 }}>
              {t('hub.external.install')}
            </button>
          </div>
        </>
      )}

      {phase === 'working' && (
        <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{t('hub.external.working')}</span>
      )}

      {phase === 'done' && (
        <>
          <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--accent)' }}>✓ {t('hub.external.done')}</div>
          <button onClick={onClose} className="hub-action-btn" style={{ ...inputStyle, cursor: 'pointer', textAlign: 'center', fontWeight: 600 }}>
            {t('hub.external.close')}
          </button>
        </>
      )}

      {/* Nothing went wrong: no red, no warning triangle, and the same Close
          button the success screen has. */}
      {phase === 'already' && (
        <>
          <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            ✓ {t('hub.err.alreadyInstalled')}
          </div>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            {t('hub.external.alreadyHint')}
          </span>
          <button onClick={onClose} className="hub-action-btn" style={{ ...inputStyle, cursor: 'pointer', textAlign: 'center', fontWeight: 600 }}>
            {t('hub.external.close')}
          </button>
        </>
      )}

      {phase === 'error' && (
        <>
          <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--hub-red)' }}>⚠️ {t('hub.external.failed')}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.5, wordBreak: 'break-word' }}>{error}</div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={() => { setError(null); setQuotaHit(false); setPhase('choose'); }} className="hub-action-btn" style={{ ...inputStyle, width: 'auto', cursor: 'pointer' }}>
              {t('hub.external.back')}
            </button>
            {/* The quota is the one failure with a way out that is not "retry" —
                and the only one this button belongs under. */}
            {quotaHit && <button
              onClick={() => { requestLicensePurchase(); onClose(); }}
              className="hub-action-btn"
              style={{ ...inputStyle, width: 'auto', cursor: 'pointer', fontWeight: 600, color: 'var(--accent-warning-text)', borderColor: 'var(--accent-warning-border)' }}
            >
              🔑 {t('hub.slotConfirm.getLicense')}
            </button>}
          </div>
        </>
      )}
    </div>
  );
}
