// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useMorningBriefing (its `deliver` step above all), pinned before it is split
 * (CONVENTIONS §4.3).
 *
 * Each scenario mounts the trigger on a pinned clock with scripted stores,
 * prefs, a scripted due-ness, a recording publisher (card, publish, restatus,
 * retire, Telegram, inbox), a scripted voice and orb, and plays ticks, quiet
 * spells, « Écouter » presses and an unmount. After every step it records the
 * ordered journal: every publisher call with what it was handed, every prefs
 * write, every voice request, every My Day opening, console lines.
 *
 * `MNEMO_WRITE_GOLDEN=1` rewrites the reference; only ever on the unsplit code.
 */
import { describe, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { join } from 'node:path';
import { checkGolden, playTwice, plain } from '../../../testing/goldenKit';

type Answer = unknown | { throws: unknown } | 'hold';

const h = vi.hoisted(() => ({
  j: [] as unknown[][],
  answers: {} as Record<string, unknown[]>,
  held: {} as Record<string, Array<() => void>>,
  agenda: { status: 'ready', data: { events: [] as unknown[] } },
  todo: { status: 'ready', data: { wip: [] } as unknown },
  prefs: { briefingTime: '08:00', briefingTelegram: false, myDayAutoOpen: true } as Record<string, unknown>,
  due: null as null | { day: string; late: boolean },
  briefDay: '2026-12-11',
  orbOpen: [false] as boolean[],
  autoOpen: false,
  given: null as string | null,
}));
const rec = (...e: unknown[]) => { h.j.push(e); };

function answer(channel: string): Promise<unknown> {
  const list = h.answers[channel] ?? [];
  const a = (list.length > 1 ? list.shift() : list[0]) as Answer;
  if (a === 'hold') {
    return new Promise((resolve, reject) => {
      (h.held[channel] ??= []).push(() => {
        const next = (h.answers[`${channel}:released`] ?? ['spoken']).shift() as Answer;
        if (next && typeof next === 'object' && 'throws' in next) reject((next as { throws: unknown }).throws);
        else resolve(next);
      });
    });
  }
  if (a && typeof a === 'object' && 'throws' in a) return Promise.reject((a as { throws: unknown }).throws);
  return Promise.resolve(a);
}

vi.mock('./agendaStore', () => ({ useAgendaStore: () => h.agenda }));
vi.mock('../todo/todoStore', () => ({ readTodoState: () => h.todo, useTodoStore: () => h.todo }));
vi.mock('./dailyPrefs', () => ({
  readDailyPrefs: () => ({ ...h.prefs }),
  readGivenDay: () => h.given,
  readSkippedDay: () => null,
  readMyDayShownDay: () => 'shown-before',
  writeGivenDay: (day: string) => { h.j.push(['writeGivenDay', day]); h.given = day; },
  writeMyDayShownDay: (day: string) => { h.j.push(['writeMyDayShownDay', day]); },
}));
vi.mock('./myDay/myDayModel', () => ({
  autoOpenDue: (setting: unknown, day: string, shown: unknown) => { h.j.push(['autoOpenDue', setting, day, shown]); return h.autoOpen; },
}));
vi.mock('./briefingModel', () => ({
  briefingDue: (now: number, time: unknown, given: unknown, skipped: unknown) => { h.j.push(['briefingDue', now, time, given, skipped]); return h.due; },
  buildBriefing: (input: Record<string, unknown>) => ({
    day: h.briefDay, title: `title@${String(input['now'])}`, sections: [], empty: true,
    seen: { agenda: input['agenda'], todo: input['todo'], mail: input['mail'] ?? null, board: input['agents'] ?? null, lang: input['lang'] },
  }),
  briefingLines: (b: { title: string }) => [`line of ${b.title}`],
  spokenBriefing: (b: { title: string }) => `spoken ${b.title}`,
  telegramBriefing: (b: { title: string }) => `telegram ${b.title}`,
}));
vi.mock('../../../lib/notificationPrefs', () => ({
  orbConversationOpen: () => (h.orbOpen.length > 1 ? h.orbOpen.shift()! : h.orbOpen[0]!),
}));
vi.mock('../../../lib/briefingSpeech', () => ({
  BRIEFING_SPEAK_EVENT: 'test:briefing-speak',
  briefingDayFromEvent: (e: Event) => (e as CustomEvent<string | null>).detail ?? null,
}));
vi.mock('../../../lib/plannerDeepLink', () => ({ openMyDay: () => { h.j.push(['openMyDay']); } }));

import { useMorningBriefing, type BriefingDeps, type BriefingVoice } from './useMorningBriefing';

// ── The script ────────────────────────────────────────────────────────────────
const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}(${Object.values(p).join('|')})` : k);
const DAY = '2026-12-11';

function deps(withMail: boolean): () => Promise<BriefingDeps> {
  return () => {
    rec('deps.load');
    return answer('deps').then(() => ({
      readBoard: () => { rec('readBoard'); return { agents: [], clima: null }; },
      ...(withMail ? { readMail: () => { rec('readMail'); return answer('mail') as Promise<never>; } } : {}),
      card: (b, lines, status, more, now) => { rec('card', b.title, lines, status, more(3), now, plain((b as unknown as { seen: unknown }).seen)); return { status }; },
      publish: (day, card) => { rec('publish', day, card); return (h.answers['publish']!.length > 1 ? h.answers['publish']!.shift() : h.answers['publish']![0]) as never; },
      restatus: (day, card, status) => { rec('restatus', day, card, status); },
      retireOld: (day) => { rec('retireOld', day); },
      telegram: (text) => { rec('telegram', text); return answer('telegram') as Promise<string | null>; },
    }));
  };
}

const voice = (available: boolean): BriefingVoice => ({
  available: () => { rec('voice.available'); return available; },
  speak: (key, text) => { rec('voice.speak', key, text); return answer('speak') as never; },
});

type Step = { label: string; run: () => unknown } | { label: string; unmount: true } | { label: string; rerender: Partial<Opts> };
interface Opts { enabled: boolean; voiceOn: boolean; mail: boolean; quiet: boolean[] | null }
interface Scenario { name: string; opts?: Partial<Opts>; set?: () => void; steps: Step[] }
const S = (label: string, run: () => unknown): Step => ({ label, run });
const release = (channel: string): Step => S(`release ${channel}`, () => { h.held[channel]?.shift()?.(); });
const tick = (ms: number): Step => S(`tick ${ms}`, () => { vi.advanceTimersByTime(ms); });
const UNMOUNT: Step = { label: 'unmount', unmount: true };
const due = (late: boolean): Step => S(`due${late ? ', late' : ''}`, () => { h.due = { day: DAY, late }; });
const listen = (day: string | null): Step => S(`listen ${day}`, () => { window.dispatchEvent(new CustomEvent('test:briefing-speak', { detail: day })); });
const TICK = 30_000;

const SCENARIOS: Scenario[] = [
  { name: 'not due: nothing', steps: [tick(TICK)] },
  { name: 'switched off: nothing', opts: { enabled: false }, set: () => { h.due = { day: DAY, late: false }; }, steps: [tick(TICK)] },
  {
    name: 'on time, with a voice: card, recorded, spoken, never twice',
    set: () => { h.due = { day: DAY, late: false }; },
    steps: [S('given now', () => { h.due = null; }), tick(TICK)],
  },
  {
    name: 'late: proposed, My Day opened at the hour',
    set: () => { h.due = { day: DAY, late: true }; h.autoOpen = true; },
    steps: [],
  },
  {
    name: 'on time with no voice: said unavailable, My Day not due',
    opts: { voiceOn: false },
    set: () => { h.due = { day: DAY, late: false }; h.autoOpen = false; },
    steps: [],
  },
  {
    name: 'on time with no voice, My Day due',
    opts: { voiceOn: false },
    set: () => { h.due = { day: DAY, late: false }; h.autoOpen = true; },
    steps: [],
  },
  {
    name: 'the orb is talking: the voice waits, polled, then reads the briefing as it is now',
    set: () => { h.due = { day: DAY, late: false }; h.orbOpen = [true, true, true, true, false]; },
    steps: [tick(5_000), tick(5_000), tick(5_000), S('a meeting moved', () => { h.briefDay = DAY; }), tick(5_000)],
  },
  {
    name: 'quiet at the hour: first seen on time, delivered when the quiet ends, then quiet holds the voice',
    opts: { quiet: [true, true, false, true, true, false] },
    set: () => { h.due = { day: DAY, late: false }; },
    steps: [tick(TICK), tick(TICK), tick(5_000), tick(5_000)],
  },
  {
    name: 'Telegram: sent, then a refusal',
    set: () => { h.due = { day: DAY, late: false }; h.prefs['briefingTelegram'] = true; h.answers['telegram'] = [null]; },
    steps: [S('another day', () => { h.due = { day: '2026-12-12', late: true }; h.briefDay = '2026-12-12'; h.answers['telegram'] = ['GATEWAY_NOT_RUNNING']; }), tick(TICK)],
  },
  {
    name: 'refused by the board: not recorded, tried again; then dismissed by the person',
    set: () => { h.due = { day: DAY, late: false }; h.answers['publish'] = ['refused', 'dismissed']; },
    steps: [tick(TICK), tick(TICK)],
  },
  {
    name: 'the inbox: read once per day, a failure said as unread, an empty answer',
    opts: { mail: true },
    set: () => {
      h.due = { day: DAY, late: false };
      h.answers['publish'] = ['refused', 'placed'];
      h.answers['mail'] = [{ status: 'ready', count: 2 }];
    },
    steps: [
      tick(TICK),
      S('another day, the inbox throws', () => { h.due = { day: '2026-12-12', late: false }; h.briefDay = '2026-12-12'; h.given = null; h.answers['mail'] = [{ throws: new Error('IMAP') }]; }),
      tick(TICK),
      S('another day, the inbox says nothing', () => { h.due = { day: '2026-12-13', late: false }; h.briefDay = '2026-12-13'; h.answers['mail'] = [null]; }),
      tick(TICK),
      S('another day, the inbox throws raw', () => { h.due = { day: '2026-12-14', late: false }; h.briefDay = '2026-12-14'; h.answers['mail'] = [{ throws: 'raw' }]; }),
      tick(TICK),
    ],
  },
  {
    name: 'stores still loading: held, then given with what is unread',
    set: () => { h.due = { day: DAY, late: false }; h.agenda = { status: 'loading', data: { events: [] } }; h.todo = { status: 'loading', data: null }; },
    steps: [tick(TICK), tick(TICK), tick(TICK), tick(TICK), S('todo absent', () => { h.todo = { status: 'noVault', data: null }; }), tick(TICK)],
  },
  {
    name: 'a store settling re-ticks at once',
    set: () => { h.agenda = { status: 'loading', data: { events: [] } }; },
    steps: [S('due and settled', () => { h.due = { day: DAY, late: false }; h.agenda = { status: 'error', data: { events: [] } }; }), { label: 'rerender', rerender: {} }],
  },
  {
    name: 'the publisher cannot load: said, tried again next tick',
    set: () => { h.due = { day: DAY, late: false }; h.answers['deps'] = [{ throws: new Error('chunk') }, { throws: 'raw' }, {}]; },
    steps: [tick(TICK), tick(TICK)],
  },
  {
    name: 'a tick while a delivery runs is skipped',
    set: () => { h.due = { day: DAY, late: false }; h.answers['speak'] = ['hold']; h.answers['speak:released'] = ['silent']; },
    steps: [tick(TICK), release('speak'), tick(TICK)],
  },
  {
    name: 'Écouter: served, mismatched, no day, no voice; then the automatic reading is not repeated',
    opts: { quiet: [true] },
    set: () => { h.due = { day: DAY, late: false }; },
    steps: [
      listen(null), listen('2026-12-01'), listen(DAY),
      S('quiet ends', () => { /* the next tick sees it */ }),
      { label: 'quiet off', rerender: { quiet: [false] } },
      tick(TICK),
    ],
  },
  {
    name: 'Écouter: no voice, a voice that stays silent, a publisher that fails',
    opts: { voiceOn: false },
    steps: [
      listen(DAY),
      { label: 'a voice', rerender: { voiceOn: true } },
      S('silent next', () => { h.answers['speak'] = ['silent']; }),
      listen(DAY),
      S('publisher fails', () => { h.answers['deps'] = [{ throws: new Error('chunk') }]; }),
      listen(DAY),
      S('publisher fails raw', () => { h.answers['deps'] = [{ throws: 'raw' }]; }),
      listen(DAY),
    ],
  },
  {
    name: 'Écouter while a delivered card is on the board restates it',
    set: () => { h.due = { day: DAY, late: true }; },
    steps: [listen(DAY), S('silent', () => { h.answers['speak'] = ['silent']; }), listen(DAY)],
  },
  {
    name: 'closed while the voice waits for the orb, and while an Écouter is answered',
    set: () => { h.due = { day: DAY, late: false }; h.orbOpen = [true]; h.answers['speak'] = ['hold']; },
    steps: [tick(5_000), listen(DAY), UNMOUNT, tick(5_000), release('speak'), listen(DAY), tick(TICK)],
  },
  {
    name: 'closed while the publisher loads, and while the inbox is read',
    opts: { mail: true },
    set: () => { h.due = { day: DAY, late: false }; h.answers['deps'] = ['hold']; h.answers['deps:released'] = [{}]; h.answers['mail'] = ['hold']; h.answers['mail:released'] = [{ status: 'ready' }]; },
    steps: [release('deps'), UNMOUNT, release('mail')],
  },
  {
    name: 'closed while the publisher loads',
    set: () => { h.due = { day: DAY, late: false }; h.answers['deps'] = ['hold']; h.answers['deps:released'] = [{}]; },
    steps: [UNMOUNT, release('deps')],
  },
  {
    name: 'closed while the voice speaks',
    set: () => { h.due = { day: DAY, late: false }; h.answers['speak'] = ['hold']; h.answers['speak:released'] = ['spoken']; },
    steps: [UNMOUNT, release('speak')],
  },
];

// ── Playing ───────────────────────────────────────────────────────────────────
async function flush(): Promise<void> {
  for (let i = 0; i < 80; i++) await Promise.resolve();
}

async function play(s: Scenario): Promise<unknown> {
  vi.setSystemTime(new Date('2026-12-11T08:01:00'));
  h.j.length = 0;
  h.answers = { deps: [{}], mail: [{ status: 'ready' }], publish: ['placed'], telegram: [null], speak: ['spoken'] };
  h.held = {};
  h.agenda = { status: 'ready', data: { events: [] } };
  h.todo = { status: 'ready', data: { wip: [] } };
  h.prefs = { briefingTime: '08:00', briefingTelegram: false, myDayAutoOpen: true };
  h.due = null;
  h.briefDay = DAY;
  h.orbOpen = [false];
  h.autoOpen = false;
  h.given = null;
  const o: Opts = { enabled: true, voiceOn: true, mail: false, quiet: null, ...s.opts };
  // The quiet script is consumed as it is read: each play gets its own copy.
  if (o.quiet) o.quiet = [...o.quiet];
  s.set?.();
  const loader = deps(o.mail);
  const quietFn = () => { const q = o.quiet!; return q.length > 1 ? q.shift()! : q[0]!; };

  const out: unknown[] = [];
  const hook = renderHook(() => useMorningBriefing({
    enabled: o.enabled, t, lang: 'fr', voice: voice(o.voiceOn), deps: loader, now: () => Date.now(),
    ...(o.quiet ? { quiet: quietFn } : {}),
  }));
  await act(async () => { await flush(); });
  let mounted = true;
  out.push({ step: 'mount', journal: h.j.splice(0) });
  for (const step of s.steps) {
    if ('unmount' in step) {
      hook.unmount();
      mounted = false;
      await act(async () => { await flush(); });
    } else if ('rerender' in step) {
      Object.assign(o, step.rerender);
      if (step.rerender.quiet) o.quiet = [...step.rerender.quiet];
      hook.rerender();
      await act(async () => { await flush(); });
    } else {
      await act(async () => {
        await step.run();
        await flush();
      });
    }
    out.push({ step: step.label, journal: h.j.splice(0) });
  }
  if (mounted) hook.unmount();
  await act(async () => { await flush(); });
  out.push({ step: 'teardown', journal: h.j.splice(0) });
  vi.restoreAllMocks();
  return out;
}

const GOLDEN = join(__dirname, 'useMorningBriefing.useMorningBriefing.deliver.golden.json');

describe('useMorningBriefing, pinned (golden)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-12-11T08:01:00') });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('every scripted morning does exactly what it did before the split', async () => {
    const record = await playTwice(SCENARIOS, async (s) => {
      vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { rec('console.warn', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { rec('console.error', ...a.map(x => (x instanceof Error ? `Error: ${x.message}` : x))); });
      const realSet = window.setInterval.bind(window);
      const realClear = window.clearInterval.bind(window);
      vi.spyOn(window, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => { rec('setInterval', ms); return realSet(fn, ms); }) as typeof window.setInterval);
      vi.spyOn(window, 'clearInterval').mockImplementation(((id?: number) => { rec('clearInterval'); realClear(id); }) as typeof window.clearInterval);
      return play(s);
    });
    checkGolden(GOLDEN, record);
  }, 120_000);
});
