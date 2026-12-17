// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaAddForm.reminder.test.tsx — the settings gear's default reminder, on
 * the SECOND appointment of a session.
 *
 * The reset after a successful add rebuilt the draft with no argument, so it
 * fell back to "no reminder". Nothing re-runs on that path (unlike the edit
 * path, where the `editing` effect fires again and quietly repaired it), so
 * every appointment after the first one in a given session was composed with
 * the preference switched off, whatever the gear said.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import AgendaAddForm, { type AgendaDraftFields } from './AgendaAddForm';

function mount(over: Partial<React.ComponentProps<typeof AgendaAddForm>> = {}) {
  const onAdd = vi.fn(async (_fields: AgendaDraftFields) => true);
  const onSave = vi.fn(async (_id: string, _fields: AgendaDraftFields) => true);
  const onCancelEdit = vi.fn();
  const utils = render(
    <AgendaAddForm onAdd={onAdd} onSave={onSave} onCancelEdit={onCancelEdit} {...over} />,
  );
  return { onAdd, onSave, onCancelEdit, ...utils };
}

async function addOne(title: string) {
  fireEvent.change(screen.getByTestId('agenda-title-input'), { target: { value: title } });
  const form = screen.getByTestId('agenda-title-input').closest('form')!;
  await act(async () => { fireEvent.submit(form); });
}

describe('AgendaAddForm — the default reminder', () => {
  it('is on the first appointment AND on the next one', async () => {
    const { onAdd } = mount({ defaultAlarmMinutes: 15 });
    await addOne('First');
    expect(onAdd.mock.calls[0]![0].alarmMinutesBefore).toBe(15);
    await addOne('Second');
    expect(onAdd.mock.calls[1]![0].alarmMinutesBefore).toBe(15);
  });

  it('a gear turned while something is being typed does not rewrite that draft, and IS used by the next one', async () => {
    // The deliberate stale-closure this component documents: the effect that
    // rebuilds the draft reacts to `editing` only, and reads the preference
    // through a ref. So changing the gear mid-composition leaves the draft
    // alone — and the reset AFTER that submit is where the new value lands.
    const { onAdd, rerender } = mount({ defaultAlarmMinutes: 15 });
    const withGear = (minutes: number) => rerender(
      <AgendaAddForm
        defaultAlarmMinutes={minutes}
        onAdd={onAdd}
        onSave={vi.fn()}
        onCancelEdit={vi.fn()}
      />,
    );

    withGear(60);
    await addOne('Typed before the gear moved');
    expect(onAdd.mock.calls[0]![0].alarmMinutesBefore).toBe(15);

    await addOne('Composed after');
    expect(onAdd.mock.calls[1]![0].alarmMinutesBefore).toBe(60);
  });

  it('a gear set to "no reminder" stays off', async () => {
    const { onAdd } = mount({ defaultAlarmMinutes: null });
    await addOne('First');
    await addOne('Second');
    expect(onAdd.mock.calls[0]![0].alarmMinutesBefore).toBeNull();
    expect(onAdd.mock.calls[1]![0].alarmMinutesBefore).toBeNull();
  });

  it('a reminder chosen by hand for ONE appointment does not become the default', async () => {
    const { onAdd } = mount({ defaultAlarmMinutes: null });
    fireEvent.click(screen.getByTitle('More options'));
    fireEvent.change(screen.getByTestId('agenda-alarm-select'), { target: { value: '30' } });
    await addOne('First');
    expect(onAdd.mock.calls[0]![0].alarmMinutesBefore).toBe(30);
    await addOne('Second');
    expect(onAdd.mock.calls[1]![0].alarmMinutesBefore).toBeNull();
  });
});
