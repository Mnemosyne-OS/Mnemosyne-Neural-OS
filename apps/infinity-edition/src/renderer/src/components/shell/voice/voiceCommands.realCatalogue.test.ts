// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * voiceCommands.realCatalogue.test.ts — the routers fed what the app really
 * feeds them: the built-in catalogue in all seven languages, the real dock,
 * taught phrases that carry courtesy words, short real first names.
 *
 * The rest of the suite built small catalogues by hand, and every rule below
 * had a hole that only these inputs show (verifier pass, 2026-09-25, doc 121):
 * « ferme la galerie » closed the FRONT window, « dis à Eva que… » started a
 * Hermes run, a taught « merci discord » never matched, « comment va ma
 * mémoire ? » opened the Neural Map, « réduis le texte » shrank a window.
 */
import { describe, it, expect } from 'vitest';
import { interpretVoice, interpretTypedCommand, interpretTypedWindowOp, interpretTypedLaunch, type VoiceActionItem } from './voiceCommands';
import { builtinEntries } from '../../../lib/intentCatalogue';
import { ALL_BUILTIN_ITEMS } from '../../../lib/dockConfig';
import { LANGUAGES, type LangCode } from '../../../i18n/useI18n';
import type { CustomCommand } from '../../../lib/customCommands';

const DOCK: VoiceActionItem[] = ALL_BUILTIN_ITEMS.map(a => ({ id: a.id, label: a.label }));
const LANGS = Object.keys(LANGUAGES) as LangCode[];

describe('a window op that names nothing acts on the FRONT window, in every language', () => {
  const unnamed = [
    'mets en plein écran', 'taille normale', 'ferme ça', 'ferme cette fenêtre', 'quitte le plein écran',
    'put it in fullscreen', 'normal size', 'close it', 'close this window', 'exit fullscreen',
    'pantalla completa', 'tamaño normal', 'cierra esto', 'cierra esta ventana',
  ];
  for (const lang of LANGS) {
    it(`[${lang}] no id: the catalogue's vocabulary never names a window here`, () => {
      const cat = builtinEntries(lang);
      const bad: string[] = [];
      for (const s of unnamed) {
        const r = interpretVoice(s, DOCK, undefined, cat);
        const typed = interpretTypedWindowOp(s, DOCK, cat);
        if (r.kind !== 'window' || 'id' in r) bad.push(`voice ${JSON.stringify(s)} → ${JSON.stringify(r)}`);
        if (!typed || 'id' in typed) bad.push(`typed ${JSON.stringify(s)} → ${JSON.stringify(typed)}`);
      }
      expect(bad).toEqual([]);
    });
  }
});

describe('🚨 a window op names the window the person said, in their language', () => {
  const fr = builtinEntries('fr');
  it('« ferme la galerie » closes the Gallery, never the front window', () => {
    expect(interpretVoice('ferme la galerie', DOCK, undefined, fr)).toMatchObject({ kind: 'window', op: 'close', id: 'gallery' });
    expect(interpretTypedWindowOp('ferme la galerie', DOCK, fr)).toMatchObject({ op: 'close', id: 'gallery' });
  });
  it('« ferme le hub » names MnemoHub', () => {
    expect(interpretVoice('ferme le hub', DOCK, undefined, fr)).toMatchObject({ kind: 'window', id: 'mnemohub' });
  });
  it('a resize verb takes a LABEL, not a vocabulary word: « agrandis la photo » resizes nothing', () => {
    expect(interpretVoice('agrandis la photo', DOCK, undefined, fr).kind).not.toBe('window');
    expect(interpretVoice('agrandis les notes', DOCK, undefined, fr)).toMatchObject({ kind: 'window', op: 'fullscreen', id: 'notes' });
  });
});

describe('🚨 a sentence that names no window is not a window op', () => {
  const fr = builtinEntries('fr');
  const en = builtinEntries('en');
  it('« ferme la porte » closes nothing', () => {
    expect(interpretVoice('ferme la porte', DOCK, undefined, fr).kind).toBe('ask');
    expect(interpretTypedWindowOp('ferme la porte', DOCK, fr)).toBeNull();
  });
  it('« réduis le texte » / "restore my backup" shrink nothing', () => {
    expect(interpretTypedWindowOp('réduis le texte', DOCK, fr)).toBeNull();
    expect(interpretTypedWindowOp('restore my backup', DOCK, en)).toBeNull();
  });
  it('a plain op verb in the middle is not an op (« je vais réduire mes dépenses »)', () => {
    expect(interpretTypedWindowOp('je vais réduire mes dépenses', DOCK, fr)).toBeNull();
  });
  it('« ouvre les notes en plein écran » is an OPEN, never a window op', () => {
    expect(interpretTypedWindowOp('ouvre les notes en plein écran', DOCK, fr)).toBeNull();
    expect(interpretTypedCommand('ouvre les notes en plein écran', DOCK, fr)).toMatchObject({ id: 'notes' });
  });
});

describe('« va » and "go" open only with the preposition that makes them a move', () => {
  const fr = builtinEntries('fr');
  const en = builtinEntries('en');
  it('« comment va ma mémoire ? » is a question', () => {
    expect(interpretTypedCommand('comment va ma mémoire ?', DOCK, fr)).toBeNull();
  });
  it('"let\'s go over my notes" is a question', () => {
    expect(interpretTypedCommand("let's go over my notes", DOCK, en)).toBeNull();
  });
  it('« va sur l\'agenda » and "go to my notes" still open', () => {
    expect(interpretTypedCommand("va sur l'agenda", DOCK, fr)).toMatchObject({ id: 'agenda' });
    expect(interpretTypedCommand('go to my notes', DOCK, en)).toMatchObject({ id: 'notes' });
  });
});

describe('a taught phrase is compared with its courtesy folded, on both sides', () => {
  const TAUGHT: CustomCommand[] = [
    { phrase: 'merci discord', op: 'launch', target: 'C:\\SM\\Discord.lnk', label: 'Discord' },
    { phrase: "s'il te plaît le carnet", op: 'open', target: 'notes', label: 'Notes' },
  ];
  it('spoken « merci discord » launches what was taught', () => {
    expect(interpretVoice('merci discord', DOCK, undefined, undefined, TAUGHT)).toMatchObject({ kind: 'launch' });
  });
  it('typed, same', () => {
    expect(interpretTypedLaunch('merci discord', TAUGHT)).not.toBeNull();
    expect(interpretTypedCommand("s'il te plaît le carnet", DOCK, undefined, TAUGHT)).toMatchObject({ id: 'notes' });
  });
});

describe('🚨 a taught phrase is read before EVERYTHING, the task and Hermes triggers included', () => {
  const TAUGHT: CustomCommand[] = [
    { phrase: 'ajoute une tâche rapide', op: 'open', target: 'todo', label: 'Todo' },
    { phrase: 'demande à hermes de dormir', op: 'system', target: 'cmd.grid', label: 'Grille' },
  ];
  it('« ajoute une tâche rapide » runs the taught action, no task named « rapide »', () => {
    expect(interpretVoice('ajoute une tâche rapide', DOCK, undefined, undefined, TAUGHT)).toMatchObject({ kind: 'action', id: 'todo' });
  });
  it('« demande à hermes de dormir » runs the taught action, no Hermes run', () => {
    expect(interpretVoice('demande à hermes de dormir', DOCK, undefined, undefined, TAUGHT)).toMatchObject({ kind: 'action', id: 'cmd.grid' });
  });
});

describe('🚨 a real short first name in « demande à X de … » stays conversation', () => {
  for (const s of ['demande à Léa de venir demain', 'dis à Max de rappeler', 'demande à Tom de sortir le chien', 'dis à Eva que je serai en retard']) {
    it(`« ${s} »`, () => {
      expect(interpretVoice(s, DOCK).kind).toBe('ask');
    });
  }
  it('the garbles Whisper writes in place of the name still delegate (« demande à DE DE créer… »)', () => {
    expect(interpretVoice('Demande à DE DE créer une image de chat', DOCK)).toMatchObject({ kind: 'hermes' });
    expect(interpretVoice('dis à et de lancer le build', DOCK)).toMatchObject({ kind: 'hermes' });
  });
});

/**
 * Replay of the orb's 1 422 real turns, 2026-11-13 (doc 207 §14): « affiche en
 * plein écran » opened Captures six times. Two holes: the Captures row declared
 * every language's word for « screen », and an open verb sent the sentence to
 * the open matcher, which found that word.
 */
describe('🚨 « affiche en plein écran » maximizes the front window, never opens Captures', () => {
  const cases: Record<LangCode, { full: string[]; screen: string; captures: string }> = {
    fr: { full: ['affiche en plein écran', 'ouvre en plein écran'], screen: "ouvre l'écran", captures: 'ouvre les annotations' },
    en: { full: ['show in full screen', 'open in full screen'], screen: 'open the screen', captures: 'open the annotations' },
    es: { full: ['muestra en pantalla completa', 'abre en pantalla completa'], screen: 'abre la pantalla', captures: 'abre las anotaciones' },
    de: { full: ['zeige im vollbild', 'öffne im vollbild'], screen: 'öffne den bildschirm', captures: 'öffne die anmerkungen' },
    pt: { full: ['mostra em tela cheia', 'abre em tela cheia'], screen: 'abre a tela', captures: 'abre as anotações' },
    ru: { full: ['покажи на весь экран', 'открой на весь экран'], screen: 'открой экран', captures: 'открой аннотации' },
    // 标注 / 标记 tie Captures with the orb's notebook (both rows declare them).
    zh: { full: ['打开全屏幕', '打开全屏'], screen: '打开屏幕', captures: '打开智能体反馈' },
  };
  for (const lang of LANGS) {
    const cat = builtinEntries(lang);
    const c = cases[lang];
    it(`[${lang}] an open verb and the full-screen phrase is the operation, on the front window`, () => {
      for (const s of c.full) {
        expect(interpretVoice(s, DOCK, undefined, cat), s).toEqual(expect.objectContaining({ kind: 'window', op: 'fullscreen' }));
        expect(interpretVoice(s, DOCK, undefined, cat), s).not.toHaveProperty('id');
        expect(interpretTypedWindowOp(s, DOCK, cat), s).toMatchObject({ op: 'fullscreen' });
      }
    });
    it(`[${lang}] the word « screen » alone names no window`, () => {
      expect(interpretVoice(c.screen, DOCK, undefined, cat)).not.toMatchObject({ id: 'captures' });
    });
    it(`[${lang}] Captures still opens by its own words`, () => {
      expect(interpretVoice(c.captures, DOCK, undefined, cat)).toMatchObject({ kind: 'action', id: 'captures' });
    });
  }
  it('an open verb that names a window is still an open (« affiche les notes en plein écran »)', () => {
    const fr = builtinEntries('fr');
    expect(interpretVoice('affiche les notes en plein écran', DOCK, undefined, fr)).toMatchObject({ kind: 'action', id: 'notes' });
    expect(interpretTypedWindowOp('ouvre la galerie en plein écran', DOCK, fr)).toBeNull();
  });
});
