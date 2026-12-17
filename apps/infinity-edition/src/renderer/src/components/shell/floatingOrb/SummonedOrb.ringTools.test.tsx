// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The icons along the called orb's ring (doc 31 §14): shown only while the
 * pointer is on the ring, « ? » is her help card's switch, « détacher » goes
 * where it remembers and a long press changes it, « écoute » flips the
 * continuous listen and stays seen while it runs.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';

const session = { closed: vi.fn() };
vi.mock('../voice/VoiceAssistant', () => ({
  VoiceAssistant: (p: { onClose: () => void }) => { session.closed = vi.fn(p.onClose); return <button data-testid="session" onClick={p.onClose} />; },
}));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'stream' }));

import SummonedOrb from './SummonedOrb';
import { LONG_PRESS_MS } from '../../../hooks/useLongPress';
import { readOrbHelpClosed, readOrbHelpHidden, writeOrbHelpClosed } from './orbHelpStore';
import { readScreenOrb } from './screenOrbStore';
import { readOrbDetachTarget, writeOrbDetachTarget, RING_TOOLS_LINGER_MS } from './orbRingToolsModel';
import { orbListenState, resetOrbListenForTests, reportOrbListen, requestOrbListen, failOrbListen, stopOrbListen } from './orbListenStore';
import { readSummonedOrbPlace } from './summonedOrbPlaceStore';

function orb(over: Partial<{ summoned: boolean; atRest: boolean; onPutAway: () => void }> = {}) {
  const onSummon = vi.fn();
  const onDismiss = vi.fn();
  const view = render(<SummonedOrb summoned={false} atRest centred {...over} onSummon={onSummon} onDismiss={onDismiss} />);
  return { ...view, onSummon, onDismiss };
}
const ring = () => screen.getByTestId('orb-ring');
const tool = (key: string) => screen.queryByTestId(`orb-ring-tool-${key}`);
/** Waits until main has answered where the orb is (useOrbPin), which « détacher » waits for. */
const pinKnown = () => waitFor(() => expect(tool('detach')?.getAttribute('aria-disabled')).toBeNull());

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo:orb_bare', 'false');
  writeOrbHelpClosed(false);
  resetOrbListenForTests();
  vi.mocked(window.mnemo.orbFloat.set).mockClear();
});
afterEach(() => { vi.useRealTimers(); });

describe('the ring icons appear only under the pointer', () => {
  it('none at rest, the row on pointer enter, gone RING_TOOLS_LINGER_MS after the pointer left', () => {
    vi.useFakeTimers();
    orb();
    expect(tool('help')).toBeNull();
    fireEvent.pointerEnter(ring());
    expect(tool('help')).not.toBeNull();
    expect(tool('detach')).not.toBeNull();
    expect(tool('listen')).not.toBeNull();
    fireEvent.pointerLeave(ring());
    // Still there on the way to an icon (Tony, 2026-10-16: they vanished before he reached them).
    expect(tool('help')).not.toBeNull();
    act(() => { vi.advanceTimersByTime(RING_TOOLS_LINGER_MS - 1); });
    expect(tool('listen')).not.toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(tool('help')).toBeNull();
    expect(tool('listen')).toBeNull();
  });

  it('back on the ring or on an icon before the delay runs out, the row stays', () => {
    vi.useFakeTimers();
    orb();
    fireEvent.pointerEnter(ring());
    fireEvent.pointerLeave(ring());
    act(() => { vi.advanceTimersByTime(RING_TOOLS_LINGER_MS - 200); });
    // Entering an icon (a child of the ring) enters the ring.
    fireEvent.pointerEnter(ring());
    act(() => { vi.advanceTimersByTime(RING_TOOLS_LINGER_MS * 2); });
    expect(tool('listen')).not.toBeNull();
  });

  it('unmounted during the delay, its timer is cleared (rule 13)', () => {
    vi.useFakeTimers();
    const { unmount } = orb();
    const set = vi.spyOn(window, 'setTimeout');
    const clear = vi.spyOn(window, 'clearTimeout');
    fireEvent.pointerEnter(ring());
    fireEvent.pointerLeave(ring());
    const at = set.mock.calls.findIndex(c => c[1] === RING_TOOLS_LINGER_MS);
    expect(at).toBeGreaterThanOrEqual(0);
    const linger = set.mock.results[at]?.value;
    expect(clear).not.toHaveBeenCalledWith(linger);
    unmount();
    expect(clear).toHaveBeenCalledWith(linger);
    set.mockRestore();
    clear.mockRestore();
  });

  it('a press on an icon never drags her', () => {
    orb();
    fireEvent.pointerEnter(ring());
    fireEvent.pointerDown(tool('listen') as Element, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
    fireEvent.pointerUp(window, { button: 0, clientX: 300, clientY: 300 });
    expect(readSummonedOrbPlace()).toBeNull();
  });

  // [DOC-31 §14.14] « Orbe seule » hides the help in a conversation only: at rest the « ? » is there.
  it('« orbe seule » at rest: the « ? » is offered', () => {
    localStorage.setItem('mnemo:orb_bare', 'true');
    orb();
    fireEvent.pointerEnter(ring());
    expect(tool('help')).not.toBeNull();
    expect(tool('listen')).not.toBeNull();
  });
});

describe('« ? » is the help card\'s switch', () => {
  it('closes the card shown, then brings it back', () => {
    orb();
    expect(screen.queryByTestId('orb-help')).not.toBeNull();
    fireEvent.pointerEnter(ring());
    const help = tool('help') as Element;
    expect(help.getAttribute('aria-label')).toBe(en.voice.help.menuHide);
    fireEvent.pointerDown(help, { button: 0 });
    fireEvent.pointerUp(help, { button: 0 });
    // Saved, not a session close (Tony, 2026-10-20): the cards came back at every launch.
    expect(readOrbHelpHidden()).toBe(true);
    expect(screen.queryByTestId('orb-help')).toBeNull();
    fireEvent.pointerDown(tool('help') as Element, { button: 0 });
    fireEvent.pointerUp(tool('help') as Element, { button: 0 });
    expect(readOrbHelpHidden()).toBe(false);
    expect(screen.queryByTestId('orb-help')).not.toBeNull();
  });

  it('turned off with « ? », the cards stay off after the app restarts', () => {
    const view = orb();
    fireEvent.pointerEnter(ring());
    fireEvent.pointerDown(tool('help') as Element, { button: 0 });
    fireEvent.pointerUp(tool('help') as Element, { button: 0 });
    view.unmount();
    // A restart: the session's memory is gone, only what was saved remains.
    writeOrbHelpClosed(false);
    expect(readOrbHelpClosed()).toBe(false);
    orb();
    expect(screen.queryByTestId('orb-help')).toBeNull();
  });
});

describe('« détacher »', () => {
  it('a conversation in its panel has no ring, so no icon (the panel moves by its strip)', () => {
    orb({ summoned: true, atRest: false });
    expect(screen.queryByTestId('orb-ring')).toBeNull();
    expect(tool('detach')).toBeNull();
  });

  it('at rest: a short press goes to the remembered place (above every app by default)', async () => {
    const { onDismiss } = orb();
    fireEvent.pointerEnter(ring());
    await pinKnown();
    fireEvent.pointerDown(tool('detach') as Element, { button: 0 });
    fireEvent.pointerUp(tool('detach') as Element, { button: 0 });
    await waitFor(() => expect(window.mnemo.orbFloat.set).toHaveBeenCalledWith(true));
    await waitFor(() => expect(onDismiss).toHaveBeenCalled());
  });

  it('main refusing: her call is not ended, she stays', async () => {
    vi.mocked(window.mnemo.orbFloat.set).mockResolvedValueOnce({ success: false, error: 'NO' } as never);
    const { onDismiss } = orb();
    fireEvent.pointerEnter(ring());
    await pinKnown();
    fireEvent.pointerDown(tool('detach') as Element, { button: 0 });
    fireEvent.pointerUp(tool('detach') as Element, { button: 0 });
    await waitFor(() => expect(window.mnemo.orbFloat.set).toHaveBeenCalled());
    await act(async () => { await Promise.resolve(); });
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('a long press offers both places; the one picked runs and becomes the face', async () => {
    orb();
    fireEvent.pointerEnter(ring());
    await pinKnown();
    vi.useFakeTimers();
    fireEvent.pointerDown(tool('detach') as Element, { button: 0 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
    fireEvent.pointerUp(tool('detach') as Element, { button: 0 });
    vi.useRealTimers();
    expect(window.mnemo.orbFloat.set).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('orb-ring-variant-screen'));
    expect(readOrbDetachTarget()).toBe('screen');
    expect(readScreenOrb().open).toBe(true);
    expect(screen.queryByTestId('orb-ring-menu-detach')).toBeNull();
  });

  it('the face says the remembered place', async () => {
    writeOrbDetachTarget('screen');
    orb();
    fireEvent.pointerEnter(ring());
    await pinKnown();
    expect(tool('detach')?.getAttribute('aria-label')).toBe(en.voice.ringTools.detach.replace('{{action}}', en.voice.floatOrb.pinScreen));
  });
});

describe('« écoute »', () => {
  it('a press asks for the listen, a second turns it off', () => {
    orb();
    fireEvent.pointerEnter(ring());
    fireEvent.pointerDown(tool('listen') as Element, { button: 0 });
    fireEvent.pointerUp(tool('listen') as Element, { button: 0 });
    expect(orbListenState().phase).toBe('starting');
    fireEvent.pointerDown(tool('listen') as Element, { button: 0 });
    fireEvent.pointerUp(tool('listen') as Element, { button: 0 });
    expect(orbListenState().phase).toBe('off');
  });

  it('while it runs, its icon stays on screen without the pointer, and the others do not', () => {
    orb();
    act(() => { requestOrbListen(); reportOrbListen({ live: true, lines: 2 }); });
    expect(tool('listen')).not.toBeNull();
    expect(tool('listen')?.getAttribute('aria-pressed')).toBe('true');
    expect(tool('help')).toBeNull();
  });

  it('the pause of the background work is said under the row, only on main’s word', () => {
    orb();
    act(() => { requestOrbListen(); reportOrbListen({ live: true }); });
    expect(screen.queryByTestId('orb-ring-note')).toBeNull();
    act(() => { reportOrbListen({ backgroundPaused: true }); });
    expect(screen.getByTestId('orb-ring-note').textContent).toBe(en.voice.listenNote.paused);
  });

  it('a stop on its own is said under the row, and a press puts it away', () => {
    orb();
    act(() => { requestOrbListen(); failOrbListen({ key: 'cloudOnly' }); });
    expect(screen.getByTestId('orb-ring-note').textContent).toBe(en.voice.listenNote.error.cloudOnly);
    fireEvent.pointerDown(tool('listen') as Element, { button: 0 });
    fireEvent.pointerUp(tool('listen') as Element, { button: 0 });
    expect(orbListenState().phase).toBe('off');
    expect(screen.queryByTestId('orb-ring-note')).toBeNull();
  });

  it('turned on during a wordless conversation, it ends the conversation first', () => {
    localStorage.setItem('mnemo:orb_bare', 'true');
    const { onDismiss } = orb({ summoned: true, atRest: false });
    fireEvent.pointerEnter(ring());
    fireEvent.pointerDown(tool('listen') as Element, { button: 0 });
    fireEvent.pointerUp(tool('listen') as Element, { button: 0 });
    // Her icon ends it, and so does her rule for any listen that starts (§14.12): once is enough in the app.
    expect(onDismiss).toHaveBeenCalled();
    expect(orbListenState().phase).toBe('starting');
  });

  it('a conversation that opens ends the listen (one microphone)', () => {
    act(() => { requestOrbListen(); });
    orb({ summoned: true, atRest: false });
    expect(orbListenState().phase).toBe('off');
  });
});

describe('« Ranger l’orbe » (doc 31 §14.5)', () => {
  const openMenu = () => fireEvent.contextMenu(screen.getByTestId('summoned-orb').querySelector('[data-orb-anchor]') as Element);
  it('offered when the board passes onPutAway, and runs it', () => {
    const onPutAway = vi.fn();
    orb({ onPutAway });
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(en.voice.floatOrb.putAway) }));
    expect(onPutAway).toHaveBeenCalledTimes(1);
  });
  it('not offered otherwise', () => {
    orb();
    openMenu();
    expect(screen.queryByRole('menuitem', { name: new RegExp(en.voice.floatOrb.putAway) })).toBeNull();
  });
});

describe('« qu’est-ce qu’on écoute ? » (doc 31 §14.7)', () => {
  const holdListen = () => {
    vi.useFakeTimers();
    fireEvent.pointerDown(tool('listen') as Element, { button: 0 });
    act(() => { vi.advanceTimersByTime(LONG_PRESS_MS); });
    fireEvent.pointerUp(tool('listen') as Element, { button: 0 });
    vi.useRealTimers();
  };

  it('a long press offers « no source », the person\'s sources and « + ajouter »', () => {
    orb();
    fireEvent.pointerEnter(ring());
    holdListen();
    expect(screen.getByTestId('orb-ring-variant-__none')).toBeTruthy();
    expect(screen.getByTestId('orb-ring-variant-youtube').textContent).toContain('YouTube');
    expect(screen.getByTestId('orb-ring-add-listen')).toBeTruthy();
    expect(orbListenState().phase).toBe('off');
  });

  it('picking a source starts the listen with it, and it becomes the face', () => {
    orb();
    fireEvent.pointerEnter(ring());
    holdListen();
    fireEvent.click(screen.getByTestId('orb-ring-variant-meet'));
    expect(orbListenState()).toMatchObject({ phase: 'starting', source: { name: 'Meet', icon: 'video' } });
    act(() => { stopOrbListen('person'); });
    expect(tool('listen')?.getAttribute('aria-label')).toBe(en.voice.listenSource.listenFrom.replace('{{name}}', 'Meet'));
  });

  it('« + ajouter »: a name and an icon, then it is in the list and chosen, without starting', () => {
    orb();
    fireEvent.pointerEnter(ring());
    holdListen();
    fireEvent.click(screen.getByTestId('orb-ring-add-listen'));
    expect(screen.getByTestId('orb-listen-source-save')).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByTestId('orb-listen-source-name'), { target: { value: 'Cours de maths' } });
    fireEvent.click(screen.getByTestId('orb-listen-source-icon-graduation'));
    fireEvent.click(screen.getByTestId('orb-listen-source-save'));
    expect(screen.queryByTestId('orb-listen-source-form')).toBeNull();
    expect(orbListenState().phase).toBe('off');
    expect(tool('listen')?.getAttribute('aria-label')).toBe(en.voice.listenSource.listenFrom.replace('{{name}}', 'Cours de maths'));
  });
});

describe('the logic verifier pass (doc 31 §14.12)', () => {
  it('a listen started elsewhere (the chat’s far view) ends her conversation: one listener per window', () => {
    localStorage.setItem('mnemo:orb_bare', 'true');
    const { onDismiss } = orb({ summoned: true, atRest: false });
    act(() => { requestOrbListen(); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('« détacher » never takes her out of Mnemosyne while she listens: out there she wears no icon to stop it', async () => {
    // [§14.14] Tony, 2026-10-16: the screen stays offered (« laisser offert »), only « above every app » waits.
    orb();
    fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
    await waitFor(() => expect(tool('detach')?.getAttribute('aria-disabled')).toBeNull());
    act(() => { requestOrbListen(); reportOrbListen({ live: true }); });
    fireEvent.pointerDown(tool('detach') as Element, { button: 0 });
    fireEvent.pointerUp(tool('detach') as Element, { button: 0 });
    await waitFor(() => expect(readScreenOrb().open).toBe(true));
    expect(window.mnemo.orbFloat.set).not.toHaveBeenCalled();
  });

  it('a press on any element of the row is never a drag of her, even one that lets the press through', () => {
    orb();
    act(() => { requestOrbListen(); failOrbListen({ key: 'lost' }); });
    // The sentence under the row does not stop the press: the ring's own test turns it away.
    fireEvent.pointerDown(screen.getByTestId('orb-ring-note'), { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
    fireEvent.pointerUp(window, { button: 0 });
    expect(readSummonedOrbPlace()).toBeNull();
  });
});
