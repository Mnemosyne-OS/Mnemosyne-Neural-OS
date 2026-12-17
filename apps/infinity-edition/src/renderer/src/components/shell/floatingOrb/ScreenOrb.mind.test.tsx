// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The chat's answer modes on the ring (doc 159 §15). Tony, 2026-10-27, over
 * the ring's icons: « mets les options ici comme dans le chat : stricte,
 * équilibré, ouvert, et l'esprit ouvert ». Driven on the orb fixed on the
 * screen; the row is the same hook on every orb.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import en from '../../../i18n/locales/en.json';

vi.mock('../voice/VoiceAssistant', () => ({ VoiceAssistant: () => <div data-testid="session" /> }));
vi.mock('../voice/OrbAura', () => ({ default: () => null }));
vi.mock('../InfinityLoader', () => ({ default: () => null }));
vi.mock('../voice/useConversationListen', () => ({ resolveEngine: async () => 'stream' }));

import ScreenOrb from './ScreenOrb';
import { writeScreenOrb } from './screenOrbStore';
import { writeOrbHelpClosed } from './orbHelpStore';
import { resetOrbListenForTests } from './orbListenStore';
import { RETRIEVAL_KEYS } from '../../widgets/chat/retrievalPrefs';
import { ORB_OPEN_MIND_KEY } from '../voice/orbMind';
import { writeOrbFreeTone } from '../voice/orbTone';

const tool = (key: string) => screen.getByTestId(`orb-ring-tool-${key}`);
const press = (key: string) => {
  fireEvent.pointerDown(tool(key), { button: 0 });
  fireEvent.pointerUp(tool(key), { button: 0 });
};

function pinned() {
  writeScreenOrb({ open: true, cx: 400, cy: 400 });
  render(<ScreenOrb />);
  fireEvent.pointerEnter(screen.getByTestId('orb-ring'));
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('mnemo:orb_bare', 'false');
  writeOrbHelpClosed(false);
  resetOrbListenForTests();
});

describe('the ring carries the chat\'s modes', () => {
  it('wears the mode and the open-mind icons, between the gear and « ramener »', () => {
    pinned();
    const keys = Array.from(document.querySelectorAll('[data-testid^="orb-ring-tool-"]'))
      .map(el => el.getAttribute('data-testid')?.replace('orb-ring-tool-', ''));
    // [doc 31 §14.16] « Modèle » sits right after the gear.
    expect(keys).toEqual(['help', 'customize', 'model', 'mode', 'mind', 'bringBack', 'listen', 'close']);
  });

  it('a press on the mode goes to the next one, and the chat\'s key follows with its lambda', () => {
    pinned();
    expect(tool('mode').getAttribute('aria-label')).toContain(en.chat.mode_balanced);
    press('mode');
    expect(localStorage.getItem(RETRIEVAL_KEYS.thinkingMode)).toBe('visionary');
    expect(localStorage.getItem(RETRIEVAL_KEYS.lambda)).toBe('0.35');
    expect(tool('mode').getAttribute('aria-label')).toContain(en.chat.mode_visionary);
  });

  it('a held mode offers the three, and the one picked becomes the face', () => {
    pinned();
    fireEvent.contextMenu(tool('mode'));
    for (const id of ['rigorous', 'balanced', 'visionary']) expect(screen.getByTestId(`orb-ring-variant-${id}`)).not.toBeNull();
    fireEvent.click(screen.getByTestId('orb-ring-variant-rigorous'));
    expect(localStorage.getItem(RETRIEVAL_KEYS.thinkingMode)).toBe('rigorous');
    expect(tool('mode').getAttribute('aria-label')).toContain(en.chat.mode_rigorous);
  });

  it('open mind is on by default, a press turns it off, in the orb\'s own key', () => {
    pinned();
    expect(tool('mind').getAttribute('aria-label')).toBe(en.voice.ringTools.openMindOn);
    expect(tool('mind').getAttribute('aria-pressed')).toBe('true');
    press('mind');
    expect(localStorage.getItem(ORB_OPEN_MIND_KEY)).toBe('0');
    expect(tool('mind').getAttribute('aria-label')).toBe(en.voice.ringTools.openMindOff);
    expect(localStorage.getItem('mnemo:chat_open_mind')).toBeNull();
  });

  it('is greyed in the rigorous mode, saying why, and a press changes nothing', () => {
    localStorage.setItem(RETRIEVAL_KEYS.thinkingMode, 'rigorous');
    pinned();
    expect(tool('mind').getAttribute('aria-label')).toBe(en.voice.ringTools.openMindRigorous);
    expect(tool('mind').getAttribute('aria-disabled')).toBe('true');
    press('mind');
    expect(localStorage.getItem(ORB_OPEN_MIND_KEY)).toBeNull();
  });

  it('in the model\'s own tone it reads as always on, and does not press', () => {
    writeOrbFreeTone(true);
    pinned();
    expect(tool('mind').getAttribute('aria-label')).toBe(en.voice.ringTools.openMindFree);
    expect(tool('mind').getAttribute('aria-pressed')).toBe('true');
    expect(tool('mind').getAttribute('aria-disabled')).toBe('true');
  });
});
