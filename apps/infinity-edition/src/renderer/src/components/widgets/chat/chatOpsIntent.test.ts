// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * chatOpsIntent.test.ts — the pair is required, ordinary sentences stay out,
 * and the word list cannot quietly acquire a pattern that matches nothing.
 */
import { describe, it, expect } from 'vitest';
import { detectOpsIntent, ACTION_WORDS, OBJECT_WORDS } from './chatOpsIntent';

describe('detectOpsIntent', () => {
  it('fires on a request that names an act AND what it acts on', () => {
    const cases = [
      'ajoute un rdv jeudi à 15h',
      'déplace ma réunion de mardi',
      'coche la tâche sur le rapport',
      'supprime le rendez-vous chez le dentiste',
      'add a task about the invoice',
      'reschedule tomorrow’s meeting',
      'cancel my appointment on friday',
      'añade una cita el jueves',
      'mueve la tarea a otra lista',
    ];
    for (const text of cases) {
      const verdict = detectOpsIntent(text);
      // Asserted per case, not inside a bare loop expectation: a table whose
      // expect lives in the loop stops at the first failure and hides the rest.
      expect({ text, wanted: verdict.wanted }).toEqual({ text, wanted: true });
    }
  });

  it('stays out of the way of questions and of ordinary speech', () => {
    const cases = [
      // The two halves, each alone.
      'ajoute du sel dans la sauce',
      'ma liste de courses est longue',
      'what is on my plate today',
      'explique-moi le théorème de Bayes',
      // The substring traps dayContext measured: these contain "cita", "task"
      // and "a faire" without meaning any of them.
      'félicitations pour la sortie',
      'this is multitasking at its finest',
      'cela va faire mal',
      // 🪤 These two are the ones that EARN the word boundaries: each carries
      // BOTH halves as substrings, so a bare `includes` would call them a
      // request. "notes" holds "note", "attaché" folds to "attache" which holds
      // "tache"; "updated" holds "update" and "tasked" holds "task". The first
      // version of this test had only the single-half cases above, and the
      // mutation that dropped the boundaries walked straight through it.
      'mes notes sur le fichier attaché',
      'he updated me, then tasked someone else with it',
    ];
    for (const text of cases) {
      const verdict = detectOpsIntent(text);
      expect({ text, wanted: verdict.wanted }).toEqual({ text, wanted: false });
    }
  });

  it('reads accents and case the way the day router does', () => {
    expect(detectOpsIntent('AJOUTE UNE TÂCHE').wanted).toBe(true);
    expect(detectOpsIntent('Déplace le RDV').wanted).toBe(true);
  });

  it('says which two words decided, and which half was missing', () => {
    const yes = detectOpsIntent('supprime cette tâche');
    expect([yes.action, yes.object]).toEqual(['supprime', 'tache']);
    // 🎭 A sentence with a verb and no object is not "half wanted" — but the
    // half it did find is still reported, because a routing nobody can read is
    // a routing nobody can fix.
    const half = detectOpsIntent('supprime ce fichier');
    expect(half.wanted).toBe(false);
    expect(half.action).toBe('supprime');
    expect(half.object).toBe(null);
  });

  it('refuses nothing on an empty message', () => {
    expect(detectOpsIntent('')).toEqual({ wanted: false, action: null, object: null });
    expect(detectOpsIntent('   ').wanted).toBe(false);
  });

  it('every pattern is plain lowercase ASCII, so none of them silently matches nothing', () => {
    // The words are compiled straight into a RegExp with no escaping. A future
    // entry carrying `?`, `(` or an accent would either throw or match
    // something else entirely, and both failures are invisible at runtime.
    for (const word of [...ACTION_WORDS, ...OBJECT_WORDS]) {
      expect({ word, ok: /^[a-z][a-z -]*$/.test(word) }).toEqual({ word, ok: true });
    }
  });

  it('no word is listed on both sides', () => {
    // A word that is both an act and an object would make itself a pair, and
    // one sentence containing it twice would fire on nothing else.
    const objects = new Set<string>(OBJECT_WORDS);
    expect(ACTION_WORDS.filter(w => objects.has(w))).toEqual([]);
  });
});
