// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaAddForm.test.tsx — picking a day in the month grid must actually
 * retarget a NEW appointment's date (field 2026-09-03: "ça sert à rien de
 * select une date dans le calendar avant si ça ne change rien à la
 * création"). Only the date moves; whatever time was already dialled in is
 * kept, and an open EDIT is never retargeted by the grid.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import AgendaAddForm, { type AgendaDraftFields } from './AgendaAddForm';
import type { AgendaEvent } from './agendaShared';

function mount(over: Partial<React.ComponentProps<typeof AgendaAddForm>> = {}) {
  const onAdd = vi.fn(async (_fields: AgendaDraftFields) => true);
  const onSave = vi.fn(async (_eventId: string, _fields: AgendaDraftFields) => true);
  const onCancelEdit = vi.fn();
  const utils = render(<AgendaAddForm onAdd={onAdd} onSave={onSave} onCancelEdit={onCancelEdit} {...over} />);
  return { onAdd, onSave, onCancelEdit, ...utils };
}

describe('AgendaAddForm — presetDateKey', () => {
  it('retargets the date of a fresh draft to the picked day', () => {
    mount({ presetDateKey: '2026-09-19' });
    const input = screen.getByTestId('agenda-start-input') as HTMLInputElement;
    expect(input.value.startsWith('2026-09-19T')).toBe(true);
  });

  it('keeps the time already dialled in when a different day is picked next', () => {
    const { rerender } = mount({ presetDateKey: '2026-09-19' });
    const input = () => screen.getByTestId('agenda-start-input') as HTMLInputElement;
    fireEvent.change(input(), { target: { value: '2026-09-19T14:30' } });
    expect(input().value).toBe('2026-09-19T14:30');

    rerender(<AgendaAddForm onAdd={vi.fn()} onSave={vi.fn()} onCancelEdit={vi.fn()} presetDateKey="2026-09-20" />);
    expect(input().value).toBe('2026-09-20T14:30');
  });

  it('does not retarget an open edit', () => {
    const editing: AgendaEvent = { id: 'e1', title: 'Fixed', startAt: new Date(2026, 5, 1, 10, 0).getTime() };
    mount({ editing, presetDateKey: '2026-09-19' });
    const input = screen.getByTestId('agenda-start-input') as HTMLInputElement;
    expect(input.value.startsWith('2026-06-01T')).toBe(true);
  });

  it('a title and the picked date reach onAdd on submit', async () => {
    const { onAdd } = mount({ presetDateKey: '2026-09-19' });
    fireEvent.change(screen.getByTestId('agenda-title-input'), { target: { value: 'Dentist' } });
    const form = screen.getByTestId('agenda-title-input').closest('form')!;
    await act(async () => { fireEvent.submit(form); });
    expect(onAdd).toHaveBeenCalledTimes(1);
    const fields = onAdd.mock.calls[0]![0];
    expect(fields.title).toBe('Dentist');
    const d = new Date(fields.startAt);
    expect(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
      .toBe('2026-09-19');
  });
});

describe('AgendaAddForm — presetRange', () => {
  it('spans the whole range, all-day, and opens the details panel to show it', () => {
    mount({ presetRange: { start: '2026-09-10', end: '2026-09-12' } });
    expect((screen.getByTestId('agenda-start-input') as HTMLInputElement).value).toBe('2026-09-10T00:00');
    expect((screen.getByTestId('agenda-end-input') as HTMLInputElement).value).toBe('2026-09-12T23:59');
    expect((screen.getByTestId('agenda-allday-input') as HTMLInputElement).checked).toBe(true);
  });

  it('does not retarget an open edit', () => {
    const editing: AgendaEvent = { id: 'e1', title: 'Fixed', startAt: new Date(2026, 5, 1, 10, 0).getTime() };
    mount({ editing, presetRange: { start: '2026-09-10', end: '2026-09-12' } });
    const input = screen.getByTestId('agenda-start-input') as HTMLInputElement;
    expect(input.value.startsWith('2026-06-01T')).toBe(true);
  });

  it('a submitted range reaches onAdd as an all-day event spanning both dates', async () => {
    const { onAdd } = mount({ presetRange: { start: '2026-09-10', end: '2026-09-12' } });
    fireEvent.change(screen.getByTestId('agenda-title-input'), { target: { value: 'Conference' } });
    const form = screen.getByTestId('agenda-title-input').closest('form')!;
    await act(async () => { fireEvent.submit(form); });
    const fields = onAdd.mock.calls[0]![0];
    expect(fields.allDay).toBe(true);
    expect(fields.endAt).toBeGreaterThan(fields.startAt);
  });
});

describe('AgendaAddForm — wide layout (the dialog)', () => {
  it('shows every field without a chevron, the note in the Notes editor, and no caption', async () => {
    mount({ wide: true, editing: { id: 'e1', title: 'Marque', startAt: new Date(2026, 8, 12, 9, 0).getTime(), description: 'Payer le **report**' } });
    expect(screen.queryByTestId('agenda-details-toggle')).toBeNull();
    expect(screen.getByTestId('agenda-end-input')).toBeTruthy();
    expect(screen.getByTestId('agenda-location-input')).toBeTruthy();
    // The editor is lazy: the text area stands in, then the Notes editor
    // lands with its toolbar and the note already in it.
    const box = screen.getByTestId('agenda-description-editor');
    await waitFor(() => expect(box.querySelector('.wysiwyg-editor')).toBeTruthy());
    expect(box.querySelector('.wysiwyg-editor')?.textContent).toContain('report');
    expect(box.querySelectorAll('.toolbar-btn').length).toBeGreaterThan(3);
    expect(screen.getByTestId('agenda-recurrence-select')).toBeTruthy();
    expect(screen.queryByTestId('agenda-editing-caption')).toBeNull();
    expect(document.querySelector('form')?.getAttribute('data-layout')).toBe('wide');
  });

  it('keeps the compact layout as it was: details behind the chevron, the note a one-line input', () => {
    mount({ editing: { id: 'e1', title: 'Marque', startAt: new Date(2026, 8, 12, 9, 0).getTime() } });
    expect(screen.getByTestId('agenda-editing-caption')).toBeTruthy();
    // The edit path opens the details itself; close them to prove the chevron rules.
    fireEvent.click(screen.getByTestId('agenda-details-toggle'));
    expect(screen.queryByTestId('agenda-end-input')).toBeNull();
    fireEvent.click(screen.getByTestId('agenda-details-toggle'));
    expect(screen.getByTestId('agenda-end-input')).toBeTruthy();
    expect(screen.getByTestId('agenda-description-input').tagName).toBe('INPUT');
  });
});
