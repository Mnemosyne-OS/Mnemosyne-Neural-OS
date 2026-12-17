// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaSettingsPopover — the gear icon's panel.
 *
 * One real setting today (how far ahead a new appointment's reminder
 * defaults to, agendaPrefs.ts), and an HONEST placeholder for external
 * calendar import/sync: named and visible because Tony asked for the entry
 * point, but explicitly "not yet" rather than a toggle that does nothing —
 * a control with no observable effect reads as a broken one (doc 59's own
 * rule, repeated here on purpose).
 */
import { useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { useDismissOnOutside } from '../../../hooks/useDismissOnOutside';
import { MINUTES_BEFORE_PRESETS } from './agendaShared';
import { PREP_LEAD_PRESETS, readPrepLeadMinutes, writePrepLeadMinutes } from './agendaPrefs';

export interface AgendaSettingsPopoverProps {
  open: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLElement | null>;
  defaultAlarmMinutes: number | null;
  onChangeDefaultAlarm: (minutes: number | null) => void;
  /** The Google Calendar line (doc 153), drawn by the widget that owns its state. */
  googleSection?: React.ReactNode;
  /** ICS subscriptions and CalDAV accounts (doc 168 lot 4). */
  sourcesSection?: React.ReactNode;
  /** One eye per calendar shown (doc 168 lot 4). */
  layersSection?: React.ReactNode;
}

function alarmOptionLabel(minutes: number, t: (k: string, o?: Record<string, string | number>) => string): string {
  if (minutes === 0) return t('agenda.alarm.atTime');
  if (minutes === 60) return t('agenda.alarm.hourBefore');
  if (minutes === 1440) return t('agenda.alarm.dayBefore');
  return t('agenda.alarm.minutesBefore', { n: minutes });
}

export default function AgendaSettingsPopover({
  open, onClose, triggerRef, defaultAlarmMinutes, onChangeDefaultAlarm, googleSection, sourcesSection, layersSection,
}: AgendaSettingsPopoverProps) {
  const { t } = useI18n();
  const panelRef = useRef<HTMLDivElement>(null);
  useDismissOnOutside(open, onClose, [panelRef, triggerRef]);
  // The meeting card's lead time (doc 154): a machine preference read by the
  // canvas's prep hook at each tick, so writing it is all a change needs.
  const [prepLead, setPrepLead] = useState<number | null>(() => readPrepLeadMinutes());

  if (!open) return null;

  return (
    <div
      ref={panelRef}
      data-testid="agenda-settings-popover"
      style={{
        position: 'absolute', top: 34, right: 8, zIndex: 20, width: 220,
        // The other calendars and the layers make it taller than a small window.
        maxHeight: 'calc(100% - 44px)', overflowY: 'auto',
        background: 'var(--bg-panel, #10121a)', border: '1px solid var(--border-subtle)',
        borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
        padding: 10, display: 'flex', flexDirection: 'column', gap: 10,
      }}
    >
      <div style={{
        fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.1em',
        textTransform: 'uppercase', color: 'var(--text-muted)',
      }}>
        {t('agenda.settingsTitle')}
      </div>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
          {t('agenda.defaultAlarmLabel')}
        </span>
        <select
          data-testid="agenda-default-alarm-select"
          value={defaultAlarmMinutes ?? 'off'}
          onChange={e => onChangeDefaultAlarm(e.target.value === 'off' ? null : Number(e.target.value))}
          style={{
            background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 4,
            padding: '5px 8px', fontSize: 10, color: 'var(--text-primary)',
          }}
        >
          <option value="off">{t('agenda.alarm.none')}</option>
          {MINUTES_BEFORE_PRESETS.map(n => (
            <option key={n} value={n}>{alarmOptionLabel(n, t)}</option>
          ))}
        </select>
      </label>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
          {t('agenda.prepLeadLabel')}
        </span>
        <select
          data-testid="agenda-prep-lead-select"
          value={prepLead ?? 'off'}
          onChange={e => {
            const next = e.target.value === 'off' ? null : Number(e.target.value);
            setPrepLead(next);
            writePrepLeadMinutes(next);
          }}
          style={{
            background: 'var(--bg-input)', border: '1px solid var(--border-subtle)', borderRadius: 4,
            padding: '5px 8px', fontSize: 10, color: 'var(--text-primary)',
          }}
        >
          <option value="off">{t('agenda.prepLeadOff')}</option>
          {PREP_LEAD_PRESETS.map(n => (
            <option key={n} value={n}>{t('agenda.alarm.minutesBefore', { n })}</option>
          ))}
        </select>
      </label>

      <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ fontSize: 9, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
          {t('agenda.syncTitle')}
        </div>
        {googleSection}
        {sourcesSection}
      </div>
      {layersSection && (
        <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
          {layersSection}
        </div>
      )}
    </div>
  );
}
