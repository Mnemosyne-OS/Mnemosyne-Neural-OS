// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaAddForm.wide.test.tsx — the add dialog after « optimise l'ajout »
 * (field 2026-10-23): the title first and focused, lengths in one click, the
 * note behind a button, a named save at the foot. And the one rule a chip
 * adds: a length picked in the form rides a start read from the text.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import AgendaAddForm, { type AgendaDraftFields } from './AgendaAddForm';

function mount(over: Partial<React.ComponentProps<typeof AgendaAddForm>> = {}) {
  const onAdd = vi.fn(async (_fields: AgendaDraftFields) => true);
  const onSave = vi.fn(async (_eventId: string, _fields: AgendaDraftFields) => true);
  const onCancelEdit = vi.fn();
  render(<AgendaAddForm wide onAdd={onAdd} onSave={onSave} onCancelEdit={onCancelEdit} {...over} />);
  return { onAdd, onSave, onCancelEdit };
}

const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
const submit = async () => { await act(async () => { fireEvent.click(screen.getByTestId('agenda-submit')); }); };

describe('the add dialog', () => {
  it('opens on the title, focused, with an example of the free text', () => {
    mount();
    const title = screen.getByTestId('agenda-title-input') as HTMLInputElement;
    expect(document.activeElement).toBe(title);
    expect(title.placeholder).toMatch(/tomorrow/i);
  });

  it('keeps the note closed on a new appointment, and opens it on a press', () => {
    mount();
    expect(screen.queryByTestId('agenda-description-editor')).toBeNull();
    const toggle = screen.getByTestId('agenda-note-toggle');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByTestId('agenda-description-editor')).toBeTruthy();
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });

  it('opens the note as a pane beside the fields, closed by its own cross, and says so to the dialog', () => {
    const onNoteOpenChange = vi.fn();
    mount({ onNoteOpenChange });
    expect(onNoteOpenChange).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByTestId('agenda-note-toggle'));
    expect(screen.getByTestId('agenda-note-pane').contains(screen.getByTestId('agenda-description-editor'))).toBe(true);
    expect(onNoteOpenChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByTestId('agenda-note-close'));
    expect(screen.queryByTestId('agenda-note-pane')).toBeNull();
    expect(onNoteOpenChange).toHaveBeenLastCalledWith(false);
  });

  it('embeds the Notes editor without the 600 px floor it keeps in the Notes app', async () => {
    mount();
    fireEvent.click(screen.getByTestId('agenda-note-toggle'));
    const box = screen.getByTestId('agenda-description-editor');
    await waitFor(() => expect(box.querySelector('.wysiwyg-editor')).toBeTruthy());
    expect((box.querySelector('.wysiwyg-editor') as HTMLElement).style.minHeight).not.toBe('600px');
  });

  it('opens on the note when the appointment being edited has one, and not when it has none', () => {
    const at = new Date(2026, 9, 23, 9, 0).getTime();
    const { unmount } = render(<AgendaAddForm wide editing={{ id: 'a', title: 'A', startAt: at, description: 'Bring the deck' }}
      onAdd={vi.fn()} onSave={vi.fn()} onCancelEdit={vi.fn()} />);
    expect(screen.getByTestId('agenda-description-editor')).toBeTruthy();
    unmount();
    render(<AgendaAddForm wide editing={{ id: 'b', title: 'B', startAt: at }} onAdd={vi.fn()} onSave={vi.fn()} onCancelEdit={vi.fn()} />);
    expect(screen.queryByTestId('agenda-description-editor')).toBeNull();
  });

  it('names its save, and refuses it until there is a title', () => {
    mount();
    const save = screen.getByTestId('agenda-submit') as HTMLButtonElement;
    expect(save.textContent).toBe('Add');
    expect(save.disabled).toBe(true);
    type('agenda-title-input', 'Dentist');
    expect(save.disabled).toBe(false);
  });

  it('says Save, not Add, on an edit', () => {
    mount({ editing: { id: 'a', title: 'A', startAt: new Date(2026, 9, 23, 9, 0).getTime() } });
    expect(screen.getByTestId('agenda-submit').textContent).toBe('Save');
  });

  it('cancels through the foot button', () => {
    const { onCancelEdit } = mount();
    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancelEdit).toHaveBeenCalledTimes(1);
  });
});

describe('the length chips', () => {
  it('set the end that many minutes after the start, and show which one is chosen', () => {
    mount();
    type('agenda-start-input', '2026-10-23T14:00');
    fireEvent.click(screen.getByTestId('agenda-duration-90'));
    expect((screen.getByTestId('agenda-end-input') as HTMLInputElement).value).toBe('2026-10-23T15:30');
    expect(screen.getByTestId('agenda-duration-90').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('agenda-duration-60').getAttribute('aria-pressed')).toBe('false');
  });

  it('an end typed by hand that matches a length lights that chip', () => {
    mount();
    type('agenda-start-input', '2026-10-23T14:00');
    type('agenda-end-input', '2026-10-23T14:30');
    expect(screen.getByTestId('agenda-duration-30').getAttribute('aria-pressed')).toBe('true');
  });

  it('a length chip turns all day off, and all day lights its own chip', async () => {
    const { onAdd } = mount();
    type('agenda-title-input', 'Fair');
    type('agenda-start-input', '2026-10-23T14:00');
    fireEvent.click(screen.getByTestId('agenda-allday-input'));
    expect(screen.getByTestId('agenda-allday-input').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('agenda-duration-60'));
    expect(screen.getByTestId('agenda-allday-input').getAttribute('aria-pressed')).toBe('false');
    await submit();
    const fields = onAdd.mock.calls[0]![0];
    expect(fields.allDay).toBeUndefined();
    expect(fields.endAt! - fields.startAt).toBe(3_600_000);
  });

  it('a length picked in the form rides a start read from the text', async () => {
    const { onAdd } = mount();
    type('agenda-start-input', '2026-10-23T09:00');
    fireEvent.click(screen.getByTestId('agenda-duration-60'));
    type('agenda-title-input', 'Dentist tomorrow 2pm');
    await submit();
    const fields = onAdd.mock.calls[0]![0];
    expect(fields.title).toBe('Dentist');
    expect(new Date(fields.startAt).getHours()).toBe(14);
    expect(fields.endAt! - fields.startAt).toBe(3_600_000);
  });

  it('an end the text names wins over the chip', async () => {
    const { onAdd } = mount();
    type('agenda-start-input', '2026-10-23T09:00');
    fireEvent.click(screen.getByTestId('agenda-duration-30'));
    type('agenda-title-input', 'Workshop tomorrow 2pm-5pm');
    await submit();
    const fields = onAdd.mock.calls[0]![0];
    expect(fields.endAt! - fields.startAt).toBe(3 * 3_600_000);
  });
});
