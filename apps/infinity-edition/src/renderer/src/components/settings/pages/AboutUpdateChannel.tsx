// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AboutUpdateChannel — which releases this install receives: stable or beta.
 *
 * A beta is a version published before it is given to everyone (doc 91 §10).
 * The choice lives in a file main reads at boot; this card only shows it and
 * asks main to change it. What is drawn as chosen is what main answered it
 * kept, never the button that was pressed: a write that failed leaves the
 * card on the channel still on disk, with the error under it.
 *
 * Three states:
 *   - loading  — nothing drawn, like the other About cards;
 *   - unknown  — the channel could not be read: said, with no choice offered
 *                (a choice drawn on a guess could move the install);
 *   - read     — the two channels, the chosen one in the app's accent.
 *
 * Below the choice, two ways to get the latest version by hand (field report
 * 2026-11-30, a download stuck at 0 B): "check now", which re-offers a
 * version even after "Later", and the release page, which works on every
 * install, including one whose updater is off or stuck.
 *
 * @module components/settings/pages/AboutUpdateChannel
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';

type Channel = UpdateChannelStatus['channel'];
const CHANNELS: Channel[] = ['stable', 'beta'];
/** Literal keys, never built from the channel: a key search must find them. */
const LABEL: Record<Channel, string> = { stable: 'about.updates.stable', beta: 'about.updates.beta' };
const DESC: Record<Channel, string> = { stable: 'about.updates.stableDesc', beta: 'about.updates.betaDesc' };

/** The release GitHub serves as latest: right for every install, whatever its version. */
const LATEST_RELEASE_URL = 'https://github.com/Mnemosyne-OS/Mnemosyne-Neural-OS/releases/latest';
/** Main gives the check 15 s; this only covers an IPC that never answers. */
const CHECK_UI_TIMEOUT_MS = 20_000;

export default function AboutUpdateChannel() {
  const { t } = useI18n();
  const [status, setStatus] = useState<UpdateChannelStatus | null>(null);
  const [unknown, setUnknown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<UpdateCheckNowResult | null>(null);

  const checkNow = (): void => {
    if (checking) return;
    setChecking(true);
    setChecked(null);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('TIMEOUT')), CHECK_UI_TIMEOUT_MS);
    });
    Promise.race([window.mnemo.update.checkNow(), timeout])
      .then((r) => {
        if (r.success && r.data) setChecked(r.data);
        else { setChecked({ status: 'error', error: r.error ?? 'UNKNOWN' }); console.warn('[update] check now failed:', r.error); }
      })
      .catch((err) => { setChecked({ status: 'error', error: String((err as Error)?.message ?? err) }); console.warn('[update] check now failed:', err); })
      .finally(() => { if (timer) clearTimeout(timer); setChecking(false); });
  };

  const openLatest = (): void => {
    window.mnemo.openExternal(LATEST_RELEASE_URL)
      .then((r) => { if (!r.success) console.warn('[update] release page refused:', r.error); })
      .catch((err) => console.warn('[update] release page failed:', err));
  };

  const checkedLine = (r: UpdateCheckNowResult): string => {
    switch (r.status) {
      case 'upToDate': return t('about.updates.upToDate', { version: r.version });
      case 'available': return t('about.updates.available', { version: r.version });
      case 'downloading': return t('about.updates.downloading', { version: r.version });
      case 'inactive': return t('about.updates.checkInactive');
      case 'error': return t('about.updates.checkFailed', { error: r.error });
    }
  };

  useEffect(() => {
    let alive = true;
    window.mnemo.update.getChannel()
      .then((r) => {
        if (!alive) return;
        if (r.success && r.data) setStatus(r.data);
        else { setUnknown(true); console.warn('[update-channel] get failed:', r.error); }
      })
      .catch((err) => { if (alive) { setUnknown(true); console.warn('[update-channel] get failed:', err); } });
    return () => { alive = false; };
  }, []);

  const choose = (channel: Channel): void => {
    if (saving || !status || status.channel === channel) return;
    setSaving(true);
    setError(null);
    window.mnemo.update.setChannel(channel)
      .then((r) => {
        if (r.success && r.data) setStatus(r.data);
        else { setError(r.error ?? 'UNKNOWN'); console.warn('[update-channel] set failed:', r.error); }
      })
      .catch((err) => { setError(String(err)); console.warn('[update-channel] set failed:', err); })
      .finally(() => setSaving(false));
  };

  if (!status && !unknown) return null;

  return (
    <div
      data-testid="about-update-channel"
      style={{
        display: 'flex', flexDirection: 'column', gap: '10px', padding: '14px 16px',
        background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px',
      }}
    >
      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', letterSpacing: '0.12em', textTransform: 'uppercase' }}>
        {t('about.updates.title')}
      </div>

      {status ? (
        <>
          <div role="radiogroup" aria-label={t('about.updates.title')} style={{ display: 'flex', gap: '8px' }}>
            {CHANNELS.map((c) => {
              const chosen = status.channel === c;
              return (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  disabled={saving}
                  onClick={() => choose(c)}
                  data-testid={`about-update-channel-${c}`}
                  style={{
                    flex: 1, fontSize: '12px', fontWeight: 600, padding: '8px 12px', borderRadius: '8px',
                    cursor: saving ? 'default' : 'pointer', fontFamily: 'inherit',
                    background: chosen ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'transparent',
                    border: `1px solid ${chosen ? 'var(--accent)' : 'var(--border-subtle)'}`,
                    color: chosen ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {t(LABEL[c])}
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
            {t(DESC[status.channel])}
          </div>
          {!status.active && (
            <div data-testid="about-update-channel-inactive" style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
              {t('about.updates.inactive')}
            </div>
          )}
        </>
      ) : (
        <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{t('about.updates.unknown')}</div>
      )}

      {error && (
        <div data-testid="about-update-channel-error" style={{ fontSize: '11px', color: 'var(--accent-error-text)' }}>
          {t('about.updates.saveFailed')} ({error})
        </div>
      )}

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={checkNow}
          disabled={checking}
          data-testid="about-update-check-now"
          style={{
            height: '32px', padding: '0 12px', fontSize: '12px', fontWeight: 600, borderRadius: '8px',
            fontFamily: 'inherit', cursor: checking ? 'default' : 'pointer',
            background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
            border: '1px solid var(--accent)', color: 'var(--accent)',
          }}
        >
          {checking ? t('about.updates.checking') : t('about.updates.checkNow')}
        </button>
        <button
          type="button"
          onClick={openLatest}
          data-testid="about-update-open-latest"
          style={{
            height: '32px', padding: '0 12px', fontSize: '12px', fontWeight: 600, borderRadius: '8px',
            fontFamily: 'inherit', cursor: 'pointer', background: 'transparent',
            border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
          }}
        >
          {t('about.updates.openLatest')}
        </button>
      </div>
      {checked && (
        <div
          data-testid="about-update-check-result"
          style={{
            fontSize: '12px', lineHeight: 1.45,
            color: checked.status === 'error' ? 'var(--accent-error-text)' : 'var(--text-secondary)',
          }}
        >
          {checkedLine(checked)}
        </div>
      )}
    </div>
  );
}
