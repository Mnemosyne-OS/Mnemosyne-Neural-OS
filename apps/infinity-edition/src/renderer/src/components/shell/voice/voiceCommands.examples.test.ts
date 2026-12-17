// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceCommands.examples.test.ts — every phrase the [COMMANDS] block quotes to
 * the model is one the app really executes, in each language that has its own set.
 *
 * The block tells the model "reply with the exact short command to type (for
 * example …)", so an example the router refuses is a lie the model repeats to
 * the person. And until 2026-10-17 the examples were French on every install:
 * an English setup was told, every chat turn, to answer with « ouvre mon agenda ».
 */
import { describe, it, expect } from 'vitest';
import {
  COMMAND_EXAMPLES, commandExamplesFor, buildCommandsBlock,
  interpretTypedCommand, interpretTypedWindowOp, interpretVoice, extractHermesRequest,
  type VoiceActionItem,
} from './voiceCommands';
import { detectOpsIntent } from '../../widgets/chat/chatOpsIntent';

const DOCK: VoiceActionItem[] = [
  { id: 'chat', label: 'Chat' }, { id: 'notes', label: 'Notes' },
  { id: 'agenda', label: 'Agenda' }, { id: 'todo', label: 'Todo Backlog' },
];

/** The phrases inside one example string, quotes and ellipses removed. */
function phrases(example: string): string[] {
  return [...example.matchAll(/[«"]\s*([^»"]+?)\s*[»"]/g)]
    .map(m => m[1]!.replace(/…/g, '').trim())
    .filter(Boolean);
}

describe('each language set is executed by the router it describes', () => {
  for (const [lang, ex] of Object.entries(COMMAND_EXAMPLES)) {
    describe(lang, () => {
      it('the open example opens the agenda', () => {
        const [open] = phrases(ex.open);
        expect(interpretTypedCommand(open!, DOCK), open).toMatchObject({ id: 'agenda' });
      });

      it('close, full screen and normal size each act on the front window', () => {
        expect(interpretTypedWindowOp(phrases(ex.close)[0]!, DOCK), ex.close).toMatchObject({ op: 'close' });
        expect(interpretTypedWindowOp(phrases(ex.fullscreen)[0]!, DOCK), ex.fullscreen).toMatchObject({ op: 'fullscreen' });
        expect(interpretTypedWindowOp(phrases(ex.restore)[0]!, DOCK), ex.restore).toMatchObject({ op: 'restore' });
      });

      it('the spoken task example writes a task', () => {
        const [task] = phrases(ex.addTask);
        expect(interpretVoice(task!, DOCK), task).toMatchObject({ kind: 'task' });
      });

      it("the typed changes reach the chat's change layer", () => {
        for (const p of phrases(ex.typedOps)) {
          expect(detectOpsIntent(p).wanted, p).toBe(true);
        }
      });

      it('every name form hands the rest of the sentence to the assistant', () => {
        for (const p of phrases(ex.byName('Irina'))) {
          expect(extractHermesRequest(`${p} write my report`, 'Irina'), p).toBeTruthy();
        }
      });

      it('the courtesy example is stripped before the gate', () => {
        for (const p of phrases(ex.courtesy)) {
          expect(interpretTypedCommand(`${p} ${phrases(ex.open)[0]}`, DOCK), p).toMatchObject({ id: 'agenda' });
        }
      });
    });
  }
});

describe('the block speaks the UI language', () => {
  const FRENCH = /ouvre|ferme|plein écran|taille normale|ajoute|coche|demande à|s'il te plaît|est-ce que/;

  it('an English install is shown no French example (field 2026-10-17)', () => {
    for (const channel of ['typed', 'spoken'] as const) {
      const block = buildCommandsBlock(['Agenda', 'Notes'], channel, [], 'Irina', 'en');
      // OPEN_VERBS lists every language's verbs on purpose; the examples must not.
      const withoutVerbList = block.replace(/with an open verb \([^)]*\)/, '');
      expect(withoutVerbList, channel).not.toMatch(FRENCH);
      expect(block, channel).toContain('"open my agenda"');
    }
  });

  it('a French install keeps its French examples', () => {
    const block = buildCommandsBlock(['Agenda'], 'typed', [], undefined, 'fr');
    expect(block).toContain('« ouvre mon agenda »');
    expect(block).toContain('« ajoute un rdv demain 10h », « coche la tâche X »');
  });

  it('a language without its own set falls back to English, never to French', () => {
    for (const lang of ['de', 'pt', 'ru', 'zh', undefined]) {
      expect(commandExamplesFor(lang), String(lang)).toBe(COMMAND_EXAMPLES.en);
    }
    expect(commandExamplesFor('es')).toBe(COMMAND_EXAMPLES.es);
  });
});
