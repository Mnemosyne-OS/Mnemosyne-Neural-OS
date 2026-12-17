// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultNoWorkspace — the Pad's state when there is no workspace AT ALL.
 *
 * Distinct from "a workspace with no vaults yet", which VaultWidget already
 * explains and hands a create button. This one used to be a single muted line —
 * "No workspace configured." — with no control anywhere in the widget: the
 * header's "+" is itself gated on `hasWorkspace`, so on a fresh install the Pad
 * was a dead end. That matters more than it looks, because the beta quest's
 * `vault` milestone targets this very widget (betaJourney: "vault widget hosts
 * CreateVaultMini"), and the onboarding checklist — the only other door — can be
 * dismissed. Told what was missing, the human had nowhere to click.
 *
 * A workspace is one folder on disk, so the state carries that door itself. The
 * path is shown BEFORE the click and never created behind the human's back, and
 * the folder picker is one button away for anyone who wants it elsewhere.
 *
 * It deliberately initializes with NO usage profile: the widget may pick a folder
 * for you, never which life domains you keep memory about. Zero profiles means
 * zero template vaults, which lands exactly on the Pad's "create your first
 * vault" state — the next step, explained there, with the same modal.
 *
 * The picker doubles as the recovery path for the OTHER way this state happens:
 * an established workspace whose folder moved, or sits on a drive that is not
 * plugged in. Pointing at it again re-adopts every vault inside it (they carry
 * their own manifests) — `vault:initialize` only rewrites the root config.json,
 * whose remaining fields (workspaceName, usageProfiles) nothing reads back today.
 */
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  /** Workspace exists now — the Pad re-loads and takes over. */
  onReady: () => void;
}

export default function VaultNoWorkspace({ onReady }: Props) {
  const { t, lang } = useI18n();
  /** null = still asking main for the suggestion, '' = it could not answer. */
  const [suggested, setSuggested] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // The proposed path is resolved main-side (paths.suggestedWorkspaceDir) — the
  // renderer never builds a filesystem path itself.
  useEffect(() => {
    let cancelled = false;
    window.mnemo.vault.suggestedWorkspace()
      .then(path => { if (!cancelled) setSuggested(path ?? ''); })
      .catch(e => {
        if (cancelled) return;
        console.warn('[VaultPad] no suggested workspace path:', e);
        setSuggested('');   // the picker still works, only the one-click path is gone
      });
    return () => { cancelled = true; };
  }, []);

  const initializeAt = useCallback(async (rootPath: string) => {
    setBusy(true);
    setErr(null);
    try {
      const res = await window.mnemo.vault.initialize({
        rootPath,
        workspaceName: t('vaultWidget.workspaceDefaultName'),
        // No profile → no template vault. See the header note.
        profiles: [],
        // The welcome note main seeds is written in the language on screen.
        locale: lang,
      });
      if (res?.success === false) {
        setErr(res.error ?? t('vaultWidget.workspaceCreateError'));
        setBusy(false);
        return;
      }
      onReady();   // unmounts this component — nothing to reset after it
    } catch (e) {
      console.error('[VaultPad] workspace initialization failed:', e);
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }, [t, lang, onReady]);

  const chooseFolder = useCallback(async () => {
    setErr(null);
    try {
      const picked = await window.mnemo.vault.selectRootFolder({
        title: t('vaultWidget.workspaceChoose'),
        ...(suggested ? { startIn: suggested } : {}),
      });
      if (picked) await initializeAt(picked);   // cancelled dialog → null → no-op
    } catch (e) {
      console.error('[VaultPad] folder pick failed:', e);
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, [t, suggested, initializeAt]);

  const accent = 'var(--accent-violet, #7c4dff)';

  return (
    <div style={{ padding: '18px 14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)' }}>
        {t('vaultWidget.workspaceTitle')}
      </div>
      <div style={{ fontSize: '11px', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
        {t('vaultWidget.workspaceWhat')}
      </div>

      {/* The exact folder about to be created — shown before the click, not after. */}
      {suggested === null ? (
        <div style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
          {t('vaultWidget.workspaceLocating')}
        </div>
      ) : suggested ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
          <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
            {t('vaultWidget.workspaceWhere')}
          </span>
          <span
            title={suggested}
            style={{
              fontSize: '10.5px', fontFamily: 'var(--font-mono, monospace)',
              color: 'var(--text-secondary)', wordBreak: 'break-all', lineHeight: 1.4,
            }}
          >{suggested}</span>
        </div>
      ) : null}

      {err && (
        <div style={{
          padding: '7px 10px', borderRadius: '6px', fontSize: '10.5px', lineHeight: 1.4,
          background: 'rgba(220,80,80,0.1)', border: '1px solid rgba(220,80,80,0.3)',
          color: 'rgba(220,120,120,1)',
        }}>⚠ {err}</div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '2px' }}>
        {suggested && (
          <button
            onClick={() => void initializeAt(suggested)}
            disabled={busy}
            style={{
              padding: '6px 14px', borderRadius: '8px',
              cursor: busy ? 'progress' : 'pointer',
              fontSize: '11.5px', fontWeight: 600,
              background: `color-mix(in srgb, ${accent} 16%, transparent)`,
              border: 'none',
              boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${accent} 45%, transparent)`,
              color: accent,
              opacity: busy ? 0.6 : 1,
            }}
          >{busy ? t('vaultWidget.workspaceCreating') : t('vaultWidget.workspaceCreate')}</button>
        )}
        <button
          onClick={() => void chooseFolder()}
          disabled={busy}
          style={{
            padding: '6px 14px', borderRadius: '8px',
            cursor: busy ? 'progress' : 'pointer', fontSize: '11.5px',
            background: 'transparent',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)',
            opacity: busy ? 0.6 : 1,
          }}
        >{t('vaultWidget.workspaceChoose')}</button>
      </div>
    </div>
  );
}
