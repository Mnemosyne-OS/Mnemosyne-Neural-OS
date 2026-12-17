// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * orbDrive — the orb plans an app gesture with one model call and runs it
 * through the agents' door (doc 149 §19).
 */
import { describe, it, expect, vi } from 'vitest';
import { appNames, driveOrb, driveScope, driveSystemPrompt, namedApps, parsePlan, readDriveRequest, requestPrompt, DETAIL_TEXT_MAX, GESTURE_TEXT_MAX, DRIVE_TOTAL_MS, MAX_DETAIL_ROUNDS, REPAIR_MIN_MS, type DriveApp, type DriveDeps } from './orbDrive';

const ATLAS: DriveApp = {
  cartridgeId: '@mnemosyne-plugins/mnemo-atlas', name: 'Atlas', open: false,
  guide: 'focus first, rotate LAST.',
  actions: [
    { id: 'focus', summary: 'Show one structure.', effect: 'write', params: { structure: { type: 'string', description: 'A name (heart).' } }, required: ['structure'] },
    { id: 'rotate', summary: 'Turn the camera.', details: 'Stops when the view changes.', effect: 'write', params: { speed: { type: 'string', description: 'How fast.', enum: ['slow', 'normal', 'fast'] } }, required: [] },
    { id: 'render', summary: 'Draw a picture.', effect: 'spend', params: {}, required: [] },
  ],
};
const STUDIO: DriveApp = {
  cartridgeId: '@mnemosyne-plugins/artisan-studio', name: 'Vitrine Studio', open: true,
  actions: [{ id: 'scenes', summary: 'The scenes.', effect: 'read', params: {}, required: [] }],
};
const BOARD: DriveApp = {
  cartridgeId: '@mnemosyne/board', name: 'Mnemosyne board', open: true,
  actions: [{ id: 'windows', summary: 'The windows.', effect: 'read', params: {}, required: [] }],
};
const PLAIN: DriveApp = { cartridgeId: '@x/plain', name: 'Plain', open: false, actions: [] };

function deps(planned: string, over: Partial<DriveDeps> = {}): DriveDeps & { plan: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn> } {
  return {
    list: () => ({ success: true, cartridges: [BOARD, ATLAS, STUDIO, PLAIN] }),
    plan: vi.fn(async () => planned),
    run: vi.fn(async () => ({ ok: true as const, result: {} })),
    ...over,
  } as DriveDeps & { plan: ReturnType<typeof vi.fn>; run: ReturnType<typeof vi.fn> };
}

describe('which apps a sentence names', () => {
  it('an app is called by its short name, and a two-word one by its first word', () => {
    expect(appNames(ATLAS)).toContain('atlas');
    expect(appNames(STUDIO)).toContain('vitrine');
    expect(namedApps('ouvre Atlas et fais tourner le cœur', [ATLAS, STUDIO]).map((a) => a.name)).toEqual(['Atlas']);
    expect(namedApps('montre les scènes de vitrine', [ATLAS, STUDIO]).map((a) => a.name)).toEqual(['Vitrine Studio']);
  });

  it('the app the router recognised wins; built-ins and apps without actions are never named', () => {
    expect(namedApps('fais tourner le cœur', [ATLAS, STUDIO], ATLAS.cartridgeId)).toEqual([ATLAS]);
    expect(namedApps('Mnemosyne, ouvre le board', [BOARD])).toEqual([]);
    expect(namedApps('ouvre plain et range', [PLAIN])).toEqual([]);
  });
});

describe('what the planner is shown (driveScope)', () => {
  const all = [BOARD, ATLAS, STUDIO, PLAIN];
  it('a named app alone; the board joins when the sentence is about it', () => {
    expect(driveScope({ text: 'Atlas, fais tourner le cœur' }, all)).toEqual({ apps: [ATLAS], named: true });
    // Opening or closing a window is the board's (field 2026-10-13: « ferme Atlas et ouvre la vitrine » → NO_STEPS without it).
    expect(driveScope({ text: 'ferme Atlas et ouvre la vitrine' }, all).apps.map((a) => a.cartridgeId)).toContain(BOARD.cartridgeId);
    expect(driveScope({ text: 'ouvre Atlas sur un nouveau bureau' }, all).apps.map((a) => a.cartridgeId)).toEqual([ATLAS.cartridgeId, BOARD.cartridgeId]);
  });

  it('naming no app, the apps open on screen and the board (« fais tourner le cœur » with Atlas open)', () => {
    const open = [BOARD, { ...ATLAS, open: true }, STUDIO, PLAIN];
    expect(driveScope({ text: 'fais tourner le cœur' }, open)).toEqual({ apps: [{ ...ATLAS, open: true }, STUDIO, BOARD], named: false });
  });

  it('nothing named, nothing open, not about the board: no scope; about the board: the board alone', () => {
    const closed = [BOARD, ATLAS, { ...STUDIO, open: false }];
    expect(driveScope({ text: 'fais tourner le cœur' }, closed).apps).toEqual([]);
    expect(driveScope({ text: 'range mon bureau' }, closed).apps).toEqual([BOARD]);
  });

  it('at most three open apps join the scope', () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ ...STUDIO, cartridgeId: `@x/app${i}`, name: `App ${i}` }));
    expect(driveScope({ text: 'fais tourner le cœur' }, [BOARD, ...many]).apps.map((a) => a.cartridgeId)).toEqual(['@x/app0', '@x/app1', '@x/app2', BOARD.cartridgeId]);
  });

  it('the planner is told when no app was named', () => {
    expect(driveSystemPrompt([ATLAS], 'fr', false)).toContain('The person named no app');
    expect(driveSystemPrompt([ATLAS], 'fr', true)).not.toContain('The person named no app');
  });
});

describe('the planner', () => {
  it('sees the guide and the actions it may use, never a spend one', () => {
    const sys = driveSystemPrompt([ATLAS], 'fr');
    expect(sys).toContain('focus first, rotate LAST.');
    expect(sys).toContain('- rotate: Turn the camera. Stops when the view changes. Args: speed (one of slow|normal|fast)');
    expect(sys).not.toContain('render');
    expect(sys).toContain('(fr)');
  });

  it('a plan is read through a code fence, its app by id or by name', () => {
    const p = parsePlan('```json\n{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"heart"}},{"app":"@mnemosyne-plugins/mnemo-atlas","action":"rotate"}],"say":"Le cœur tourne."}\n```', [ATLAS]);
    expect(p).toEqual({ ok: true, say: 'Le cœur tourne.', steps: [
      { cartridgeId: ATLAS.cartridgeId, action: 'focus', args: { structure: 'heart' } },
      { cartridgeId: ATLAS.cartridgeId, action: 'rotate', args: {} },
    ] });
  });

  it('an unknown app or action is a bad plan, and a spend step is refused even when named', () => {
    expect(parsePlan('{"steps":[{"app":"Vitrine","action":"scenes"}]}', [ATLAS])).toMatchObject({ ok: false, error: 'BAD_PLAN' });
    expect(parsePlan('{"steps":[{"app":"Atlas","action":"explode"}]}', [ATLAS])).toMatchObject({ ok: false, error: 'BAD_PLAN' });
    expect(parsePlan('{"steps":[{"app":"Atlas","action":"render"}]}', [ATLAS])).toMatchObject({ ok: false, error: 'SPEND_REFUSED' });
    expect(parsePlan('I would focus the heart.', [ATLAS])).toMatchObject({ ok: false, error: 'BAD_PLAN' });
    const nine = JSON.stringify({ steps: Array.from({ length: 9 }, () => ({ app: 'Atlas', action: 'rotate' })) });
    expect(parsePlan(nine, [ATLAS])).toMatchObject({ ok: false, error: 'BAD_PLAN' });
  });
});

describe('driveOrb', () => {
  it('a sentence that names no drivable app, with none open and nothing about the board, costs nothing', async () => {
    const d = deps('{}', { list: () => ({ success: true, cartridges: [BOARD, ATLAS, { ...STUDIO, open: false }, PLAIN] }) });
    const a = await driveOrb({ text: 'ouvre mes notes et range-les' }, d);
    expect(a).toMatchObject({ ok: false, error: 'NOT_DRIVABLE' });
    expect(d.plan).not.toHaveBeenCalled();
  });

  it('plans once, runs every step in order, and says the planner line', async () => {
    const d = deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"heart"}},{"app":"Atlas","action":"rotate","args":{"speed":"fast"}}],"say":"Le cœur tourne."}');
    const a = await driveOrb({ text: 'ouvre Atlas et fais tourner le cœur', lang: 'fr' }, d);
    expect(d.plan).toHaveBeenCalledTimes(1);
    expect(d.run.mock.calls.map((c) => (c[0] as { action: string }).action)).toEqual(['focus', 'rotate']);
    expect(a).toMatchObject({ ok: true, say: 'Le cœur tourne.', apps: [ATLAS.cartridgeId] });
    expect(a.steps.every((s) => s.ok)).toBe(true);
  });

  it('stops at the first refusal and names it', async () => {
    const run = vi.fn()
      .mockResolvedValueOnce({ ok: false, error: 'NOT_OPEN', detail: 'closed' })
      .mockResolvedValue({ ok: true, result: {} });
    // The repair planner has nothing to offer: the drive ends on the first refusal.
    const plans = ['{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"heart"}},{"app":"Atlas","action":"rotate"}],"say":"ok"}', '{"steps":[],"say":""}'];
    const d = deps('', { run, plan: vi.fn(async () => plans.shift()!) });
    const a = await driveOrb({ text: 'Atlas, le cœur qui tourne' }, d);
    expect(a).toMatchObject({ ok: false, error: 'STEP_REFUSED', detail: 'focus: NOT_OPEN (closed)' });
    expect(run).toHaveBeenCalledTimes(1);
    expect(a.steps).toHaveLength(1);
  });

  it('a closed app starts opening while the planner thinks, and the run waits for it', async () => {
    const order: string[] = [];
    const d = deps('{"steps":[{"app":"Atlas","action":"rotate"}],"say":"ok"}', {
      warm: vi.fn(async () => { order.push('warm'); }),
      plan: vi.fn(async () => { order.push('plan'); return '{"steps":[{"app":"Atlas","action":"rotate"}],"say":"ok"}'; }),
      run: vi.fn(async () => { order.push('run'); return { ok: true as const, result: {} }; }),
    });
    await driveOrb({ text: 'Atlas, tourne' }, d);
    expect(order).toEqual(['warm', 'plan', 'run']);
    // An open app is not opened again.
    const open = deps('{"steps":[{"app":"Vitrine Studio","action":"scenes"}],"say":"ok"}', { warm: vi.fn(async () => {}) });
    await driveOrb({ text: 'montre les scènes de vitrine' }, open);
    expect(open.warm).not.toHaveBeenCalled();
  });

  it('the first step waits for the opening asked during the plan, even when it answers after the plan (no second open racing it)', async () => {
    const order: string[] = [];
    let opened: () => void = () => {};
    const d = deps('{"steps":[{"app":"Atlas","action":"rotate"}],"say":"ok"}', {
      warm: vi.fn(() => new Promise<void>((r) => { opened = () => { order.push('opened'); r(); }; })),
      run: vi.fn(async () => { order.push('run'); return { ok: true as const, result: {} }; }),
    });
    const pending = driveOrb({ text: 'Atlas, tourne' }, d);
    await new Promise((r) => setTimeout(r, 5));
    expect(order).toEqual([]);
    opened();
    await pending;
    expect(order).toEqual(['opened', 'run']);
  });

  it('the whole drive has a budget: each step gets what is left, and past it the drive stops', async () => {
    let t = 0;
    const run = vi.fn(async (_step: unknown, _msLeft: number) => { t += DRIVE_TOTAL_MS / 2 + 1; return { ok: true as const, result: {} }; });
    const d = deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"heart"}},{"app":"Atlas","action":"rotate"},{"app":"Atlas","action":"rotate"}],"say":"ok"}', { run, now: () => t });
    const a = await driveOrb({ text: 'Atlas, le cœur qui tourne' }, d);
    expect(run.mock.calls[0]![1]).toBe(DRIVE_TOTAL_MS);
    expect(run.mock.calls[1]![1]).toBe(DRIVE_TOTAL_MS / 2 - 1);
    expect(run).toHaveBeenCalledTimes(2);
    expect(a).toMatchObject({ ok: false, error: 'TIMEOUT' });
  });

  it('a gesture that worked is remembered, and the same words replay it with no model call', async () => {
    const book = new Map<string, { steps: unknown[]; say: string }>();
    const store = {
      recall: (k: string) => (book.get(k) as { steps: never[]; say: string } | undefined) ?? null,
      remember: vi.fn((k: string, steps: unknown[], say: string) => { book.set(k, { steps, say }); }),
      forget: vi.fn((k: string) => { book.delete(k); }),
    };
    const first = deps('{"steps":[{"app":"Atlas","action":"rotate","args":{"speed":"fast"}}],"say":"Ça tourne."}', store);
    expect(await driveOrb({ text: 'Atlas, tourne vite' }, first)).toMatchObject({ ok: true });
    expect(store.remember).toHaveBeenCalledTimes(1);
    const again = deps('{}', store);
    const a = await driveOrb({ text: 'atlas tourne vite !' }, again);
    expect(a).toMatchObject({ ok: true, replayed: true, say: 'Ça tourne.', planMs: 0 });
    expect(again.plan).not.toHaveBeenCalled();
    expect(again.run.mock.calls[0]![0]).toEqual({ cartridgeId: ATLAS.cartridgeId, action: 'rotate', args: { speed: 'fast' } });
  });

  it('a recipe the apps no longer declare, or that the app refuses, is forgotten', async () => {
    const book = new Map<string, { steps: unknown[]; say: string }>();
    const store = {
      recall: (k: string) => (book.get(k) as { steps: never[]; say: string } | undefined) ?? null,
      remember: vi.fn((k: string, steps: unknown[], say: string) => { book.set(k, { steps, say }); }),
      forget: vi.fn((k: string) => { book.delete(k); }),
    };
    await driveOrb({ text: 'Atlas, tourne' }, deps('{"steps":[{"app":"Atlas","action":"rotate"}],"say":"ok"}', store));
    const [key] = [...book.keys()];
    // An update removed the action: the recipe is dropped and the planner asked again.
    book.set(key!, { steps: [{ cartridgeId: ATLAS.cartridgeId, action: 'explode', args: {} }], say: 'old' });
    const stale = deps('{"steps":[{"app":"Atlas","action":"rotate"}],"say":"new"}', store);
    expect(await driveOrb({ text: 'Atlas, tourne' }, stale)).toMatchObject({ ok: true, say: 'new' });
    expect(stale.plan).toHaveBeenCalledTimes(1);
    expect(store.forget).toHaveBeenCalledWith(key);
    // The app refuses the replay: forgotten, never kept.
    const refused = deps('{}', { ...store, run: vi.fn(async () => ({ ok: false as const, error: 'FAILED' })) });
    expect(await driveOrb({ text: 'Atlas, tourne' }, refused)).toMatchObject({ ok: false, error: 'STEP_REFUSED', replayed: true });
    expect(book.has(key!)).toBe(false);
  });

  it('an app that changes its guide gets the sentence planned again, never the old plan replayed', async () => {
    // Field 2026-10-13: Atlas's guide began to ask for a rotation each time an organ is shown.
    const book = new Map<string, { steps: unknown[]; say: string }>();
    const store = {
      recall: (k: string) => (book.get(k) as { steps: never[]; say: string } | undefined) ?? null,
      remember: vi.fn((k: string, steps: unknown[], say: string) => { book.set(k, { steps, say }); }),
    };
    await driveOrb({ text: 'Atlas, montre le cœur' }, deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"heart"}}],"say":"Voilà."}', store));
    const spun = { ...ATLAS, guide: 'focus first, then rotate LAST, every time.' };
    const after = deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"heart"}},{"app":"Atlas","action":"rotate"}],"say":"Il tourne."}', {
      ...store, list: () => ({ success: true, cartridges: [BOARD, spun, STUDIO, PLAIN] }),
    });
    expect(await driveOrb({ text: 'Atlas, montre le cœur' }, after)).toMatchObject({ ok: true, say: 'Il tourne.' });
    expect(after.plan).toHaveBeenCalledTimes(1);
    expect(after.run.mock.calls.map((c) => (c[0] as { action: string }).action)).toEqual(['focus', 'rotate']);
    // Opening or closing the app is not a change of guide: the recipe still replays.
    const opened = deps('{}', { ...store, list: () => ({ success: true, cartridges: [BOARD, { ...spun, open: true }, STUDIO, PLAIN] }) });
    expect(await driveOrb({ text: 'Atlas, montre le cœur' }, opened)).toMatchObject({ ok: true, replayed: true });
    expect(opened.plan).not.toHaveBeenCalled();
  });

  it('a refused step gets one more planner call, told the refusal, and the repaired gesture is what is remembered', async () => {
    // Field 2026-10-13: « affiche les poumons » → focus « lung » → AMBIGUOUS.
    const book = new Map<string, { steps: unknown[]; say: string }>();
    const store = {
      recall: (k: string) => (book.get(k) as { steps: never[]; say: string } | undefined) ?? null,
      remember: vi.fn((k: string, steps: unknown[], say: string) => { book.set(k, { steps, say }); }),
    };
    const plans = [
      '{"steps":[{"app":"Atlas","action":"rotate","args":{"speed":"slow"}},{"app":"Atlas","action":"focus","args":{"structure":"lung"}}],"say":"Les poumons."}',
      '{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"left lung"}}],"say":"Le poumon gauche."}',
    ];
    const d = deps('', {
      ...store,
      plan: vi.fn(async () => plans.shift()!),
      run: vi.fn(async (s: { action: string; args: Record<string, unknown> }) => (s.action === 'focus' && s.args.structure === 'lung'
        ? { ok: false as const, error: 'FAILED', detail: 'AMBIGUOUS: "lung" names several structures: left lung, right lung' }
        : { ok: true as const, result: {} })),
    });
    const a = await driveOrb({ text: 'Atlas, affiche les poumons' }, d);
    expect(a).toMatchObject({ ok: true, repaired: true, say: 'Le poumon gauche.' });
    const second = d.plan.mock.calls[1]![1] as string;
    expect(second).toContain('AMBIGUOUS: "lung" names several structures: left lung, right lung');
    expect(second).toContain('Already done, do not repeat: rotate {"speed":"slow"}');
    expect(a.steps.map((s) => `${s.action}${s.ok ? '' : '✗'}`)).toEqual(['rotate', 'focus✗', 'focus']);
    // The recipe holds what ran, never the refused step.
    expect([...book.values()][0]!.steps).toEqual([
      { cartridgeId: ATLAS.cartridgeId, action: 'rotate', args: { speed: 'slow' } },
      { cartridgeId: ATLAS.cartridgeId, action: 'focus', args: { structure: 'left lung' } },
    ]);
  });

  it('only one repair: refused again, or nothing to offer, it ends STEP_REFUSED and keeps no recipe', async () => {
    const remember = vi.fn();
    const refuse = vi.fn(async () => ({ ok: false as const, error: 'FAILED', detail: 'AMBIGUOUS' }));
    const twice = deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"lung"}}],"say":"x"}', { run: refuse, remember });
    expect(await driveOrb({ text: 'Atlas, les poumons' }, twice)).toMatchObject({ ok: false, error: 'STEP_REFUSED', repaired: true });
    expect(twice.plan).toHaveBeenCalledTimes(2);
    expect(refuse).toHaveBeenCalledTimes(2);
    const plans = ['{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"lung"}}],"say":"x"}', '{"steps":[],"say":"Je ne sais pas lequel."}'];
    const empty = deps('', { run: refuse, remember, plan: vi.fn(async () => plans.shift()!) });
    expect(await driveOrb({ text: 'Atlas, les poumons' }, empty)).toMatchObject({ ok: false, error: 'STEP_REFUSED' });
    expect(remember).not.toHaveBeenCalled();
  });

  it('the app speaks for itself: a step result `say` is said, never kept in the recipe, and `voice` holds the next sentences', async () => {
    const remember = vi.fn();
    const d = deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"foie"}}],"say":"Le foie."}', {
      remember,
      run: vi.fn(async () => ({ ok: true as const, result: { say: 'Bonne réponse : le foie. Question 2 sur 10.', voice: 'hold' } })),
    });
    const a = await driveOrb({ text: 'Atlas, le foie' }, d);
    expect(a).toMatchObject({ ok: true, say: 'Le foie.', spoken: 'Bonne réponse : le foie. Question 2 sur 10.', voice: { cartridgeId: ATLAS.cartridgeId, hold: true } });
    expect(remember.mock.calls[0]![2]).toBe('Le foie.');
    const released = deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"foie"}}],"say":"x"}', {
      run: vi.fn(async () => ({ ok: true as const, result: { voice: 'release' } })),
    });
    const b = await driveOrb({ text: 'Atlas, le foie' }, released);
    expect(b.voice).toEqual({ cartridgeId: ATLAS.cartridgeId, hold: false });
    expect(b.spoken).toBeUndefined();
  });

  it('a TO_PERSON refusal is said to the person and NEVER repaired: the repair call would pick an answer in their place', async () => {
    const forget = vi.fn();
    const d = deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"cœur"}}],"say":"x"}', {
      forget,
      run: vi.fn(async () => ({ ok: false as const, error: 'FAILED', detail: 'TO_PERSON: Ce n’est pas une des réponses : foie, estomac, rate ou pancréas.' })),
    });
    const a = await driveOrb({ text: 'Atlas, le cœur' }, d);
    expect(a).toMatchObject({ ok: false, error: 'STEP_REFUSED', spoken: 'Ce n’est pas une des réponses : foie, estomac, rate ou pancréas.' });
    expect(a.repaired).toBeUndefined();
    expect(d.plan).toHaveBeenCalledTimes(1);
    expect(forget).not.toHaveBeenCalled();
  });

  it('no repair when the drive has too little time left', async () => {
    let clock = 0;
    const late = deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"lung"}}],"say":"x"}', {
      now: () => clock,
      run: vi.fn(async () => { clock = DRIVE_TOTAL_MS - REPAIR_MIN_MS + 1; return { ok: false as const, error: 'FAILED' }; }),
    });
    expect(await driveOrb({ text: 'Atlas, les poumons' }, late)).toMatchObject({ ok: false, error: 'STEP_REFUSED' });
    expect(late.plan).toHaveBeenCalledTimes(1);
  });

  it('an empty plan is what the app cannot do, said in the planner words; a failed planner runs nothing', async () => {
    const empty = await driveOrb({ text: 'Atlas, commande une pizza' }, deps('{"steps":[],"say":"Atlas ne commande pas de pizza."}'));
    expect(empty).toMatchObject({ ok: false, error: 'NO_STEPS', say: 'Atlas ne commande pas de pizza.' });
    const d = deps('', { plan: vi.fn(async () => { throw new Error('TIMEOUT'); }) });
    expect(await driveOrb({ text: 'Atlas, le cœur' }, d)).toMatchObject({ ok: false, error: 'PLAN_FAILED' });
    expect(d.run).not.toHaveBeenCalled();
  });
});

describe('a gesture missing a required detail asks for it (NEEDS_DETAIL, 2026-10-15)', () => {
  // Field 2026-10-13/15: « crée une nouvelle scène dans Jardin » names no piece → empty plan → NO_STEPS → the chat said « dis Irina… ».
  const NO_STEPS_LINE = '- When these actions cannot do the request, or it is a question or a conversation rather than a gesture on these apps, reply {"steps":[],"say":"<why, in a few words>"}.';
  const ASK_PLAN = '{"steps":[],"ask":"Quelle pièce voulez-vous mettre en scène ?","say":"Il manque la pièce."}';

  it('an empty plan with a question carries it; next to steps the question is dropped; an empty one is no question', () => {
    expect(parsePlan(ASK_PLAN, [ATLAS])).toEqual({ ok: true, steps: [], say: 'Il manque la pièce.', ask: 'Quelle pièce voulez-vous mettre en scène ?' });
    expect(parsePlan('{"steps":[{"app":"Atlas","action":"rotate"}],"ask":"Quelle vitesse ?","say":"Ça tourne."}', [ATLAS])).toEqual({
      ok: true, say: 'Ça tourne.', steps: [{ cartridgeId: ATLAS.cartridgeId, action: 'rotate', args: {} }],
    });
    expect(parsePlan('{"steps":[],"ask":"   ","say":"Non."}', [ATLAS])).toEqual({ ok: true, steps: [], say: 'Non.' });
    expect((parsePlan(JSON.stringify({ steps: [], ask: 'x'.repeat(900) }), [ATLAS]) as { ask: string }).ask).toHaveLength(DETAIL_TEXT_MAX);
  });

  it('the planner is offered to ask, except on a repair and once the rounds are spent; the conversation line stays word for word', () => {
    const offered = driveSystemPrompt([ATLAS], 'fr');
    expect(offered).toContain('"ask":"<one short question for what is missing>"');
    expect(offered).toContain('never guess its value');
    expect(offered).toContain(NO_STEPS_LINE);
    const repair = driveSystemPrompt([ATLAS], 'fr', true, { canAsk: false });
    expect(repair).not.toContain('"ask"');
    expect(repair).toContain(NO_STEPS_LINE);
    expect(offered).not.toContain('the questions you asked');
    expect(driveSystemPrompt([ATLAS], 'fr', true, { followUp: true })).toContain('the questions you asked and the person\'s answers');
  });

  it('the planner asking is NEEDS_DETAIL with its question, never NO_STEPS, and nothing runs', async () => {
    const d = deps(ASK_PLAN);
    const a = await driveOrb({ text: 'crée une nouvelle scène dans Jardin', lang: 'fr' }, d);
    expect(a).toMatchObject({ ok: false, error: 'NEEDS_DETAIL', ask: 'Quelle pièce voulez-vous mettre en scène ?' });
    expect(d.run).not.toHaveBeenCalled();
    // A plain empty plan is still what the apps cannot do.
    expect(await driveOrb({ text: 'Atlas, commande une pizza' }, deps('{"steps":[],"say":"Non."}'))).toMatchObject({ error: 'NO_STEPS' });
    expect((await driveOrb({ text: 'Atlas, commande une pizza' }, deps('{"steps":[],"say":"Non."}'))).ask).toBeUndefined();
  });

  it('the answer comes back with the request: the scope is read on the request, the planner reads both', async () => {
    const d = deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"heart"}}],"say":"Le cœur."}');
    const a = await driveOrb({ text: 'Atlas, montre une structure', answers: [{ ask: 'Laquelle ?', answer: 'le cœur' }] }, d);
    // « le cœur » alone names no app: read on it, the scope would be the open Vitrine and the board.
    expect(a).toMatchObject({ ok: true, apps: [ATLAS.cartridgeId] });
    expect(d.plan.mock.calls[0]![1]).toBe('Request: Atlas, montre une structure\nYou asked: Laquelle ?\nThe person answered: le cœur');
    expect(d.plan.mock.calls[0]![0]).toContain('the questions you asked and the person\'s answers');
  });

  it('a run with answers neither replays nor keeps a recipe: the bare sentence would replay « le vase bleu » with no question', async () => {
    const recall = vi.fn(() => ({ steps: [{ cartridgeId: ATLAS.cartridgeId, action: 'rotate', args: {} }], say: 'old' }));
    const remember = vi.fn();
    const forget = vi.fn();
    const d = deps('{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"heart"}}],"say":"Le cœur."}', { recall, remember, forget });
    const a = await driveOrb({ text: 'Atlas, montre une structure', answers: [{ ask: 'Laquelle ?', answer: 'le cœur' }] }, d);
    expect(a).toMatchObject({ ok: true });
    expect(a.replayed).toBeUndefined();
    expect(recall).not.toHaveBeenCalled();
    expect(remember).not.toHaveBeenCalled();
    expect(forget).not.toHaveBeenCalled();
    expect(d.plan).toHaveBeenCalledTimes(1);
  });

  it('after MAX_DETAIL_ROUNDS answers the planner is not offered to ask, and a question it still writes is NO_STEPS', async () => {
    const answers = Array.from({ length: MAX_DETAIL_ROUNDS }, (_, i) => ({ ask: `Q${i} ?`, answer: `R${i}` }));
    const d = deps(ASK_PLAN);
    const a = await driveOrb({ text: 'Atlas, montre une structure', answers }, d);
    expect(a).toMatchObject({ ok: false, error: 'NO_STEPS' });
    expect(a.ask).toBeUndefined();
    expect(d.plan.mock.calls[0]![0]).not.toContain('"ask"');
    // One answer short of the cap, it may still ask.
    expect(await driveOrb({ text: 'Atlas, montre une structure', answers: answers.slice(1) }, deps(ASK_PLAN))).toMatchObject({ error: 'NEEDS_DETAIL' });
  });

  it('a repair is never offered to ask, carries the answers, and a question it writes ends STEP_REFUSED', async () => {
    const plans = ['{"steps":[{"app":"Atlas","action":"focus","args":{"structure":"lung"}}],"say":"x"}', ASK_PLAN];
    const d = deps('', {
      plan: vi.fn(async () => plans.shift()!),
      run: vi.fn(async () => ({ ok: false as const, error: 'FAILED', detail: 'AMBIGUOUS' })),
    });
    const a = await driveOrb({ text: 'Atlas, montre une structure', answers: [{ ask: 'Laquelle ?', answer: 'les poumons' }] }, d);
    expect(a).toMatchObject({ ok: false, error: 'STEP_REFUSED' });
    expect(d.plan.mock.calls[1]![0]).not.toContain('"ask"');
    expect(d.plan.mock.calls[1]![1]).toContain('You asked: Laquelle ?\nThe person answered: les poumons');
  });

  it('what the window sends is read bounded: incomplete pairs dropped, at most MAX_DETAIL_ROUNDS, unknown fields never copied', () => {
    expect(readDriveRequest({ text: '  ' })).toBeNull();
    expect(readDriveRequest({ text: 'crée une scène', lang: 'fr-FR', appId: 'x', simulated: true, extra: 1 })).toEqual({ text: 'crée une scène', lang: 'fr-FR', appId: 'x' });
    const r = readDriveRequest({
      text: 'crée une scène',
      answers: [{ ask: ' Quelle pièce ? ', answer: ' le vase bleu ' }, { ask: 'Q', answer: '' }, 'x', { ask: 'Q2', answer: 'y'.repeat(900) }, { ask: 'Q3', answer: 'c' }, { ask: 'Q4', answer: 'd' }],
    });
    expect(r?.answers).toHaveLength(MAX_DETAIL_ROUNDS);
    expect(r?.answers?.[0]).toEqual({ ask: 'Quelle pièce ?', answer: 'le vase bleu' });
    expect(r?.answers?.[1]!.answer).toHaveLength(DETAIL_TEXT_MAX);
    expect(readDriveRequest({ text: 'a', answers: 'le vase' })).toEqual({ text: 'a' });
  });
});

describe('the To-do, the Agenda and Notes join the scope on the words of their domain (2026-10-13)', () => {
  const builtin = (cartridgeId: string, name: string): DriveApp => ({
    cartridgeId, name, open: true,
    actions: [{ id: 'add', summary: 'Add.', effect: 'write', params: {}, required: [] }],
  });
  const TODO = builtin('@mnemosyne/todo', 'To-do');
  const AGENDA = builtin('@mnemosyne/agenda', 'Agenda');
  const NOTES = builtin('@mnemosyne/notes', 'Notes');
  const all = [BOARD, ATLAS, TODO, AGENDA, NOTES];
  const ids = (text: string, apps = all, appId?: string) => driveScope({ text, ...(appId ? { appId } : {}) }, apps).apps.map((a) => a.cartridgeId);

  it('with nothing open, a sentence about a task, an appointment or a note reaches its built-in (and the board)', () => {
    expect(ids('ajoute du pain à ma liste de courses')).toEqual([TODO.cartridgeId, BOARD.cartridgeId]);
    expect(ids('mets un rendez-vous chez le dentiste jeudi à 15 h')).toEqual([AGENDA.cartridgeId, BOARD.cartridgeId]);
    expect(ids('déplace le dentiste à vendredi')).toEqual([AGENDA.cartridgeId, BOARD.cartridgeId]);
    // « Atlas » here is what is looked for, and it names a cartridge: the orb's router hands the Notes id with it.
    expect(ids('cherche Atlas dans mes notes', all, NOTES.cartridgeId)).toEqual([NOTES.cartridgeId]);
    expect(ids('ouvre ma note sur Lyon')).toEqual([NOTES.cartridgeId, BOARD.cartridgeId]);
    expect(ids('coche acheter du pain')).toEqual([TODO.cartridgeId, BOARD.cartridgeId]);
  });

  it('their window being served is not « open on screen »: a sentence about none of them does not bring them in', () => {
    expect(ids('fais tourner le cœur')).toEqual([]);
  });

  it('beside an open cartridge, the built-in the words name joins it', () => {
    const open = [BOARD, { ...ATLAS, open: true }, TODO, AGENDA, NOTES];
    expect(ids('ajoute une tâche réviser le foie', open)).toEqual([ATLAS.cartridgeId, TODO.cartridgeId, BOARD.cartridgeId]);
  });

  it('the router\'s own id takes a built-in; a sentence never names one, and a named cartridge keeps the scope to itself', () => {
    expect(namedApps('ouvre ma note sur Lyon', all, NOTES.cartridgeId)).toEqual([NOTES]);
    expect(namedApps('Mnemosyne, ouvre le board', all, BOARD.cartridgeId)).toEqual([]);
    expect(namedApps('ouvre les notes', all)).toEqual([]);
    expect(ids('Atlas, ajoute le foie à ma liste de révision')).toEqual([ATLAS.cartridgeId]);
  });
});

describe('a correction of the gesture done just before, and the defaults (doc 168 §12.7)', () => {
  const AGENDA: DriveApp = {
    cartridgeId: '@mnemosyne/agenda', name: 'Agenda', open: true,
    actions: [
      { id: 'add', summary: 'Put an appointment.', effect: 'write', params: { title: { type: 'string', description: 'What.' }, day: { type: 'string', description: 'When.' }, time: { type: 'string', description: 'At.' } }, required: ['title'] },
      { id: 'move', summary: 'Move one.', effect: 'write', params: { event: { type: 'string', description: 'Which.' }, day: { type: 'string', description: 'When.' }, time: { type: 'string', description: 'At.' } }, required: ['event'] },
      { id: 'showDay', summary: 'Show a day.', effect: 'write', params: { day: { type: 'string', description: 'When.' } }, required: ['day'] },
    ],
  };
  const CORRECTS = { cartridgeId: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste', time: '10h' }, wrote: { title: 'dentiste', start: '2026-10-29T09:00:00.000Z' }, by: ['move'] };
  const agendaDeps = (planned: string, over: Partial<DriveDeps> = {}) => deps(planned, { list: () => ({ success: true, cartridges: [BOARD, AGENDA] }), ...over });
  const plan = (steps: unknown[]) => JSON.stringify({ steps, say: 'ok' });

  it('what the window sends is read bounded: the gesture with its correcting actions, the defaults with at least one value; the rest never copied', () => {
    const req = readDriveRequest({
      text: 'non, vendredi', appId: AGENDA.cartridgeId,
      corrects: { ...CORRECTS, args: { ...CORRECTS.args, nested: { a: 1 }, long: 'x'.repeat(500) }, extra: 1 },
      defaults: [{ cartridgeId: AGENDA.cartridgeId, action: 'add', args: { day: '2026-10-29', junk: null } }, { cartridgeId: AGENDA.cartridgeId, action: 'add', args: {} }],
    });
    expect(req?.corrects).toEqual({ ...CORRECTS, args: { title: 'dentiste', time: '10h', long: 'x'.repeat(GESTURE_TEXT_MAX) } });
    expect(req?.defaults).toEqual([{ cartridgeId: AGENDA.cartridgeId, action: 'add', args: { day: '2026-10-29' } }]);
    // No correcting action, or no action: a correction nothing may correct is not one.
    expect(readDriveRequest({ text: 'x', corrects: { ...CORRECTS, by: [] } })).not.toHaveProperty('corrects');
    expect(readDriveRequest({ text: 'x', corrects: { cartridgeId: 'a', action: '', by: ['move'] } })).not.toHaveProperty('corrects');
    expect(readDriveRequest({ text: 'x' })).not.toHaveProperty('defaults');
  });

  it('the planner is told it corrects a gesture, with the actions allowed, and the prompt carries the gesture as it ran', () => {
    const system = driveSystemPrompt([AGENDA], 'fr', true, { correction: CORRECTS });
    expect(system).toContain('CORRECTS the gesture done just before');
    expect(system).toContain('"move" only');
    expect(system).toContain('Never "add" again');
    expect(driveSystemPrompt([AGENDA], 'fr', true)).not.toContain('CORRECTS the gesture');
    expect(requestPrompt('non, vendredi', [], CORRECTS)).toBe(`Request: non, vendredi\nThe gesture done just before: app ${AGENDA.cartridgeId}, action add {"title":"dentiste","time":"10h"} → the app wrote {"title":"dentiste","start":"2026-10-29T09:00:00.000Z"}`);
    expect(requestPrompt('non, vendredi')).toBe('Request: non, vendredi');
  });

  it('a correction runs the move the planner writes; a second add, or another app, is BAD_PLAN and nothing runs', async () => {
    const ok = agendaDeps(plan([{ app: AGENDA.cartridgeId, action: 'move', args: { event: 'dentiste', day: 'vendredi' } }]));
    const r = await driveOrb({ text: 'non, je t\'ai dit pour vendredi', appId: AGENDA.cartridgeId, corrects: CORRECTS }, ok);
    expect(r.ok).toBe(true);
    expect(ok.run).toHaveBeenCalledTimes(1);
    expect(ok.run.mock.calls[0]![0]).toEqual({ cartridgeId: AGENDA.cartridgeId, action: 'move', args: { event: 'dentiste', day: 'vendredi' } });
    expect(ok.plan.mock.calls[0]![0]).toContain('CORRECTS the gesture done just before');
    expect(ok.plan.mock.calls[0]![1]).toContain('The gesture done just before: app @mnemosyne/agenda, action add');
    const twice = agendaDeps(plan([{ app: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste', day: 'vendredi' } }]));
    const r2 = await driveOrb({ text: 'non, vendredi', appId: AGENDA.cartridgeId, corrects: CORRECTS }, twice);
    expect(r2).toMatchObject({ ok: false, error: 'BAD_PLAN' });
    expect(r2.detail).toContain('may only move');
    expect(twice.run).not.toHaveBeenCalled();
    const elsewhere = agendaDeps(plan([{ app: BOARD.cartridgeId, action: 'windows', args: {} }]));
    expect(await driveOrb({ text: 'non, vendredi', appId: AGENDA.cartridgeId, corrects: CORRECTS }, elsewhere)).toMatchObject({ ok: false, error: 'BAD_PLAN' });
    expect(elsewhere.run).not.toHaveBeenCalled();
  });

  it('a correction neither replays nor keeps a recipe: « non, vendredi » remembered would move whatever was written next time', async () => {
    const recall = vi.fn(() => ({ steps: [{ cartridgeId: AGENDA.cartridgeId, action: 'move', args: { event: 'coiffeur', day: 'lundi' } }], say: 'old' }));
    const remember = vi.fn();
    const d = agendaDeps(plan([{ app: AGENDA.cartridgeId, action: 'move', args: { event: 'dentiste', day: 'vendredi' } }]), { recall, remember });
    const r = await driveOrb({ text: 'non, vendredi', appId: AGENDA.cartridgeId, corrects: CORRECTS }, d);
    expect(r.ok).toBe(true);
    expect(recall).not.toHaveBeenCalled();
    expect(remember).not.toHaveBeenCalled();
    expect(d.run.mock.calls[0]![0].args).toEqual({ event: 'dentiste', day: 'vendredi' });
  });

  it('a default fills the argument a plan leaves out, never one it holds, only for its action, and the journal says so', async () => {
    const defaults = [{ cartridgeId: AGENDA.cartridgeId, action: 'add', args: { day: '2026-10-29' } }];
    const empty = agendaDeps(plan([{ app: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste', time: '10h', day: '' } }]));
    const r = await driveOrb({ text: 'rajoute un rendez-vous pour 10h, le dentiste', appId: AGENDA.cartridgeId, defaults }, empty);
    expect(r.ok).toBe(true);
    expect(empty.run.mock.calls[0]![0].args).toEqual({ title: 'dentiste', time: '10h', day: '2026-10-29' });
    expect(r.detail).toBe('defaults applied: add.day=2026-10-29');
    const said = agendaDeps(plan([{ app: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste', time: '10h', day: 'demain' } }]));
    const r2 = await driveOrb({ text: 'rajoute un rendez-vous demain à 10h, le dentiste', appId: AGENDA.cartridgeId, defaults }, said);
    expect(said.run.mock.calls[0]![0].args.day).toBe('demain');
    expect(r2.detail).toBeUndefined();
    const show = agendaDeps(plan([{ app: AGENDA.cartridgeId, action: 'showDay', args: { day: 'lundi' } }]));
    await driveOrb({ text: 'montre lundi', appId: AGENDA.cartridgeId, defaults }, show);
    expect(show.run.mock.calls[0]![0].args).toEqual({ day: 'lundi' });
  });

  it('a replayed recipe takes the default too, without the recipe book\'s own arguments being written into', async () => {
    const book = { steps: [{ cartridgeId: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste', time: '10h' } }], say: 'ok' };
    const d = agendaDeps('never read', { recall: () => book });
    const r = await driveOrb({ text: 'rajoute un rendez-vous pour 10h, le dentiste', appId: AGENDA.cartridgeId, defaults: [{ cartridgeId: AGENDA.cartridgeId, action: 'add', args: { day: '2026-10-29' } }] }, d);
    expect(r).toMatchObject({ ok: true, replayed: true });
    expect(d.plan).not.toHaveBeenCalled();
    expect(d.run.mock.calls[0]![0].args).toEqual({ title: 'dentiste', time: '10h', day: '2026-10-29' });
    expect(book.steps[0]!.args).toEqual({ title: 'dentiste', time: '10h' });
  });

  it('each step that ran reports what it ran with and what the app wrote (say and voice left out); a refused step reports no out', async () => {
    const d = agendaDeps(plan([{ app: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste', time: '10h' } }, { app: AGENDA.cartridgeId, action: 'showDay', args: { day: 'jeudi' } }]), {
      run: vi.fn(async (step: { action: string }) => step.action === 'add'
        ? { ok: true as const, result: { title: 'dentiste', start: '2026-10-29T09:00:00.000Z', allDay: false, say: 'Dentiste ajouté.', voice: 'release', events: [{ x: 1 }] } }
        : { ok: false as const, error: 'BAD_DAY', detail: 'TO_PERSON: pas ce jour-là' }),
    });
    const r = await driveOrb({ text: 'x', appId: AGENDA.cartridgeId }, d);
    expect(r.steps[0]).toMatchObject({ action: 'add', ok: true, args: { title: 'dentiste', time: '10h' }, out: { title: 'dentiste', start: '2026-10-29T09:00:00.000Z', allDay: false } });
    expect(r.steps[0]!.out).not.toHaveProperty('say');
    expect(r.steps[0]!.out).not.toHaveProperty('voice');
    expect(r.steps[0]!.out).not.toHaveProperty('events');
    expect(r.steps[1]).toMatchObject({ action: 'showDay', ok: false, args: { day: 'jeudi' } });
    expect(r.steps[1]).not.toHaveProperty('out');
  });

  it('a run that took a default keeps no recipe: the bare sentence would replay this turn\'s day next week', async () => {
    const defaults = [{ cartridgeId: AGENDA.cartridgeId, action: 'add', args: { day: '2026-10-29' } }];
    const planned = plan([{ app: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste', time: '10h' } }]);
    const filled = agendaDeps(planned, { remember: vi.fn() });
    expect((await driveOrb({ text: 'rajoute un rendez-vous pour 10h, le dentiste', appId: AGENDA.cartridgeId, defaults }, filled)).ok).toBe(true);
    expect(filled.remember).not.toHaveBeenCalled();
    // The same words with no context: remembered, and without a day.
    const bare = agendaDeps(planned, { remember: vi.fn() });
    await driveOrb({ text: 'rajoute un rendez-vous pour 10h, le dentiste', appId: AGENDA.cartridgeId }, bare);
    expect(bare.remember).toHaveBeenCalledTimes(1);
    expect((bare.remember as ReturnType<typeof vi.fn>).mock.calls[0]![1]).toEqual([{ cartridgeId: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste', time: '10h' } }]);
    // A default the plan did not need (the day was said) changes nothing: the recipe is kept.
    const said = agendaDeps(plan([{ app: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste', time: '10h', day: 'demain' } }]), { remember: vi.fn() });
    await driveOrb({ text: 'rajoute un rendez-vous demain à 10h, le dentiste', appId: AGENDA.cartridgeId, defaults }, said);
    expect(said.remember).toHaveBeenCalledTimes(1);
    // A replayed recipe that took a default is not saved again with it.
    const book = { steps: [{ cartridgeId: AGENDA.cartridgeId, action: 'add', args: { title: 'dentiste', time: '10h' } }], say: 'ok' };
    const replayed = agendaDeps('never read', { recall: () => book, remember: vi.fn() });
    await driveOrb({ text: 'rajoute un rendez-vous pour 10h, le dentiste', appId: AGENDA.cartridgeId, defaults }, replayed);
    expect(replayed.remember).not.toHaveBeenCalled();
  });
});
