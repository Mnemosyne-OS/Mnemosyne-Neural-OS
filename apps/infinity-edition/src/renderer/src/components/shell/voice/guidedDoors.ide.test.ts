// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The fourth door of the app-creation path (doc 182 §11.7): a developer is
 * offered to connect their coding agent, and the orb opens Settings › Agents
 * on its Connect tab. Asked by Tony in the first real test (27/10): « tu ne peux
 * pas me proposer que Muse, tu peux me proposer un IDE si je suis développeur ».
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { answerGuide, guideWaiting, offerAfterAnswer, __resetGuideSession } from './guidedDoors';
import type { LearnedStore } from './guideLearned';

const t = (key: string) => key;
let store: LearnedStore;
const T0 = 1_000_000;
const say = (text: string, lang = 'fr') => answerGuide(text, lang, 'Irina', t, T0, store);
const toChoice = (lang = 'fr', page = 'creer-tes-apps', asked = 'comment je crée une app') => offerAfterAnswer([page], lang, asked, T0, store);

beforeEach(() => {
  __resetGuideSession();
  const data = new Map<string, string>();
  store = { getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
});

describe('the coding-agent door', () => {
  it('is offered in the choice, last', () => {
    expect(toChoice()).toContain('une app à toi ou ton agent de code, si tu développes ?');
  });

  it.each([
    'je suis développeur',
    'avec Claude Code',
    'mon IDE',
    'Cursor',
  ])('takes « %s » to the coding-agent door', (said) => {
    toChoice();
    const r = say(said);
    expect(r.kind === 'step' && r.say).toContain('Ton agent de code, Cursor, Antigravity ou Claude Code');
    expect(guideWaiting(T0)).toEqual({ guide: 'create-apps', node: 'ide' });
  });

  it('a yes opens Settings › Agents on the Connect tab, and opens no app', () => {
    toChoice();
    say('je suis développeur');
    expect(say('oui')).toEqual({
      kind: 'step',
      say: "Je t'ouvre les Réglages, page Agents. Clique sur Connecter à côté de ton agent, redémarre-le, puis dis-lui : configure Mnemosyne OS pour moi.",
      settings: { page: 'agents', tab: 'connect' },
    });
    expect(guideWaiting(T0)).toBeNull();
  });

  it('a no says where the page is', () => {
    toChoice();
    say('ton agent de code');
    expect(say('non')).toEqual({ kind: 'step', say: "D'accord. Tu la trouveras dans les Réglages, page Agents." });
  });

  it('lets go of « à coup de code, j\'aimerais bien » (Tony, 27/10): one option word among others', () => {
    toChoice();
    expect(say("À moi, non, mais à coup de code, j'aimerais bien.")).toEqual({ kind: 'released' });
  });

  it('walks in English and Spanish', () => {
    expect(toChoice('en', 'create-your-own-apps', 'how do I create an app')).toContain('or your coding agent, if you code?');
    say('I am a developer', 'en');
    expect(say('yes', 'en')).toMatchObject({ settings: { page: 'agents', tab: 'connect' } });
    __resetGuideSession();
    toChoice('es', 'crea-tus-propias-apps', 'cómo creo una app');
    say('con Claude Code', 'es');
    expect(say('sí', 'es')).toMatchObject({ settings: { page: 'agents', tab: 'connect' } });
  });
});
