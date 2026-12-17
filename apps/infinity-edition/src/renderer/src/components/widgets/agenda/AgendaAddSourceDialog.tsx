// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaAddSourceDialog — add a calendar (doc 168 lot 4): iCloud, any CalDAV
 * server (Fastmail, Nextcloud…), or a subscription address (Outlook, holidays,
 * sports, anything that publishes an `.ics`).
 *
 * Portalled to the body: it reads at screen size however far the board is
 * (AgendaQuickAdd's reason). The person types the address and, for CalDAV, the
 * password: main validates by reading the calendar once, then seals both and
 * never hands them back. The dialog closes only when main says it is added.
 *
 * iCloud takes an APP-SPECIFIC password (Apple's only door for a CalDAV
 * client): the dialog says so in one line and links to the page that makes one.
 */
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { sourceErrorText } from './agendaSourceErrors';

type Kind = 'icloud' | 'caldav' | 'ics';
const KINDS: Kind[] = ['icloud', 'caldav', 'ics'];
const ICLOUD_SERVER = 'https://caldav.icloud.com';
const APPLE_PASSWORDS_PAGE = 'https://account.apple.com/account/manage';
const DIALOG_Z = 9999;

export interface AgendaAddSourceDialogProps {
  onAdd: (req: { kind: 'ics' | 'caldav'; url: string; username?: string; password?: string; name?: string }) =>
    Promise<{ ok: true } | { ok: false; error: string }>;
  onClose: () => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export default function AgendaAddSourceDialog({ onAdd, onClose, t }: AgendaAddSourceDialogProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [kind, setKind] = useState<Kind>('icloud');
  const [url, setUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkError, setLinkError] = useState(false);
  useDismissOnOutside(!busy, onClose, [panelRef]);

  const needsAccount = kind !== 'ics';
  const canSubmit = !busy && (kind === 'icloud' || url.trim().length > 0) && (!needsAccount || (username.trim() && password));

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    const res = await onAdd({
      kind: kind === 'ics' ? 'ics' : 'caldav',
      url: kind === 'icloud' ? ICLOUD_SERVER : url.trim(),
      ...(needsAccount ? { username: username.trim(), password } : {}),
      ...(name.trim() ? { name: name.trim() } : kind === 'icloud' ? { name: 'iCloud' } : {}),
    });
    setBusy(false);
    if (res.ok) { setPassword(''); onClose(); } else setError(res.error);
  };

  const field: React.CSSProperties = {
    background: 'var(--bg-surface, var(--bg-input))', border: '1px solid var(--border-subtle)', borderRadius: 8,
    padding: '9px 12px', fontSize: 13, color: 'var(--text-primary)', fontFamily: 'inherit', width: '100%', boxSizing: 'border-box',
  };
  const tile = (on: boolean): React.CSSProperties => ({
    flex: '1 1 120px', padding: '10px 12px', borderRadius: 10, cursor: 'pointer', fontSize: 12, fontFamily: 'inherit',
    color: 'var(--text-primary)',
    background: on ? 'color-mix(in srgb, var(--success) 20%, transparent)' : 'color-mix(in srgb, var(--text-primary) 5%, transparent)',
    border: `${on ? 2 : 1}px solid ${on ? 'color-mix(in srgb, var(--success) 70%, transparent)' : 'var(--border-subtle)'}`,
  });

  return createPortal(
    <div data-testid="agenda-add-source-backdrop" onPointerDown={e => e.stopPropagation()} style={{
      position: 'fixed', inset: 0, zIndex: DIALOG_Z, background: 'color-mix(in srgb, var(--bg-void) 60%, transparent)', backdropFilter: 'blur(4px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <div ref={panelRef} role="dialog" aria-label={t('agenda.sources.add')} data-testid="agenda-add-source" style={{
        width: 'min(520px, calc(100vw - 32px))', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto', boxSizing: 'border-box',
        background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: 14,
        boxShadow: 'var(--shadow-widget)', color: 'var(--text-primary)', fontFamily: 'var(--font-family)',
        padding: '16px 20px 20px', display: 'flex', flexDirection: 'column', gap: 12,
      }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>{t('agenda.sources.add')}</div>
          <button type="button" onClick={onClose} aria-label={t('agenda.far.close')} title={t('agenda.far.close')}
            style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}>
            <X size={16} />
          </button>
        </div>

        <div role="radiogroup" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {KINDS.map(k => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} data-kind={k}
              onClick={() => { setKind(k); setError(null); }} style={tile(kind === k)}>
              {t(`agenda.sources.tile.${k}`)}
            </button>
          ))}
        </div>

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {kind !== 'icloud' && (
            <input type="url" data-testid="agenda-source-url" value={url} onChange={e => setUrl(e.target.value)}
              placeholder={kind === 'ics' ? t('agenda.sources.urlExampleIcs') : t('agenda.sources.urlExampleServer')} aria-label={t('agenda.sources.url')} style={field} />
          )}
          {needsAccount && (
            <>
              <input type="text" data-testid="agenda-source-user" value={username} onChange={e => setUsername(e.target.value)}
                autoComplete="username" placeholder={kind === 'icloud' ? t('agenda.sources.appleId') : t('agenda.sources.user')}
                aria-label={kind === 'icloud' ? t('agenda.sources.appleId') : t('agenda.sources.user')} style={field} />
              <input type="password" data-testid="agenda-source-password" value={password} onChange={e => setPassword(e.target.value)}
                autoComplete="off" placeholder={kind === 'icloud' ? t('agenda.sources.appPassword') : t('agenda.sources.password')}
                aria-label={kind === 'icloud' ? t('agenda.sources.appPassword') : t('agenda.sources.password')} style={field} />
            </>
          )}
          {kind === 'icloud' && (
            <button type="button" onClick={async () => {
              try {
                const res = await window.mnemo.openExternal(APPLE_PASSWORDS_PAGE);
                if (res && res.success === false) setLinkError(true);
              } catch (err) {
                console.warn('[agenda] the Apple page did not open:', err instanceof Error ? err.name : 'error');
                setLinkError(true);
              }
            }} style={{
              alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0, cursor: 'pointer',
              color: 'var(--accent)', fontSize: 12, textDecoration: 'underline',
            }}>
              {t('agenda.sources.makeAppPassword')} ↗
            </button>
          )}
          {linkError && <div role="alert" style={{ fontSize: 12, color: 'var(--accent-danger)' }}>{t('agenda.row.openFailed')}</div>}
          <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder={t('agenda.sources.name')}
            aria-label={t('agenda.sources.name')} style={field} />

          {error && <div role="alert" data-testid="agenda-source-error" style={{ fontSize: 12, color: 'var(--accent-danger)' }}>{sourceErrorText(error, t)}</div>}

          <button type="submit" data-testid="agenda-source-submit" disabled={!canSubmit} style={{
            padding: '10px 14px', borderRadius: 10, fontSize: 13, fontFamily: 'inherit', cursor: canSubmit ? 'pointer' : 'default',
            color: 'var(--text-primary)',
            background: canSubmit ? 'color-mix(in srgb, var(--success) 24%, transparent)' : 'transparent',
            border: `1px solid ${canSubmit ? 'color-mix(in srgb, var(--success) 60%, transparent)' : 'var(--border-subtle)'}`,
          }}>
            {busy ? t('agenda.sources.checking') : t('agenda.sources.connect')}
          </button>
        </form>
      </div>
    </div>,
    document.body,
  );
}
