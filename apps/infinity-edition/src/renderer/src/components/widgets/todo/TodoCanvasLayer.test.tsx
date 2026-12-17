// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TodoCanvasLayer.test.tsx — the card of a finished task, end to end.
 *
 * FIELD, 2026-08-31, Tony: "remove the card quand elle est faite, ne fonctionne
 * pas". The action layer had its own tests and they passed, which is exactly
 * why this file exists: the parts were right and the WIRING is what a person
 * actually presses. So this mounts the real layer, over the real store, and
 * ticks the task off the way a human does — from the card itself.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import TodoCanvasLayer from './TodoCanvasLayer';
import { loadTodos, readTodos, resetTodoStore } from './todoStore';
import { resetRingAck } from './todoRingAck';
import { writePinOnDone, resetPinOffers, readPinOffers, readPinOnDone } from './todoPinOffer';
import { unpinCompleted } from './todoActions';
import type { TodoData } from './todoShared';
import { makeAlarm } from './todoAlarm';
import { UNIT_MS } from './todoShared';
import { resetConfirmDone, resetUndo } from './todoUndo';

// WebAudio does not exist in jsdom, and what the chime plays is its own file's
// business. Here it must only not throw.
vi.mock('./todoChime', () => ({ playRing: vi.fn(), stopRing: vi.fn(), playCheerChime: vi.fn() }));

// The celebration paints on a 2D canvas, which jsdom does not implement, and it
// has its own test file. Here it is out of the way of the question being asked.
vi.mock('./TodoCelebration', () => ({ default: () => null }));

const mnemo = () => window.mnemo as unknown as {
  vault: { getConfig: ReturnType<typeof vi.fn> };
  dialog: { readFile: ReturnType<typeof vi.fn>; writeFile: ReturnType<typeof vi.fn> };
};

const PIN = { x: 10, y: 20, scale: 1, rot: 0, locked: false };

function fileWithPinnedTask(): TodoData {
  return {
    wip: [{ id: 'a', text: 'call the notary', completed: false, pin: PIN }],
    perso: [],
    other: [],
  };
}

async function mount() {
  mnemo().dialog.readFile.mockResolvedValue({
    success: true, content: JSON.stringify(fileWithPinnedTask()),
  });
  await act(async () => { await loadTodos(); });
  return render(<TodoCanvasLayer showCards />);
}

/** The card's own tick, which is how a pinned task is finished in practice. */
async function tickTheCard() {
  await act(async () => {
    fireEvent.click(screen.getByText('DONE'));
  });
}

beforeEach(() => {
  resetTodoStore();
  resetRingAck();
  resetPinOffers();
  resetConfirmDone();
  resetUndo();
  window.localStorage.clear();
  // The pin-offer cases below are about the card, not the « mark as done? »
  // question, which has its own describe at the end of this file.
  window.localStorage.setItem('mnemo_todo_confirm_done', 'never');
  vi.clearAllMocks();
  mnemo().vault.getConfig.mockResolvedValue({ rootPath: 'C:/memory' });
  mnemo().dialog.writeFile.mockResolvedValue({ success: true });
});

afterEach(() => {
  cleanup();
  resetTodoStore();
  resetPinOffers();
});

describe('finishing a pinned task from its card', () => {
  it('takes the card off the plane when the standing choice says always', async () => {
    writePinOnDone('always');
    await mount();
    expect(screen.getByText('call the notary')).toBeTruthy();

    await tickTheCard();

    expect(readTodos().wip[0]?.completed).toBe(true);
    expect(readTodos().wip[0]?.pin).toBeFalsy();
    expect(screen.queryByText('call the notary')).toBeNull();
    // Nothing to ask about: the answer was standing.
    expect(readPinOffers()).toHaveLength(0);
  });

  it('asks first by default, and the answer removes the card', async () => {
    await mount();
    await tickTheCard();

    // The dialog is up, and the card is still there while the question stands.
    // Awaited: it is behind a lazy boundary and arrives with its chunk.
    expect(await screen.findByText('REMOVE THE CARD')).toBeTruthy();
    expect(readTodos().wip[0]?.pin).toEqual(PIN);

    await act(async () => {
      fireEvent.click(screen.getByText('REMOVE THE CARD'));
    });

    expect(readTodos().wip[0]?.pin).toBeFalsy();
    expect(screen.queryByText('REMOVE THE CARD')).toBeNull();
    expect(readPinOffers()).toHaveLength(0);
  });

  it('keeps the card, and the question, when the answer is "keep it"', async () => {
    await mount();
    await tickTheCard();

    await screen.findByText('KEEP IT');
    await act(async () => {
      fireEvent.click(screen.getByText('KEEP IT'));
    });

    expect(readTodos().wip[0]?.pin).toEqual(PIN);
    expect(screen.queryByText('REMOVE THE CARD')).toBeNull();
    expect(screen.getByText('call the notary')).toBeTruthy();
  });

  it('remembers "always" when the box is ticked, for the next one', async () => {
    await mount();
    await tickTheCard();
    await screen.findByText('REMOVE THE CARD');
    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByText('REMOVE THE CARD'));
    });
    // The standing choice is what the NEXT completion reads.
    expect(window.localStorage.getItem('mnemo_todo_pin_on_done')).toBe('always');
  });

  it('🚨 the "always remove" box is read by REMOVE only: ticked then KEEP stores nothing', async () => {
    // A checkbox that says "always remove" and stored "always" under a KEEP
    // press would leave a standing choice the person never made — and the next
    // finished card would vanish without a question.
    await mount();
    await tickTheCard();
    await screen.findByText('KEEP IT');
    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByText('KEEP IT'));
    });

    expect(readTodos().wip[0]?.pin).toEqual(PIN);
    expect(window.localStorage.getItem('mnemo_todo_pin_on_done')).not.toBe('always');
    expect(readPinOnDone()).toBe('ask');
  });

  it('🚨 the standing choice also clears the board it was set in front of', async () => {
    // FIELD: the option only ever spoke about the NEXT completion, so a person
    // whose board was already full of finished cards set it and saw nothing
    // happen. Choosing "always" now sweeps what is already there.
    await mount();
    await tickTheCard();
    await act(async () => { fireEvent.click(screen.getByText('KEEP IT')); });
    expect(readTodos().wip[0]?.pin).toEqual(PIN);

    await act(async () => { await unpinCompleted(); });

    expect(readTodos().wip[0]?.pin).toBeFalsy();
    expect(readTodos().wip[0]?.completed).toBe(true);
    expect(screen.queryByText('call the notary')).toBeNull();
  });

  it('says nothing and does nothing when the choice is never', async () => {
    writePinOnDone('never');
    await mount();
    await tickTheCard();

    expect(readTodos().wip[0]?.pin).toEqual(PIN);
    expect(readPinOffers()).toHaveLength(0);
    expect(screen.queryByText('REMOVE THE CARD')).toBeNull();
  });
});

// Verification pass doc 96 (2026-09-28): this layer mounts in EVERY shell
// window, and a copy on a second display rang the same reminder again and
// wrote the file from its own copy. The engine runs in the primary only.
describe('a secondary window (?display=N)', () => {
  function fileWithDueAlarm(): TodoData {
    return {
      wip: [{ id: 'a', text: 'call the notary', completed: false, alarm: { ...makeAlarm(30, 'minute', Date.now() - 31 * UNIT_MS.minute), sound: false } }],
      perso: [],
      other: [],
    };
  }
  async function mountDue() {
    mnemo().dialog.readFile.mockResolvedValue({ success: true, content: JSON.stringify(fileWithDueAlarm()) });
    await act(async () => { await loadTodos(); });
    render(<TodoCanvasLayer showCards />);
    await act(async () => { await Promise.resolve(); });
  }
  afterEach(() => { window.history.replaceState({}, '', '/'); });

  it('the primary window rings a due reminder and records it', async () => {
    await mountDue();
    expect(mnemo().dialog.writeFile).toHaveBeenCalled();
  });

  it('a copy on another display neither rings nor writes', async () => {
    window.history.replaceState({}, '', '/?display=1');
    await mountDue();
    expect(mnemo().dialog.writeFile).not.toHaveBeenCalled();
  });
});

describe('« mark as done? » and the way back (field report 2026-10-23)', () => {
  it('asks first; CANCEL leaves the task open and the card in place', async () => {
    window.localStorage.removeItem('mnemo_todo_confirm_done');
    await mount();
    await tickTheCard();
    expect(await screen.findByTestId('todo-confirm-done')).toBeTruthy();
    expect(readTodos().wip[0]?.completed).toBe(false);
    await act(async () => { fireEvent.click(screen.getByTestId('todo-confirm-done-no')); });
    expect(readTodos().wip[0]?.completed).toBe(false);
    expect(screen.queryByTestId('todo-confirm-done')).toBeNull();
    expect(screen.queryByTestId('todo-undo-bar')).toBeNull();
  });

  it('YES ticks it, the bar offers UNDO, and UNDO puts it back open', async () => {
    window.localStorage.removeItem('mnemo_todo_confirm_done');
    writePinOnDone('never');
    await mount();
    await tickTheCard();
    await screen.findByTestId('todo-confirm-done');
    await act(async () => { fireEvent.click(screen.getByTestId('todo-confirm-done-yes')); });
    expect(readTodos().wip[0]?.completed).toBe(true);
    const undo = await screen.findByTestId('todo-undo-button');
    await act(async () => { fireEvent.click(undo); });
    expect(readTodos().wip[0]?.completed).toBe(false);
    expect(readTodos().wip[0]?.pin).toEqual(PIN);
  });

  it('the bar waits for the pin question, and undo withdraws that question', async () => {
    // pinOnDone left at its default: ask.
    await mount();
    await tickTheCard();
    await screen.findByText('REMOVE THE CARD');
    expect(screen.queryByTestId('todo-undo-bar')).toBeNull();
    expect(readPinOffers()).toHaveLength(1);
    await act(async () => { fireEvent.keyDown(window, { key: 'z', ctrlKey: true }); });
    expect(readTodos().wip[0]?.completed).toBe(false);
    expect(readPinOffers()).toHaveLength(0);
  });

  it('Enter typed in a field elsewhere does not answer the question', async () => {
    window.localStorage.removeItem('mnemo_todo_confirm_done');
    await mount();
    await tickTheCard();
    await screen.findByTestId('todo-confirm-done');
    const field = document.createElement('textarea');
    document.body.appendChild(field);
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    expect(readTodos().wip[0]?.completed).toBe(false);
    expect(screen.getByTestId('todo-confirm-done')).toBeTruthy();
    field.remove();
  });

  it('Ctrl+Z takes the tick back, but not when the key is aimed at a field', async () => {
    writePinOnDone('never');
    await mount();
    await tickTheCard();
    expect(readTodos().wip[0]?.completed).toBe(true);
    const field = document.createElement('input');
    document.body.appendChild(field);
    await act(async () => { fireEvent.keyDown(field, { key: 'z', ctrlKey: true }); });
    expect(readTodos().wip[0]?.completed).toBe(true);
    field.remove();
    await act(async () => { fireEvent.keyDown(window, { key: 'z', ctrlKey: true }); });
    expect(readTodos().wip[0]?.completed).toBe(false);
  });
});
