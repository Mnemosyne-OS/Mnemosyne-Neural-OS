// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SummonedOrb — the orb the rail's button calls onto the board (doc 159 A+D).
 * At rest on an empty desktop with the microphone closed; a conversation when
 * called; gone when it ends; never a second orb beside a pinned one.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';

// The session stands in for the microphone: it exists only while she talks.
// It keeps the props it was last handed, which is what the text field cables.
interface SessionProps { onClose: () => void; typedField?: boolean; firstUtterance?: string; micOff?: boolean }
const session = { props: null as SessionProps | null };
vi.mock('../voice/VoiceAssistant', () => ({
  VoiceAssistant: (p: SessionProps) => { session.props = p; return <button data-testid="session" onClick={p.onClose} />; },
}));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
// Can she hear? The same answer the listen gets (doc 159 C), set per test.
const hearing = { engine: (async () => 'cloud') as () => Promise<string | null> };
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: () => hearing.engine() }));

import SummonedOrb from './SummonedOrb';
import ScreenOrb from './ScreenOrb';
import { SCREEN_ORB_START_EVENT, writeScreenOrb } from './screenOrbStore';
import { readOrbTyped } from './orbTypedStore';
import { readOrbHelpHidden, readOrbHelpClosed, readOrbHelpPlace, writeOrbHelpClosed, writeOrbHelpPlace } from './orbHelpStore';
import { orbFreeArea, HELP_CARD_W, HELP_CARD_GAP } from './orbHelpPlacement';
import { NAV_RAIL_PX } from '../shellCardStackTop';
import { getOrbZone } from '../../canvas/canvasPan';
import { readSummonedOrbPlace, writeSummonedOrbPlace } from './summonedOrbPlaceStore';
import { ringRowArea } from './orbRingToolsModel';
import { attachOrb, detachOrb, orbAttachment } from './orbAttachStore';
import { ORB_REST_SIZE } from '../../../../../shared/windows/floatingOrbModel';
import { setScenarioRunning } from '../../../lib/scenarios/scenarioEvents';

const box = () => screen.getByTestId('summoned-orb');

function orb(over: Partial<{ summoned: boolean; atRest: boolean; centred: boolean }> = {}) {
  const onSummon = vi.fn();
  const onDismiss = vi.fn();
  const props = { summoned: false, atRest: false, centred: true, ...over };
  const view = render(<SummonedOrb {...props} onSummon={onSummon} onDismiss={onDismiss} />);
  return { ...view, onSummon, onDismiss };
}

beforeEach(() => {
  localStorage.removeItem('mnemo:orb_screen');
  localStorage.removeItem('mnemo:orb_typed');
  localStorage.removeItem('mnemo:orb_help_hidden');
  localStorage.removeItem('mnemo:orb_summoned_place');
  localStorage.removeItem('mnemo:orb_help_place');
  localStorage.removeItem('mnemo_nav_side');
  // « Fermer » lives in this window's memory for the session: each test is a new session.
  writeOrbHelpClosed(false);
  // The orb with her words: a rest-sized box whose place the tests can read.
  localStorage.setItem('mnemo:orb_bare', 'false');
  hearing.engine = async () => 'cloud';
  session.props = null;
  // A module-level store: a test that failed with a scenario on must not leave it on for the next.
  setScenarioRunning(false);
});

describe('SummonedOrb — the empty desktop', () => {
  it('rests in the middle of the window with the microphone closed', () => {
    orb({ atRest: true });
    expect(box().dataset.orbPlan).toBe('rest');
    expect(screen.queryByTestId('session')).toBeNull();
    // Portalled to the body, inside the one layer a drag moves.
    expect(box().parentElement?.dataset.testid).toBe('summoned-orb-layer');
    expect(box().parentElement?.parentElement).toBe(document.body);
    expect(box().style.left).toBe(`${Math.round(window.innerWidth / 2) - ORB_REST_SIZE / 2}px`);
    expect(box().style.top).toBe(`${Math.round(window.innerHeight / 2) - ORB_REST_SIZE / 2}px`);
  });

  it('a press on her asks for the conversation', () => {
    const { onSummon } = orb({ atRest: true });
    fireEvent.click(box().querySelector('[data-orb-anchor]') as Element);
    expect(onSummon).toHaveBeenCalledTimes(1);
  });

  it('is dragged by her ring, and says so (doc 159 §10)', () => {
    orb({ atRest: true });
    const ring = screen.getByTestId('orb-ring');
    expect(ring.style.cursor).toBe('move');
    expect(ring.getAttribute('title')).toBe(en.voice.floatOrb.drag);
  });

  it('wears the welcome cards on the empty desktop', () => {
    orb({ atRest: true, centred: true });
    expect(screen.queryByTestId('orb-welcome')).not.toBeNull();
  });

  it('🚨 at rest over windows (a listen keeps her) the empty desktop’s welcome stays away', () => {
    orb({ atRest: true, centred: false });
    expect(box().dataset.orbPlan).toBe('rest');
    expect(screen.queryByTestId('orb-welcome')).toBeNull();
  });

  it('draws nothing when nobody called her and the desktop is not empty', () => {
    orb();
    expect(screen.queryByTestId('summoned-orb')).toBeNull();
  });

  it('🚨 steps aside while a scenario panel holds the middle, and comes back when it closes (doc 164 §4)', () => {
    orb({ atRest: true });
    expect(box().dataset.orbPlan).toBe('rest');
    act(() => { setScenarioRunning(true); });
    expect(screen.queryByTestId('summoned-orb')).toBeNull();
    act(() => { setScenarioRunning(false); });
    expect(box().dataset.orbPlan).toBe('rest');
  });
});

describe('SummonedOrb — called', () => {
  it('starts the conversation at once', () => {
    orb({ summoned: true, centred: false });
    expect(box().dataset.orbPlan).toBe('live');
    expect(screen.getByTestId('session')).toBeTruthy();
  });

  it('the conversation ending lets her go', () => {
    const { onDismiss } = orb({ summoned: true });
    fireEvent.click(screen.getByTestId('session')); // the session's onClose (Escape, « termine », a takeover)
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('SummonedOrb — never two orbs', () => {
  it('an orb fixed on this screen takes the call, and this one draws nothing', () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    const started = vi.fn();
    window.addEventListener(SCREEN_ORB_START_EVENT, started);
    const { onDismiss } = orb({ summoned: true });
    expect(screen.queryByTestId('summoned-orb')).toBeNull();
    expect(started).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    window.removeEventListener(SCREEN_ORB_START_EVENT, started);
  });

  it('no resting orb in the middle beside one fixed on the screen', () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    const started = vi.fn();
    window.addEventListener(SCREEN_ORB_START_EVENT, started);
    orb({ atRest: true });
    expect(screen.queryByTestId('summoned-orb')).toBeNull();
    expect(started).not.toHaveBeenCalled();
    window.removeEventListener(SCREEN_ORB_START_EVENT, started);
  });

  it('no resting orb in the middle while one is out over every app', async () => {
    const state = window.mnemo.orbFloat.state as unknown as { mockResolvedValueOnce: (v: unknown) => void };
    state.mockResolvedValueOnce({ success: true, data: { open: true } });
    orb({ atRest: true });
    await waitFor(() => expect(screen.queryByTestId('summoned-orb')).toBeNull());
  });
});

describe('ScreenOrb — answers the rail’s call (doc 159 A)', () => {
  it('pinned here: the call starts her conversation', async () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    render(<ScreenOrb />);
    expect(screen.queryByTestId('session')).toBeNull();
    act(() => { window.dispatchEvent(new CustomEvent(SCREEN_ORB_START_EVENT)); });
    await screen.findByTestId('session');
  });

  it('a call that lands while she is put away does not start her the next time she is pinned', async () => {
    render(<ScreenOrb />);
    act(() => { window.dispatchEvent(new CustomEvent(SCREEN_ORB_START_EVENT)); });
    act(() => { writeScreenOrb({ open: true, cx: 300, cy: 200 }); });
    await screen.findByTestId('screen-orb');
    expect(screen.queryByTestId('session')).toBeNull();
  });
});

describe('SummonedOrb — the text field (doc 159 C)', () => {
  const menuItems = () => {
    fireEvent.contextMenu(box().querySelector('[data-orb-anchor]') as Element);
    return screen.getAllByRole('menuitem').map(b => b.textContent ?? '');
  };

  it('is hidden by default, on a machine where she can hear', async () => {
    orb({ atRest: true });
    await new Promise(r => setTimeout(r, 0));
    expect(screen.queryByTestId('orb-typed')).toBeNull();
  });

  it('shows from her right click, and the choice is kept', async () => {
    orb({ atRest: true });
    await new Promise(r => setTimeout(r, 0));
    fireEvent.contextMenu(box().querySelector('[data-orb-anchor]') as Element);
    fireEvent.click(screen.getAllByRole('menuitem')[1] as Element);
    expect(await screen.findByTestId('orb-typed')).toBeTruthy();
    expect(readOrbTyped()).toBe(true);
  });

  it('a sentence typed at rest opens the conversation, and is its first turn', async () => {
    localStorage.setItem('mnemo:orb_typed', 'true');
    const { onSummon, rerender, onDismiss } = orb({ atRest: true });
    const input = (await screen.findByTestId('orb-typed')).querySelector('input') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '  ouvre mes notes  ' } });
    fireEvent.submit(input.closest('form') as HTMLFormElement);
    expect(onSummon).toHaveBeenCalledTimes(1);
    rerender(<SummonedOrb summoned atRest centred onSummon={onSummon} onDismiss={onDismiss} />);
    await screen.findByTestId('session');
    expect(session.props).toMatchObject({ firstUtterance: 'ouvre mes notes', typedField: true });
  });

  it('a press on the orb or the button opens it without a first sentence', async () => {
    localStorage.setItem('mnemo:orb_typed', 'true');
    orb({ summoned: true });
    await screen.findByTestId('session');
    expect(session.props?.firstUtterance).toBeUndefined();
  });

  it('no speech engine: the field shows without being asked, and the microphone stays shut', async () => {
    hearing.engine = async () => null;
    orb({ atRest: true });
    expect(await screen.findByTestId('orb-typed')).toBeTruthy();
    expect(readOrbTyped()).toBe(false); // nobody chose it: nothing written
    // A switch that would change nothing on screen is not offered.
    const labels = menuItems().map(l => l.trim());
    expect(labels).not.toContain(en.voice.floatOrb.typedShow);
    expect(labels).not.toContain(en.voice.floatOrb.typedHide);
  });

  it('no speech engine: the conversation is told so', async () => {
    hearing.engine = async () => null;
    orb({ summoned: true });
    await waitFor(() => expect(session.props?.micOff).toBe(true));
    expect(session.props?.typedField).toBe(true);
  });

  it('a probe that fails is an unknown, never « no engine »: nothing is forced', async () => {
    hearing.engine = async () => { throw new Error('ipc down'); };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    orb({ summoned: true });
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(session.props?.micOff).toBe(false);
    expect(session.props?.typedField).toBe(false);
    warn.mockRestore();
  });
});

describe('SummonedOrb — the help card (doc 159 §8)', () => {
  const help = () => screen.queryByTestId('orb-help');
  const openMenu = () => fireEvent.contextMenu(box().querySelector('[data-orb-anchor]') as Element);
  const menuItem = (label: string) => screen.getAllByRole('menuitem').find(b => b.textContent?.trim() === label) as Element;

  it('shows by default beside her box, and says how to start while she rests', async () => {
    orb({ atRest: true });
    expect(help()).toBeTruthy();
    expect(help()!.textContent).toContain(en.voice.help.start);
    const holder = help()!.closest('[data-testid="orb-help-holder"]') as HTMLElement;
    // On her left, a gap away: never over her.
    expect(parseFloat(holder.style.left) + HELP_CARD_W + HELP_CARD_GAP).toBe(parseFloat(box().style.left));
    await new Promise(r => setTimeout(r, 0));
  });

  it('in a conversation it does not ask for a press', () => {
    orb({ summoned: true });
    expect(help()).toBeTruthy();
    expect(help()!.textContent).not.toContain(en.voice.help.start);
  });

  it('« Fermer » writes nothing to disk, and the card does not come back on its own (doc 159 §12)', () => {
    const view = orb({ atRest: true });
    fireEvent.click(screen.getByTestId('orb-help-close'));
    expect(help()).toBeNull();
    expect(localStorage.getItem('mnemo:orb_help_hidden')).toBeNull();
    expect(readOrbHelpClosed()).toBe(true);
    // She leaves the screen (the board unmounts her), then is called again.
    view.unmount();
    orb({ summoned: true });
    expect(help()).toBeNull();
  });

  it('the cross closes it too, and a press on the cross is never a drag', () => {
    orb({ atRest: true });
    const x = screen.getByTestId('orb-help-x');
    fireEvent.pointerDown(x, { button: 0, pointerId: 7, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { pointerId: 7, clientX: 200, clientY: 200 });
    fireEvent.pointerUp(window, { pointerId: 7, clientX: 200, clientY: 200 });
    expect(readOrbHelpPlace()).toBeNull();
    fireEvent.click(x);
    expect(help()).toBeNull();
  });

  it('« Ne plus afficher » is kept: a later call shows no card', () => {
    const view = orb({ atRest: true });
    fireEvent.click(screen.getByTestId('orb-help-never'));
    expect(help()).toBeNull();
    expect(readOrbHelpHidden()).toBe(true);
    view.unmount();
    orb({ summoned: true });
    expect(help()).toBeNull();
  });

  it('her right click brings it back, after « Fermer » as after « Ne plus afficher »', () => {
    orb({ atRest: true });
    fireEvent.click(screen.getByTestId('orb-help-never'));
    openMenu();
    fireEvent.click(menuItem(en.voice.help.menuShow));
    expect(help()).toBeTruthy();
    expect(readOrbHelpHidden()).toBe(false);
    openMenu();
    fireEvent.click(menuItem(en.voice.help.menuHide));
    expect(help()).toBeNull();
    openMenu();
    fireEvent.click(menuItem(en.voice.help.menuShow));
    expect(help()).toBeTruthy();
  });

  // [DOC-31 §14.14] Field 2026-10-16: « orbe seule » hid the help even at rest, so the card never came
  // on a new desktop. It hides it in a conversation only.
  it('« orbe seule »: the card and its switch at rest, none in a conversation', () => {
    localStorage.setItem('mnemo:orb_bare', 'true');
    const view = orb({ atRest: true });
    expect(help()).not.toBeNull();
    openMenu();
    const labels = screen.getAllByRole('menuitem').map(b => b.textContent?.trim());
    expect(labels).toContain(en.voice.help.menuHide);
    view.unmount();
    orb({ summoned: true, centred: false });
    expect(help()).toBeNull();
  });
});

describe('SummonedOrb — the box she covers (doc 159 §7)', () => {
  it('published while she talks, the box she is drawn in', () => {
    const view = orb({ summoned: true, centred: false });
    const b = box();
    expect(getOrbZone()).toEqual({ x: parseFloat(b.style.left), y: parseFloat(b.style.top), w: parseFloat(b.style.width), h: parseFloat(b.style.height) });
    view.unmount();
    expect(getOrbZone()).toBeNull();
  });

  it('at rest she publishes nothing: nothing she opens is waiting to land', () => {
    orb({ atRest: true });
    expect(getOrbZone()).toBeNull();
  });
});

describe('SummonedOrb — the help card names an app this machine has (doc 159 §8)', () => {
  it('« Ouvre Atlas » when Atlas is installed', async () => {
    const getInstalled = window.mnemo.plugins.getInstalled as unknown as ReturnType<typeof vi.fn>;
    getInstalled.mockResolvedValue({ success: true, plugins: [{ id: 'mnemo-atlas', manifest: { displayName: 'Atlas' } }] });
    orb({ atRest: true });
    await waitFor(() => expect(screen.getByTestId('orb-help').textContent).toContain(en.voice.help.openApp.replace('{{name}}', 'Atlas')));
    getInstalled.mockResolvedValue({ success: true, plugins: [] });
  });
});

describe('SummonedOrb — the help card names only what her menu offers (doc 159 §8)', () => {
  it('no speech engine: the card does not send you to a « champ écrit » switch the menu does not show', async () => {
    hearing.engine = async () => null;
    orb({ atRest: true });
    await waitFor(() => expect(screen.getByTestId('orb-help').textContent).toContain(en.voice.help.rightClickNoMic));
    expect(screen.getByTestId('orb-help').textContent).not.toContain(en.voice.help.rightClick);
  });
});

describe('SummonedOrb — moved by the person (doc 159 §10)', () => {
  const drag = (dx: number, dy: number) => {
    fireEvent.pointerDown(screen.getByTestId('orb-ring'), { button: 0, clientX: 10, clientY: 10 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 10 + dx, clientY: 10 + dy })); });
    act(() => { window.dispatchEvent(new MouseEvent('pointerup', {})); });
  };
  const centreOf = () => ({ cx: parseFloat(box().style.left) + ORB_REST_SIZE / 2, cy: parseFloat(box().style.top) + ORB_REST_SIZE / 2 });

  it('mid-drag only her layer moves, and her light pauses until the drop', () => {
    orb({ atRest: true });
    const left = box().style.left;
    fireEvent.pointerDown(screen.getByTestId('orb-ring'), { button: 0, clientX: 10, clientY: 10 });
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: -90, clientY: 10 })); });
    const layer = screen.getByTestId('summoned-orb-layer');
    expect(layer.style.transform).toBe('translate(-100px, 0px)');
    expect(box().style.left).toBe(left);
    expect(document.body.classList.contains('mnemo-widget-interacting')).toBe(true);
    act(() => { window.dispatchEvent(new MouseEvent('pointerup', {})); });
    expect(document.body.classList.contains('mnemo-widget-interacting')).toBe(false);
    expect(layer.style.transform).toBe('');
    expect(parseFloat(box().style.left)).toBe(parseFloat(left) - 100);
  });

  it('follows the drag, and is saved where she is shown', () => {
    orb({ atRest: true });
    const before = centreOf();
    drag(-200, -100);
    expect(centreOf()).toEqual({ cx: before.cx - 200, cy: before.cy - 100 });
    expect(readSummonedOrbPlace()).toEqual({ cx: before.cx - 200, cy: before.cy - 100 });
  });

  it('dragged off the window, she is saved where she is SHOWN, inside the free area (off the rail and the title bar)', () => {
    orb({ atRest: true });
    drag(-5000, -5000);
    const free = orbFreeArea({ w: window.innerWidth, h: window.innerHeight }, 'left');
    // At rest her ring's row stands over her disc and keeps its room under the free area's top (doc 31 §14.10).
    expect(readSummonedOrbPlace()).toEqual({ cx: free.x + ORB_REST_SIZE / 2, cy: ringRowArea(free).y + ORB_REST_SIZE / 2 });
  });

  it('a later call finds her where she was left, not where the board would put her, her card with her', () => {
    writeSummonedOrbPlace({ cx: 200, cy: 500 });
    orb({ atRest: true });
    expect(centreOf()).toEqual({ cx: 200, cy: 500 });
    const holder = screen.getByTestId('orb-help').closest('[data-testid="orb-help-holder"]') as HTMLElement;
    // No room on her left: on her right, beside her, never the board's middle.
    expect(parseFloat(holder.style.left)).toBe(200 + ORB_REST_SIZE / 2 + HELP_CARD_GAP);
  });

  it('her right click puts her back, and offers it only once she has been moved', () => {
    const openMenu = () => fireEvent.contextMenu(box().querySelector('[data-orb-anchor]') as Element);
    const labels = () => screen.getAllByRole('menuitem').map(b => b.textContent?.trim());
    orb({ atRest: true });
    openMenu();
    expect(labels()).not.toContain(en.voice.floatOrb.putBack);
    fireEvent.keyDown(document, { key: 'Escape' });
    // Moved by a real drag: putting her back must win over the drag that placed her.
    drag(-200, -100);
    openMenu();
    fireEvent.click(screen.getAllByRole('menuitem').find(b => b.textContent?.trim() === en.voice.floatOrb.putBack) as Element);
    expect(readSummonedOrbPlace()).toBeNull();
    expect(centreOf()).toEqual({ cx: Math.round(window.innerWidth / 2), cy: Math.round(window.innerHeight / 2) });
  });

  it('what she opens follows her: the box she publishes is the one she is drawn in', () => {
    writeSummonedOrbPlace({ cx: 260, cy: 400 });
    orb({ summoned: true, centred: false });
    const b = box();
    expect(getOrbZone()).toEqual({ x: parseFloat(b.style.left), y: parseFloat(b.style.top), w: parseFloat(b.style.width), h: parseFloat(b.style.height) });
    expect(parseFloat(b.style.left)).toBeLessThan(Math.round(window.innerWidth / 2) - 220);
  });

  it('a window too narrow for a side: above her answer, never over it', () => {
    orb({ summoned: true, centred: false });
    const holder = screen.getByTestId('orb-help-holder');
    const card = screen.getByTestId('orb-help');
    expect(parseFloat(holder.style.top) + parseFloat(card.style.maxHeight)).toBeLessThanOrEqual(parseFloat(box().style.top));
  });
});

describe('SummonedOrb — the help card on the side, dragged and kept (doc 159 §12)', () => {
  const W0 = window.innerWidth, H0 = window.innerHeight;
  const setView = (w: number, h: number) => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: w });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: h });
  };
  beforeEach(() => {
    // Tony's capture: a 1080p window, the rail docked at the bottom.
    setView(1920, 1080);
    localStorage.setItem('mnemo_nav_side', 'bottom');
  });
  afterEach(() => setView(W0, H0));

  const holder = () => screen.getByTestId('orb-help-holder');
  const at = () => ({ x: parseFloat(holder().style.left), y: parseFloat(holder().style.top) });
  const dragHelp = (dx: number, dy: number, id = 3) => {
    fireEvent.pointerDown(screen.getByTestId('orb-help-handle'), { button: 0, pointerId: id, clientX: 500, clientY: 500 });
    fireEvent.pointerMove(window, { pointerId: id, clientX: 500 + dx, clientY: 500 + dy });
    fireEvent.pointerUp(window, { pointerId: id, clientX: 500 + dx, clientY: 500 + dy });
  };
  const railTop = 1080 - NAV_RAIL_PX;

  it('in a conversation at the bottom centre: beside her answer, and neither she nor the card sits on the rail', () => {
    orb({ summoned: true, centred: false });
    const b = { x: parseFloat(box().style.left), y: parseFloat(box().style.top), w: parseFloat(box().style.width), h: parseFloat(box().style.height) };
    expect(b.y + b.h).toBeLessThanOrEqual(railTop);
    expect(at().x + HELP_CARD_W + HELP_CARD_GAP).toBe(b.x);
    expect(at().y + parseFloat(screen.getByTestId('orb-help').style.maxHeight)).toBeLessThanOrEqual(railTop);
  });

  it('the holder is exactly the card: no layer around it to take a click', () => {
    orb({ summoned: true, centred: false });
    const s = holder().style;
    expect(s.width).toBe(`${HELP_CARD_W}px`);
    expect([s.height, s.right, s.bottom, s.inset]).toEqual(['', '', '', '']);
  });

  it('its sentences are text to select; only the header is the handle, and says so', () => {
    orb({ summoned: true, centred: false });
    expect(screen.getByTestId('orb-help').style.userSelect).toBe('text');
    const handle = screen.getByTestId('orb-help-handle');
    expect(handle.style.userSelect).toBe('none');
    expect(handle.style.cursor).toBe('grab');
    expect(handle.getAttribute('title')).toBe(en.voice.help.drag);
  });

  it('dragged by its header, it stays there: after the cross and her right click, and on the next call', () => {
    // At rest: her right click is on her disc (in a conversation it is the session's).
    const view = orb({ atRest: true });
    const before = at();
    // [DOC-31 §14.14] At rest the card stands level with her middle, near the top of a short window: dragged down.
    dragHelp(-200, 100);
    expect(at()).toEqual({ x: before.x - 200, y: before.y + 100 });
    expect(readOrbHelpPlace()).toEqual({ x: before.x - 200, y: before.y + 100 });
    // Closed by its cross, brought back by her right click: same place.
    fireEvent.click(screen.getByTestId('orb-help-x'));
    expect(screen.queryByTestId('orb-help')).toBeNull();
    fireEvent.contextMenu(box().querySelector('[data-orb-anchor]') as Element);
    fireEvent.click(screen.getAllByRole('menuitem').find(b => b.textContent?.trim() === en.voice.help.menuShow) as Element);
    expect(at()).toEqual({ x: before.x - 200, y: before.y + 100 });
    // She leaves, then is called again: same place.
    view.unmount();
    orb({ summoned: true, centred: false });
    expect(at()).toEqual({ x: before.x - 200, y: before.y + 100 });
  });

  it('a press on the header that does not travel moves nothing and saves nothing', () => {
    orb({ summoned: true, centred: false });
    const before = at();
    dragHelp(2, 1);
    expect(at()).toEqual(before);
    expect(readOrbHelpPlace()).toBeNull();
  });

  it('dragged onto the rail, it stops above it, and is saved where it stopped', () => {
    orb({ summoned: true, centred: false });
    dragHelp(0, 5000);
    expect(at().y + parseFloat(screen.getByTestId('orb-help').style.maxHeight)).toBeLessThanOrEqual(railTop);
    expect(readOrbHelpPlace()).toEqual(at());
  });

  it('follows the pointer while dragged, over her, before anything is saved', () => {
    orb({ summoned: true, centred: false });
    const before = at();
    const z0 = Number(holder().style.zIndex);
    fireEvent.pointerDown(screen.getByTestId('orb-help-handle'), { button: 0, pointerId: 9, clientX: 500, clientY: 500 });
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 400, clientY: 450 });
    expect(at()).toEqual({ x: before.x - 100, y: before.y - 50 });
    expect(Number(holder().style.zIndex)).toBeGreaterThan(z0);
    expect(readOrbHelpPlace()).toBeNull();
    fireEvent.pointerUp(window, { pointerId: 9, clientX: 400, clientY: 450 });
    expect(Number(holder().style.zIndex)).toBe(z0);
  });

  it('a place she now covers is drawn off her answer, and the saved place is left as the person left it', () => {
    orb({ summoned: true, centred: false });
    const b = { x: parseFloat(box().style.left), y: parseFloat(box().style.top) };
    act(() => { writeOrbHelpPlace({ x: b.x + 40, y: b.y + 20 }); });
    expect(at().x + HELP_CARD_W).toBeLessThanOrEqual(b.x);
    expect(readOrbHelpPlace()).toEqual({ x: b.x + 40, y: b.y + 20 });
  });
});


describe('SummonedOrb — attached to an app (orb.summon, 2026-10-21)', () => {
  afterEach(() => detachOrb());

  it('names the app under her, and × frees her', () => {
    attachOrb('@mnemosyne-plugins/mnemo-gods-eye-view', "God's Eye View");
    orb({ atRest: true });
    const chip = screen.getByTestId('orb-attached');
    expect(chip.textContent).toContain("God's Eye View");
    fireEvent.click(screen.getByRole('button', { name: en.voice.floatOrb.detach }));
    expect(orbAttachment()).toBeNull();
    expect(screen.queryByTestId('orb-attached')).toBeNull();
  });

  it('leaving the board frees her; a first render before she shows does not', () => {
    attachOrb('@mnemosyne-plugins/mnemo-gods-eye-view', "God's Eye View");
    const { rerender, onSummon, onDismiss } = orb({ summoned: false, atRest: false });
    // Not shown yet (no plan to show): no leaving, the attachment stands.
    expect(orbAttachment()).not.toBeNull();
    rerender(<SummonedOrb summoned atRest={false} centred onSummon={onSummon} onDismiss={onDismiss} />);
    expect(orbAttachment()).not.toBeNull();
    // Put away (or the full screen takes her place): free again.
    rerender(<SummonedOrb summoned={false} atRest={false} centred onSummon={onSummon} onDismiss={onDismiss} />);
    expect(orbAttachment()).toBeNull();
  });

  it('handed to the orb fixed on the screen, she is not attached: that orb has no chip', () => {
    writeScreenOrb({ open: true, cx: 300, cy: 200 });
    attachOrb('@mnemosyne-plugins/mnemo-gods-eye-view', "God's Eye View");
    orb({ summoned: true });
    expect(orbAttachment()).toBeNull();
  });

  it('free, she shows no chip', () => {
    orb({ atRest: true });
    expect(screen.queryByTestId('orb-attached')).toBeNull();
  });
});
