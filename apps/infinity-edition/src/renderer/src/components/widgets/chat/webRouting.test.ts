// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * webRouting.test.ts — Auto mode's five layers and their precedence.
 *
 * The regexes are IMPORTED, not copied. They used to live in ChatWidget and be
 * re-declared here; a routing rule and its test drifting apart is precisely how a gate
 * dies unnoticed — which is what happened to the 0.60 threshold.
 *
 * Phrasings are verbatim from the session where web search silently never fired.
 */
import { describe, it, expect, vi } from 'vitest';
import { decideWebSearch, EXPLICIT_WEB_RE, TIME_SENSITIVE_RE, WEB_AUTO_MEMORY_FALLBACK } from './webRouting';

describe('EXPLICIT_WEB_RE — the user asked for the web, in words', () => {
  it('catches the exact sentence that was answered from memory instead', () => {
    expect(EXPLICIT_WEB_RE.test('je veux la vrai meteo recherche sur internet')).toBe(true);
  });

  it('catches the ordinary phrasings across the three shell languages', () => {
    for (const s of [
      'cherche sur le web stp', 'regarde sur internet', 'va voir sur internet ce que ça dit',
      'consulte le web', 'vérifie en ligne', 'search the web for that', 'can you search online',
      'busca en internet', 'busca en la web',
    ]) expect(EXPLICIT_WEB_RE.test(s), s).toBe(true);
  });

  it('does not fire on merely mentioning the web', () => {
    for (const s of [
      'internet a changé le monde', 'mon projet web avance bien',
      'explique-moi comment fonctionne le web', 'the internet was invented in 1983',
    ]) expect(EXPLICIT_WEB_RE.test(s), s).toBe(false);
  });

  it('does not bridge across sentences', () => {
    expect(EXPLICIT_WEB_RE.test('cherche dans mes notes. sinon internet existe aussi')).toBe(false);
  });
});

describe('TIME_SENSITIVE_RE — memory cannot hold tomorrow', () => {
  it('catches volatile topics', () => {
    for (const s of ['donne moi la meteo a caracas', 'quelle météo demain ?', "what's the weather in Caracas",
                     'el clima de mañana', 'les prévisions du week-end', 'latest news', 'le prix du bitcoin'])
      expect(TIME_SENSITIVE_RE.test(s), s).toBe(true);
  });

  it('catches a date the model cannot know, whatever the topic word', () => {
    // The message that produced a fabricated forecast: "temps", not "meteo".
    expect(TIME_SENSITIVE_RE.test('quel temmps a caracas demain?')).toBe(true);
    for (const s of ['et ce soir ?', 'mon planning cette semaine', 'what about tomorrow', 'esta noche'])
      expect(TIME_SENSITIVE_RE.test(s), s).toBe(true);
  });

  it('leaves timeless questions to memory', () => {
    for (const s of ['explique-moi la phyllotaxie', 'resume mes notes sur le projet', 'how does RAG work'])
      expect(TIME_SENSITIVE_RE.test(s), s).toBe(false);
  });
});

describe('decideWebSearch — precedence between the five layers', () => {
  // Stands in for the real locale strings: carries the placeholders the decision fills,
  // so the assertions below check the substitution and not just the key.
  const t = (k: string): string => `${k} {word} {score} {threshold}`;
  /** Deps that would send everything to the web, so a NON-web verdict proves precedence. */
  const eager = {
    triage: vi.fn().mockResolvedValue({ needsWeb: true, query: 'from triage' }),
    probe: vi.fn().mockResolvedValue({ topScore: 0.99, count: 8, weakBelow: 0.83 }),
    t,
  };

  it('an explicit request short-circuits everything — no model, no probe', async () => {
    const deps = { ...eager, triage: vi.fn(), probe: vi.fn() };
    const out = await decideWebSearch('cherche sur internet stp', ['unused'], deps);
    expect(out.doWeb).toBe(true);
    expect(out.decision).toContain('chat.webAutoExplicit');
    expect(deps.triage).not.toHaveBeenCalled();
    expect(deps.probe).not.toHaveBeenCalled();
  });

  it('a user trigger outranks the built-in lists and names itself', async () => {
    const deps = { ...eager, triage: vi.fn(), probe: vi.fn() };
    const out = await decideWebSearch('Wie wird das Wetter?', ['Wetter'], deps);
    expect(out.doWeb).toBe(true);
    expect(out.decision).toContain('Wetter');
    expect(deps.triage).not.toHaveBeenCalled();
  });

  it('time-sensitivity fires without consulting the model', async () => {
    const deps = { ...eager, triage: vi.fn(), probe: vi.fn() };
    const out = await decideWebSearch('la météo de demain', [], deps);
    expect(out.decision).toContain('chat.webAutoTimeSensitive');
    expect(deps.triage).not.toHaveBeenCalled();
  });

  it('falls to the model only when every keyword layer stayed silent', async () => {
    const deps = { ...eager, probe: vi.fn() };
    const out = await decideWebSearch('est-ce que Electron 40 est sorti ?', [], deps);
    expect(deps.triage).toHaveBeenCalledOnce();
    expect(out.doWeb).toBe(true);
    expect(out.decision).toContain('chat.webAutoTriage');
    expect(out.preparedQuery).toBe('from triage');  // reused instead of reformulating again
    expect(deps.probe).not.toHaveBeenCalled();
  });

  it('a model saying no hands over to the score, which can still force the web', async () => {
    const out = await decideWebSearch('un sujet quelconque', [], {
      triage: vi.fn().mockResolvedValue({ needsWeb: false, query: '' }),
      probe: vi.fn().mockResolvedValue({ topScore: 0.40, count: 8, weakBelow: 0.83 }),
      t,
    });
    expect(out.doWeb).toBe(true);
    expect(out.decision).toContain('MemoryWeak');
    expect(out.preparedQuery).toBeUndefined();
  });

  it('routing never blocks an answer: an unavailable model just loses its vote', async () => {
    const out = await decideWebSearch('un sujet quelconque', [], {
      triage: vi.fn().mockResolvedValue(null),           // timeout / error / garbage
      probe: vi.fn().mockResolvedValue({ topScore: 0.90, count: 8, weakBelow: 0.83 }),
      t,
    });
    expect(out.doWeb).toBe(false);
    expect(out.decision).toContain('MemoryOk');
  });

  it('empty memory sends the question to the web whatever the score says', async () => {
    const out = await decideWebSearch('un sujet quelconque', [], {
      triage: vi.fn().mockResolvedValue({ needsWeb: false, query: '' }),
      probe: vi.fn().mockResolvedValue({ topScore: 0.95, count: 0, weakBelow: 0.83 }),
      t,
    });
    expect(out.doWeb).toBe(true);
  });

  it('uses the calibrated threshold shipped with the probe, not the dead constant', async () => {
    // 0.70 is far above the 0.60 fallback but below this install's calibrated 0.83:
    // judged by the constant this reads as "memory is fine", which is the old bug.
    const out = await decideWebSearch('un sujet quelconque', [], {
      triage: vi.fn().mockResolvedValue({ needsWeb: false, query: '' }),
      probe: vi.fn().mockResolvedValue({ topScore: 0.70, count: 8, weakBelow: 0.83 }),
      t,
    });
    expect(out.doWeb).toBe(true);
    expect(out.decision).toContain('0.83');
  });

  // D10: a probe that could not run (embedder down) used to arrive as topScore 0
  // and print "score 0.00" — a number nobody measured — in the decision line.
  it('a probe that could not run sends the question to the web and says "—", not 0.00', async () => {
    const out = await decideWebSearch('un sujet quelconque', [], {
      triage: vi.fn().mockResolvedValue(null),
      probe: vi.fn().mockResolvedValue(null),
      t,
    });
    expect(out.doWeb).toBe(true);
    expect(out.decision).toContain('—');
    expect(out.decision).not.toContain('0.00');
  });

  it('falls back to the constant only when the probe ships no threshold', async () => {
    const out = await decideWebSearch('un sujet quelconque', [], {
      triage: vi.fn().mockResolvedValue(null),
      probe: vi.fn().mockResolvedValue({ topScore: 0.50, count: 8 }),
      t,
    });
    expect(out.doWeb).toBe(true);
    expect(out.decision).toContain(WEB_AUTO_MEMORY_FALLBACK.toFixed(2));
  });
});
