// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DailyAssistantSettings — the morning briefing's choices (doc 154 lot 3) and
 * « do not disturb » during an appointment (lot 4), shown on the
 * Notifications page.
 *
 * Off by default. The hour is a wall-clock time; set after it has passed
 * today, the first briefing is tomorrow's (a card appearing the moment the
 * hour is typed would be the setting acting on its own).
 *
 * 🚨 Telegram takes TWO gestures: the person ticks that the text leaves the
 * machine (the date is kept), then turns the switch on. The switch stays
 * greyed until the box is ticked; unticking the box turns it off.
 *
 * The evening journal (lot 6) takes the same hour and the same two marks as
 * the briefing (`setTime` below, per moment): off by default; set after it has
 * passed today, the first proposal is tomorrow's.
 *
 * « Do not disturb » has three positions: appointments with people or a video
 * link (the default), all appointments, never. The hint says what goes quiet
 * and what stays.
 *
 * 2026-11-14 (MAIL-1): the briefing card says whether the inbox is in the
 * briefing, read from Settings › Mail where that box lives, with the button
 * that opens it.
 *
 * @module settings/pages/DailyAssistantSettings
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { panelBtn, panelCard } from '../panelStyles';
import { BellOff, NotebookPen, Sunrise } from 'lucide-react';
import { QUIET_MODES, useDailyPrefs, writeDailyPrefs, writeSkippedDay, type DailyMoment } from '../../widgets/agenda/dailyPrefs';
import { skippedDayWhenSet } from '../../widgets/agenda/briefingModel';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { openSettingsAt } from '../../../lib/settingsDeepLink';

/** The hour offered when the briefing is switched on. */
const DEFAULT_TIME = '08:00';
/** The hour offered when the evening journal is switched on. */
const DEFAULT_JOURNAL_TIME = '21:00';

const ROW: React.CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 10, padding: '7px 0' };
const LABEL: React.CSSProperties = { display: 'block', fontSize: 12.5, color: 'var(--text-primary)' };
const HINT: React.CSSProperties = { display: 'block', fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.5, marginTop: 2 };
const BOX: React.CSSProperties = { marginTop: 2, flexShrink: 0, accentColor: 'var(--accent)' };

/**
 * Sets the hour. A time already past today skips today (the first briefing is
 * tomorrow's); a time still ahead clears that skip, so switching on at 15:00
 * (08:00 offered, past) then typing 15:02 gives today's briefing at 15:02. A
 * briefing already DELIVERED today is never given again: that mark is not
 * the setting's to touch.
 */
function setTime(time: string | null, moment: DailyMoment = 'briefing'): void {
  writeDailyPrefs(moment === 'briefing' ? { briefingTime: time } : { journalTime: time });
  writeSkippedDay(skippedDayWhenSet(Date.now(), time), moment);
}

/**
 * What the mail account says about the briefing: reading, unreadable, no
 * account, in, ticked without a password (so not in), or out.
 */
type MailLine = 'loading' | 'unread' | 'none' | 'in' | 'noPassword' | 'out';

const MAIL_LINE_KEY: Record<Exclude<MailLine, 'loading'>, string> = {
  in: 'briefing.settingsMailIn',
  noPassword: 'briefing.settingsMailNoPassword',
  out: 'briefing.settingsMailOut',
  none: 'briefing.settingsMailNone',
  unread: 'briefing.settingsMailUnread',
};

/**
 * MAIL-1 (2026-11-14): « Mail: included / not included » in the briefing's own
 * card, and the button to Settings › Mail where the box is. A status that could
 * not be read is said as such, never shown as « not included ». A box ticked on
 * an account saved without its app password is not « included »: main reads no
 * inbox without one (NO_PASSWORD), so the line says what is missing.
 */
function BriefingMailLine(): JSX.Element {
  const { t } = useI18n();
  const [line, setLine] = useState<MailLine>('loading');

  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.mail.status(), 'mail.status')
      .then((res) => {
        if (!alive) return;
        if (!res?.success || !res.data) {
          console.warn('[BRIEFING] mail status refused:', res?.error);
          setLine('unread');
        } else if (res.data.state === 'unreadable') {
          setLine('unread');
        } else if (res.data.state === 'none' || !res.data.account) {
          setLine('none');
        } else if (!res.data.account.inBriefing) {
          setLine('out');
        } else {
          setLine(res.data.hasPassword ? 'in' : 'noPassword');
        }
      })
      .catch((err: unknown) => {
        console.warn('[BRIEFING] mail status unreadable:', err instanceof Error ? err.message : err);
        if (alive) setLine('unread');
      });
    return () => { alive = false; };
  }, []);

  return (
    <div data-testid="briefing-mail" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '2px 0 8px 24px' }}>
      <span data-testid="briefing-mail-state" style={{ fontSize: 12, color: line === 'in' ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
        {line === 'loading' ? t('mail.settings.loading') : t(MAIL_LINE_KEY[line])}
      </span>
      <button type="button" data-testid="briefing-mail-open" onClick={() => openSettingsAt({ page: 'mail' })} style={panelBtn}>
        {t('mailbox.openSettings')}
      </button>
    </div>
  );
}

/** The briefing's panel (hour, then Telegram with its confirmation), and « do not disturb ». */
export default function DailyAssistantSettings(): JSX.Element {
  const { t } = useI18n();
  const prefs = useDailyPrefs();
  const on = prefs.briefingTime !== null;
  const journalOn = prefs.journalTime !== null;

  return (
    <>
    <div style={panelCard} data-testid="briefing-settings">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <span style={{ display: 'flex', color: 'var(--text-secondary)' }}><Sunrise size={14} /></span>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{t('settings.briefing.title')}</span>
      </div>

      {/* Doc 282 lot 1: the My Day screen, shown on its own once a day. */}
      <label style={{ ...ROW, cursor: 'pointer' }}>
        <input
          type="checkbox"
          data-testid="my-day-auto-open"
          checked={prefs.myDayAutoOpen}
          onChange={(e) => writeDailyPrefs({ myDayAutoOpen: e.target.checked })}
          style={BOX}
        />
        <span style={{ minWidth: 0 }}>
          <span style={LABEL}>{t('settings.briefing.myDayAutoOpen')}</span>
          <span style={HINT}>{t('settings.briefing.myDayAutoOpenHint')}</span>
        </span>
      </label>

      <label style={{ ...ROW, cursor: 'pointer' }}>
        <input
          type="checkbox"
          data-testid="briefing-on"
          checked={on}
          onChange={(e) => setTime(e.target.checked ? DEFAULT_TIME : null)}
          style={BOX}
        />
        <span style={{ minWidth: 0 }}>
          <span style={LABEL}>{t('settings.briefing.on')}</span>
          <span style={HINT}>{t('settings.briefing.onHint')}</span>
        </span>
      </label>

      {on && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)', padding: '2px 0 8px 24px' }}>
          {t('settings.briefing.time')}
          <input
            type="time"
            data-testid="briefing-time"
            value={prefs.briefingTime ?? DEFAULT_TIME}
            onChange={(e) => { if (e.target.value) setTime(e.target.value); }}
            style={{
              fontSize: 12, padding: '3px 6px', borderRadius: 4,
              background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
            }}
          />
        </label>
      )}

      <BriefingMailLine />

      <div style={{ paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
        <label style={{ ...ROW, cursor: 'pointer' }}>
          <input
            type="checkbox"
            data-testid="briefing-telegram-consent"
            checked={prefs.telegramConsentAt !== null}
            onChange={(e) => writeDailyPrefs({ telegramConsentAt: e.target.checked ? new Date().toISOString() : null })}
            style={BOX}
          />
          <span style={{ minWidth: 0 }}>
            <span style={LABEL}>{t('settings.briefing.telegramConsent')}</span>
            <span style={HINT}>{t('settings.briefing.telegramConsentHint')}</span>
          </span>
        </label>
        <label style={{ ...ROW, cursor: prefs.telegramConsentAt ? 'pointer' : 'default', opacity: prefs.telegramConsentAt ? 1 : 0.55 }}>
          <input
            type="checkbox"
            data-testid="briefing-telegram"
            checked={prefs.briefingTelegram}
            disabled={prefs.telegramConsentAt === null}
            onChange={(e) => writeDailyPrefs({ briefingTelegram: e.target.checked })}
            style={BOX}
          />
          <span style={{ minWidth: 0 }}>
            <span style={LABEL}>{t('settings.briefing.telegram')}</span>
            <span style={HINT}>{t('settings.briefing.telegramHint')}</span>
          </span>
        </label>
      </div>
    </div>

    <div style={panelCard} data-testid="journal-settings">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <span style={{ display: 'flex', color: 'var(--text-secondary)' }}><NotebookPen size={14} /></span>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{t('settings.journal.title')}</span>
      </div>
      <label style={{ ...ROW, cursor: 'pointer' }}>
        <input
          type="checkbox"
          data-testid="journal-on"
          checked={journalOn}
          onChange={(e) => setTime(e.target.checked ? DEFAULT_JOURNAL_TIME : null, 'journal')}
          style={BOX}
        />
        <span style={{ minWidth: 0 }}>
          <span style={LABEL}>{t('settings.journal.on')}</span>
          <span style={HINT}>{t('settings.journal.onHint')}</span>
        </span>
      </label>
      {journalOn && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)', padding: '2px 0 8px 24px' }}>
          {t('settings.briefing.time')}
          <input
            type="time"
            data-testid="journal-time"
            value={prefs.journalTime ?? DEFAULT_JOURNAL_TIME}
            onChange={(e) => { if (e.target.value) setTime(e.target.value, 'journal'); }}
            style={{
              fontSize: 12, padding: '3px 6px', borderRadius: 4,
              background: 'var(--bg-surface)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
            }}
          />
        </label>
      )}
    </div>

    <div style={panelCard} data-testid="quiet-settings">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <span style={{ display: 'flex', color: 'var(--text-secondary)' }}><BellOff size={14} /></span>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{t('settings.quiet.title')}</span>
      </div>
      <div role="radiogroup" aria-label={t('settings.quiet.title')}>
        {QUIET_MODES.map((mode) => (
          <label key={mode} style={{ ...ROW, cursor: 'pointer', padding: '4px 0' }}>
            <input
              type="radio"
              name="quiet-mode"
              data-testid={`quiet-${mode}`}
              checked={prefs.quietMode === mode}
              onChange={() => writeDailyPrefs({ quietMode: mode })}
              style={BOX}
            />
            <span style={LABEL}>{t(`settings.quiet.${mode}`)}</span>
          </label>
        ))}
      </div>
      <span style={HINT}>{t('settings.quiet.hint')}</span>
    </div>
    </>
  );
}
