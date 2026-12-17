// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaDayWidget — ONE day of the calendar, in a window of its own.
 *
 * Field 2026-09-26: « si je clique sur le jour … je préfère juste que ce soit
 * un widget avec uniquement la journée qui apparaît, je réuse ça plus tard
 * autre part ». Not a modal over the Agenda, not a tab in it: a window, so it
 * can be parked anywhere, left open on another desktop, and opened from
 * anything that knows a date (today the far view; tomorrow whatever else —
 * lib/plannerDeepLink's `openAgendaDay`).
 *
 * 🚨 THE DAY IS THE WINDOW. The id carries the date (`agendaday-YYYY-MM-DD`,
 * lib/plannerDeepLink), so there is one window per day, it survives a boot
 * through the layout file, and asking for a day twice fronts the window it
 * already has. There are no arrows to walk to another day: a window that
 * changed its own date would no longer be the window its id names.
 *
 * ⛔ Nothing is duplicated. The rows are `AgendaEventRow`, the composer at the
 * foot is `AgendaAddForm` with the day preset, the list is
 * `agendaDayModel.itemsInDays` — the same function the Agenda window uses for
 * a picked day, so the two surfaces can never disagree about what is on it.
 * The store is the module singleton (agendaStore): a write here shows up in
 * the Agenda window in the same frame, and the alarm engine on the canvas sees
 * it whether or not either window is open.
 *
 * Three states before the list (rule 11): unread / no vault / error, each
 * with the Agenda window's own words.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import AgendaAddForm, { type AgendaDraftFields } from './agenda/AgendaAddForm';
import AgendaEventRow from './agenda/AgendaEventRow';
import { useAgendaStore } from './agenda/agendaStore';
import { useAgendaRingingIds } from './agenda/useAgendaAlarms';
import { addEvent, deleteEvent, editEvent } from './agenda/agendaActions';
import { dayTitle, itemsInDays } from './agenda/agendaDayModel';
import { defaultAlarm, dayKey, type AgendaEvent } from './agenda/agendaShared';
import { readDefaultAlarmMinutes } from './agenda/agendaPrefs';
import { applyLayers } from './agenda/agendaLayers';
import { readHiddenLayers, SOURCE_PREFS_EVENT } from './agenda/agendaSourcePrefs';
import { useTodoStore } from './todo/todoStore';
import { toggleComplete } from './todo/todoActions';
import { allTasks } from './todo/todoShared';

export interface AgendaDayWidgetProps extends Omit<WidgetShellProps, 'title' | 'icon' | 'children'> {
  /** The day this window holds, YYYY-MM-DD — validated by the canvas before mount. */
  dayKey: string;
}

/** A finished draft as a NEW appointment (the Agenda window's own reading). */
function draftToNewFields(fields: AgendaDraftFields) {
  const { alarmMinutesBefore, ...rest } = fields;
  return {
    ...rest,
    ...(alarmMinutesBefore != null ? { alarm: defaultAlarm(alarmMinutesBefore) } : {}),
  };
}

/** The same draft as an EDIT — every field the form owns, stated (AgendaWidget's rule). */
function draftToEditFields(fields: AgendaDraftFields) {
  return {
    title: fields.title,
    startAt: fields.startAt,
    endAt: fields.endAt ?? null,
    allDay: fields.allDay === true,
    location: fields.location ?? '',
    description: fields.description ?? '',
    recurrence: fields.recurrence ?? null,
    // The form owns the whole series now (doc 168 lot 2): its rule and its end.
    rrule: fields.rrule ?? null,
    recurrenceUntil: fields.recurrenceUntil ?? null,
    alarmMinutesBefore: fields.alarmMinutesBefore,
  };
}

export default function AgendaDayWidget({ dayKey: key, ...shell }: AgendaDayWidgetProps) {
  const { t, lang } = useI18n();
  const { data, status, error } = useAgendaStore();
  const todo = useTodoStore();
  const ringingIds = useAgendaRingingIds();
  const [editing, setEditing] = useState<AgendaEvent | null>(null);
  // Read once per window: the gear that changes it lives in the Agenda
  // window, and a new appointment here follows the preference as it was when
  // this window opened — the same thing the near composer does between gear
  // changes.
  const [defaultAlarmMinutes] = useState<number | null>(() => readDefaultAlarmMinutes());

  const everyTask = useMemo(() => allTasks(todo.data).map(x => x.task), [todo.data]);
  // The layers hidden in the Agenda are hidden here too (doc 168 lot 4): a day
  // window showing what the Agenda hides would contradict it.
  const [hiddenLayers, setHiddenLayers] = useState<Set<string>>(() => readHiddenLayers());
  useEffect(() => {
    const reread = () => setHiddenLayers(readHiddenLayers());
    window.addEventListener(SOURCE_PREFS_EVENT, reread);
    return () => window.removeEventListener(SOURCE_PREFS_EVENT, reread);
  }, []);
  const shown = useMemo(() => applyLayers(data.events, hiddenLayers, new Map()), [data.events, hiddenLayers]);
  const items = useMemo(() => itemsInDays(shown, everyTask, key) ?? [], [shown, everyTask, key]);
  const isToday = key === dayKey(Date.now());

  const handleAdd = useCallback(async (fields: AgendaDraftFields) => addEvent(draftToNewFields(fields)), []);
  const handleSave = useCallback(async (eventId: string, fields: AgendaDraftFields) => {
    const ok = await editEvent(eventId, draftToEditFields(fields));
    if (ok) setEditing(null);
    return ok;
  }, []);
  const handleDelete = useCallback((eventId: string) => {
    void deleteEvent(eventId);
    setEditing(current => (current?.id === eventId ? null : current));
  }, []);

  const linkedCounts = useCallback((event: AgendaEvent) => {
    const ids = event.linkedTaskIds ?? [];
    if (ids.length === 0) return { open: 0, total: 0 };
    const open = ids.filter(id => {
      const found = everyTask.find(x => x.id === id);
      // 🎭 A prep task nobody can find is UNKNOWN — absent is not finished.
      return found ? !found.completed : true;
    }).length;
    return { open, total: ids.length };
  }, [everyTask]);

  const body = (() => {
    if (status === 'loading' || status === 'idle') {
      return <Centered>{t('agenda.loading').toUpperCase()}</Centered>;
    }
    if (status === 'noVault') {
      return (
        <Centered icon={<CalendarDays size={20} style={{ opacity: 0.3 }} />}>{t('agenda.noVault')}</Centered>
      );
    }
    if (status === 'error') {
      return (
        <Centered tone="var(--accent-danger)">
          {t('agenda.loadError')}
          {error ? <div style={{ marginTop: 6, color: 'var(--text-muted)' }}>{error}</div> : null}
        </Centered>
      );
    }
    if (items.length === 0) {
      return (
        <Centered icon={<CalendarDays size={20} style={{ opacity: 0.3 }} />}>
          <span data-testid="agenda-day-empty">{t('agenda.day.empty').toUpperCase()}</span>
        </Centered>
      );
    }
    return items.map(item => item.kind === 'event' ? (
      <AgendaEventRow
        key={item.event.id}
        event={item.event}
        occurrenceStart={item.start}
        openLinkedCount={linkedCounts(item.event).open}
        totalLinkedCount={linkedCounts(item.event).total}
        onEdit={setEditing}
        onDelete={handleDelete}
        ringing={ringingIds.includes(item.event.id)}
      />
    ) : (
      <label
        key={`task-${item.task.id}`}
        data-testid="agenda-due-task-row"
        style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 6,
          background: 'rgba(255, 255, 255, 0.015)', border: '1px dashed rgba(255, 255, 255, 0.08)',
          cursor: 'pointer',
        }}
      >
        <input type="checkbox" checked={false} onChange={() => { void toggleComplete(item.task.id); }} />
        <span style={{ flex: 1, fontSize: 11, color: 'var(--text-primary)' }}>{item.task.text}</span>
        <span style={{
          fontSize: 8, fontFamily: 'var(--font-mono)', letterSpacing: '0.1em', textTransform: 'uppercase',
          color: 'var(--text-muted)',
        }}>
          {t('agenda.taskDueBadge')}
        </span>
      </label>
    ));
  })();

  return (
    <WidgetShell
      {...shell}
      icon="📅"
      title={dayTitle(key, lang).toUpperCase()}
      initW={340}
      initH={420}
      minW={280}
      minH={260}
      canMaximize={true}
      canResize={true}
    >
      <div data-testid="agenda-day" style={{
        position: 'relative', display: 'flex', flexDirection: 'column', width: '100%', height: '100%',
        background: 'transparent', boxSizing: 'border-box', overflow: 'hidden', color: 'var(--text-primary)',
      }}>
        <style dangerouslySetInnerHTML={{ __html: `
          .fade-in { animation: fadeIn 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
          @keyframes fadeIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
        ` }} />

        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
          borderBottom: '1px solid var(--border-subtle)', background: 'rgba(0, 0, 0, 0.15)',
          fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.12em',
          textTransform: 'uppercase', fontWeight: 600,
          color: isToday ? 'var(--accent)' : 'var(--text-muted)',
        }}>
          <span data-testid="agenda-day-key">{isToday ? t('agenda.today') : key}</span>
          <span aria-hidden="true" style={{ flex: 1, height: 1, background: 'var(--border-subtle)' }} />
          {status === 'ready' && (
            <span data-testid="agenda-day-count" style={{ color: 'var(--text-muted)' }}>{items.length}</span>
          )}
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {body}
        </div>

        <AgendaAddForm
          editing={editing}
          presetDateKey={key}
          defaultAlarmMinutes={defaultAlarmMinutes}
          onAdd={handleAdd}
          onSave={handleSave}
          onCancelEdit={() => setEditing(null)}
          disabled={status !== 'ready'}
        />
      </div>
    </WidgetShell>
  );
}

function Centered({ children, icon, tone }: { children: React.ReactNode; icon?: React.ReactNode; tone?: string }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      height: '100%', textAlign: 'center', padding: '0 16px', fontSize: 10, lineHeight: 1.5,
      fontFamily: 'var(--font-mono)', color: tone ?? 'var(--text-muted)', gap: 6,
    }}>
      {icon}
      <div>{children}</div>
    </div>
  );
}
