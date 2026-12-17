// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CustomInterfaceSection — Settings › Developer › Personal interface (open
 * interface prep, lot 6).
 *
 * A person who changed the public interface runs it on their machine
 * (`http://localhost:<port>/`) and the installed app loads it in place of its
 * own. Main accepts a localhost address only and asks natively at every
 * launch before loading it: this page only stores the choice.
 *
 * Three states, never collapsed: loading, error, read.
 *
 * @module components/settings/pages/CustomInterfaceSection
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { HairlineToggle } from '../../ui/HairlineToggle';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

type Reading =
  | { kind: 'loading' }
  | { kind: 'error'; error: string }
  | { kind: 'read'; view: CustomInterfaceViewT };

/** The i18n key of a refusal code from main; anything else is a write failure. Not exported: a component file exports components only (Fast Refresh). */
function customInterfaceErrorKey(code: string): string {
  if (code === 'NO_URL') return 'customInterface.errNoUrl';
  if (code === 'URL_INVALID') return 'customInterface.errUrlInvalid';
  if (code === 'NOT_LOCALHOST') return 'customInterface.errNotLocalhost';
  if (code === 'NO_PORT') return 'customInterface.errNoPort';
  return 'customInterface.errSave';
}

/** The person's own interface: a switch, its address, and what this launch does with it. */
export default function CustomInterfaceSection(): JSX.Element {
  const { t } = useI18n();
  const [reading, setReading] = useState<Reading>({ kind: 'loading' });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.customInterface.get(), 'customInterface.get')
      .then((r) => {
        if (!alive) return;
        if (r?.success && r.data) { setReading({ kind: 'read', view: r.data }); setDraft(r.data.url); }
        else setReading({ kind: 'error', error: r?.error ?? 'UNREADABLE' });
      })
      .catch((err: unknown) => { if (alive) setReading({ kind: 'error', error: err instanceof Error ? err.message : String(err) }); });
    return () => { alive = false; };
  }, []);

  /**
   * `withUrl` false only for the switch turned OFF: turning off must never be
   * refused because of what sits in the field.
   */
  const save = async (enabled: boolean, withUrl = true): Promise<void> => {
    // Switched on with an empty field: say what is missing, not "unreadable address" (seen 2026-12-08).
    if (withUrl && draft.trim() === '' && enabled) { setError('NO_URL'); return; }
    setBusy(true);
    setSaved(false);
    setError(null);
    try {
      const req = withUrl ? { enabled, url: draft } : { enabled };
      const r = await withIpcTimeout(window.mnemo.customInterface.set(req), 'customInterface.set');
      if (r?.success && r.data) { setReading({ kind: 'read', view: r.data }); setDraft(r.data.url); setSaved(true); }
      else setError(r?.error ?? 'WRITE_FAILED');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const restartApp = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const r = await withIpcTimeout(window.mnemo.system.restart(), 'system.restart');
      if (r && !r.success) setError(r.error ?? 'RESTART_FAILED');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const view = reading.kind === 'read' ? reading.view : null;
  const status = !view ? null
    : !view.honoured ? t('customInterface.devBuild')
      : view.active ? t('customInterface.active')
        : view.enabled ? t('customInterface.nextLaunch')
          : t('customInterface.off');

  return (
    <div
      data-testid="custom-interface"
      style={{
        display: 'flex', flexDirection: 'column', gap: '10px', padding: '14px 16px',
        background: 'var(--bg-surface)', borderRadius: '10px',
        border: `1px solid ${view?.enabled ? 'var(--accent-warning-border, var(--border-subtle))' : 'var(--border-subtle)'}`,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{t('customInterface.label')}</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45, marginTop: '3px' }}>{t('customInterface.desc')}</div>
        </div>
        {view && (
          <HairlineToggle
            on={view.enabled}
            disabled={busy}
            label={t('customInterface.label')}
            onToggle={() => { if (!busy) void save(!view.enabled, !view.enabled); }}
          />
        )}
      </div>

      {reading.kind === 'loading' && (
        <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('customInterface.loading')}</div>
      )}
      {reading.kind === 'error' && (
        <div role="alert" data-testid="custom-interface-load-error" style={{ fontSize: '11px', color: 'var(--accent-danger, var(--text-secondary))' }}>
          {t('customInterface.loadError', { error: reading.error })}
        </div>
      )}

      {view && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="url"
              value={draft}
              placeholder="http://localhost:5173"
              aria-label={t('customInterface.urlLabel')}
              data-testid="custom-interface-url"
              disabled={busy}
              onChange={(e) => { setDraft(e.target.value); setSaved(false); setError(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') void save(true); }}
              style={{
                flex: 1, minWidth: 0, height: 32, padding: '0 10px', borderRadius: 7, fontSize: 12,
                background: 'var(--bg-void, var(--bg-surface))', color: 'var(--text-primary)',
                border: '1px solid var(--border-subtle)', fontFamily: 'var(--font-mono, monospace)',
              }}
            />
            <button
              type="button"
              disabled={busy || (draft.trim() === view.url && view.enabled)}
              onClick={() => { void save(true); }}
              data-testid="custom-interface-save"
              style={{
                flexShrink: 0, height: 32, padding: '0 14px', borderRadius: 8,
                cursor: busy || (draft.trim() === view.url && view.enabled) ? 'default' : 'pointer',
                border: '1px solid var(--border-subtle)', background: 'transparent',
                color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600,
              }}
            >
              {t('customInterface.save')}
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <div data-testid="custom-interface-status" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>{status}</div>
              {saved && (
                <span data-testid="custom-interface-saved" style={{ fontSize: '11px', fontWeight: 600, color: 'var(--accent-success, var(--accent-primary, var(--text-primary)))' }}>
                  {t('customInterface.saved')}
                </span>
              )}
            </div>
            {view.honoured && view.enabled && (
              <button
                type="button"
                disabled={busy}
                onClick={() => { void restartApp(); }}
                data-testid="custom-interface-restart"
                style={{
                  flexShrink: 0, height: 28, padding: '0 12px', borderRadius: 7,
                  cursor: busy ? 'default' : 'pointer',
                  border: '1px solid var(--border-subtle)', background: 'transparent',
                  color: 'var(--text-primary)', fontSize: 11, fontWeight: 600,
                }}
              >
                {t('customInterface.restart')}
              </button>
            )}
          </div>
        </>
      )}

      {error && (
        <div role="alert" data-testid="custom-interface-error" style={{ fontSize: '11px', color: 'var(--accent-danger, var(--text-secondary))' }}>
          {t(customInterfaceErrorKey(error), { error })}
        </div>
      )}
    </div>
  );
}
