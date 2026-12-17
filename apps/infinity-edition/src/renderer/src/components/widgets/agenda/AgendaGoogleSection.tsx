// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaGoogleSection — the Google Calendar line of the Agenda (doc 153): one
 * button that says what it will do (connect, reconnect, sync), and one line
 * that says where things stand. Every refusal is named with its next step.
 *
 * @module widgets/agenda/AgendaGoogleSection
 */
import { RefreshCw } from 'lucide-react';
import { googleErrorText, NEEDS_CONSENT, type GoogleCalendarState } from './useGoogleCalendar';
import { syncSummary } from './agendaGoogleSync';

type T = (key: string, params?: Record<string, string | number>) => string;

export interface AgendaGoogleSectionProps {
  google: GoogleCalendarState & {
    connect: () => Promise<void>;
    /** Signs the Agenda's Google connection out (YouTube's stays). */
    disconnect?: () => Promise<void>;
    sync: () => Promise<void>;
    setCalendarChosen?: (id: string, on: boolean) => void;
  };
  lang: string;
  t: T;
}

/**
 * The gear's Google Calendar block: a title, one button whose label is what
 * it will do, one line saying where things stand, and, while an account is
 * connected, a quieter button that signs the Agenda alone out. Draws the
 * state; owns none.
 */
export default function AgendaGoogleSection({ google, lang, t }: AgendaGoogleSectionProps) {
  const working = google.phase === 'checking' || google.phase === 'connecting' || google.phase === 'syncing';
  const blocked = working || google.phase === 'unavailable';
  const wantsConsent = google.phase === 'disconnected'
    || (google.phase === 'error' && !!google.error && NEEDS_CONSENT.has(google.error));
  const label = wantsConsent
    ? (google.account?.connected ? t('agenda.google.reconnect') : t('agenda.google.connect'))
    : t('agenda.google.sync');

  const line = googleLine(google, lang, t);

  return (
    <div data-testid="agenda-google-section" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
        {t('agenda.google.title')}
      </div>
      <button
        type="button"
        data-testid="agenda-google-button"
        disabled={blocked}
        onClick={() => { void (wantsConsent ? google.connect() : google.sync()); }}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          padding: '5px 8px', borderRadius: 4, fontSize: 10, cursor: blocked ? 'default' : 'pointer',
          background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
        }}
      >
        <RefreshCw size={10} className={working ? 'spin' : ''} />
        {label}
      </button>
      {google.account?.connected && google.disconnect && (
        <button
          type="button"
          data-testid="agenda-google-disconnect"
          disabled={blocked}
          onClick={() => { void google.disconnect?.(); }}
          style={{
            padding: '3px 8px', borderRadius: 4, fontSize: 9, cursor: blocked ? 'default' : 'pointer',
            background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
          }}
        >
          {t('agenda.google.disconnect')}
        </button>
      )}
      {line && (
        <div
          data-testid="agenda-google-line"
          role={google.phase === 'error' ? 'alert' : undefined}
          style={{
            fontSize: 9, lineHeight: 1.5,
            color: google.phase === 'error' ? 'var(--accent-danger)' : 'var(--text-muted)',
          }}
        >
          {line}
        </div>
      )}
      {google.calendarsError && (
        <div role="alert" data-testid="agenda-google-calendars-error" style={{ fontSize: 9, lineHeight: 1.5, color: 'var(--accent-danger)' }}>
          {t('agenda.google.calendarsUnread')} {googleErrorText(google.calendarsError, t)}
        </div>
      )}
      {/* Doc 168 lot 3: which of the person's Google calendars are synced. */}
      {google.calendars && google.calendars.length > 1 && google.setCalendarChosen && (
        <GoogleCalendarChoice google={google} calendars={google.calendars} blocked={blocked} t={t} />
      )}
    </div>
  );
}

/** Where things stand, in one line ('' when there is nothing to say). */
function googleLine(google: AgendaGoogleSectionProps['google'], lang: string, t: T): string {
  let line: string;
  if (google.phase === 'checking') line = t('agenda.google.checking');
  else if (google.phase === 'connecting') line = t('agenda.google.connecting');
  else if (google.phase === 'syncing') line = t('agenda.google.syncing');
  else if (google.phase === 'unavailable') line = t('agenda.google.unavailable');
  else if (google.phase === 'disconnected') line = t('agenda.google.disconnected');
  else if (google.phase === 'error') line = googleErrorText(google.error ?? 'generic', t);
  else if (google.last) {
    line = t('agenda.google.lastSync', {
      time: new Date(google.last.at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }),
      summary: syncSummary(google.last, t),
    });
  } else line = '';
  return line;
}

/** Doc 168 lot 3: which of the person's Google calendars are synced, one box each. */
function GoogleCalendarChoice({ google, calendars, blocked, t }: {
  google: AgendaGoogleSectionProps['google'];
  calendars: CalendarListEntryDTO[];
  blocked: boolean;
  t: T;
}) {
  return (
    <div data-testid="agenda-google-calendars" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {calendars.map(cal => {
        const on = google.chosen.includes(cal.id);
        const failed = google.last?.failedCalendars?.find(f => f.calendarId === cal.id);
        return (
          <label key={cal.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, cursor: blocked ? 'default' : 'pointer' }}>
            <input
              type="checkbox" checked={on} disabled={blocked}
              data-calendar-id={cal.id}
              onChange={e => google.setCalendarChosen?.(cal.id, e.target.checked)}
            />
            <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: '50%', background: cal.color ?? 'var(--accent)', flexShrink: 0 }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {cal.primary ? t('agenda.google.primary') : cal.name}
            </span>
            {failed && (
              <span role="alert" data-testid="agenda-google-calendar-failed" title={googleErrorText(failed.error, t)} style={{ fontSize: 9, color: 'var(--accent-danger)', flexShrink: 0 }}>
                {failed.error}
              </span>
            )}
          </label>
        );
      })}
    </div>
  );
}
