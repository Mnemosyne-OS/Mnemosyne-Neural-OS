// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaAddForm — the composer at the bottom of the agenda widget, doubling
 * as the edit form when `editing` is set.
 *
 * Unlike TodoAddForm, the draft lives INSIDE this component: nothing else
 * needs to reset or read it mid-flight, so lifting every field to the parent
 * would only add plumbing. It calls back once, with a finished set of
 * fields, on submit.
 *
 * ## The wide layout, second pass (field 2026-10-23, « optimise l'ajout »)
 *
 * The dialog opened on a Notes editor three quarters of a screen tall, empty,
 * with the save button a bare « + » beside the date and the reminder menus
 * pushed under the dock. Adding an appointment is a title and a time:
 *
 * - The title comes first, focused, and its placeholder is an example of the
 *   free text (« Dentiste demain 14h »), the fastest way in. Every language's
 *   example is checked against the parser (agendaAddModel.test.ts).
 * - Start and end are labelled, and the end has one-click lengths under it.
 *   A length picked here rides a start read from the text
 *   (`withFormDuration`), so the « Compris » line shows what is written.
 * - The note is behind a « Note » button, open by itself only when the
 *   appointment already has one. Opened, it is the Notes editor in a pane
 *   BESIDE the fields, with its own bar and cross (second look the same day:
 *   « utilise la largeur, centré, réduit la hauteur »): the dialog widens
 *   instead of growing under the dock.
 * - « Ajouter » / « Enregistrer » is a named button at the foot, beside
 *   « Annuler ».
 *
 * The compact layout (the composer at the foot of a 360 px window) is
 * unchanged.
 */
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Plus, ChevronDown, Check, X as XIcon, NotebookPen } from 'lucide-react';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { useI18n } from '../../../i18n/useI18n';
import { toLocalInputValue, fromLocalInputValue, defaultStartValue } from './agendaDateInput';
import { MINUTES_BEFORE_PRESETS, type AgendaEvent, type EventRecurrence, type RecurrenceKind } from './agendaShared';
import AgendaRecurrenceEditor from './AgendaRecurrenceEditor';
import { defaultRecurrenceDraft, draftFromEvent, ruleFromDraft, type RecurrenceDraft } from './agendaRecurrenceDraft';
import { recurrenceText } from './agendaRecurrenceText';
import { seriesFields } from './agendaSeries';
import { weekStartsMondayFor } from './agendaMonthModel';
import { parseQuickEntry, resolveQuickTimes, type QuickParse } from './agendaQuickParse';
import { DURATION_PRESETS, endAfter, formDurationMinutes, formatDuration, withFormDuration } from './agendaAddModel';

export interface AgendaDraftFields {
  title: string;
  startAt: number;
  endAt?: number;
  allDay?: boolean;
  location?: string;
  description?: string;
  recurrence?: EventRecurrence;
  /** A full rule, when the simple kinds cannot say the series (doc 168 lot 2). */
  rrule?: string;
  /** The series' last day, when it has one and is saved as a simple kind. */
  recurrenceUntil?: number;
  alarmMinutesBefore: number | null;
}

export interface AgendaAddFormProps {
  /** Present = editing this event instead of composing a new one. */
  editing?: AgendaEvent | null;
  /**
   * The day picked in the month grid (`YYYY-MM-DD`), or null.
   *
   * Picking a day and then typing a new appointment that lands on today's
   * date anyway is the whole complaint this fixes (field 2026-09-03: "ça
   * sert à rien de select une date dans le calendar avant si ça ne change
   * rien à la création"). Only the DATE moves — whatever time the person
   * already dialled in (or the smart "+30 min" default) is kept, so picking
   * a day twice in a row does not also reset the hour back to the default.
   */
  presetDateKey?: string | null;
  /**
   * A range dragged across the month grid (`start`/`end` inclusive,
   * `YYYY-MM-DD`, `start <= end`). Takes over the whole draft rather than
   * just the date: a drag across days is "this spans these days," so the
   * new appointment starts all-day, spanning exactly that range — the one
   * thing a single day-pick cannot express (field 2026-09-03: "pouvoir
   * sélectionner une plage de date"). The person can still turn `allDay`
   * off and dial in times by hand afterward.
   */
  presetRange?: { start: string; end: string } | null;
  /**
   * A slot pressed or dragged on the week/day grid (doc 168 lot 1): a TIMED
   * start and end. Takes over the start, the end and the all-day flag; the
   * title, place and reminder already typed stay.
   */
  presetSlot?: { startAt: number; endAt: number } | null;
  onAdd: (fields: AgendaDraftFields) => Promise<boolean>;
  onSave: (eventId: string, fields: AgendaDraftFields) => Promise<boolean>;
  onCancelEdit: () => void;
  /** What a fresh draft's reminder starts on — the settings gear's
   *  preference (agendaPrefs.ts). `null`/absent = no reminder, unchanged
   *  from before this preference existed. */
  defaultAlarmMinutes?: number | null;
  disabled?: boolean;
  /**
   * The dialog's layout (field 2026-09-26: « éclate l'espace, utilise
   * l'horizontal, en responsive »). The compact form is the composer at the
   * foot of a 360 px window: one row, details behind a chevron, a note as a
   * one-line input. Wide: labelled fields in columns that fold to one under
   * ~440 px, length chips under the end, the note behind a button, and a
   * named save at the foot (see the module header).
   */
  wide?: boolean;
  /**
   * Wide only: told when the note pane opens or closes, so the dialog around
   * the form can grow sideways for it (it sits beside the fields).
   */
  onNoteOpenChange?: (open: boolean) => void;
}

type RecurrenceChoice = 'none' | RecurrenceKind | 'custom';
const RECURRENCE_OPTIONS: RecurrenceChoice[] = ['none', 'daily', 'weekly', 'monthly', 'yearly', 'custom'];

/** A series as stored, kept as is while the person does not touch it. */
interface StoredSeries { recurrence?: EventRecurrence; rrule?: string; recurrenceUntil?: number }

/**
 * The note's editor in the wide layout is the Notes app's own (field
 * 2026-09-26: « les outils de mise en forme du widget note ») — the same
 * toolbar, the same markdown in and out, so a note written here reads in
 * the card exactly as it would in Notes. Lazy: it carries KaTeX and the
 * WYSIWYG machinery, which the compact composer never needs (the doc 59
 * §6.10 lesson — a static import of the Notes editor is what put 700 KB in
 * the boot chunk once). Until it lands, the plain text area stands in.
 */
const NoteWysiwygEditor = lazyWithRetry(() => import('../notes/NoteWysiwygEditor'), { name: 'NoteWysiwygEditor' });

/** Liquid glass (style skill): a tint of light, an edge, a shine on the top border. */
const GLASS = {
  background: 'color-mix(in srgb, var(--text-primary) 6%, transparent)',
  border: '1px solid color-mix(in srgb, var(--text-primary) 14%, transparent)',
  boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-on-accent) 16%, transparent)',
} as const;
/** What is chosen is green, whatever the host's accent colour is. */
const CHOSEN = {
  background: 'color-mix(in srgb, var(--success) 22%, color-mix(in srgb, var(--text-primary) 6%, transparent))',
  border: '1px solid color-mix(in srgb, var(--success) 60%, transparent)',
  boxShadow: 'inset 0 1px 0 color-mix(in srgb, var(--text-on-accent) 20%, transparent), 0 0 0 1px color-mix(in srgb, var(--success) 25%, transparent)',
} as const;

/** « Dentiste · jeu. 29 oct. · 14:00–15:00 · Toutes les semaines » for the quick entry line. */
function quickSummary(
  title: string,
  times: { startAt: number; endAt: number | null; allDay: boolean } | null,
  repeat: string | null,
  lang: string,
): string {
  const parts = [title];
  if (times) {
    parts.push(new Intl.DateTimeFormat(lang, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(times.startAt)));
    if (!times.allDay) {
      const hm = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });
      parts.push(times.endAt !== null ? `${hm.format(new Date(times.startAt))}–${hm.format(new Date(times.endAt))}` : hm.format(new Date(times.startAt)));
    }
  }
  if (repeat) parts.push(repeat);
  return parts.join(' · ');
}

function alarmLabel(minutes: number, t: (k: string, o?: Record<string, string | number>) => string): string {
  if (minutes === 0) return t('agenda.alarm.atTime');
  if (minutes === 60) return t('agenda.alarm.hourBefore');
  if (minutes === 1440) return t('agenda.alarm.dayBefore');
  return t('agenda.alarm.minutesBefore', { n: minutes });
}

function emptyDraft(defaultAlarmMinutes?: number | null): {
  title: string; start: string; end: string; allDay: boolean;
  location: string; description: string; recurrence: RecurrenceChoice; alarm: string;
} {
  return {
    title: '', start: defaultStartValue(), end: '', allDay: false,
    location: '', description: '', recurrence: 'none',
    alarm: defaultAlarmMinutes != null ? String(defaultAlarmMinutes) : 'off',
  };
}

/** A caption over a field of the wide layout: one or two words, never a sentence. */
function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
      <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', color: 'var(--text-muted)' }}>{label}</span>
      {children}
    </label>
  );
}

/** What {@link draftFields} reads of the form: the draft, the quick entry, the custom series. */
interface DraftRead {
  draft: ReturnType<typeof emptyDraft>;
  quick: QuickParse | null;
  quickTimes: { startAt: number; endAt: number | null; allDay: boolean } | null;
  rdraft: RecurrenceDraft | null;
  rdraftTouched: boolean;
  storedSeries: StoredSeries | null;
}

/** The fields an appointment is written with, or null when the draft cannot be written yet. */
function draftFields(r: DraftRead): AgendaDraftFields | null {
  const { draft, quick, quickTimes } = r;
  const fieldStart = fromLocalInputValue(draft.start);
  if (!draft.title.trim() || fieldStart === null) return null;
  // What the text said wins over the fields it names; the fields fill the rest.
  const startAt = quickTimes ? quickTimes.startAt : fieldStart;
  const fieldEnd = fromLocalInputValue(draft.end) ?? undefined;
  // A duration alone (« pendant 2h ») ends the block that starts in the form.
  const durationEnd = quick?.durationMinutes ? fieldStart + quick.durationMinutes * 60_000 : undefined;
  const endAt = quickTimes ? (quickTimes.endAt ?? undefined) : (durationEnd ?? fieldEnd);
  const allDay = quickTimes ? quickTimes.allDay : draft.allDay;
  const title = quick ? quick.title : draft.title;
  const series = draftSeries(r, startAt);
  return {
    title,
    startAt,
    ...(endAt !== undefined ? { endAt } : {}),
    ...(allDay ? { allDay: true } : {}),
    ...(draft.location.trim() ? { location: draft.location } : {}),
    ...(draft.description.trim() ? { description: draft.description } : {}),
    ...series,
    alarmMinutesBefore: draft.alarm === 'off' ? null : Number(draft.alarm),
  };
}

/** The series the draft is written with: the custom editor's, the kept one, a simple kind, or the quick entry's. */
function draftSeries({ draft, quick, rdraft, rdraftTouched, storedSeries }: DraftRead, startAt: number): StoredSeries {
  let series: StoredSeries = {};
  if (draft.recurrence === 'custom') {
    if (rdraft && (rdraftTouched || !storedSeries)) {
      const saved = seriesFields(ruleFromDraft(rdraft, startAt), startAt);
      series = {
        ...(saved.recurrence ? { recurrence: saved.recurrence } : {}),
        ...(saved.rrule ? { rrule: saved.rrule } : {}),
        ...(saved.recurrenceUntil !== null ? { recurrenceUntil: saved.recurrenceUntil } : {}),
      };
    } else if (storedSeries) {
      series = storedSeries;
    }
  } else if (draft.recurrence !== 'none') {
    series = { recurrence: { kind: draft.recurrence, ...(draft.recurrence === 'weekly' ? { weekdays: [] } : {}) } as EventRecurrence };
  } else if (quick?.rrule) {
    series = { rrule: quick.rrule };
  } else if (quick?.recurrence) {
    series = { recurrence: quick.recurrence };
  }
  return series;
}

export default function AgendaAddForm({
  editing, presetDateKey, presetRange, presetSlot, defaultAlarmMinutes, onAdd, onSave, onCancelEdit, disabled = false, wide = false,
  onNoteOpenChange,
}: AgendaAddFormProps) {
  const { t, lang } = useI18n();
  const [showDetails, setShowDetails] = useState(false);
  // The « Personnalisé… » editor's state, and a stored series it cannot show
  // without losing part of it: kept untouched until the person replaces it.
  const [rdraft, setRdraft] = useState<RecurrenceDraft | null>(null);
  const [storedSeries, setStoredSeries] = useState<StoredSeries | null>(null);
  // An untouched editor saves the stored series byte for byte: reading it into
  // the editor and back would round a precise end to the end of its day.
  const [rdraftTouched, setRdraftTouched] = useState(false);
  const changeRdraft = (next: RecurrenceDraft) => { setRdraft(next); setRdraftTouched(true); };
  // « Garder tel quel »: the person said the words in the title are a title.
  const [quickOff, setQuickOff] = useState(false);
  // Wide only: the note behind its button. Closing it keeps what was typed.
  // (Wide never hides the other fields: the chevron exists for a strip 360 px wide.)
  const [noteOpen, setNoteOpen] = useState(false);
  useEffect(function reportNoteOpen() { if (wide) onNoteOpenChange?.(noteOpen); }, [wide, noteOpen, onNoteOpenChange]);
  const [draft, setDraft] = useState(() => emptyDraft(defaultAlarmMinutes));

  // The "loads the editing target" effect below must fire only on `editing`
  // transitions, never on a settings-gear change to the default alarm alone
  // — that would wipe a draft already being typed. It still wants the
  // CURRENT preference when it does fire, so the value rides a ref instead
  // of the dependency array (a deliberate stale-closure-on-purpose: read
  // fresh, react to `editing` only).
  const defaultAlarmMinutesRef = useRef(defaultAlarmMinutes);
  useEffect(() => {
    defaultAlarmMinutesRef.current = defaultAlarmMinutes;
  }, [defaultAlarmMinutes]);

  // Loads the editing target into the draft; clears back to a fresh one when
  // editing ends (cancelled, or the save above resolved).
  useEffect(function loadEditingTarget() {
    if (!editing) {
      setDraft(emptyDraft(defaultAlarmMinutesRef.current)); setShowDetails(false);
      setRdraft(null); setStoredSeries(null); setRdraftTouched(false); setNoteOpen(false);
      return;
    }
    // A series the simple choices cannot say opens the custom editor.
    const simpleEnough = !editing.rrule && editing.recurrenceUntil === undefined
      && !(editing.recurrence?.kind === 'weekly' && editing.recurrence.weekdays.length > 0);
    const isCustom = !!(editing.recurrence || editing.rrule) && !simpleEnough;
    const fromEvent = isCustom ? draftFromEvent(editing) : null;
    setRdraft(fromEvent);
    setRdraftTouched(false);
    setStoredSeries(isCustom ? {
      ...(editing.recurrence ? { recurrence: editing.recurrence } : {}),
      ...(editing.rrule ? { rrule: editing.rrule } : {}),
      ...(editing.recurrenceUntil !== undefined ? { recurrenceUntil: editing.recurrenceUntil } : {}),
    } : null);
    setDraft({
      title: editing.title,
      start: toLocalInputValue(editing.startAt),
      end: editing.endAt != null ? toLocalInputValue(editing.endAt) : '',
      allDay: editing.allDay === true,
      location: editing.location ?? '',
      description: editing.description ?? '',
      recurrence: isCustom ? 'custom' : (editing.recurrence?.kind ?? 'none'),
      alarm: editing.alarm ? String(editing.alarm.minutesBefore) : 'off',
    });
    setShowDetails(true);
    // An appointment that has a note opens on it: the note is part of what is being edited.
    setNoteOpen(!!editing.description?.trim());
  }, [editing]);

  // A day picked in the month grid retargets a NEW appointment's date — only
  // the date, never the time already dialled in. Silent while editing: an
  // open edit form has its own date, and the grid selection is not about it.
  useEffect(function followPresetDay() {
    if (editing || presetRange || presetSlot || !presetDateKey) return;
    setDraft(d => {
      const time = /^\d{2}:\d{2}$/.test(d.start.slice(11, 16)) ? d.start.slice(11, 16) : '09:00';
      return { ...d, start: `${presetDateKey}T${time}` };
    });
  }, [presetDateKey, presetRange, presetSlot, editing]);

  // A dragged RANGE takes over the whole draft: an all-day span from the
  // first day to the last, not just a retargeted start — see the prop doc.
  useEffect(function followPresetRange() {
    if (editing || !presetRange) return;
    setDraft(d => ({
      ...d,
      start: `${presetRange.start}T00:00`,
      end: `${presetRange.end}T23:59`,
      allDay: true,
    }));
    // Opened so the span is actually visible — a range silently set behind a
    // collapsed panel would look like the drag did nothing.
    setShowDetails(true);
  }, [presetRange, editing]);

  // A slot from the time grid: its exact start and end, never all-day.
  useEffect(function followPresetSlot() {
    if (editing || !presetSlot) return;
    setDraft(d => ({
      ...d,
      start: toLocalInputValue(presetSlot.startAt),
      end: toLocalInputValue(presetSlot.endAt),
      allDay: false,
    }));
    setShowDetails(true);
  }, [presetSlot, editing]);

  const canSubmit = draft.title.trim().length > 0 && fromLocalInputValue(draft.start) !== null;

  // Quick entry (doc 168 lot 2): « dentiste jeudi 14h » read into the fields,
  // shown under the title before anything is written.
  const quick = useMemo(
    () => (editing || quickOff ? null : parseQuickEntry(draft.title, lang, Date.now(), {
      regionHint: typeof navigator !== 'undefined' ? navigator.language : undefined,
    })),
    [draft.title, editing, quickOff, lang],
  );
  useEffect(function reopenQuickParse() { if (!draft.title.trim()) setQuickOff(false); }, [draft.title]);
  const formDuration = draft.allDay ? null : formDurationMinutes(draft.start, draft.end);
  const parsedTimes = quick ? resolveQuickTimes(quick, fromLocalInputValue(draft.start)) : null;
  // The length picked in the form rides a start read from the text.
  const quickTimes = parsedTimes ? withFormDuration(parsedTimes, formDuration) : null;

  const buildFields = (): AgendaDraftFields | null =>
    draftFields({ draft, quick, quickTimes, rdraft, rdraftTouched, storedSeries });

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const fields = buildFields();
    if (!fields) return;
    const ok = editing ? await onSave(editing.id, fields) : await onAdd(fields);
    if (!ok) return;
    // 🚨 With the preference, never a bare `emptyDraft()`. On the EDIT path
    // the effect above re-runs (`editing` goes back to null) and rebuilds the
    // draft with the preference, so the bug hid there; on the ADD path
    // nothing re-runs, so every appointment after the first one in a session
    // silently opened on "no reminder" whatever the settings gear said.
    setDraft(emptyDraft(defaultAlarmMinutesRef.current));
    setShowDetails(false);
    setRdraft(null);
    setStoredSeries(null);
    setQuickOff(false);
    setNoteOpen(false);
  };

  const draftStart = fromLocalInputValue(draft.start) ?? Date.now();
  const weekStartsMonday = weekStartsMondayFor(lang, typeof navigator !== 'undefined' ? navigator.language : undefined);

  const inputStyle = inputStyleOf(wide);
  const iconButton = 28;

  // ── The fields both layouts draw ──────────────────────────────────────────

  const titleInput = titleInputOf({ draft, setDraft, disabled, wide, editing, inputStyle, t });

  const startInput = (
    <input
      type="datetime-local"
      data-testid="agenda-start-input"
      value={draft.start}
      disabled={disabled}
      onChange={e => setDraft(d => ({ ...d, start: e.target.value }))}
      style={wide ? inputStyle : { ...inputStyle, padding: '6px 8px', fontSize: 10, width: 150 }}
    />
  );

  const endInput = (
    <input
      type="datetime-local"
      data-testid="agenda-end-input"
      value={draft.end}
      onChange={e => setDraft(d => ({ ...d, end: e.target.value }))}
      placeholder={t('agenda.endTime')}
      title={t('agenda.endTime')}
      style={{ ...inputStyle, flex: 1 }}
    />
  );

  const quickPreview = quickPreviewOf({ quick, quickTimes, wide, lang, setQuickOff, t });

  const locationInput = (
    <input
      type="text"
      data-testid="agenda-location-input"
      value={draft.location}
      onChange={e => setDraft(d => ({ ...d, location: e.target.value }))}
      placeholder={t('agenda.locationPlaceholder')}
      style={inputStyle}
    />
  );

  const recurrenceSelect = recurrenceSelectOf({
    draft, setDraft, rdraft, storedSeries, draftStart, changeRdraft, inputStyle, t,
  });

  const alarmSelect = (
    <select
      data-testid="agenda-alarm-select"
      value={draft.alarm}
      onChange={e => setDraft(d => ({ ...d, alarm: e.target.value }))}
      style={{ ...inputStyle, flex: 1 }}
    >
      <option value="off">{t('agenda.alarm.none')}</option>
      {MINUTES_BEFORE_PRESETS.map(n => (
        <option key={n} value={n}>{alarmLabel(n, t)}</option>
      ))}
    </select>
  );

  const customRecurrence = customRecurrenceOf({
    draft, rdraft, storedSeries, setStoredSeries, changeRdraft, draftStart, lang, weekStartsMonday, wide, t,
  });

  // ── Wide: the dialog ──────────────────────────────────────────────────────

  if (wide) {
    return wideDialog({
      titleInput, startInput, endInput, quickPreview, locationInput, recurrenceSelect, alarmSelect, customRecurrence,
      handleSubmit, draft, setDraft, editing, disabled, canSubmit, onCancelEdit, inputStyle, t,
      noteOpen, setNoteOpen, formDuration, lang,
    });
  }

  // ── Compact: the composer at the foot of the window ───────────────────────

  return compactComposer({
    titleInput, startInput, endInput, quickPreview, locationInput, recurrenceSelect, alarmSelect, customRecurrence,
    handleSubmit, draft, setDraft, editing, disabled, canSubmit, onCancelEdit, inputStyle, t,
    showDetails, setShowDetails, iconButton,
  });
}

type Draft = ReturnType<typeof emptyDraft>;
type SetDraft = React.Dispatch<React.SetStateAction<Draft>>;
type Translate = (key: string, params?: Record<string, string | number>) => string;

/** The fields both layouts draw, made once by the form. */
interface FormPieces {
  titleInput: ReactNode;
  startInput: ReactNode;
  endInput: ReactNode;
  quickPreview: ReactNode;
  locationInput: ReactNode;
  recurrenceSelect: ReactNode;
  alarmSelect: ReactNode;
  customRecurrence: ReactNode;
}

/** What a layout needs besides the fields. */
interface LayoutState extends FormPieces {
  handleSubmit: (e?: React.FormEvent) => Promise<void>;
  draft: Draft;
  setDraft: SetDraft;
  editing: AgendaAddFormProps['editing'];
  disabled: boolean;
  canSubmit: boolean;
  onCancelEdit: () => void;
  inputStyle: React.CSSProperties;
  t: Translate;
}

/** The fields' box, at the dialog's size or the strip's. */
function inputStyleOf(wide: boolean): React.CSSProperties {
  return {
    background: wide ? 'var(--bg-surface)' : 'rgba(0, 0, 0, 0.2)',
    border: '1px solid var(--border-subtle)',
    borderRadius: wide ? 8 : 4,
    padding: wide ? '10px 12px' : '5px 8px',
    fontSize: wide ? 13 : 10,
    color: 'var(--text-primary)',
    outline: 'none',
    fontFamily: 'inherit',
    minWidth: 0,
  };
}

/** The title, focused in the dialog, its placeholder an example of the free text. */
function titleInputOf({ draft, setDraft, disabled, wide, editing, inputStyle, t }: {
  draft: Draft;
  setDraft: SetDraft;
  disabled: boolean;
  wide: boolean;
  editing: AgendaAddFormProps['editing'];
  inputStyle: React.CSSProperties;
  t: Translate;
}) {
  return (
    <input
      type="text"
      data-testid="agenda-title-input"
      value={draft.title}
      disabled={disabled}
      // Wide = the dialog: opened to add something, so the cursor is already there.
      autoFocus={wide && !editing}
      onChange={e => setDraft(d => ({ ...d, title: e.target.value }))}
      placeholder={wide && !editing ? t('agenda.add.titleHint') : t('agenda.addPlaceholder')}
      style={wide
        ? { ...inputStyle, width: '100%', boxSizing: 'border-box', padding: '12px 14px', fontSize: 16, fontWeight: 500 }
        : { flex: 1, ...inputStyle, padding: '6px 10px', fontSize: 11 }}
    />
  );
}

/** « Compris » : what the free text was read as, and the way to keep it as a title. */
function quickPreviewOf({ quick, quickTimes, wide, lang, setQuickOff, t }: {
  quick: QuickParse | null;
  quickTimes: ReturnType<typeof withFormDuration> | null;
  wide: boolean;
  lang: string;
  setQuickOff: (off: boolean) => void;
  t: Translate;
}) {
  return quick && (
    <div data-testid="agenda-quick-preview" style={{
      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
      fontSize: wide ? 12 : 10, color: 'var(--text-muted)',
    }}>
      <span style={{ color: 'var(--success)' }}>{t('agenda.quick.understood')}</span>
      <span style={{ color: 'var(--text-primary)' }}>
        {quickSummary(quick.title, quickTimes, quick.rrule || quick.recurrence ? recurrenceText({
          startAt: quickTimes?.startAt ?? Date.now(),
          ...(quick.recurrence ? { recurrence: quick.recurrence } : {}),
          ...(quick.rrule ? { rrule: quick.rrule } : {}),
        }, lang, t) : null, lang)}
      </span>
      <button type="button" data-testid="agenda-quick-keep" onClick={() => setQuickOff(true)} style={{
        fontSize: wide ? 11 : 9, background: 'transparent', border: '1px solid var(--border-subtle)',
        borderRadius: 4, color: 'var(--text-muted)', cursor: 'pointer', padding: '1px 6px',
      }}>
        {t('agenda.quick.keep')}
      </button>
    </div>
  );
}

/** The repeat menu; « Personnalisé… » opens the editor on the start's own week. */
function recurrenceSelectOf({ draft, setDraft, rdraft, storedSeries, draftStart, changeRdraft, inputStyle, t }: {
  draft: Draft;
  setDraft: SetDraft;
  rdraft: RecurrenceDraft | null;
  storedSeries: StoredSeries | null;
  draftStart: number;
  changeRdraft: (next: RecurrenceDraft) => void;
  inputStyle: React.CSSProperties;
  t: Translate;
}) {
  return (
    <select
      data-testid="agenda-recurrence-select"
      value={draft.recurrence}
      onChange={e => {
        const next = e.target.value as RecurrenceChoice;
        setDraft(d => ({ ...d, recurrence: next }));
        // Choosing « Personnalisé… » opens the editor on the start's own week.
        if (next === 'custom' && !rdraft && !storedSeries) changeRdraft(defaultRecurrenceDraft(draftStart));
      }}
      style={{ ...inputStyle, flex: 1 }}
    >
      {RECURRENCE_OPTIONS.map(kind => (
        <option key={kind} value={kind}>{t(`agenda.recurrence.${kind}`)}</option>
      ))}
    </select>
  );
}

/** The custom series: its editor, or a stored rule kept as it is until the person edits it. */
function customRecurrenceOf({ draft, rdraft, storedSeries, setStoredSeries, changeRdraft, draftStart, lang, weekStartsMonday, wide, t }: {
  draft: Draft;
  rdraft: RecurrenceDraft | null;
  storedSeries: StoredSeries | null;
  setStoredSeries: (series: StoredSeries | null) => void;
  changeRdraft: (next: RecurrenceDraft) => void;
  draftStart: number;
  lang: string;
  weekStartsMonday: boolean;
  wide: boolean;
  t: Translate;
}) {
  return (
    <>
      {draft.recurrence === 'custom' && rdraft && (
        <AgendaRecurrenceEditor
          draft={rdraft} onChange={changeRdraft} startAt={draftStart}
          lang={lang} weekStartsMonday={weekStartsMonday} wide={wide} t={t}
        />
      )}
      {draft.recurrence === 'custom' && !rdraft && storedSeries && (
        <div data-testid="agenda-rrule-kept" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: wide ? 12 : 10, color: 'var(--text-muted)' }}>
          <span style={{ flex: 1 }}>{recurrenceText({ startAt: draftStart, ...storedSeries }, lang, t)}</span>
          <button type="button" onClick={() => { setStoredSeries(null); changeRdraft(defaultRecurrenceDraft(draftStart)); }}
            style={{ fontSize: wide ? 12 : 10, background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: 4, color: 'var(--text-primary)', cursor: 'pointer', padding: '2px 8px' }}>
            {t('agenda.edit')}
          </button>
        </div>
      )}
    </>
  );
}

/** Wide: the dialog, the note in a pane beside the fields, the named buttons at its foot. */
function wideDialog({
  titleInput, startInput, endInput, quickPreview, locationInput, recurrenceSelect, alarmSelect, customRecurrence,
  handleSubmit, draft, setDraft, editing, disabled, canSubmit, onCancelEdit, inputStyle, t,
  noteOpen, setNoteOpen, formDuration, lang,
}: LayoutState & {
  noteOpen: boolean;
  setNoteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  formDuration: number | null;
  lang: string;
}) {
  const chip = (chosen: boolean): React.CSSProperties => ({
    ...(chosen ? CHOSEN : GLASS),
    borderRadius: 999, padding: '6px 12px', fontSize: 12, fontWeight: 500,
    color: 'var(--text-primary)', cursor: 'pointer', fontFamily: 'inherit',
    fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
  });
  const footButton: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: 8, borderRadius: 10,
    padding: '9px 16px', fontSize: 13, fontWeight: 600, fontFamily: 'inherit',
    color: 'var(--text-primary)', cursor: 'pointer',
  };
  return (
    <form
      onSubmit={handleSubmit}
      data-layout="wide"
      style={{
        padding: '4px 20px 18px', display: 'flex', flexDirection: 'column', gap: 16,
      }}
    >
      {/* Field 2026-10-23, second look (« utilise la largeur, centré,
          réduit la hauteur ») : an open note is a pane BESIDE the fields,
          like a window of its own, so the dialog grows sideways instead of
          down under the dock. Under ~900 px it goes below them. */}
      {/* 🪤 Never squeezed: with the note below the fields (narrow), a
          grid told it may shrink lets the fixed-height pane spill over the
          foot. At its own height, the dialog scrolls instead. */}
      <div style={{
        display: 'grid', gap: 20, alignItems: 'stretch',
        gridTemplateColumns: noteOpen ? 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))' : '1fr',
      }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      {titleInput}
      {quickPreview}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
        <Labelled label={t('agenda.add.start')}>{startInput}</Labelled>
        <Labelled label={t('agenda.add.end')}>{endInput}</Labelled>
      </div>

      <div data-testid="agenda-duration-chips" role="group" aria-label={t('agenda.add.duration')}
        style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', color: 'var(--text-muted)', marginRight: 2 }}>
          {t('agenda.add.duration')}
        </span>
        {DURATION_PRESETS.map(minutes => (
          <button
            key={minutes}
            type="button"
            data-testid={`agenda-duration-${minutes}`}
            aria-pressed={formDuration === minutes}
            disabled={fromLocalInputValue(draft.start) === null}
            onClick={() => {
              const end = endAfter(draft.start, minutes);
              if (end) setDraft(d => ({ ...d, end, allDay: false }));
            }}
            style={chip(formDuration === minutes)}
          >
            {formatDuration(minutes, lang)}
          </button>
        ))}
        <button
          type="button"
          data-testid="agenda-allday-input"
          aria-pressed={draft.allDay}
          onClick={() => setDraft(d => ({ ...d, allDay: !d.allDay }))}
          style={chip(draft.allDay)}
        >
          {t('agenda.allDay')}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
        {locationInput}
        {recurrenceSelect}
        {alarmSelect}
      </div>

      {customRecurrence}
      </div>

      {noteOpen && (
        <section data-testid="agenda-note-pane" aria-label={t('agenda.add.note')} style={{
          display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 300,
          // 🪤 A grid row grows to its tallest item, and the Notes editor
          // grows with its note (and asked 600 px of its own before
          // `embedded`): the pane made the dialog 716 px tall. Size
          // containment takes the pane out of that measure, so the row is
          // the fields' height and a long note scrolls inside the pane.
          contain: 'size',
          background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          borderRadius: 10, overflow: 'hidden',
        }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, padding: '6px 6px 6px 14px',
            borderBottom: '1px solid var(--border-subtle)',
          }}>
            <NotebookPen size={13} style={{ color: 'var(--text-muted)' }} />
            <span style={{ flex: 1, fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', color: 'var(--text-muted)' }}>
              {t('agenda.add.note')}
            </span>
            <button
              type="button"
              data-testid="agenda-note-close"
              onClick={() => setNoteOpen(false)}
              title={t('agenda.far.close')}
              aria-label={t('agenda.far.close')}
              style={{
                background: 'transparent', border: 'none', borderRadius: 6, padding: 4,
                display: 'flex', color: 'var(--text-muted)', cursor: 'pointer',
              }}
            >
              <XIcon size={14} />
            </button>
          </div>
        {/* The height of the fields beside it, scrolling inside. */}
        <div data-testid="agenda-description-editor" style={{
          ...inputStyle, border: 'none', borderRadius: 0, flex: 1, minHeight: 0, padding: '4px 14px 0',
          display: 'flex', flexDirection: 'column', overflowY: 'auto', overflowX: 'hidden',
        }}>
          <ErrorBoundary fallbackLabel="NoteWysiwygEditor" surface="agenda:NoteWysiwygEditor">
            <Suspense fallback={(
              <textarea
                data-testid="agenda-description-input"
                value={draft.description}
                onChange={e => setDraft(d => ({ ...d, description: e.target.value }))}
                placeholder={t('agenda.descPlaceholder')}
                rows={6}
                style={{ ...inputStyle, flex: 1, border: 'none', background: 'transparent', padding: '8px 0', resize: 'none', lineHeight: 1.5 }}
              />
            )}>
              <NoteWysiwygEditor
                markdown={draft.description}
                setMarkdown={md => setDraft(d => ({ ...d, description: md }))}
                // The dialog's own submit is the save; Ctrl+S in the
                // editor has nothing of its own to write.
                onSave={() => {}}
                // A wiki-link in an appointment's note has no page to open
                // from here; the text stays a plain reference.
                onLinkClick={() => {}}
                title={draft.title}
                embedded
              />
            </Suspense>
          </ErrorBoundary>
        </div>
        </section>
      )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {/* A plain toggle, like a window's own button: green is kept for
            the one action that writes (« Ajouter »). */}
        <button
          type="button"
          data-testid="agenda-note-toggle"
          aria-pressed={noteOpen}
          onClick={() => setNoteOpen(v => !v)}
          style={{
            ...footButton, ...GLASS, fontWeight: 500,
            ...(noteOpen ? { background: 'color-mix(in srgb, var(--text-primary) 13%, transparent)' } : {}),
          }}
        >
          <NotebookPen size={15} />
          {t('agenda.add.note')}
        </button>
        <span style={{ flex: 1 }} />
        <button type="button" onClick={onCancelEdit} style={{ ...footButton, ...GLASS, fontWeight: 500 }}>
          {t('agenda.cancel')}
        </button>
        <button
          type="submit"
          data-testid="agenda-submit"
          disabled={disabled || !canSubmit}
          style={{
            ...footButton,
            ...(canSubmit ? CHOSEN : GLASS),
            ...(canSubmit ? {} : { color: 'var(--text-muted)', cursor: 'default' }),
          }}
        >
          {editing ? <Check size={15} /> : <Plus size={15} />}
          {editing ? t('agenda.save') : t('agenda.add.submit')}
        </button>
      </div>
    </form>
  );
}

/** Compact: the composer at the foot of a 360 px window, its details behind the chevron. */
function compactComposer({
  titleInput, startInput, endInput, quickPreview, locationInput, recurrenceSelect, alarmSelect, customRecurrence,
  handleSubmit, draft, setDraft, editing, disabled, canSubmit, onCancelEdit, inputStyle, t,
  showDetails, setShowDetails, iconButton,
}: LayoutState & {
  showDetails: boolean;
  setShowDetails: React.Dispatch<React.SetStateAction<boolean>>;
  iconButton: number;
}) {
  return (
    <form
      onSubmit={handleSubmit}
      data-layout="compact"
      style={{
        padding: '12px',
        borderTop: '1px solid var(--border-subtle)',
        background: 'rgba(0, 0, 0, 0.25)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      {editing && (
        <div data-testid="agenda-editing-caption" style={{
          fontSize: 9, fontFamily: 'var(--font-mono)', letterSpacing: '0.1em',
          textTransform: 'uppercase', color: 'var(--accent)',
        }}>
          {t('agenda.editing')}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        {titleInput}
        {startInput}
        <button
          type="button"
          data-testid="agenda-details-toggle"
          onClick={() => setShowDetails(v => !v)}
          title={t('agenda.toggleDetails')}
          style={{
            background: showDetails ? 'rgba(255, 255, 255, 0.08)' : 'transparent',
            border: '1px solid var(--border-subtle)',
            color: showDetails ? 'var(--text-primary)' : 'var(--text-muted)',
            borderRadius: '6px', width: 28, height: 28,
            display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
          }}
        >
          <ChevronDown size={14} style={{ transform: showDetails ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease' }} />
        </button>
        {editing && (
          <button
            type="button"
            onClick={onCancelEdit}
            title={t('agenda.cancel')}
            style={{
              background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
              borderRadius: 6, width: iconButton, height: iconButton, flex: '0 0 auto',
              display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
            }}
          >
            <XIcon size={14} />
          </button>
        )}
        <button
          type="submit"
          disabled={disabled || !canSubmit}
          title={editing ? t('agenda.save') : undefined}
          style={{
            background: canSubmit ? 'rgba(0, 255, 136, 0.15)' : 'transparent',
            border: `1px solid ${canSubmit ? 'var(--accent)' : 'rgba(255,255,255,0.08)'}`,
            color: canSubmit ? 'var(--accent)' : 'var(--text-muted)',
            borderRadius: 6, width: iconButton, height: iconButton, flex: '0 0 auto',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: canSubmit ? 'pointer' : 'default',
          }}
        >
          {editing ? <Check size={14} /> : <Plus size={14} />}
        </button>
      </div>

      {quickPreview}

      {showDetails && (
        <div className="fade-in" style={{
          display: 'flex', flexDirection: 'column', gap: '8px', padding: '8px',
          background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.05)', borderRadius: '6px',
        }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
            {endInput}
            <label style={{
              display: 'flex', alignItems: 'center', gap: 6, fontSize: 9,
              fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', whiteSpace: 'nowrap',
            }}>
              <input
                type="checkbox"
                data-testid="agenda-allday-input"
                checked={draft.allDay}
                onChange={e => setDraft(d => ({ ...d, allDay: e.target.checked }))}
              />
              {t('agenda.allDay').toUpperCase()}
            </label>
          </div>
          {locationInput}
          <input
            type="text"
            data-testid="agenda-description-input"
            value={draft.description}
            onChange={e => setDraft(d => ({ ...d, description: e.target.value }))}
            placeholder={t('agenda.descPlaceholder')}
            style={inputStyle}
          />
          <div style={{ display: 'flex', gap: 8, flex: '0 0 auto' }}>
            {recurrenceSelect}
            {alarmSelect}
          </div>
          {customRecurrence}
        </div>
      )}
    </form>
  );
}
