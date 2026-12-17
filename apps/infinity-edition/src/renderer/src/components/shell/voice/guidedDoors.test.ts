// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * guidedDoors — the walk of a shipped path (doc 182) and what it learns
 * (doc 183), on the REAL compiled trees: a test on a fixture would stay green
 * while the page the person reads changed under it.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  answerGuide, againFromSentence, guideWaiting, offerAfterAnswer, offerDecision, offerOnOpen, resetGuide,
  visibleOptions, __resetGuideSession, DOORS_WAIT_MS, setUserTrees, treesFor, liveTreesFor, refreshUserTrees,
} from './guidedDoors';
import { writePathOn } from '../../../lib/harnessPrefs';
import { learn, readLearned, type LearnedStore } from './guideLearned';
import { MANUAL_DOORS } from '../../../../../shared/manual/manualDoors.generated';
import fr from '../../../i18n/locales/fr.json';

/** The French UI, as useI18n fills it (`{{name}}`). */
const tFr = (key: string, vars?: Record<string, string | number>): string => {
  const raw = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], fr);
  return String(raw).replace(/\{\{(\w+)\}\}/g, (_m, n: string) => String(vars?.[n] ?? ''));
};

const SITE = '@mnemosyne-plugins/artisan-studio';
const MUSE = '@mnemosyne-plugins/muse';

function memStore(): LearnedStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
}

/** A page that triggers the offer and is not the path's own. */
const TRIGGER = 'site.cartridges.muse';
const ASKED = 'à quoi sert Muse';
const OFFER = "Tu sais, c'est facile de créer tes propres apps. Tu veux que je t'explique ?";
const CHOICE = "C'est simple : tu me dis ce que tu veux faire, et je t'emmène vers l'app qui le fait. Tu penses à quoi, un site, un objet en 3D, une app à toi ou ton agent de code, si tu développes ?";
let store: ReturnType<typeof memStore>;
const T0 = 1_000_000;
const say = (text: string, lang = 'fr', now = T0) => answerGuide(text, lang, 'Irina', tFr, now, store);
const offer = (pages = [TRIGGER], asked = ASKED, lang = 'fr') => offerAfterAnswer(pages, lang, asked, T0, store);

beforeEach(() => {
  __resetGuideSession();
  store = memStore();
});

describe('the offer after a manual answer', () => {
  it('is made only after a trigger page, once per session', () => {
    expect(offer(['vaults'])).toBeNull();
    expect(offer()).toBe(OFFER);
    resetGuide();
    expect(offer()).toBeNull();
  });

  it('follows only an answer whose FIRST page is a trigger', () => {
    // « what time is it » read the path's page third: not an app question.
    expect(offer(['image-memory', 'create-your-own-apps'], 'what time is it', 'en')).toBeNull();
    expect(offer(['vaults', TRIGGER])).toBeNull();
  });

  it('is never made in a language with no path', () => {
    expect(offer([TRIGGER], ASKED, 'de')).toBeNull();
  });

  it('is never made again after a no, even in a new session', () => {
    offer();
    expect(say('non merci')).toEqual({ kind: 'step', say: "D'accord, je ne te le proposerai plus. Tu pourras toujours me demander comment créer une app." });
    __resetGuideSession();
    expect(offer()).toBeNull();
  });

  it('takes « Ah oui, explique-moi » as a yes (first real test, 27/10), and lets a new question go', () => {
    offer();
    expect(say('Ah oui, explique-moi.')).toMatchObject({ kind: 'step', say: CHOICE });
    __resetGuideSession();
    offer();
    expect(say('explique-moi comment marchent les coffres')).toEqual({ kind: 'released' });
  });

  it('says why each turn ended with nothing', () => {
    expect(offerDecision(undefined, 'fr', ASKED, T0, store)).toEqual({ line: null, why: 'no-pages' });
    expect(offerDecision([TRIGGER], 'de', ASKED, T0, store)).toEqual({ line: null, why: 'no-lang' });
    expect(offerDecision(['vaults', TRIGGER], 'fr', ASKED, T0, store)).toEqual({ line: null, why: 'top-not-trigger' });
    expect(offerDecision([TRIGGER], 'fr', ASKED, T0, store)).toEqual({ line: OFFER, why: 'offer' });
    expect(offerDecision([TRIGGER], 'fr', ASKED, T0, store)).toEqual({ line: null, why: 'offer-made-this-session' });
    expect(offerDecision(['creer-tes-apps'], 'fr', 'comment je crée une app', T0, store)).toEqual({ line: CHOICE, why: 'choice' });
    expect(offerDecision(['vaults', 'creer-tes-apps'], 'fr', 'comment je crée une app', T0, store)).toEqual({ line: null, why: 'choice-asked-this-session' });
    say('non merci'); // the choice is waiting: a no to it ends the path, the offer stays made
    __resetGuideSession();
    offer();
    say('non');
    __resetGuideSession();
    expect(offerDecision([TRIGGER], 'fr', ASKED, T0, store)).toEqual({ line: null, why: 'offer-declined' });
  });

  it('takes « pourquoi pas » as a yes and « pas vraiment » as a no', () => {
    offer();
    expect(say('pourquoi pas')).toMatchObject({ kind: 'step', say: CHOICE });
    __resetGuideSession();
    offer();
    expect(say('pas vraiment')).toMatchObject({ kind: 'step', say: expect.stringContaining('je ne te le proposerai plus') });
  });
});

describe('a question about creating, answered from the path\'s own page', () => {
  it('asks the choice itself, even after a no to the offer', () => {
    offer();
    say('non');
    expect(offer()).toBeNull();
    expect(offer(['creer-tes-apps'], 'comment je crée une app')).toBe(CHOICE);
    expect(say('un site')).toMatchObject({ kind: 'step' });
    expect(guideWaiting(T0)).toEqual({ guide: 'create-apps', node: 'site' });
  });

  it('is a request only when the question asks to make something', () => {
    // The page is the top hit for delete, update, publish (measured 27/10): an offer, not the choice.
    expect(offer(['creer-tes-apps'], 'comment je supprime une app')).toBe(OFFER);
  });

  it('asks the choice once per session: a reply let go to the model reads the page again', () => {
    expect(offer(['creer-tes-apps'], "si j'ai envie de créer une app, comment je fais")).toBe(CHOICE);
    expect(say("Non, j'aimerais créer une application qui me soit personnelle dans l'app.")).toEqual({ kind: 'released' });
    expect(offer(['creer-tes-apps'], "j'aimerais créer une application qui me soit personnelle dans l'app")).not.toBe(CHOICE);
  });
});

describe('the walk', () => {
  beforeEach(() => { offer(); });

  it('asks the choice with every option, then the app, then opens it on its screen', () => {
    expect(say('oui')).toEqual({ kind: 'step', say: CHOICE });
    const site = say('je veux faire un site');
    expect(site.kind === 'step' && site.say).toContain('Vitrine Studio fait un site');
    expect(site.kind === 'step' && site.say.endsWith('Je te l\'ouvre ?')).toBe(true);
    expect(say('oui vas-y')).toEqual({
      kind: 'step', say: "Je t'ouvre Vitrine Studio sur tes créations.",
      act: { app: SITE, at: { locale: 'fr', page: 'creer-tes-apps', node: 'site', branch: 'yes' } },
    });
    expect(guideWaiting(T0)).toBeNull();
  });

  it('opens an app with no action without naming a place for main', () => {
    say('oui');
    say('une app à moi');
    expect(say('ouvre-la')).toEqual({ kind: 'step', say: "Je t'ouvre Muse.", act: { app: MUSE } });
  });

  it('takes an option named by its app', () => {
    say('oui');
    expect(say('Muse')).toMatchObject({ kind: 'step', say: expect.stringContaining('Muse te pose des questions') });
  });

  it('lets go of a sentence that is not an answer, which then takes its normal route', () => {
    say('oui');
    expect(say('quelle heure est-il')).toEqual({ kind: 'released' });
    expect(guideWaiting(T0)).toBeNull();
    expect(say('un site')).toEqual({ kind: 'none' });
  });

  it('lets go of two options at once, with or without « ou »', () => {
    say('oui');
    expect(say('un site ou une app')).toEqual({ kind: 'released' });
    offer(); // same session: no second offer
    expect(guideWaiting(T0)).toBeNull();
    __resetGuideSession();
    offer();
    say('oui');
    expect(say('un site, une app')).toEqual({ kind: 'released' });
  });

  it('lets go of a sentence that names an option among words about something else', () => {
    say('oui');
    expect(say('le site de la mairie est fermé')).toEqual({ kind: 'released' });
  });

  it('takes « non, c\'était 1300 » for what it is: not a no', () => {
    expect(say("non, c'était 1300")).toEqual({ kind: 'released' });
  });

  it('ends on a no to the choice', () => {
    say('oui');
    expect(say('non merci')).toEqual({ kind: 'step', say: "D'accord." });
    expect(guideWaiting(T0)).toBeNull();
  });

  it('lets go after the wait', () => {
    expect(say('oui', 'fr', T0 + DOORS_WAIT_MS + 1)).toEqual({ kind: 'none' });
  });
});

describe('what the walk learns (doc 183 §4)', () => {
  const tree = () => MANUAL_DOORS['fr']!.find(t => t.guide === 'create-apps')!;

  it('« ça ne m\'intéresse pas cette app » hides that app from the choice and from its opening', () => {
    offer();
    say('oui');
    say('une app');
    expect(say("ça ne m'intéresse pas cette app")).toEqual({ kind: 'step', say: "D'accord, je ne te proposerai plus Muse.", learned: `door.refused ${MUSE}` });
    expect(visibleOptions(tree(), 'choose', store).map(o => o.id)).toEqual(['site', '3d', 'ide']);
    expect(offerOnOpen(MUSE, 'fr', T0, store)).toBeNull();
  });

  it('« ne me propose plus Muse » at the choice refuses the app it names, and asks again without it', () => {
    offer();
    say('oui');
    const r = say('ne me propose plus Muse');
    expect(r).toMatchObject({ kind: 'step', learned: `door.refused ${MUSE}` });
    expect(r.kind === 'step' && r.say).toBe("D'accord, je ne te proposerai plus Muse. C'est simple : tu me dis ce que tu veux faire, et je t'emmène vers l'app qui le fait. Tu penses à quoi, un site, un objet en 3D ou ton agent de code, si tu développes ?");
    expect(guideWaiting(T0)).toEqual({ guide: 'create-apps', node: 'choose' });
  });

  it('says once per session that it leaves a refused app out', () => {
    offer();
    say('oui');
    say('ne me propose plus Muse');
    __resetGuideSession();
    offer();
    expect(say('oui')).toMatchObject({ say: expect.stringContaining("Je ne te propose pas Muse, tu m'avais dit que ça ne t'intéressait pas.") });
    say('non');
    expect(offer(['creer-tes-apps'], 'comment je crée une app')).not.toContain('Je ne te propose pas Muse');
  });

  it('« ça m\'intéresse pas mal » is not a refusal', () => {
    offer();
    say('oui');
    say('une app');
    expect(say("ça m'intéresse pas mal")).toEqual({ kind: 'released' });
    expect(readLearned('create-apps', store).filter(e => e.kind === 'door.refused')).toEqual([]);
  });

  it('« repropose-moi Muse » forgets the refusal, and only a refused app it names', () => {
    offer();
    say('oui');
    say('une app');
    say("ça ne m'intéresse pas cette app");
    expect(againFromSentence('repropose-moi Vitrine Studio', 'fr', tFr, store)).toBeNull();
    expect(againFromSentence('repropose-moi Muse', 'fr', tFr, store)).toEqual({ say: "D'accord, je te proposerai de nouveau Muse.", guide: 'create-apps', app: MUSE });
    expect(visibleOptions(tree(), 'choose', store).map(o => o.id)).toEqual(['site', '3d', 'app', 'ide']);
  });

  it('puts a choice made three times first, and leaves the others in the page\'s order', () => {
    for (let i = 0; i < 3; i++) {
      __resetGuideSession();
      offer();
      say('oui');
      say('un objet en 3D');
    }
    __resetGuideSession();
    offer();
    const choose = say('oui');
    expect(choose.kind === 'step' && choose.say).toContain('un objet en 3D, un site, une app à toi ou ton agent de code, si tu développes');
  });

  it('a question skipped is passed on the next walk, straight to what it leads to', () => {
    offer();
    say('oui');
    say('un site');
    expect(say('passe')).toMatchObject({ kind: 'step', act: { app: SITE }, learned: 'question.skipped site' });
    __resetGuideSession();
    offer();
    say('oui');
    expect(say('un site')).toEqual({ kind: 'step', say: expect.stringContaining("Je t'ouvre Vitrine Studio."), act: { app: SITE } });
  });

  it('a skip that ends the path is taken, never kept: the choice comes back', () => {
    offer();
    say('oui');
    expect(say('je sais déjà')).toEqual({ kind: 'step', say: "D'accord. Tu pourras me redemander quand tu veux." });
    expect(readLearned('create-apps', store)).toEqual([]);
    __resetGuideSession();
    expect(offer(['creer-tes-apps'], 'comment je crée une app')).toBe(CHOICE);
  });

  it('a skip of the offer itself is taken, never kept', () => {
    offer();
    const r = say('je sais déjà');
    expect(r.kind === 'step' && r.say).toContain('Tu penses à quoi');
    expect(readLearned('create-apps', store)).toEqual([]);
  });

  it('nothing is learned from a question left unanswered', () => {
    offer();
    say('oui', 'fr', T0 + DOORS_WAIT_MS + 1);
    expect(readLearned('create-apps', store)).toEqual([]);
  });
});

describe('the offer when the orb opens an app (doc 183 decision 2)', () => {
  it('is asked once per session; a yes runs the app\'s action, a no is kept for that app', () => {
    expect(offerOnOpen(SITE, 'fr', T0, store)).toBe('Tu veux que je t\'accompagne ?');
    expect(offerOnOpen(SITE, 'fr', T0, store)).toBeNull();
    expect(say('oui')).toMatchObject({ kind: 'step', act: { app: SITE, at: { node: 'openedSite', branch: 'yes' } } });
    __resetGuideSession();
    offerOnOpen(SITE, 'fr', T0, store);
    expect(say('non')).toEqual({ kind: 'step', say: "D'accord, je te laisse faire." });
    __resetGuideSession();
    expect(offerOnOpen(SITE, 'fr', T0, store)).toBeNull();
    expect(offerOnOpen(MUSE, 'fr', T0, store)).toBe('Tu veux que je t\'accompagne ?');
  });

  it('« ça ne m\'intéresse pas » after opening an app is a no to the company, not a refusal of the app', () => {
    offerOnOpen(SITE, 'fr', T0, store);
    expect(say("ça ne m'intéresse pas")).toEqual({ kind: 'step', say: "D'accord, je te laisse faire." });
    expect(readLearned('create-apps', store).map(e => e.key)).toEqual([`@open:${SITE}`]);
  });

  it('is never made for an app that is not in a path', () => {
    expect(offerOnOpen('@mnemosyne-plugins/mnemo-atlas', 'fr', T0, store)).toBeNull();
  });
});

describe('the other languages', () => {
  it('walks in English', () => {
    expect(offer([TRIGGER], 'what is Muse for', 'en')).toBe('You know, creating your own apps is easy. Do you want me to explain how?');
    const choose = say('yes please', 'en');
    expect(choose.kind === 'step' && choose.say).toContain('a website, a 3D object, an app of your own or your coding agent, if you code?');
    say('I want a website', 'en');
    expect(say('sure', 'en')).toMatchObject({ act: { app: SITE, at: { locale: 'en', page: 'create-your-own-apps' } } });
  });

  it('walks in Spanish', () => {
    expect(offer([TRIGGER], 'para qué sirve Muse', 'es')).toContain('¿Quieres que te lo explique?');
    say('sí', 'es');
    say('una página web', 'es');
    expect(say('vale', 'es')).toMatchObject({ act: { app: SITE } });
  });
});

// Doc 207 lot 4: Settings › Harness switches a path off, and the person's own paths join.
describe("paths switched off, and the person's own", () => {
  afterEach(() => { localStorage.clear(); setUserTrees({}); });

  it('a path switched off is offered neither after an answer nor on an app opening', () => {
    writePathOn('create-apps', false);
    expect(offer()).toBeNull();
    expect(offerOnOpen(SITE, 'fr', T0, store)).toBeNull();
    writePathOn('create-apps', true);
    expect(offer()).toBe(OFFER);
  });

  it('switched off, it is still listed for the card of what it learned', () => {
    writePathOn('create-apps', false);
    expect(treesFor('fr').map(t => t.guide)).toContain('create-apps');
    expect(liveTreesFor('fr').map(t => t.guide)).not.toContain('create-apps');
  });

  it("the person's own path is walked like a shipped one: its offer on an app opening", () => {
    const shipped = MANUAL_DOORS.fr![0]!;
    const mine = { ...shipped, guide: 'my-evening', title: 'Ma soirée', onOpen: [{ app: MUSE, node: shipped.start }] };
    // The shipped path off, so only the person's own can answer the opening.
    writePathOn('create-apps', false);
    expect(offerOnOpen(MUSE, 'fr', T0, store)).toBeNull();
    setUserTrees({ fr: [mine] });
    expect(treesFor('fr').map(t => t.guide)).toEqual(['create-apps', 'my-evening']);
    expect(offerOnOpen(MUSE, 'fr', T0, store)).not.toBeNull();
  });

  // Verifier pass 07/11: switched off, the path promised to offer again and never did.
  it('« repropose-moi » on a path switched off promises nothing', () => {
    const shipped = MANUAL_DOORS.fr![0]!;
    learn('create-apps', shipped.learns, 'door.refused', MUSE, T0, store);
    writePathOn('create-apps', false);
    expect(againFromSentence('repropose-moi Muse', 'fr', tFr, store)).toBeNull();
    writePathOn('create-apps', true);
    expect(againFromSentence('repropose-moi Muse', 'fr', tFr, store)).not.toBeNull();
  });

  it('a hand-over to a path switched off is not entered', () => {
    const shipped = MANUAL_DOORS.fr![0]!;
    const target = { ...shipped, guide: 'my-target', title: 'Cible', onOpen: undefined, offer: undefined };
    const from = {
      ...shipped, guide: 'my-from', title: 'Départ', offer: undefined,
      onOpen: [{ app: MUSE, node: 'go' }],
      nodes: { go: { ask: 'On y va ?', yes: { guide: 'my-target', say: 'Allons-y.' }, no: { say: 'Bon.' } } },
    };
    writePathOn('create-apps', false);
    writePathOn('my-target', false);
    setUserTrees({ fr: [from as typeof shipped, target as typeof shipped] });
    expect(offerOnOpen(MUSE, 'fr', T0, store)).toBe('On y va ?');
    expect(say('oui')).toEqual({ kind: 'step', say: 'Allons-y.' });
  });
});

// Verifier pass 07/11: each window kept the paths it read at mount; the orb now reads them at every opening.
describe('refreshUserTrees', () => {
  const userPaths = () => window.mnemo.harness.userPaths as unknown as ReturnType<typeof vi.fn>;
  afterEach(() => { setUserTrees({}); userPaths().mockResolvedValue({ success: true, data: { dir: '/d', trees: {}, paths: [], refused: [] } }); });

  it('takes what main reads now, and keeps the last paths when the read fails', async () => {
    const shipped = MANUAL_DOORS.fr![0]!;
    const mine = { ...shipped, guide: 'my-evening', title: 'Ma soirée' };
    userPaths().mockResolvedValueOnce({ success: true, data: { dir: '/d', trees: { fr: [mine] }, paths: [], refused: [] } });
    await refreshUserTrees();
    expect(treesFor('fr').map(t => t.guide)).toContain('my-evening');
    userPaths().mockResolvedValueOnce({ success: false, error: 'EACCES' });
    await refreshUserTrees();
    expect(treesFor('fr').map(t => t.guide)).toContain('my-evening');
    userPaths().mockResolvedValueOnce({ success: true, data: { dir: '/d', trees: {}, paths: [], refused: [] } });
    await refreshUserTrees();
    expect(treesFor('fr').map(t => t.guide)).not.toContain('my-evening');
  });
});
