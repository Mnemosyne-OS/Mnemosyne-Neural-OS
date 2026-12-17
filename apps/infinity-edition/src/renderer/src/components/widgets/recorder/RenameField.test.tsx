// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RenameField.test — what each key does, and what leaving the field means.
 *
 * 🚨 The one that bites: Escape BLURS the input it just closed, so a cancel
 * that is not remembered across its own blur commits the text it was meant to
 * throw away. Nothing about the code reads as wrong; the field simply saves
 * what somebody pressed Escape to discard.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { RenameField, RenamePencil } from './RenameField';

afterEach(cleanup);

function field(initial = '', onDone = vi.fn()) {
  render(
    <RenameField
      initial={initial} placeholder="17 Sept 14:30" label="Rename"
      onDone={onDone} testId="rename-input"
    />,
  );
  return { input: screen.getByTestId('rename-input') as HTMLInputElement, onDone };
}

describe('leaving the field', () => {
  it('commits what was typed on Enter', () => {
    const { input, onDone } = field();
    fireEvent.change(input, { target: { value: 'Point équipe' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onDone).toHaveBeenCalledWith('Point équipe');
  });

  it('commits on blur, because clicking away is how people leave a field', () => {
    const { input, onDone } = field();
    fireEvent.change(input, { target: { value: 'Standup' } });
    fireEvent.blur(input);
    expect(onDone).toHaveBeenCalledWith('Standup');
  });

  it('throws the edit away on Escape — and the blur Escape causes keeps quiet', () => {
    const { input, onDone } = field('Old name');
    fireEvent.change(input, { target: { value: 'half-typed' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    // The real sequence: Escape, then the browser blurs the field it closed.
    fireEvent.blur(input);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith(null);
  });

  it('answers once, whatever happens next', () => {
    const { input, onDone } = field();
    fireEvent.change(input, { target: { value: 'Once' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('says nothing happened when the text was not touched', () => {
    // A field opened and left alone is not a rename: a write is a file
    // rewritten and a list re-read for a recording nothing happened to.
    const { input, onDone } = field('Standup');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onDone).toHaveBeenCalledWith(null);
  });

  it('says the same of a name that only gained spaces', () => {
    const { input, onDone } = field('Standup');
    fireEvent.change(input, { target: { value: '  Standup  ' } });
    fireEvent.blur(input);
    expect(onDone).toHaveBeenCalledWith(null);
  });

  it('still reports the removal of a name that was there', () => {
    // 🎭 Empty against a name IS a change — the one that clears it.
    const { input, onDone } = field('Standup');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onDone).toHaveBeenCalledWith('');
  });

  it('reports nothing when an unnamed recording is left unnamed', () => {
    const { input, onDone } = field('');
    fireEvent.blur(input);
    expect(onDone).toHaveBeenCalledWith(null);
  });

  it('lets an empty field through, because that is how a name is removed', () => {
    // 🎭 The only way to undo a rename.
    const { input, onDone } = field('Standup');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onDone).toHaveBeenCalledWith('');
  });
});

describe('what the field starts from', () => {
  it('is the name, never the date standing in for it', () => {
    // 🚨 Pre-filled with "17 Sept 14:30", "give this a name" becomes "delete
    // this text first".
    const { input } = field('');
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('17 Sept 14:30');
  });

  it('is the existing name when there is one', () => {
    expect(field('Standup').input.value).toBe('Standup');
  });
});

describe('the keyboard belongs to the field', () => {
  it('does not let what is typed reach whatever is listening above', () => {
    // The canvas and the recorder both listen for keys; a name containing an
    // "r" must not start a recording.
    const outer = vi.fn();
    const onDone = vi.fn();
    render(
      <div onKeyDown={outer}>
        <RenameField
          initial="" placeholder="date" label="Rename" onDone={onDone} testId="guarded"
        />
      </div>,
    );
    fireEvent.keyDown(screen.getByTestId('guarded'), { key: 'r' });
    expect(outer).not.toHaveBeenCalled();
  });
});

describe('the pencil', () => {
  it('asks to edit without reaching the row underneath', () => {
    const row = vi.fn();
    const onClick = vi.fn();
    render(
      <div onClick={row}>
        <RenamePencil label="Rename" onClick={onClick} testId="pencil" />
      </div>,
    );
    fireEvent.click(screen.getByTestId('pencil'));
    expect(onClick).toHaveBeenCalled();
    // Clicking the pencil must not open the recording it sits on.
    expect(row).not.toHaveBeenCalled();
  });
});
