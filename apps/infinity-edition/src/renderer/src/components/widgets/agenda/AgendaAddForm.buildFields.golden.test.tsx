// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaAddForm's `buildFields`, pinned before it moves out of the component
 * (CONVENTIONS §4.3).
 *
 * Each scenario mounts the compact form (new or editing), types into it,
 * submits, and records what reached `onAdd` / `onSave`. Covered: an empty or
 * unreadable start, plain fields with blank and filled place and note, the
 * reminder, the all-day range, the time-grid slot, each simple repeat, the
 * custom editor freshly opened, a stored series kept untouched, and the quick
 * entry (a day and hour, a duration alone, a repeat, overridden by the repeat
 * select, and switched off with « keep as is »).
 *
 * Times are recorded as local `YYYY-MM-DDTHH:mm` text, so the reference holds
 * in any time zone. The clock is pinned.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { join } from 'node:path';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import AgendaAddForm, { type AgendaDraftFields, type AgendaAddFormProps } from './AgendaAddForm';
import type { AgendaEvent } from './agendaShared';
import { toLocalInputValue } from './agendaDateInput';
import { checkGolden, playTwice } from '../../../testing/goldenKit';

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 11, 10, 7));
});
afterAll(() => { vi.useRealTimers(); });
afterEach(() => { cleanup(); });

type Step =
  | ['title' | 'start' | 'end' | 'location' | 'description' | 'recurrence' | 'alarm', string]
  | ['allDay'] | ['keepQuick'];

interface Scenario {
  name: string;
  props?: Partial<AgendaAddFormProps>;
  steps: Step[];
}

const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();

function event(over: Partial<AgendaEvent>): AgendaEvent {
  return {
    id: 'ev1', title: 'Stored', startAt: at(14, 9), endAt: at(14, 10), createdAt: at(1, 8),
    ...over,
  } as AgendaEvent;
}

const SCENARIOS: Scenario[] = [
  { name: 'no title: nothing is written', steps: [] },
  { name: 'a blank title: nothing is written', steps: [['title', '   ']] },
  { name: 'an unreadable start: nothing is written', steps: [['title', 'Call'], ['start', '']] },
  { name: 'a title on the default start', steps: [['title', 'Call the bank']] },
  {
    name: 'every plain field, a reminder',
    steps: [['title', 'Review'], ['start', '2026-12-15T14:00'], ['end', '2026-12-15T15:30'],
      ['location', 'Room 4'], ['description', 'bring the deck'], ['alarm', '15']],
  },
  {
    name: 'blank place and note are left out, reminder at the time',
    steps: [['title', 'Standup'], ['start', '2026-12-16T09:00'], ['location', '  '], ['description', ' '], ['alarm', '0']],
  },
  { name: 'all day, ticked by hand', steps: [['title', 'Holiday'], ['start', '2026-12-24T00:00'], ['allDay']] },
  { name: 'a dragged range', props: { presetRange: { start: '2026-12-20', end: '2026-12-22' } }, steps: [['title', 'Trip']] },
  { name: 'a time-grid slot', props: { presetSlot: { startAt: at(17, 13), endAt: at(17, 14, 30) } }, steps: [['title', 'Lunch talk']] },
  { name: 'repeats daily', steps: [['title', 'Pills'], ['start', '2026-12-12T08:00'], ['recurrence', 'daily']] },
  { name: 'repeats weekly', steps: [['title', 'Gym'], ['start', '2026-12-12T18:00'], ['recurrence', 'weekly']] },
  { name: 'repeats monthly', steps: [['title', 'Rent'], ['start', '2026-12-01T09:00'], ['recurrence', 'monthly']] },
  { name: 'repeats yearly', steps: [['title', 'Birthday'], ['start', '2026-12-30T09:00'], ['recurrence', 'yearly']] },
  { name: 'the custom editor, freshly opened', steps: [['title', 'Course'], ['start', '2026-12-14T19:00'], ['recurrence', 'custom']] },
  {
    name: 'editing a stored rule the editor cannot show',
    props: { editing: event({ title: 'Board', rrule: 'FREQ=MONTHLY;BYDAY=MO;BYSETPOS=-1' }) },
    steps: [],
  },
  {
    name: 'editing a weekly series with weekdays and an end',
    props: { editing: event({ title: 'Class', recurrence: { kind: 'weekly', weekdays: [1, 3] }, recurrenceUntil: at(31, 23, 59) }) },
    steps: [],
  },
  {
    name: 'editing a series switched to none',
    props: { editing: event({ title: 'Class', recurrence: { kind: 'weekly', weekdays: [1, 3] }, recurrenceUntil: at(31, 23, 59) }) },
    steps: [['recurrence', 'none']],
  },
  {
    name: 'editing a plain event with a reminder and a note',
    props: { editing: event({ title: 'Doctor', location: 'Clinic', description: 'fasting', alarm: { minutesBefore: 60 } } as Partial<AgendaEvent>) },
    steps: [['title', 'Doctor (moved)']],
  },
  { name: 'quick entry: a day and an hour', steps: [['title', 'Dentist tomorrow 2pm']] },
  { name: 'quick entry: a duration alone', steps: [['title', 'Workshop for 2 hours'], ['start', '2026-12-18T10:00']] },
  { name: 'quick entry: a repeat', steps: [['title', 'Yoga every monday at 7pm']] },
  { name: 'quick entry: a repeat only a rule can say', steps: [['title', 'Team sync every other week on tuesday at 3pm']] },
  { name: 'quick entry: the repeat select wins', steps: [['title', 'Yoga every monday at 7pm'], ['recurrence', 'daily']] },
  { name: 'quick entry kept as typed', steps: [['title', 'Dentist tomorrow 2pm'], ['keepQuick']] },
  { name: 'quick entry with an all-day day', steps: [['title', 'Conference on friday'], ['allDay']] },
];

const TIME_KEYS = ['startAt', 'endAt', 'recurrenceUntil'] as const;

/** The fields with every time as local text, so the reference holds in any zone. */
function local(fields: AgendaDraftFields): Record<string, unknown> {
  const out: Record<string, unknown> = { ...fields };
  for (const k of TIME_KEYS) if (typeof out[k] === 'number') out[k] = toLocalInputValue(out[k] as number);
  return out;
}

/** Opens the details row, in its own act so the fields exist before the next step. */
function details(): void {
  if (!screen.queryByTestId('agenda-location-input')) act(() => { fireEvent.click(screen.getByTestId('agenda-details-toggle')); });
}

function change(testId: string, value: string): void {
  act(() => { fireEvent.change(screen.getByTestId(testId), { target: { value } }); });
}

function apply(step: Step): void {
  const [kind, value] = step;
  if (kind === 'keepQuick') { act(() => { fireEvent.click(screen.getByTestId('agenda-quick-keep')); }); return; }
  if (kind === 'allDay') { details(); act(() => { fireEvent.click(screen.getByTestId('agenda-allday-input')); }); return; }
  if (kind === 'title' || kind === 'start') { change(`agenda-${kind}-input`, value); return; }
  details();
  change(kind === 'recurrence' || kind === 'alarm' ? `agenda-${kind}-select` : `agenda-${kind}-input`, value);
}

async function play(s: Scenario): Promise<unknown> {
  const calls: unknown[] = [];
  const props: AgendaAddFormProps = {
    onAdd: async (fields) => { calls.push(['onAdd', local(fields)]); return true; },
    onSave: async (id, fields) => { calls.push(['onSave', id, local(fields)]); return true; },
    onCancelEdit: () => { calls.push(['onCancelEdit']); },
    ...s.props,
  };
  render(<AgendaAddForm {...props} />);
  await act(async () => { /* the editing and preset effects */ });
  for (const step of s.steps) apply(step);
  const form = screen.getByTestId('agenda-title-input').closest('form') as HTMLFormElement;
  await act(async () => { fireEvent.submit(form); });
  cleanup();
  return calls;
}

const GOLDEN = join(__dirname, 'AgendaAddForm.buildFields.golden.json');

describe('AgendaAddForm.buildFields, pinned (golden)', () => {
  it('every draft is written exactly as it was before the move', async () => {
    checkGolden(GOLDEN, await playTwice(SCENARIOS, play));
  });
});
