// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaSourcesSection — the gear's « other calendars » block (doc 168
 * lot 4): each ICS subscription or CalDAV account with its colour, its
 * switch, what its last sync read, its calendars (CalDAV), and a button to add
 * one. Every refusal is said with its own sentence.
 *
 * @module widgets/agenda/AgendaSourcesSection
 */
import { useState } from 'react';
import { Plus, RefreshCw, X } from 'lucide-react';
import type { CalendarSourcesApi } from './useCalendarSources';
import type { SourceSyncResult } from './agendaExternalSync';
import { sourceErrorText } from './agendaSourceErrors';

type T = (key: string, params?: Record<string, string | number>) => string;

export interface AgendaSourcesSectionProps {
  sources: CalendarSourcesApi;
  /**
   * Opens the add dialog. The dialog lives with the widget, not in the gear:
   * the gear closes on any press outside it, and a press in a portalled
   * dialog is outside it.
   */
  onAddClick: () => void;
  lang: string;
  t: T;
}

export default function AgendaSourcesSection({ sources, onAddClick, lang, t }: AgendaSourcesSectionProps) {
  const [rowError, setRowError] = useState<{ id: string; code: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const list = sources.sources;

  const small: React.CSSProperties = { fontSize: 9, lineHeight: 1.5, color: 'var(--text-muted)' };
  const iconButton: React.CSSProperties = {
    background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 2,
  };

  return (
    <div data-testid="agenda-sources-section" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ flex: 1, fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
          {t('agenda.sources.title')}
        </span>
        {list && list.length > 0 && (
          <button type="button" onClick={() => { void sources.syncNow(); }} disabled={sources.syncing}
            title={t('agenda.google.sync')} aria-label={t('agenda.google.sync')} style={iconButton}>
            <RefreshCw size={10} className={sources.syncing ? 'spin' : ''} />
          </button>
        )}
      </div>

      {list === null && <div style={small}>{t('agenda.loading')}</div>}
      {sources.listError && <div role="alert" style={{ ...small, color: 'var(--accent-danger)' }}>{sourceErrorText(sources.listError, t)}</div>}

      {list?.map(src => (
        <SourceRow key={src.id} src={src} result={sources.results[src.id]} sources={sources} lang={lang} t={t}
          rowError={rowError} setRowError={setRowError} confirmRemove={confirmRemove} setConfirmRemove={setConfirmRemove}
          small={small} iconButton={iconButton} />
      ))}

      <button type="button" data-testid="agenda-source-add" onClick={onAddClick} style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
        padding: '5px 8px', borderRadius: 4, fontSize: 10, cursor: 'pointer',
        background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
      }}>
        <Plus size={10} /> {t('agenda.sources.add')}
      </button>

    </div>
  );
}

/** What the last sync of one source says, or '' when there is nothing to say. */
function sourceLine(src: CalendarSourceDTO, result: SourceSyncResult | undefined, lang: string, t: T): string {
  let line = '';
  if (!src.enabled) line = t('agenda.sources.off');
  else if (result && !result.ok) line = sourceErrorText(result.error ?? 'NETWORK', t);
  else if (result) {
    line = t('agenda.sources.lastSync', {
      time: new Date(result.at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }),
      count: result.read,
    });
    if (result.skipped > 0) line += ` ${t('agenda.sources.skipped', { count: result.skipped })}`;
    if (result.failedCalendars) line += ` ${t('agenda.google.sum.failed', { count: result.failedCalendars })}`;
  }
  return line;
}

interface SourceRowProps {
  src: CalendarSourceDTO;
  result: SourceSyncResult | undefined;
  sources: CalendarSourcesApi;
  lang: string;
  t: T;
  rowError: { id: string; code: string } | null;
  setRowError: (e: { id: string; code: string } | null) => void;
  confirmRemove: string | null;
  setConfirmRemove: (id: string | null) => void;
  small: React.CSSProperties;
  iconButton: React.CSSProperties;
}

/** One source: its switch, colour, name, kind, remove (with its confirm), sync line, refusal and calendars. */
function SourceRow({ src, result, sources, lang, t, rowError, setRowError, confirmRemove, setConfirmRemove, small, iconButton }: SourceRowProps) {
  const line = sourceLine(src, result, lang, t);
  return (
    <div data-testid="agenda-source-row" style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '4px 0', borderTop: '1px solid var(--border-subtle)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input type="checkbox" checked={src.enabled} aria-label={src.name}
          onChange={async e => {
            const err = await sources.update({ id: src.id, enabled: e.target.checked });
            setRowError(err ? { id: src.id, code: err } : null);
          }} />
        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: src.color, flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={src.host}>
          {src.name}
        </span>
        <span style={{ ...small, fontSize: 8 }}>{t(`agenda.sources.kind.${src.kind}`)}</span>
        {confirmRemove === src.id ? (
          <button type="button" data-testid="agenda-source-remove-confirm"
            onClick={async () => {
              setConfirmRemove(null);
              const err = await sources.remove(src.id);
              if (err) setRowError({ id: src.id, code: err });
            }}
            style={{ fontSize: 9, background: 'none', border: '1px solid var(--accent-danger)', borderRadius: 4, color: 'var(--accent-danger)', cursor: 'pointer', padding: '0 5px' }}>
            {t('agenda.sources.removeConfirm')}
          </button>
        ) : (
          <button type="button" data-testid="agenda-source-remove" onClick={() => setConfirmRemove(src.id)}
            title={t('agenda.sources.remove')} aria-label={t('agenda.sources.remove')} style={iconButton}>
            <X size={10} />
          </button>
        )}
      </div>
      {line && (
        <div role={result && !result.ok ? 'alert' : undefined}
          style={{ ...small, ...(result && !result.ok ? { color: 'var(--accent-danger)' } : {}) }}>
          {line}
        </div>
      )}
      {rowError?.id === src.id && <div role="alert" style={{ ...small, color: 'var(--accent-danger)' }}>{sourceErrorText(rowError.code, t)}</div>}
      {src.kind === 'caldav' && src.enabled && src.calendars && src.calendars.length > 1 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 16 }}>
          {src.calendars.map(cal => (
            <label key={cal.url} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 9, cursor: 'pointer' }}>
              <input type="checkbox" checked={cal.enabled}
                onChange={async e => {
                  const err = await sources.update({ id: src.id, calendars: [{ url: cal.url, enabled: e.target.checked }] });
                  setRowError(err ? { id: src.id, code: err } : null);
                }} />
              <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: cal.color ?? src.color }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cal.name}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
