// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SummaryPanel.test — the note before the filing, and the two numbers.
 *
 * 🚨 What is pinned here is mostly what the screen REFUSES to say: it does not
 * offer a vault before the note exists, it does not report an unpriced job as
 * free, and it does not hand somebody else's spending over as the price of a
 * summary.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import SummaryPanel from './SummaryPanel';
import { readDraft, saveDraft } from './summaryStore';
import type { ThreadTurn } from './transcriptModel';

const turn = (chars: number, i = 0): ThreadTurn => ({
  track: 'solo', startMs: i * 1_000, endMs: i * 1_000 + 900, text: 'x'.repeat(chars),
});

const said = (track: ThreadTurn['track'], text: string, i = 0): ThreadTurn => ({
  track, startMs: i * 1_000, endMs: i * 1_000 + 900, text,
});

const LABELS = { me: 'You', them: 'Them', solo: 'Audio' };

/** Every prompt the panel sent, system and user together. */
function prompts(): string[] {
  return infer.mock.calls.map((c) => {
    const req = c[0] as { prompt?: string; systemPrompt?: string };
    return `${req.systemPrompt ?? ''}\n${req.prompt ?? ''}`;
  });
}

function log(entries: unknown[]) {
  return {
    success: true,
    data: {
      entries,
      summary: { calls: 0, tokensIn: 0, tokensOut: 0, knownCostUsd: 0, unpricedCalls: 0 },
      sponsoredToday: { spentUsdMicro: 0, pricedCalls: 0, sponsoredCalls: 0 },
      rates: {},
    },
  };
}

/** 🪤 Typed. An untyped `vi.fn()` returns `unknown`, and assigning it to a
 *  bridge that promises a Promise is a `tsc` error vitest never sees — it
 *  transpiles per file, so the suite stays green while the build goes red. */
let infer: ReturnType<typeof vi.fn<(...args: [unknown]) => Promise<unknown>>>;
beforeEach(() => {
  vi.clearAllMocks();
  // 🪤 The storage mock is one object for the whole run: a draft left by the
  // test above is a draft this one silently starts from.
  window.localStorage.clear();
  infer = vi.fn<(...args: [unknown]) => Promise<unknown>>()
    .mockResolvedValue({ success: true, text: '# Note\n\nWhat was said.' });
  window.mnemo.model.infer = infer;
  window.mnemo.model.getCallLog = vi.fn().mockResolvedValue(log([]));
  window.mnemo.capture.destinations = vi.fn().mockResolvedValue({
    success: true, data: { vaults: [{ workspaceId: 'w1', name: 'NOTES', extensions: ['md'] }] },
  });
  window.mnemo.capture.toVault = vi.fn().mockResolvedValue({ success: true });
});
afterEach(cleanup);

const show = (turns: ThreadTurn[], sessionId = 'sess-1') =>
  render(
    <SummaryPanel
      sessionId={sessionId} turns={turns} labels={LABELS} title="Standup" onBack={vi.fn()}
    />,
  );

describe('before anything is spent', () => {
  it('says how many calls it will make and labels the rest an estimate', async () => {
    show(Array.from({ length: 30 }, (_, i) => turn(1_000, i)));
    const plan = await screen.findByTestId('summary-plan');
    expect(plan.textContent).toMatch(/estimate/i);
    expect(plan.textContent).toMatch(/30 turns/);
    // 🚨 The number of calls is a property of the cut, not a surprise that
    // arrives with the bill.
    expect(plan.textContent).toMatch(/\d+ calls/);
    expect(infer).not.toHaveBeenCalled();
  });

  it('does not offer a vault before there is anything to file', async () => {
    show([turn(500)]);
    await screen.findByTestId('summary-plan');
    expect(screen.queryByTestId('summary-file')).toBeNull();
    expect(window.mnemo.capture.destinations).not.toHaveBeenCalled();
  });
});

describe('running it', () => {
  it('summarises a short thread in ONE call, with no reduce', async () => {
    show([turn(500), turn(400)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    // A second call to summarise a single summary is spending for a ritual.
    expect(infer).toHaveBeenCalledTimes(1);
  });

  it('cuts a long one and pays for the reduce pass too', async () => {
    show(Array.from({ length: 20 }, (_, i) => turn(1_000, i)));
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    expect(infer.mock.calls.length).toBeGreaterThan(2);
  });

  it('sends no memory into the prompt', async () => {
    // A summary of THIS conversation, not of what the vaults think about it.
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    expect(infer.mock.calls[0]![0]).toMatchObject({ disableRAG: true, stream: false });
  });

  it('says what failed instead of showing an empty note', async () => {
    infer.mockResolvedValue({ success: false, error: 'NO_MODEL' });
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    const err = await screen.findByTestId('summary-error');
    expect(err.textContent).toContain('NO_MODEL');
    expect(screen.queryByTestId('summary-note')).toBeNull();
    // And the plan is back, so it can be tried again.
    expect(screen.getByTestId('summary-run')).toBeTruthy();
  });

  it('a pass refused for want of credit shows the packs under the failure, read off errorCode; a retry that works takes them away', async () => {
    infer.mockResolvedValueOnce({ success: false, error: 'No Mnemosyne account.', errorCode: 'no_account' });
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    // The line still says what main said; the packs come from the code.
    expect((await screen.findByTestId('summary-error')).textContent).toContain('No Mnemosyne account.');
    expect(screen.getByTestId('summary-credit-packs')).toBeTruthy();
    fireEvent.click(screen.getByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    expect(screen.queryByTestId('summary-credit-packs')).toBeNull();
  });

  it('another refusal shows the failure alone', async () => {
    infer.mockResolvedValueOnce({ success: false, error: 'Key refused.', errorCode: 'CLOUD_AUTH_FAILED' });
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-error');
    expect(screen.queryByTestId('summary-credit-packs')).toBeNull();
  });
});

describe('what it cost', () => {
  /** Inside the window: the job stamps its start when the button is pressed,
   *  which is after these fixtures are built. */
  const inWindow = () => Date.now() + 5_000;

  async function runWith(entries: unknown[]) {
    window.mnemo.model.getCallLog = vi.fn().mockResolvedValue(log(entries));
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    return screen.findByTestId('summary-cost');
  }

  it('reports a priced call as money', async () => {
    const cost = await runWith([{ ts: inWindow(), route: 'byok', costUsd: 0.012 }]);
    await waitFor(() => expect(cost.textContent).toMatch(/0\.0120/));
  });

  it('never reports an unpriced job as free', async () => {
    // 🎭 The ordinary answer on a local model: "none of them priced", not "$0".
    const cost = await runWith([{ ts: inWindow(), route: 'local', costUsd: null }]);
    await waitFor(() => expect(cost.textContent).toMatch(/none of them priced/i));
    expect(cost.textContent).not.toMatch(/\$0/);
  });

  it('says AT LEAST when part of the window had no price', async () => {
    const now = inWindow();
    const cost = await runWith([
      { ts: now, route: 'byok', costUsd: 0.01 },
      { ts: now, route: 'sponsored', costUsd: null },
    ]);
    await waitFor(() => expect(cost.textContent).toMatch(/at least/i));
  });

  it('disowns calls it did not make', async () => {
    // 🚨 The window is time, and time is shared: somebody can ask the chat
    // something while a summary runs.
    const now = inWindow();
    const cost = await runWith([
      { ts: now, route: 'byok', costUsd: 0.01 },
      { ts: now, route: 'byok', costUsd: 5 },
      { ts: now, route: 'byok', costUsd: 5 },
    ]);
    await waitFor(() => expect(cost.textContent).toMatch(/not this summary/i));
  });

  it('says the journal was unreadable rather than showing nothing', async () => {
    window.mnemo.model.getCallLog = vi.fn().mockResolvedValue({ success: false, error: 'EACCES' });
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    const cost = await screen.findByTestId('summary-cost');
    await waitFor(() => expect(cost.textContent).toMatch(/could not be read/i));
  });
});

describe('filing it', () => {
  it('asks where only once the note is there, and writes it as markdown', async () => {
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    const select = await screen.findByLabelText(/pick a vault/i);
    fireEvent.change(select, { target: { value: 'w1' } });
    fireEvent.click(screen.getByTestId('summary-file-go'));
    await waitFor(() => expect(window.mnemo.capture.toVault).toHaveBeenCalled());
    const req = (window.mnemo.capture.toVault as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    expect(req).toMatchObject({ workspaceId: 'w1' });
    expect(req.items[0].suggestedName).toBe('Standup.md');
    expect(req.items[0].mime).toBe('text/markdown');
    // 🪤 `btoa` alone throws on any accented character; the note goes through
    // a UTF-8 encoder first.
    expect(typeof req.items[0].bytesBase64).toBe('string');
  });

  it('writes real UTF-8, not whatever latin1 made of it', async () => {
    // 🪤 The trap is not a crash. `btoa('é')` succeeds and produces the WRONG
    // byte; only characters above U+00FF throw. So this note carries both: an
    // accent that would be silently corrupted, and a dash that would throw.
    const NOTE = '# Réunion — 中文\n\nDécisions prises à Noël.';
    infer.mockResolvedValue({ success: true, text: NOTE });
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    fireEvent.change(await screen.findByLabelText(/pick a vault/i), { target: { value: 'w1' } });
    fireEvent.click(screen.getByTestId('summary-file-go'));
    await waitFor(() => expect(window.mnemo.capture.toVault).toHaveBeenCalled());
    const req = (window.mnemo.capture.toVault as ReturnType<typeof vi.fn>).mock.calls[0]![0];
    const bytes = Uint8Array.from(atob(req.items[0].bytesBase64), c => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe(NOTE);
  });

  it('files a note it read back from an earlier run, without summarising again', async () => {
    saveDraft('sess-1', { note: '# Earlier\n\nWhat was decided.', noteAt: Date.now() - 60_000 });
    show([turn(500)]);
    await screen.findByTestId('summary-note');
    fireEvent.change(await screen.findByLabelText(/pick a vault/i), { target: { value: 'w1' } });
    fireEvent.click(screen.getByTestId('summary-file-go'));
    await waitFor(() => expect(window.mnemo.capture.toVault).toHaveBeenCalled());
    expect(infer).not.toHaveBeenCalled();
  });

  it('says there is nowhere to put it rather than offering an empty list', async () => {
    window.mnemo.capture.destinations = vi.fn()
      .mockResolvedValue({ success: true, data: { vaults: [] } });
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    expect(await screen.findByText(/no vault on this machine/i)).toBeTruthy();
    expect(screen.queryByTestId('summary-file-go')).toBeNull();
  });
});

describe('who said what', () => {
  /**
   * 🚨 The measurement this whole block exists for: handed lines with no
   * speaker on them, a model named one of the speakers "Sarah" — a name nobody
   * had said, in a note that reads as a record of who said what.
   */
  it('hands the model every line with its speaker on it', async () => {
    show([said('me', 'On décale à jeudi ?', 0), said('them', 'Jeudi me va.', 1)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    const sent = prompts()[0]!;
    expect(sent).toContain('You: On décale à jeudi ?');
    expect(sent).toContain('Them: Jeudi me va.');
    // And it is told those labels are the only names there are.
    expect(sent).toMatch(/never write a personal name/i);
  });

  it('marks the voiceprint verdicts it has, and stays quiet about the one it has not', async () => {
    show([
      { ...said('solo', 'C est moi.', 0), speaker: 'owner' },
      { ...said('solo', 'Et moi.', 1), speaker: 'other' },
      // 🎭 `near` is neither verdict: the score landed in the band below the
      // floor, and printing it would turn "we could not tell" into a name.
      { ...said('solo', 'Peut-être moi.', 2), speaker: 'near' },
    ]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    const sent = prompts()[0]!;
    expect(sent).toContain('Audio (your enrolled voice): C est moi.');
    expect(sent).toContain('Audio (another voice): Et moi.');
    expect(sent).toContain('Audio: Peut-être moi.');
  });

  it('says whose voices it is about to hand over, before anything is spent', async () => {
    show([said('me', 'Salut', 0), said('them', 'Salut', 1)]);
    const line = await screen.findByTestId('summary-speakers');
    expect(line.textContent).toContain('You');
    expect(line.textContent).toContain('Them');
    expect(infer).not.toHaveBeenCalled();
  });

  it('tells the model an echoed line is not a second person', async () => {
    show([
      said('them', 'Tu tiens à m aider ?', 0),
      { ...said('me', 'Tu tiens à m aider ?', 1), echo: true },
    ]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    const sent = prompts()[0]!;
    expect(sent).toContain('You [echo]: Tu tiens à m aider ?');
    expect(sent).toMatch(/coming back through the microphone/i);
  });

  it('asks for the same document whether the conversation was short or long', async () => {
    // 🚨 A short thread used to go to the model with the STRETCH prompt and
    // come back as loose bullets with no title and nobody named.
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    expect(infer).toHaveBeenCalledTimes(1);
    expect(prompts()[0]!).toMatch(/naming who took part/i);
  });
});

describe('the background somebody types', () => {
  it('reaches every call, fenced as background rather than as speech', async () => {
    show(Array.from({ length: 20 }, (_, i) => turn(1_000, i)));
    fireEvent.change(await screen.findByTestId('summary-context'), {
      target: { value: 'Appel client. Moi et Léa de la compta.' },
    });
    fireEvent.click(screen.getByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    expect(prompts().length).toBeGreaterThan(2);
    for (const sent of prompts()) {
      expect(sent).toContain('Appel client. Moi et Léa de la compta.');
      expect(sent).toMatch(/NOT something that was said/);
    }
  });

  it('sends no context block at all when nobody wrote one', async () => {
    // 🎭 An empty fence is a prompt telling the model there is background and
    // then showing it none.
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    expect(prompts()[0]!).not.toContain('CONTEXT.');
  });

  it('counts it in the estimate once per call, because that is what it costs', async () => {
    show(Array.from({ length: 20 }, (_, i) => turn(1_000, i)));
    const plan = await screen.findByTestId('summary-plan');
    const chars = () => Number(plan.textContent!.match(/(\d+) characters/)![1]);
    const calls = Number(plan.textContent!.match(/(\d+) calls/)![1]);
    expect(calls).toBeGreaterThan(1);
    const before = chars();
    fireEvent.change(screen.getByTestId('summary-context'), { target: { value: 'x'.repeat(100) } });
    expect(chars()).toBe(before + 100 * calls);
  });

  it('leaves nothing behind for a recording nobody typed anything about', async () => {
    show([turn(500)], 'sess-quiet');
    await screen.findByTestId('summary-plan');
    await new Promise(r => setTimeout(r, 600));
    expect(readDraft('sess-quiet')).toBeNull();
  });

  it('keeps it for this recording, and hands it to no other', async () => {
    show([turn(500)], 'sess-A');
    fireEvent.change(await screen.findByTestId('summary-context'), { target: { value: 'Point équipe' } });
    await waitFor(() => expect(readDraft('sess-A')?.context).toBe('Point équipe'));
    cleanup();

    show([turn(500)], 'sess-B');
    expect((await screen.findByTestId('summary-context') as HTMLTextAreaElement).value).toBe('');
    cleanup();

    show([turn(500)], 'sess-A');
    await waitFor(() =>
      expect((screen.getByTestId('summary-context') as HTMLTextAreaElement).value)
        .toBe('Point équipe'));
  });
});

describe('leaving the page and coming back', () => {
  it('still has the note, and has not paid for it twice', async () => {
    // Field report: "le résumé disparaît". Going back to check a sentence in
    // the transcript is the first thing anybody does with a summary of a
    // conversation they were in.
    infer.mockResolvedValue({ success: true, text: '# Réunion\n\nCe qui a été décidé.' });
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    cleanup();

    show([turn(500)]);
    const note = await screen.findByTestId('summary-note');
    expect(note.textContent).toContain('Ce qui a été décidé.');
    expect(infer).toHaveBeenCalledTimes(1);
  });

  it('dates a note it read back, and claims no price for it', async () => {
    // 🎭 The cost belongs to a RUN. A restored note has no figure — and saying
    // "the journal could not be read" would be inventing a failure.
    saveDraft('sess-1', { note: '# Earlier', noteAt: Date.parse('2026-09-16T09:30:00Z') });
    show([turn(500)]);
    await screen.findByTestId('summary-note');
    expect(screen.getByTestId('summary-restored').textContent).toMatch(/16/);
    expect(screen.queryByTestId('summary-cost')).toBeNull();
  });

  it('says the note is not being kept when storage refuses it', async () => {
    // 🚨 The one promise the person cannot check for themselves.
    const setItem = vi.spyOn(window.localStorage, 'setItem')
      .mockImplementation(() => { throw new Error('QuotaExceededError'); });
    try {
      show([turn(500)]);
      fireEvent.click(await screen.findByTestId('summary-run'));
      await screen.findByTestId('summary-note');
      expect(await screen.findByTestId('summary-draft-lost')).toBeTruthy();
    } finally {
      setItem.mockRestore();
    }
  });

  it('does not say that when storage took it', async () => {
    show([turn(500)]);
    fireEvent.click(await screen.findByTestId('summary-run'));
    await screen.findByTestId('summary-note');
    expect(screen.queryByTestId('summary-draft-lost')).toBeNull();
  });
});

describe('the page it is read on', () => {
  it('scrolls', async () => {
    // A note is several screens of text in a window 380 px wide, and the part
    // that ran off the bottom was the part saying what was decided.
    // ⚠️ Read off the style, not off a layout: jsdom lays nothing out.
    show([turn(500)]);
    const page = await screen.findByTestId('summary-scroll');
    expect(page.style.overflowY).toBe('auto');
    expect(page.style.minHeight).toBe('0px');
    expect(page.style.flex).toContain('1');
  });
});
