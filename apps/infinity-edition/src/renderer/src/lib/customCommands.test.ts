// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * customCommands — a dictionary the human writes: exact phrase → one action
 * from a closed list, re-normalised at every read.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  foldPhrase, readCustomCommands, writeCustomCommands, matchCustomCommand,
  CUSTOM_COMMANDS_KEY, CUSTOM_COMMANDS_CHANGED_EVENT, type CustomCommand,
} from './customCommands';

const open: CustomCommand = { phrase: 'Ouvre Discord !', op: 'open', target: 'cartridge:@x/discord', label: 'Discord' };
const grid: CustomCommand = { phrase: 'range tout', op: 'system', target: 'cmd.grid', label: 'Grille' };
const close: CustomCommand = { phrase: 'planque', op: 'close', target: null, label: 'Fermé' };

beforeEach(() => { localStorage.clear(); });

describe('foldPhrase', () => {
  it('folds case, accents, punctuation and spacing; idempotent', () => {
    expect(foldPhrase('  Ouvre   Discord !')).toBe('ouvre discord');
    expect(foldPhrase('Mets-le en plein écran ?')).toBe('mets-le en plein ecran');
    expect(foldPhrase(foldPhrase('Ouvre Discord !'))).toBe(foldPhrase('Ouvre Discord !'));
  });
});

describe('write / read', () => {
  it('round-trips and announces the change', () => {
    let fired = 0;
    const on = () => { fired++; };
    window.addEventListener(CUSTOM_COMMANDS_CHANGED_EVENT, on);
    try {
      expect(writeCustomCommands([open, grid, close])).toBe(true);
    } finally {
      window.removeEventListener(CUSTOM_COMMANDS_CHANGED_EVENT, on);
    }
    expect(fired).toBe(1);
    expect(readCustomCommands()).toEqual([open, grid, close]);
  });

  it('🎭 re-normalises at READ: junk rows are dropped, never executed', () => {
    localStorage.setItem(CUSTOM_COMMANDS_KEY, JSON.stringify([
      open,
      { phrase: '', op: 'open', target: 'notes', label: 'x' },              // no phrase
      { phrase: 'boum', op: 'run', target: 'rm -rf /', label: 'x' },        // unknown op
      { phrase: 'vide', op: 'open', target: '', label: 'x' },               // open with nothing to open
      { phrase: 'faux', op: 'system', target: 'notes', label: 'x' },        // system id must be cmd.*
      'not even an object',
      { phrase: 'ok sans label', op: 'close', target: null },               // label falls back
      { phrase: 'lance rien', op: 'launch', target: '', label: 'x' },          // launch with nothing to launch
    ]));
    expect(readCustomCommands()).toEqual([
      open,
      { phrase: 'ok sans label', op: 'close', target: null, label: 'ok sans label' },
    ]);
  });

  it('an unreadable store is an empty dictionary, not a crash', () => {
    localStorage.setItem(CUSTOM_COMMANDS_KEY, '{not json');
    expect(readCustomCommands()).toEqual([]);
    localStorage.setItem(CUSTOM_COMMANDS_KEY, '{"a":1}');
    expect(readCustomCommands()).toEqual([]);
  });

  it('one action per phrase — the last written wins', () => {
    localStorage.setItem(CUSTOM_COMMANDS_KEY, JSON.stringify([
      { phrase: 'range tout', op: 'system', target: 'cmd.grid', label: 'Grille' },
      { phrase: 'Range tout !', op: 'close', target: null, label: 'Fermé' },
    ]));
    const list = readCustomCommands();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ op: 'close' });
  });
});

describe('matchCustomCommand', () => {
  it('matches the exact folded phrase and nothing looser', () => {
    const all = [open, grid, close];
    expect(matchCustomCommand('ouvre discord', all)).toBe(open);
    expect(matchCustomCommand('OUVRE DISCORD.', all)).toBe(open);
    expect(matchCustomCommand('ouvre discord maintenant', all)).toBeNull();
    expect(matchCustomCommand('discord', all)).toBeNull();
    expect(matchCustomCommand('', all)).toBeNull();
  });
});
