// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbAgentActions — the voice orb on the agent door (doc 149 §18).
 *
 * Tony, 2026-10-13: « fais la porte qui te permette de simuler les ordres à
 * l'orbe ». An agent hands the orb a sentence as if it had been heard, and
 * gets back what the orb did with it: the route it took, every line it would
 * have said with its time, and how the turn ended. It is how the orb's speed
 * is measured and tuned without a person talking to it.
 *
 * Same door as the board (§11): declared here, served by the primary window —
 * `open` and `close` by the canvas (always mounted), `interpret` and `say` by
 * the orb itself, so they answer only while it is open.
 *
 * 🚨 A simulated sentence is not the person's voice: the card that asks
 * before the local agent starts a task ALWAYS asks for it, even for a kind
 * the person trusts; the click stays human.
 * 🚨 Silent by default: nothing is synthesized or played and the microphone
 * never opens, so a night of measurements makes no sound in the house.
 *
 * ⚠️ Import-free: main reads it (list, check) and the renderer reads it.
 *
 * @module shared/plugins/orbAgentActions
 */

export const ORB_CARTRIDGE_ID = '@mnemosyne/orb';
export const ORB_DISPLAY_NAME = 'Mnemosyne orb';

/** The longest a say call waits for the turn to end (the door's whole call has 120 s). */
export const SAY_WAIT_MAX_MS = 100_000;

const SENTENCE = { type: 'string', description: 'The sentence, as the person would say it (any language the app speaks).', maxLength: 500 } as const;

export const ORB_MANIFEST = {
  displayName: ORB_DISPLAY_NAME,
  agentGuide: [
    'interpret and say answer only while the orb is open: put open first (cartridge.steps with open, say, close is one call).',
    'interpret shows the route a sentence takes and runs nothing. say runs the real turn and returns the route, each line said with its time in ms, and how the turn ended.',
    'say is silent by default (no voice, no microphone); speak: true is for when the person is there to hear it.',
    'A sentence the orb answers with the model is refused unless allowModel is true: an answer costs the person credits.',
    'Close what you opened: a window opened by a sentence stays open; close the orb at the end.',
  ],
  agentActions: [
    {
      id: 'open',
      summary: 'Open the voice orb, without its microphone unless asked.',
      details: 'Waits until the orb takes sentences. listen: true opens the microphone as a tap on the orb would.',
      effect: 'write',
      params: { listen: { type: 'boolean', description: 'Open the microphone too (default false).' } },
    },
    {
      id: 'close',
      summary: 'Close the voice orb.',
      effect: 'write',
    },
    {
      id: 'interpret',
      summary: 'The route the orb gives a sentence (open a window, a command, a task, the local agent, an answer), without running it.',
      effect: 'read',
      params: { text: SENTENCE },
      required: ['text'],
    },
    {
      id: 'say',
      summary: 'Hand the orb a sentence as if heard, run the turn, and return what it did and said, with the times.',
      details: 'Refused while the orb speaks or thinks (BUSY). waitMs bounds the wait (default 30000, at most 100000); a turn still running then is reported as it stands.',
      effect: 'spend',
      params: {
        text: SENTENCE,
        speak: { type: 'boolean', description: 'Say the answer aloud and listen afterwards (default false: silent).' },
        allowModel: { type: 'boolean', description: 'Let the sentence reach the model (an answer costs credits; default false).' },
        waitMs: { type: 'number', description: 'How long to wait for the turn to end, in ms.', minimum: 1000, maximum: SAY_WAIT_MAX_MS },
      },
      required: ['text'],
    },
  ],
};

export const ORB_ACTION_IDS: readonly string[] = ORB_MANIFEST.agentActions.map((a) => a.id);

/** What the door says when the orb does not serve an action: it is closed. */
export const ORB_NOT_SERVED = 'the Mnemosyne orb is closed (or the app is starting): call its open action first, or put open first in cartridge.steps';
