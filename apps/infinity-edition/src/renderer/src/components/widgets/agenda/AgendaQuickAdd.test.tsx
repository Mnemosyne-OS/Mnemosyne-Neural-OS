// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AgendaQuickAdd.test.tsx — the far view's add dialog: portalled out of the
 * plane, preset to the day, and closed ONLY when the write is reported true.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AgendaQuickAdd from './AgendaQuickAdd';

const t = (key: string) => key;

function mount(onAdd = vi.fn(async () => true)) {
  const onClose = vi.fn();
  render(
    <div data-testid="plane">
      <AgendaQuickAdd dayKey="2026-10-16" dayLabel="vendredi 16 octobre" onAdd={onAdd} onClose={onClose} t={t} />
    </div>,
  );
  return { onAdd, onClose };
}

describe('AgendaQuickAdd', () => {
  it('is portalled to the body, outside the plane it was mounted in', () => {
    mount();
    const dialog = screen.getByTestId('agenda-quick-add');
    expect(screen.getByTestId('plane').contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);
    expect(screen.getByTestId('agenda-quick-add-day').textContent).toBe('vendredi 16 octobre');
  });

  it('presets the composer to the day it was opened for', async () => {
    mount();
    const start = screen.getByTestId('agenda-start-input') as HTMLInputElement;
    await waitFor(() => expect(start.value.startsWith('2026-10-16T')).toBe(true));
  });

  it('closes once the write is reported true, and stays open when it is not', async () => {
    const refused = vi.fn(async () => false);
    const { onClose } = mount(refused);
    fireEvent.change(screen.getByTestId('agenda-title-input'), { target: { value: 'Marque' } });
    fireEvent.submit(screen.getByTestId('agenda-title-input').closest('form') as HTMLFormElement);
    await waitFor(() => expect(refused).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();

    refused.mockResolvedValueOnce(true);
    fireEvent.submit(screen.getByTestId('agenda-title-input').closest('form') as HTMLFormElement);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('widens for the note, and keeps its foot clear of the dock', () => {
    mount();
    // jsdom drops a CSS min() from the inline style, so the width is read
    // through the state it follows.
    const dialog = screen.getByTestId('agenda-quick-add');
    expect(dialog.getAttribute('data-note-open')).toBe('false');
    expect(dialog.style.maxHeight).toBe('calc(100vh - 144px)');
    fireEvent.click(screen.getByTestId('agenda-note-toggle'));
    expect(dialog.getAttribute('data-note-open')).toBe('true');
  });

  it('closes on the cross without writing anything', () => {
    const { onAdd, onClose } = mount();
    fireEvent.click(screen.getByLabelText('agenda.far.close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onAdd).not.toHaveBeenCalled();
  });
});

describe('AgendaQuickAdd — as the edit dialog', () => {
  const event = { id: 'e1', title: 'Marque', startAt: new Date(2026, 9, 16, 9, 0).getTime(), location: 'INPI' };

  it('opens preloaded with the appointment, under the edit heading', async () => {
    const onSave = vi.fn(async () => true);
    render(<AgendaQuickAdd dayKey="2026-10-16" dayLabel="vendredi 16 octobre" editing={event} onSave={onSave} onAdd={vi.fn(async () => true)} onClose={vi.fn()} t={t} />);
    expect(screen.getByTestId('agenda-quick-add-heading').textContent).toBe('agenda.edit');
    await waitFor(() => expect((screen.getByTestId('agenda-title-input') as HTMLInputElement).value).toBe('Marque'));
    expect((screen.getByTestId('agenda-start-input') as HTMLInputElement).value).toBe('2026-10-16T09:00');
  });

  it('saves through onSave with the event id and closes only on true', async () => {
    const onSave = vi.fn(async () => false);
    const onAdd = vi.fn(async () => true);
    const onClose = vi.fn();
    render(<AgendaQuickAdd dayKey="2026-10-16" dayLabel="x" editing={event} onSave={onSave} onAdd={onAdd} onClose={onClose} t={t} />);
    await waitFor(() => expect((screen.getByTestId('agenda-title-input') as HTMLInputElement).value).toBe('Marque'));
    fireEvent.change(screen.getByTestId('agenda-title-input'), { target: { value: 'Rendez-vous banque' } });
    fireEvent.submit(screen.getByTestId('agenda-title-input').closest('form') as HTMLFormElement);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('e1', expect.objectContaining({ title: 'Rendez-vous banque' })));
    expect(onAdd).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    onSave.mockResolvedValueOnce(true);
    fireEvent.submit(screen.getByTestId('agenda-title-input').closest('form') as HTMLFormElement);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('refuses to close over an edit it has no saver for', async () => {
    const onClose = vi.fn();
    render(<AgendaQuickAdd dayKey="2026-10-16" dayLabel="x" editing={event} onAdd={vi.fn(async () => true)} onClose={onClose} t={t} />);
    await waitFor(() => expect((screen.getByTestId('agenda-title-input') as HTMLInputElement).value).toBe('Marque'));
    fireEvent.submit(screen.getByTestId('agenda-title-input').closest('form') as HTMLFormElement);
    await new Promise(r => setTimeout(r, 20));
    expect(onClose).not.toHaveBeenCalled();
  });
});

// ⛔ The dialog's width (`min(1230px, 92vw)`) is not asserted: jsdom's CSSOM
// rejects a `min()` value outright, so neither `style.width` nor the style
// attribute carries it. It is a constant, read on screen.
