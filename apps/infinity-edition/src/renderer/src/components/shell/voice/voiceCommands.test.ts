// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * voiceCommands.test.ts — the ∞ assistant's intent router. The load-bearing
 * property: a short imperative opens a widget, but a long conversational
 * utterance NEVER does (it hijacked normal speech — "montrer … parler" opened
 * Chat and spoke "Chat" mid-recording).
 */
import { describe, it, expect } from 'vitest';
import { interpretVoice, interpretTypedCommand, interpretTypedWindowOp, interpretTypedLaunch, buildCommandsBlock, buildOpenedNote, stripCourtesy, extractHermesRequest, isStopUtterance, closingIntent, type VoiceActionItem, isQuestionForOrb } from './voiceCommands';
import { EXIT_RE } from './voiceTurnText';
import { buildEntry } from '../../../lib/intentMatch';
import { builtinEntries } from '../../../lib/intentCatalogue';
import type { CustomCommand } from '../../../lib/customCommands';

const WIDGETS: VoiceActionItem[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'notes', label: 'Notes' },
  { id: 'neural', label: 'Neural' },
  { id: 'settings', label: 'Settings' },
];

describe('interpretVoice', () => {
  it('opens a widget on a short command', () => {
    expect(interpretVoice('ouvre les notes', WIDGETS)).toEqual({ kind: 'action', id: 'notes', spoken: 'Notes' });
    expect(interpretVoice('montre le graphe', WIDGETS)).toMatchObject({ kind: 'action', id: 'neural' });
  });

  it('does NOT treat a long conversational utterance as a command', () => {
    const utterance =
      "Alors j'aimerais faire une vidéo d'outro en train de parler, c'est un message pour un ami " +
      "qui avait des soucis avec le moteur vocal et j'aimerais lui montrer comment ça fonctionne.";
    expect(interpretVoice(utterance, WIDGETS)).toEqual({ kind: 'ask', text: utterance });
  });

  it('no longer maps generic verbs (parler) to the Chat widget', () => {
    // "montrer" (open verb) + "parler" used to open Chat; now it's conversation.
    expect(interpretVoice('je veux te montrer comment parler', WIDGETS).kind).toBe('ask');
  });

  it('still matches short new-chat / grid system intents', () => {
    expect(interpretVoice('nouvelle conversation', WIDGETS)).toMatchObject({ kind: 'action', id: 'cmd.newChat' });
    expect(interpretVoice('organise en grille', WIDGETS)).toMatchObject({ kind: 'action', id: 'cmd.grid' });
  });

  it('falls through to ask when there is no open-verb', () => {
    expect(interpretVoice('les notes sont importantes', WIDGETS).kind).toBe('ask');
  });

  it('creates a task from a trigger phrase, in FR/EN/ES, keeping accents and case', () => {
    expect(interpretVoice('ajoute une tâche acheter du pain et du lait', WIDGETS))
      .toEqual({ kind: 'task', text: 'acheter du pain et du lait', spoken: 'Tâche ajoutée : acheter du pain et du lait' });
    expect(interpretVoice('add a task call the dentist tomorrow', WIDGETS))
      .toEqual({ kind: 'task', text: 'call the dentist tomorrow', spoken: 'Task added: call the dentist tomorrow' });
    expect(interpretVoice('crea una tarea llamar a Théo', WIDGETS))
      .toEqual({ kind: 'task', text: 'llamar a Théo', spoken: 'Tarea añadida: llamar a Théo' });
  });

  it('a task command is never length-capped — unlike a widget-open command', () => {
    const long = 'ajoute une tâche ' + 'acheter du pain '.repeat(6).trim();
    const result = interpretVoice(long, WIDGETS);
    expect(result.kind).toBe('task');
  });

  it('a bare mention of "task"/"tâche" without a creation verb is still conversation', () => {
    expect(interpretVoice('cette tâche est vraiment difficile', WIDGETS).kind).toBe('ask');
  });

  it('🚨 speaks the system-intent confirmation in the caller\'s language, not always French', () => {
    // Regression: SYSTEM_INTENTS used to hardcode the spoken confirmation in
    // French regardless of the active locale — an English speaker who said
    // "new chat" heard "Nouvelle conversation" back.
    const en = (key: string) => (
      { 'voiceAgent.cmd.newChat': 'New conversation', 'voiceAgent.cmd.grid': 'Grid layout' } as Record<string, string>
    )[key] ?? '';
    expect(interpretVoice('new chat', WIDGETS, en)).toEqual({ kind: 'action', id: 'cmd.newChat', spoken: 'New conversation' });
    expect(interpretVoice('organize the grid', WIDGETS, en)).toEqual({ kind: 'action', id: 'cmd.grid', spoken: 'Grid layout' });
  });

  it('without a translator, falls back to the original French text (unchanged contract for existing callers)', () => {
    expect(interpretVoice('nouvelle conversation', WIDGETS)).toMatchObject({ spoken: 'Nouvelle conversation' });
  });

  it('a translator that returns nothing for the key still falls back rather than speaking blank', () => {
    const missing = () => '';
    expect(interpretVoice('nouvelle conversation', WIDGETS, missing)).toMatchObject({ spoken: 'Nouvelle conversation' });
  });
});

describe('interpretTypedCommand — the same words, typed into the chat (field 2026-09-17)', () => {
  const DOCK: VoiceActionItem[] = [...WIDGETS, { id: 'agenda', label: 'Agenda' }, { id: 'todo', label: 'Todo Backlog' }];

  it('opens the agenda on "ouvre mon agenda"', () => {
    expect(interpretTypedCommand('ouvre mon agenda', DOCK)).toEqual({ id: 'agenda', spoken: 'Agenda' });
    expect(interpretTypedCommand('open my calendar', DOCK)).toEqual({ id: 'agenda', spoken: 'Agenda' });
    expect(interpretTypedCommand('montre mes tâches', DOCK)).toEqual({ id: 'todo', spoken: 'Todo Backlog' });
    // The spoken router reaches the same window on the same words.
    expect(interpretVoice('ouvre mon agenda', DOCK)).toEqual({ kind: 'action', id: 'agenda', spoken: 'Agenda' });
  });

  it('a question without an open verb is null — the model answers it', () => {
    expect(interpretTypedCommand("c'est quoi mon agenda", DOCK)).toBeNull();
  });

  it('a long sentence that OPENS with the command opens it and hands the rest to the model', () => {
    // Was "never fires on a long sentence" until 2026-09-17 23:54: the command
    // is the first clause, the question follows — see the compound-sentence
    // block below for the field sentence and the limits of the rule.
    expect(interpretTypedCommand('peux-tu ouvrir mon agenda et me dire ce que je dois préparer pour demain', DOCK))
      .toEqual({ id: 'agenda', spoken: 'Agenda', alsoAsk: true });
  });

  it('carries NO system intent and NO task trigger — those belong to other layers', () => {
    expect(interpretTypedCommand('gouvernance', DOCK)).toBeNull();
    expect(interpretTypedCommand('nouvelle conversation', DOCK)).toBeNull();
    expect(interpretTypedCommand('ajoute une tâche acheter du pain', DOCK)).toBeNull();
    // ...while the spoken router still does both.
    expect(interpretVoice('ajoute une tâche acheter du pain', DOCK)).toMatchObject({ kind: 'task' });
    expect(interpretVoice('gouvernance', DOCK)).toMatchObject({ kind: 'action', id: 'cmd.governance' });
  });

  it('empty → null', () => {
    expect(interpretTypedCommand('   ', DOCK)).toBeNull();
  });
});

describe('courtesy does not count against the gate (field 2026-09-17, spoken)', () => {
  const DOCK: VoiceActionItem[] = [...WIDGETS, { id: 'agenda', label: 'Agenda' }, { id: 'todo', label: 'Todo Backlog' }];

  it('"Est-ce que tu peux ouvrir mon agenda s\'il te plaît" opens the agenda, spoken and typed', () => {
    const s = "Est-ce que tu peux ouvrir mon agenda s'il te plaît";
    expect(interpretVoice(s, DOCK)).toEqual({ kind: 'action', id: 'agenda', spoken: 'Agenda' });
    expect(interpretTypedCommand(s, DOCK)).toEqual({ id: 'agenda', spoken: 'Agenda' });
  });

  it('"Est-ce que tu peux ouvrir mes listes de tâches?" opens the backlog (the second sentence of the trial)', () => {
    expect(interpretVoice('Est-ce que tu peux ouvrir mes listes de tâches?', DOCK)).toMatchObject({ kind: 'action', id: 'todo' });
  });

  it('english and spanish courtesy too', () => {
    expect(interpretVoice('could you please open my calendar', DOCK)).toMatchObject({ kind: 'action', id: 'agenda' });
    expect(interpretVoice('puedes abrir mi agenda por favor', DOCK)).toMatchObject({ kind: 'action', id: 'agenda' });
  });

  it('a courtesy-only utterance is a question for the model, never a command', () => {
    expect(interpretVoice('merci', DOCK)).toEqual({ kind: 'ask', text: 'merci' });
    expect(interpretTypedCommand('merci beaucoup', DOCK)).toBeNull();
  });

  it('a long sentence that OPENS with the command opens the window AND goes to the model (field 23:54)', () => {
    const s = "Est-ce que tu peux ouvrir mon agenda et me montrer les rendez-vous que j'ai pour aujourd'hui";
    expect(interpretVoice(s, DOCK)).toEqual({ kind: 'action', id: 'agenda', spoken: 'Agenda', alsoAsk: s });
    expect(interpretTypedCommand(s, DOCK)).toEqual({ id: 'agenda', spoken: 'Agenda', alsoAsk: true });
    // A comma is a clause boundary too.
    expect(interpretVoice("ouvre mes tâches, qu'est-ce que je dois faire ce soir ?", DOCK)).toMatchObject({ kind: 'action', id: 'todo', alsoAsk: expect.any(String) });
  });

  it('a bare short command carries NO alsoAsk — the window is the whole answer', () => {
    expect(interpretVoice('ouvre mon agenda', DOCK)).not.toHaveProperty('alsoAsk');
    expect(interpretTypedCommand('ouvre mon agenda', DOCK)).not.toHaveProperty('alsoAsk');
  });

  it('only the FIRST clause may be a command: a command buried later in a long sentence does not fire', () => {
    const s = "je voulais te parler de mon projet de la semaine et ensuite ouvre le graphe";
    expect(interpretVoice(s, DOCK)).toEqual({ kind: 'ask', text: s });
    expect(interpretTypedCommand(s, DOCK)).toBeNull();
  });

  it('a long first clause is not a command either', () => {
    const s = "je me demandais si tu pourrais peut-être ouvrir mon agenda ce matin, et me dire quoi";
    expect(interpretVoice(s, DOCK)).toEqual({ kind: 'ask', text: s });
  });

  it('buildOpenedNote names the window and forbids both the suggestion and the claim', () => {
    const n = buildOpenedNote('Agenda');
    expect(n).toContain('"Agenda"');
    expect(n).toContain('Do not suggest a command');
    expect(n).toContain('do not claim you opened it');
  });

  it('stripCourtesy removes phrases and loose punctuation, keeps the words that carry the command', () => {
    expect(stripCourtesy("est-ce que tu peux ouvrir mon agenda s'il te plait ?")).toBe('ouvrir mon agenda');
    expect(stripCourtesy('ouvre les notes')).toBe('ouvre les notes');
  });
});

describe('buildCommandsBlock — each channel is told what IT can do', () => {
  it('spoken says "say" and names the task door only; typed says "type" and names the ops layer', () => {
    const spoken = buildCommandsBlock(['Agenda', 'Notes'], 'spoken');
    const typed = buildCommandsBlock(['Agenda', 'Notes'], 'typed');
    expect(spoken).toContain('command to say');
    expect(spoken).toContain('Appointments cannot be added by voice yet');
    expect(spoken).not.toContain('proposal is shown');
    expect(typed).toContain('command to type');
    expect(typed).toContain('proposal is shown');
    expect(typed).not.toContain('cannot be added by voice');
    for (const b of [spoken, typed]) { expect(b).toContain('Agenda'); expect(b).toContain('Notes'); }
  });

  it('both say that politeness does not count, because the gate now agrees', () => {
    expect(buildCommandsBlock(['Agenda'], 'spoken')).toContain('does not count');
  });
});

describe('the catalogue half — cartridges and the person\'s own language (field 2026-09-18 00:10)', () => {
  const DOCK: VoiceActionItem[] = [...WIDGETS, { id: 'recorder', label: 'Recorder' }];
  const console_ = buildEntry({ id: 'cartridge:@x/founders-console', label: 'Founders Console', icon: '🧩', kind: 'installed', appId: '@x/founders-console', vocabulary: 'sales licences founders' });
  const melete = buildEntry({ id: 'cartridge:@x/melete', label: 'Melete', icon: '🧩', kind: 'installed', appId: '@x/melete', vocabulary: 'reading aloud voice' });
  const CATALOGUE = [...builtinEntries('fr'), console_, melete];

  it('"ouvre la console" opens the installed Founders Console, carrying its appId for the launcher', () => {
    expect(interpretVoice('ouvre la console', DOCK, undefined, CATALOGUE))
      .toEqual({ kind: 'action', id: 'cartridge:@x/founders-console', spoken: 'Founders Console', appId: '@x/founders-console' });
    expect(interpretTypedCommand('ouvre la console', DOCK, CATALOGUE))
      .toEqual({ id: 'cartridge:@x/founders-console', spoken: 'Founders Console', appId: '@x/founders-console' });
  });

  it('a built-in named in FRENCH opens through its vocabulary, not through the English dock label', () => {
    expect(interpretVoice("ouvre l'enregistreur", DOCK, undefined, CATALOGUE)).toMatchObject({ kind: 'action', id: 'recorder' });
    // Without the catalogue the same words reach nothing: the label is "Recorder".
    expect(interpretVoice("ouvre l'enregistreur", DOCK)).toEqual({ kind: 'ask', text: "ouvre l'enregistreur" });
  });

  it('a built-in id from the catalogue carries NO appId — the canvas toggle opens it', () => {
    expect(interpretVoice("ouvre l'enregistreur", DOCK, undefined, CATALOGUE)).not.toHaveProperty('appId');
  });

  it('the aliases still answer first (« graphe » is not in any vocabulary as a label)', () => {
    expect(interpretVoice('ouvre le graphe', DOCK, undefined, CATALOGUE)).toMatchObject({ kind: 'action', id: 'neural' });
  });

  /*
   * 🚨 The alias table used to answer first and for good, so a cartridge named
   * « Memory Explorer » was unreachable by its own name: the one-word alias
   * « memory » opened the Neural Map (the only one of the 46 real names that did
   * not open its own app, orbHelpCard.router.verif.test.ts). The whole name now
   * wins over the one-word noun inside it, on the open and on the window ops.
   */
  describe('a cartridge\'s whole multi-word name beats the one-word alias inside it (2026-10-15)', () => {
    const explorer = buildEntry({ id: 'cartridge:@x/memory-explorer', label: 'Memory Explorer', icon: '🧩', kind: 'installed', appId: '@x/memory-explorer' });
    const explorerPro = buildEntry({ id: 'cartridge:@x/memory-explorer-pro', label: 'Memory Explorer Pro', icon: '🧩', kind: 'installed', appId: '@x/memory-explorer-pro' });
    const browser = buildEntry({ id: 'cartridge:@x/memory-browser', label: 'Memory Browser', icon: '🧩', kind: 'installed', appId: '@x/memory-browser' });
    const SHELF = [...builtinEntries('fr'), explorer];

    it('« Ouvre Memory Explorer » opens the cartridge, spoken and typed', () => {
      expect(interpretVoice('Ouvre Memory Explorer', DOCK, undefined, SHELF))
        .toEqual({ kind: 'action', id: 'cartridge:@x/memory-explorer', spoken: 'Memory Explorer', appId: '@x/memory-explorer' });
      expect(interpretTypedCommand('ouvre memory explorer', DOCK, SHELF))
        .toEqual({ id: 'cartridge:@x/memory-explorer', spoken: 'Memory Explorer', appId: '@x/memory-explorer' });
    });

    it('« ferme Memory Explorer » closes the cartridge, not the Neural Map', () => {
      expect(interpretVoice('ferme Memory Explorer', DOCK, undefined, SHELF))
        .toMatchObject({ kind: 'window', op: 'close', id: 'cartridge:@x/memory-explorer', appId: '@x/memory-explorer' });
    });

    it('the one-word noun alone still opens the built-in (« ouvre ma mémoire », « open memory »)', () => {
      expect(interpretVoice('ouvre ma mémoire', DOCK, undefined, SHELF)).toMatchObject({ kind: 'action', id: 'neural' });
      expect(interpretVoice('open memory', DOCK, undefined, SHELF)).toMatchObject({ kind: 'action', id: 'neural' });
      // Half of the name is not the name.
      expect(interpretVoice('ouvre memory', DOCK, undefined, SHELF)).toMatchObject({ kind: 'action', id: 'neural' });
      expect(interpretVoice('ferme la mémoire', DOCK, undefined, SHELF)).toMatchObject({ kind: 'window', op: 'close', id: 'neural' });
    });

    it('the longer of two names said in full wins; two of the same length are a tie and the alias answers', () => {
      expect(interpretVoice('ouvre memory explorer pro', DOCK, undefined, [...SHELF, explorerPro]))
        .toMatchObject({ kind: 'action', appId: '@x/memory-explorer-pro' });
      expect(interpretVoice('ouvre memory explorer browser', DOCK, undefined, [...SHELF, browser]))
        .toMatchObject({ kind: 'action', id: 'neural' });
    });

    it('a one-word cartridge name never takes a built-in\'s alias', () => {
      const brain = buildEntry({ id: 'cartridge:@x/brain', label: 'Brain', icon: '🧩', kind: 'installed', appId: '@x/brain' });
      expect(interpretVoice('ouvre le brain', DOCK, undefined, [...builtinEntries('fr'), brain]))
        .toMatchObject({ kind: 'action', id: 'neural' });
    });

    it('a built-in\'s two-word label is the aliases\' business, not this rule\'s', () => {
      const twoWords = buildEntry({ id: 'neural-extra', label: 'Memory Extra', icon: '🧠', kind: 'builtin' });
      expect(interpretVoice('ouvre memory extra', DOCK, undefined, [...builtinEntries('fr'), twoWords]))
        .toMatchObject({ kind: 'action', id: 'neural' });
    });
  });

  it('a tie at the top is a question for the model, never a coin flip', () => {
    const a = buildEntry({ id: 'cartridge:@x/a', label: 'Console Alpha', icon: '🧩', kind: 'installed', appId: '@x/a' });
    const b = buildEntry({ id: 'cartridge:@x/b', label: 'Console Beta', icon: '🧩', kind: 'installed', appId: '@x/b' });
    expect(interpretVoice('ouvre la console', DOCK, undefined, [a, b])).toEqual({ kind: 'ask', text: 'ouvre la console' });
  });

  /*
   * Doc 113 §15.2: a word lent by a cartridge's DESCRIPTION proposes a card on
   * the line, it never opens a window by voice. « ouvre mes clients » opened the
   * restaurant on one word of its prose (verifier pass, 2026-10-08).
   */
  it('one word of a cartridge description never opens a window by voice; a declared keyword does', () => {
    const resto = buildEntry({
      id: 'cartridge:@x/resto', label: 'MnemoResto', icon: '🧩', kind: 'installed', appId: '@x/resto',
      vocabulary: 'restaurant', description: 'clients fidelite tables',
    });
    const shelf = [...builtinEntries('fr'), resto];
    expect(interpretVoice('ouvre mes clients', DOCK, undefined, shelf)).toEqual({ kind: 'ask', text: 'ouvre mes clients' });
    expect(interpretVoice('ouvre le restaurant', DOCK, undefined, shelf)).toMatchObject({ kind: 'action', appId: '@x/resto' });
  });

  it('a compound sentence reaches the catalogue too: "ouvre la console et dis-moi combien de licences"', () => {
    const s = 'ouvre la console et dis-moi combien de licences ont été vendues cette semaine';
    expect(interpretVoice(s, DOCK, undefined, CATALOGUE)).toMatchObject({ kind: 'action', appId: '@x/founders-console', alsoAsk: s });
  });

  it('still needs an open verb: "la console est lente" is not a command', () => {
    expect(interpretVoice('la console est lente', DOCK, undefined, CATALOGUE)).toEqual({ kind: 'ask', text: 'la console est lente' });
  });
});

describe('window operations — close / fullscreen / restore (field 2026-09-18)', () => {
  const DOCK: VoiceActionItem[] = [...WIDGETS, { id: 'agenda', label: 'Agenda' }];
  const console_ = buildEntry({ id: 'cartridge:@x/founders-console', label: 'Founders Console', icon: '🧩', kind: 'installed', appId: '@x/founders-console' });
  const windowy = buildEntry({ id: 'gallery', label: 'Gallery', icon: '🖼', kind: 'builtin', vocabulary: 'fenetre fenêtre window' });
  const CATALOGUE = [...builtinEntries('fr'), console_, windowy];

  it('"ferme l\'agenda" closes the NAMED window; "ferme ça" closes the one used last (no id)', () => {
    expect(interpretVoice("ferme l'agenda", DOCK)).toEqual({ kind: 'window', op: 'close', id: 'agenda', spoken: 'Fermé' });
    expect(interpretVoice('ferme ça', DOCK)).toEqual({ kind: 'window', op: 'close', spoken: 'Fermé' });
    expect(interpretVoice('ferme cette fenêtre', DOCK)).toEqual({ kind: 'window', op: 'close', spoken: 'Fermé' });
  });

  it('"mets en plein écran" maximizes the front window; naming one targets it', () => {
    expect(interpretVoice('mets en plein écran', DOCK)).toEqual({ kind: 'window', op: 'fullscreen', spoken: 'Plein écran' });
    expect(interpretVoice("mets l'agenda en plein écran", DOCK)).toMatchObject({ kind: 'window', op: 'fullscreen', id: 'agenda' });
    expect(interpretVoice('maximize the notes', DOCK)).toMatchObject({ kind: 'window', op: 'fullscreen', id: 'notes' });
  });

  it('"taille normale" and "quitte le plein écran" restore — the latter is NOT a close', () => {
    expect(interpretVoice('taille normale', DOCK)).toMatchObject({ kind: 'window', op: 'restore', spoken: 'Taille normale' });
    expect(interpretVoice('quitte le plein écran', DOCK)).toMatchObject({ kind: 'window', op: 'restore' });
    expect(interpretVoice('exit fullscreen', DOCK)).toMatchObject({ kind: 'window', op: 'restore' });
  });

  it('a close verb must come FIRST: "montre-moi la ferme" is not a close', () => {
    expect(interpretVoice('montre-moi la ferme', DOCK)).not.toMatchObject({ kind: 'window' });
    expect(interpretVoice('la ferme du voisin', DOCK)).toEqual({ kind: 'ask', text: 'la ferme du voisin' });
  });

  it('courtesy is stripped here too: "peux-tu fermer l\'agenda stp"', () => {
    expect(interpretVoice("peux-tu fermer l'agenda stp", DOCK)).toMatchObject({ kind: 'window', op: 'close', id: 'agenda' });
  });

  it('a cartridge can be named (label hit) and carries its appId', () => {
    expect(interpretVoice('ferme la console', DOCK, undefined, CATALOGUE))
      .toEqual({ kind: 'window', op: 'close', id: 'cartridge:@x/founders-console', appId: '@x/founders-console', spoken: 'Fermé' });
  });

  it('🚨 a VOCABULARY word never names a target for a close: "ferme la fenêtre" acts on the front window', () => {
    // `windowy` lists "fenetre" among its keywords; an open may use that, a close may not.
    expect(interpretVoice('ferme la fenêtre', DOCK, undefined, CATALOGUE)).toEqual({ kind: 'window', op: 'close', spoken: 'Fermé' });
  });

  it('the spoken confirmation comes from the translator when one is given', () => {
    const t = (k: string) => (k === 'voiceAgent.cmd.closed' ? 'Closed' : '');
    expect(interpretVoice('close the agenda', DOCK, t)).toMatchObject({ spoken: 'Closed' });
  });

  it('stays behind the command gate: a long sentence with "ferme" in it is conversation', () => {
    const s = 'ferme les yeux et imagine que tu es sur une plage au soleil couchant';
    expect(interpretVoice(s, DOCK)).toEqual({ kind: 'ask', text: s });
  });

  it('typed: the same reading, same targets', () => {
    expect(interpretTypedWindowOp("ferme l'agenda", DOCK)).toMatchObject({ op: 'close', id: 'agenda' });
    expect(interpretTypedWindowOp('mets en plein écran', DOCK)).toEqual({ op: 'fullscreen', spoken: 'Plein écran' });
    expect(interpretTypedWindowOp('ouvre mon agenda', DOCK)).toBeNull();
    expect(interpretTypedWindowOp('', DOCK)).toBeNull();
    // The gate holds here too (mutant M28: without it, this sentence closed a window).
    expect(interpretTypedWindowOp('ferme les yeux et imagine que tu es sur une plage au soleil couchant', DOCK)).toBeNull();
  });

  it('the [COMMANDS] block tells the model about the three operations', () => {
    expect(buildCommandsBlock(['Agenda'], 'spoken', [], undefined, 'fr')).toContain('« ferme … » closes it');
  });
});

describe('taught phrases come first (Settings › Voice, 2026-09-18)', () => {
  const DOCK: VoiceActionItem[] = [...WIDGETS];
  const TAUGHT: CustomCommand[] = [
    { phrase: 'Ouvre Discord', op: 'open', target: 'cartridge:@x/discord', label: 'Discord' },
    { phrase: 'range tout', op: 'system', target: 'cmd.grid', label: 'Grille' },
    { phrase: 'planque', op: 'close', target: null, label: 'Fermé' },
    { phrase: 'mon carnet de bord du matin pour la semaine', op: 'open', target: 'notes', label: 'Notes' },
  ];

  it('a taught open carries the cartridge appId; a taught system command is a plain action', () => {
    expect(interpretVoice('ouvre discord', DOCK, undefined, undefined, TAUGHT))
      .toEqual({ kind: 'action', id: 'cartridge:@x/discord', spoken: 'Discord', appId: '@x/discord' });
    expect(interpretVoice('Range tout !', DOCK, undefined, undefined, TAUGHT))
      .toEqual({ kind: 'action', id: 'cmd.grid', spoken: 'Grille' });
  });

  it('a taught window op acts on the front window', () => {
    expect(interpretVoice('planque', DOCK, undefined, undefined, TAUGHT)).toEqual({ kind: 'window', op: 'close', spoken: 'Fermé' });
    expect(interpretTypedWindowOp('planque', DOCK, undefined, TAUGHT)).toEqual({ op: 'close', spoken: 'Fermé' });
  });

  it('a taught phrase wins over the 7-word gate and over courtesy', () => {
    // Eight words after the courtesy strip — above the gate that would have made it conversation.
    expect(interpretVoice("mon carnet de bord du matin pour la semaine s'il te plaît", DOCK, undefined, undefined, TAUGHT))
      .toMatchObject({ kind: 'action', id: 'notes' });
    expect(interpretTypedCommand('mon carnet de bord du matin pour la semaine', DOCK, undefined, TAUGHT))
      .toEqual({ id: 'notes', spoken: 'Notes' });
  });

  it('exact only: a taught phrase inside a longer sentence is not matched', () => {
    expect(interpretVoice('range tout et ouvre les notes', DOCK, undefined, undefined, TAUGHT)).not.toMatchObject({ id: 'cmd.grid' });
  });

  it('the typed doors each answer their own kind of taught command, and null for the other', () => {
    expect(interpretTypedCommand('planque', DOCK, undefined, TAUGHT)).toBeNull();
    expect(interpretTypedWindowOp('range tout', DOCK, undefined, TAUGHT)).toBeNull();
  });

  it('the [COMMANDS] block lists the taught phrases so "what are my commands" has an answer', () => {
    const block = buildCommandsBlock(['Agenda'], 'spoken', TAUGHT.map(c => c.phrase));
    expect(block).toContain('« Ouvre Discord »');
    expect(block).toContain('« planque »');
    expect(buildCommandsBlock(['Agenda'], 'spoken')).not.toContain('taught the app');
  });
});

describe('taught phrases that launch a program (2026-09-18)', () => {
  const TAUGHT: CustomCommand[] = [{ phrase: 'ouvre discord', op: 'launch', target: 'C:\\SM\\Discord.lnk', label: 'Discord' }];

  it('spoken: a launch result carries the shelf id, and nothing else in the router touches it', () => {
    expect(interpretVoice('Ouvre Discord !', [], undefined, undefined, TAUGHT)).toEqual({ kind: 'launch', path: 'C:\\SM\\Discord.lnk', spoken: 'Discord' });
  });

  it('typed: only interpretTypedLaunch answers it; the open and window doors return null', () => {
    expect(interpretTypedLaunch('ouvre discord', TAUGHT)).toEqual({ path: 'C:\\SM\\Discord.lnk', spoken: 'Discord' });
    expect(interpretTypedCommand('ouvre discord', [], undefined, TAUGHT)).toBeNull();
    expect(interpretTypedWindowOp('ouvre discord', [], undefined, TAUGHT)).toBeNull();
    expect(interpretTypedLaunch('ouvre discord', [])).toBeNull();
    expect(interpretTypedLaunch('ouvre discord maintenant', TAUGHT)).toBeNull();
  });
});

describe('a NEW picture needs no name (field 2026-11-13)', () => {
  it('« crée une image de chat » said alone goes to the card, not to the model', () => {
    expect(interpretVoice('crée une image de chat', WIDGETS)).toEqual({ kind: 'hermes', text: 'crée une image de chat' });
    expect(interpretVoice('dessine-moi un mouton', WIDGETS)).toEqual({ kind: 'hermes', text: 'dessine-moi un mouton' });
  });

  it('a search for a photo said alone is not a picture to draw', () => {
    expect(interpretVoice('cherche une photo de Paris sur le web', WIDGETS)).not.toEqual(expect.objectContaining({ kind: 'hermes' }));
  });
});

describe('a request for Hermes — the name first, then the words (doc 123 lot 5, 2026-09-23)', () => {
  it('routes « Hermes, … » and its fr/en/es forms, keeping the request\'s own words', () => {
    expect(interpretVoice('Hermes, envoie un mail à Paul pour lui dire que je serai en retard demain matin', WIDGETS))
      .toEqual({ kind: 'hermes', text: 'envoie un mail à Paul pour lui dire que je serai en retard demain matin' });
    expect(interpretVoice('Hermès, crée une image d\'un chat roux.', WIDGETS)).toEqual({ kind: 'hermes', text: 'crée une image d\'un chat roux' });
    expect(interpretVoice("demande à Hermes de ranger mon bureau", WIDGETS)).toEqual({ kind: 'hermes', text: 'ranger mon bureau' });
    expect(interpretVoice("dis à hermes qu'il résume la page ouverte", WIDGETS)).toEqual({ kind: 'hermes', text: 'résume la page ouverte' });
    expect(interpretVoice('ask Hermes to draft a reply to the last email', WIDGETS)).toEqual({ kind: 'hermes', text: 'draft a reply to the last email' });
    expect(interpretVoice('tell hermes to make me a picture of the sea', WIDGETS)).toEqual({ kind: 'hermes', text: 'make me a picture of the sea' });
    expect(interpretVoice('pídele a Hermes que ordene mis fotos', WIDGETS)).toEqual({ kind: 'hermes', text: 'ordene mis fotos' });
  });

  it('beats the length gate and the task trigger: an agent\'s task is long and may contain « tâche »', () => {
    const long = 'Hermes, ajoute une tâche dans mon agenda pour vendredi et préviens Marc par mail que la réunion est décalée à quinze heures';
    expect(interpretVoice(long, WIDGETS)).toMatchObject({ kind: 'hermes' });
  });

  it('takes the name as Whisper writes it, and a French delegation whose name was garbled or dropped (field 2026-09-23 21:21)', () => {
    // The exact transcript of the field: the name became « de ».
    const field = 'Demande à de de créer une image pour un post Instagram, formes Instagram, formes en carré, qui expliquent les avantages de aux avec les étudions.';
    expect(interpretVoice(field, WIDGETS)).toMatchObject({ kind: 'hermes', text: 'créer une image pour un post Instagram, formes Instagram, formes en carré, qui expliquent les avantages de aux avec les étudions' });
    expect(interpretVoice('demande à de créer une image', WIDGETS)).toEqual({ kind: 'hermes', text: 'créer une image' });
    expect(interpretVoice('Ermès, crée une image', WIDGETS)).toEqual({ kind: 'hermes', text: 'crée une image' });
    expect(interpretVoice('dis à Hermesse de ranger le bureau', WIDGETS)).toEqual({ kind: 'hermes', text: 'ranger le bureau' });
    expect(interpretVoice('demande à Hermez de faire le tri', WIDGETS)).toEqual({ kind: 'hermes', text: 'faire le tri' });
    // Field 2026-09-23 21:40: politeness in front of the name, the name spelled Hermès.
    const polite = "Tu peux demander à Hermès de créer une image pour un peu chancetagrable sur le tel des étudiants qui ont vu mal à l'éviter. La solution n'est positive aux S.";
    expect(interpretVoice(polite, WIDGETS)).toMatchObject({ kind: 'hermes', text: "créer une image pour un peu chancetagrable sur le tel des étudiants qui ont vu mal à l'éviter. La solution n'est positive aux S" });
    expect(interpretVoice('Est-ce que tu peux, s\'il te plaît, dire à Hermes de trier mes mails', WIDGETS)).toEqual({ kind: 'hermes', text: 'trier mes mails' });
    expect(interpretVoice('please ask Hermes to sort my inbox', WIDGETS)).toEqual({ kind: 'hermes', text: 'sort my inbox' });
    // A real other name is NOT a garble: that stays conversation.
    expect(interpretVoice('dis à Marc de venir demain', WIDGETS).kind).toBe('ask');
    expect(interpretVoice('demande à quelle heure de partir', WIDGETS).kind).toBe('ask');
  });

  it('the name in the MIDDLE of a sentence is conversation, never a hand-off', () => {
    expect(interpretVoice("j'ai lu un truc sur Hermès et les dieux grecs, tu connais ?", WIDGETS).kind).toBe('ask');
    expect(interpretVoice('ouvre les notes', WIDGETS).kind).toBe('action');
    expect(extractHermesRequest('Hermes')).toBeNull();
    expect(extractHermesRequest('Hermes,')).toBeNull();
  });

  it('a stop is the whole utterance, name optional', () => {
    for (const s of ['stop', 'Stop.', 'arrête', 'Hermes, arrête', 'stop hermes', 'cancel', 'annule', 'para']) expect(isStopUtterance(s)).toBe(true);
    for (const s of ['arrête de rire', 'stop the music please', 'ne t\'arrête pas']) expect(isStopUtterance(s)).toBe(false);
  });

  it('while a run is followed, « stop » stops the RUN and never closes the orb (verifier pass, doc 123)', () => {
    for (const s of ['stop', 'Stop.', 'arrête', 'Hermes, arrête']) {
      expect(closingIntent(s, true, EXIT_RE)).toBe('stop-run');
      expect(closingIntent(s, false, EXIT_RE)).toBe(s === 'Hermes, arrête' ? null : 'close-orb');
    }
    expect(closingIntent('au revoir', true, EXIT_RE)).toBe('close-orb');
    expect(closingIntent('ouvre les notes', true, EXIT_RE)).toBeNull();
  });

  it('« rms » is how Whisper Small wrote the name on the real log, and it still reaches Hermes', () => {
    expect(extractHermesRequest('demande à rms de créer une photo de chat et il y en est cinq chats')).toBe('créer une photo de chat et il y en est cinq chats');
    expect(extractHermesRequest('demande à RMS de créer une image pour une compte Instagram.')).toBe('créer une image pour une compte Instagram');
    expect(extractHermesRequest('dis à Eva que je serai en retard')).toBeNull();
  });

  it('the spoken [COMMANDS] block tells the model about the name, the typed one does not', () => {
    expect(buildCommandsBlock(['Notes'], 'spoken', [], undefined, 'fr')).toContain('« Hermes, … »');
    expect(buildCommandsBlock(['Notes'], 'typed')).not.toContain('Hermes');
  });
});

describe('the name the person chose for their assistant (doc 123 §10.1, 2026-10-01)', () => {
  it('routes « Irina, … » and its fr/en/es forms like « Hermes, … »', () => {
    expect(interpretVoice('Irina, cherche les horaires du musée d\'Orsay', WIDGETS, undefined, undefined, undefined, 'Irina'))
      .toEqual({ kind: 'hermes', text: 'cherche les horaires du musée d\'Orsay' });
    expect(extractHermesRequest('demande à Irina de résumer la page', 'Irina')).toBe('résumer la page');
    expect(extractHermesRequest("dis à Irina qu'elle trie mes photos", 'Irina')).toBe('trie mes photos');
    expect(extractHermesRequest('ask Jarvis to find a cheap flight', 'Jarvis')).toBe('find a cheap flight');
    expect(extractHermesRequest('pídele a Alfred que busque un hotel', 'Alfred')).toBe('busque un hotel');
  });

  it('accents are optional on both sides, and « Hermes » keeps working beside the chosen name', () => {
    expect(extractHermesRequest('Héléna, crée une image de chat', 'Helena')).toBe('crée une image de chat');
    expect(extractHermesRequest('Helena, crée une image de chat', 'Héléna')).toBe('crée une image de chat');
    expect(extractHermesRequest('Hermes, crée une image de chat', 'Irina')).toBe('crée une image de chat');
  });

  it('without the chosen name, the chosen name is just a word', () => {
    expect(extractHermesRequest('Irina, cherche les horaires du musée')).toBeNull();
    expect(interpretVoice("j'ai croisé Irina au marché ce matin, elle allait bien", WIDGETS, undefined, undefined, undefined, 'Irina').kind).toBe('ask');
  });

  it('an empty, too short or odd name adds no trigger', () => {
    for (const odd of ['', ' ', 'A', 'x'.repeat(41), 'R2-D2', 'a.*b', '(Irina)']) {
      expect(extractHermesRequest('a.*b, ouvre tout', odd)).toBeNull();
      expect(extractHermesRequest('Hermes, crée une image', odd)).toBe('crée une image');
    }
  });

  it('the name is a COMMAND first: « Irina, ouvre les notes » opens the notes, no task', () => {
    expect(interpretVoice('Irina, ouvre les notes', WIDGETS, undefined, undefined, undefined, 'Irina'))
      .toEqual({ kind: 'action', id: 'notes', spoken: 'Notes' });
    // A task said to the name stays the assistant's: a run is what was asked for.
    expect(interpretVoice('Irina, ajoute une tâche acheter du pain', WIDGETS, undefined, undefined, undefined, 'Irina'))
      .toMatchObject({ kind: 'hermes' });
  });
});

describe('the model is told the chosen name, on both channels (doc 123 §10)', () => {
  it('names the order form with the chosen name, spoken and typed', () => {
    const spoken = buildCommandsBlock(['Notes'], 'spoken', [], 'Irina', 'fr');
    const typed = buildCommandsBlock(['Notes'], 'typed', [], 'Irina', 'fr');
    for (const block of [spoken, typed]) {
      expect(block).toContain('« Irina, … »');
      expect(block).toContain('ORDER');
    }
    expect(spoken).not.toContain('Hermes agent');
  });

  it('without a name, the spoken block keeps the Hermes line and the typed one says nothing of it', () => {
    expect(buildCommandsBlock(['Notes'], 'spoken', [], undefined, 'fr')).toContain('« Hermes, … »');
    expect(buildCommandsBlock(['Notes'], 'typed')).not.toContain('ORDER');
  });
});

describe('name + question = the orb answers; name + request = Hermes (field 2026-10-04)', () => {
  const route = (said: string) => interpretVoice(said, WIDGETS, undefined, undefined, undefined, 'Irina').kind;

  it('a question after the name is answered by the orb', () => {
    expect(route("Irina, qu'est-ce qu'on a sorti dans la 1.7 ?")).toBe('ask');
    expect(route("Irina, c'est quoi le MRL ?")).toBe('ask');
    expect(route('Irina, combien de téléchargements on a eu ?')).toBe('ask');
    expect(route("Irina, est-ce qu'on a publié la release ?")).toBe('ask');
    expect(route('Irina, pourquoi le build a cassé ?')).toBe('ask');
    expect(route('Irina, what did we ship in 1.7?')).toBe('ask');
    expect(route('Irina, ¿qué sacamos en la 1.7?')).toBe('ask');
  });

  it('a request phrased as a question stays a task', () => {
    expect(route('Irina, est-ce que tu peux faire une recherche ?')).toBe('hermes');
    expect(route('Irina, est-ce que tu pourrais trier mes photos ?')).toBe('hermes');
    expect(route('Irina, peux-tu chercher un hôtel ?')).toBe('hermes');
    expect(route('Irina, can you find a cheap flight?')).toBe('hermes');
  });

  it('a plain request and a window command keep their routes', () => {
    expect(route('Irina, cherche les horaires du musée')).toBe('hermes');
    expect(route('Irina, crée une image de chat')).toBe('hermes');
    expect(isQuestionForOrb('ouvre les notes')).toBe(false);
  });
});

describe('a weather question is a card, with or without the name (2026-10-04)', () => {
  const route = (said: string) => interpretVoice(said, WIDGETS, undefined, undefined, undefined, 'Irina');
  it('routes to the weather card and keeps the place', () => {
    expect(route('Irina, quelle est la météo à Lyon ?')).toEqual({ kind: 'weather', place: 'Lyon' });
    expect(route('quel temps fait-il à Paris')).toEqual({ kind: 'weather', place: 'Paris' });
    expect(route('Irina, la météo')).toEqual({ kind: 'weather', place: null });
  });
  it('never becomes a Hermes task', () => {
    expect(route('Irina, la météo à Lyon').kind).toBe('weather');
  });
});
