// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The filing of « Je rentre des cours » (doc 164 §5, lot 2), driven like a
 * person would: the course folder picked, subjects known or new, the files
 * filed under one receipt, the receipt read, and the undo pressed. Main is the
 * in-memory stand-in of test/scenarioCourse; the rules of the move itself are
 * tested against real files in main/ipc/scenarioFilingHandlers.test.ts.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockMnemo } from '../../../../../test/setup';
import { seedCourse, COURSE_ROOT, WORKSPACE } from '../../../../../test/scenarioCourse';
import ScenarioPanel from './ScenarioPanel';
import { builtinScenario, BACK_FROM_CLASS_ID } from '../../../lib/scenarios/builtinScenarios';
import type { Scenario } from '../../../lib/scenarios/scenarioModel';

const scenario = builtinScenario(BACK_FROM_CLASS_ID) as Scenario;
const originalSelect = mockMnemo.dialog.selectFile;
const originalOpen = mockMnemo.dialog.openInOS;

function picks(...paths: string[]) {
  const fn = vi.fn();
  for (const p of paths) fn.mockResolvedValueOnce(p);
  mockMnemo.dialog.selectFile = fn;
}

async function toPlan(user: ReturnType<typeof userEvent.setup>, files: number, subjects: string) {
  for (let i = 0; i < files; i++) await user.click(screen.getByRole('button', { name: 'Add a file' }));
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await user.type(screen.getByRole('textbox'), subjects);
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findAllByTestId('scenario-plan-row');
}

const validate = () => screen.getByRole('button', { name: 'Approve the plan' }) as HTMLButtonElement;

let course: ReturnType<typeof seedCourse>;
afterEach(() => {
  course.restore();
  mockMnemo.dialog.selectFile = originalSelect;
  mockMnemo.dialog.openInOS = originalOpen;
});

describe('the course folder', () => {
  // A first evening: no folder picked, and no COURS yet whose subject folders would name one.
  beforeEach(() => {
    course = seedCourse({ root: null });
    mockMnemo.vault.scanTree = vi.fn().mockResolvedValue({ success: true, nodes: [] });
  });

  it('a root never picked is read from the folder her subject folders share', async () => {
    mockMnemo.vault.scanTree = course.tree;
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    expect(await screen.findByText(`Filed into: ${COURSE_ROOT}`)).toBeTruthy();
  });

  it('🚨 no folder yet: the plan cannot be approved until she picks one, and the pick is kept by main', async () => {
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    course.answerDialog('E:\\Mes cours');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    expect(await screen.findByText('Each subject gets its own folder here, read by memory.')).toBeTruthy();
    expect(validate().disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Choose my course folder' }));
    expect(await screen.findByText('Filed into: E:\\Mes cours')).toBeTruthy();
    // Main opens the dialog (its answer is the only root setRoot keeps), never the renderer's own.
    expect(course.filing).toHaveBeenCalledWith(expect.objectContaining({ op: 'pickRoot' }));
    expect(course.filing).toHaveBeenCalledWith({ op: 'setRoot', path: 'E:\\Mes cours' });
    expect(validate().disabled).toBe(false);
  });

  it('🚨 a folder inside the memory\'s own folder is refused, and nothing is saved', async () => {
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    course.answerDialog(`${WORKSPACE}\\cours`);
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(await screen.findByRole('button', { name: 'Choose my course folder' }));
    expect((await screen.findByTestId('scenario-root-refused')).textContent).toContain('inside the memory folder');
    expect(course.filing).not.toHaveBeenCalledWith(expect.objectContaining({ op: 'setRoot' }));
    expect(validate().disabled).toBe(true);
  });

  it('🚨 a folder another vault already reads is refused, the vault named', async () => {
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    mockMnemo.vault.scanTree = vi.fn().mockResolvedValue({
      success: true,
      nodes: [{ manifest: { id: 'notes', displayName: 'NOTES', absolutePath: `${WORKSPACE}\\notes`, docWatchTargets: [{ path: 'C:\\Users\\a\\Documents', enabled: true }] }, children: [] }],
    });
    course.answerDialog('C:\\Users\\a\\Documents\\Cours');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(await screen.findByRole('button', { name: 'Choose my course folder' }));
    expect((await screen.findByTestId('scenario-root-refused')).textContent).toContain('« NOTES »');
  });

  it('a plan where nothing is placed needs no folder, and moves nothing', async () => {
    const user = userEvent.setup();
    picks('C:\\dl\\IMG_0042.jpg');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    expect(validate().disabled).toBe(false);
    await user.click(validate());
    expect(await screen.findByText('Nothing to file: every file stayed where it was.')).toBeTruthy();
    expect(course.moves).toEqual([]);
  });
});

describe('what the panel cannot do, said', () => {
  it('🎭 vaults that cannot be read: said, and nothing can be approved (never « no COURS yet »)', async () => {
    course = seedCourse();
    mockMnemo.vault.scanTree = vi.fn().mockResolvedValue({ success: false, nodes: [], error: 'engine down' });
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    expect(await screen.findByText('Could not read your vaults: engine down')).toBeTruthy();
    expect(validate().disabled).toBe(true);
  });

  it('vaults that cannot be read do not stop a plan where nothing is placed: it ends, nothing filed', async () => {
    course = seedCourse();
    mockMnemo.vault.scanTree = vi.fn().mockResolvedValue({ success: false, nodes: [], error: 'engine down' });
    const user = userEvent.setup();
    picks('C:\\dl\\IMG_0042.jpg');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(validate());
    expect(await screen.findByText('Nothing to file: every file stayed where it was.')).toBeTruthy();
    expect(screen.queryByTestId('scenario-unrunnable')).toBeNull();
  });

  it('🎭 an unreadable receipts file: said, and nothing can be approved', async () => {
    course = seedCourse({ readable: false });
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    expect(await screen.findByText('The receipts file cannot be read: nothing will be moved.')).toBeTruthy();
    expect(validate().disabled).toBe(true);
  });
});

describe('her subjects', () => {
  beforeEach(() => { course = seedCourse(); });

  it('the subjects she already has are one press away at the question', async () => {
    const user = userEvent.setup();
    picks('C:\\dl\\a.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Add a file' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(await screen.findByRole('button', { name: '+ Stats' }));
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Stats');
    // Already in her answer: no longer offered.
    expect(screen.queryByRole('button', { name: '+ Stats' })).toBeNull();
  });

  it('the plan says which subjects are new, created at approval', async () => {
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats, chimie');
    expect(await screen.findByText('New subjects, created when you approve: chimie')).toBeTruthy();
  });
});

describe('the receipt', () => {
  beforeEach(() => { course = seedCourse(); });

  it('names every file left in place with its reason, and an unchecked OneDrive probe', async () => {
    course.filing.mockImplementation(async (req: { op: string; files?: string[] }) => (req.op === 'move'
      ? { success: true, data: { receiptId: 'r1', moved: [], left: [{ path: req.files![0]!, reason: 'cloud' }], cloud: 'unchecked' } }
      : { success: true, data: { readable: true, courseRoot: COURSE_ROOT, courseRootGone: false, receipts: [] } }));
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(validate());
    const left = await screen.findByTestId('scenario-filed-left');
    expect(left.textContent).toContain('Cours de stats.pdf · online-only file (OneDrive), left in place');
    // Nothing moved: nothing to undo, and no word about an unchecked probe on zero moves.
    expect(screen.queryByRole('button', { name: 'Undo the filing' })).toBeNull();
  });

  it('🚨 the undo puts the evening back, says how it went, and is not offered twice', async () => {
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    course.filing.mockImplementation(async (req: { op: string; files?: string[]; destDir?: string; receiptId?: string | null }) => {
      if (req.op === 'move') return { success: true, data: { receiptId: 'r7', moved: req.files!.map(f => ({ from: f, to: `${req.destDir}\\x.pdf` })), left: [], cloud: 'checked' } };
      if (req.op === 'undo') return { success: true, data: { back: [{ from: 'x', to: 'C:\\dl\\Cours de stats_1.pdf', renamed: true, forgotten: 1 }], gone: [], failed: [], complete: true } };
      return { success: true, data: { readable: true, courseRoot: COURSE_ROOT, courseRootGone: false, receipts: [] } };
    });
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(validate());
    await user.click(await screen.findByRole('button', { name: 'Undo the filing' }));
    // The undo goes by the receipt id the panel chose and sent with the move.
    const sent = (course.filing.mock.calls.find(c => (c[0] as { op: string }).op === 'move')![0] as { receiptId: string }).receiptId;
    expect(course.filing).toHaveBeenCalledWith({ op: 'undo', receiptId: sent });
    const line = await screen.findByTestId('scenario-undone');
    expect(line.textContent).toContain('Back in place: 1 · gone since: 0 · blocked: 0');
    expect(line.textContent).toContain('Put back under another name (the place was taken): 1');
    // A COMPLETE undo offers no second press, under either name.
    expect(screen.queryByRole('button', { name: 'Undo the filing' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try the undo again' })).toBeNull();
  });

  it('a partial undo offers a second try; a refused one is said', async () => {
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    let undoCalls = 0;
    course.filing.mockImplementation(async (req: { op: string; files?: string[]; destDir?: string }) => {
      if (req.op === 'move') return { success: true, data: { receiptId: 'r1', moved: req.files!.map(f => ({ from: f, to: `${req.destDir}\\x.pdf` })), left: [], cloud: 'checked' } };
      if (req.op === 'undo') {
        undoCalls += 1;
        return undoCalls === 1
          ? { success: true, data: { back: [], gone: [], failed: [{ path: 'x', error: 'EBUSY' }], complete: false } }
          : { success: false, error: 'RECEIPTS_UNREADABLE' };
      }
      return { success: true, data: { readable: true, courseRoot: COURSE_ROOT, courseRootGone: false, receipts: [] } };
    });
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(validate());
    await user.click(await screen.findByRole('button', { name: 'Undo the filing' }));
    await user.click(await screen.findByRole('button', { name: 'Try the undo again' }));
    // A code she can act on is said in words.
    expect(await screen.findByText('The undo failed: The receipts file cannot be read: nothing will be moved.')).toBeTruthy();
  });

  it('🚨 opens the course folder through main (dialog:openInOS refuses every folder)', async () => {
    const open = vi.fn().mockResolvedValue({ success: true });
    mockMnemo.dialog.openInOS = open;
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(validate());
    await user.click(await screen.findByRole('button', { name: 'Open the folder' }));
    expect(course.filing).toHaveBeenCalledWith({ op: 'openRoot', path: COURSE_ROOT });
    expect(open).not.toHaveBeenCalled();
  });

  it('a folder that would not open is said', async () => {
    course.filing.mockImplementation(async (req: { op: string; files?: string[]; destDir?: string }) => {
      if (req.op === 'move') return { success: true, data: { receiptId: 'x-receipt', moved: req.files!.map(f => ({ from: f, to: `${req.destDir}\\x.pdf` })), left: [], cloud: 'checked' } };
      if (req.op === 'openRoot') return { success: false, error: 'OPEN_FAILED: no application' };
      return { success: true, data: { readable: true, courseRoot: COURSE_ROOT, courseRootGone: false } };
    });
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(validate());
    await user.click(await screen.findByRole('button', { name: 'Open the folder' }));
    expect(await screen.findByText('The folder could not be opened: OPEN_FAILED: no application')).toBeTruthy();
  });

  it('🎭 says what is filed but out of memory, the image rule, an unchecked OneDrive probe, and a memory not cleaned', async () => {
    course.filing.mockImplementation(async (req: { op: string; files?: string[]; destDir?: string }) => {
      if (req.op === 'move') {
        return {
          success: true,
          data: {
            receiptId: 'x-receipt',
            moved: req.files!.map(f => ({ from: f, to: `${req.destDir}\\${f.split('\\').pop()}` })),
            left: [], cloud: 'unchecked',
          },
        };
      }
      if (req.op === 'undo') return { success: true, data: { back: [{ from: 'a', to: 'b', renamed: false, forgotten: null }], gone: [], failed: [], complete: true } };
      return { success: true, data: { readable: true, courseRoot: COURSE_ROOT, courseRootGone: false } };
    });
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.rtf', 'C:\\dl\\stats tableau.png');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 2, 'stats');
    await user.click(validate());
    expect((await screen.findByTestId('scenario-filed-not-read')).textContent).toContain('Cours de stats.rtf');
    expect(screen.getByText('Images enter memory only while image memory is on (Settings › Images).')).toBeTruthy();
    expect(screen.getByText('OneDrive files could not be checked before the move.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo the filing' }));
    expect((await screen.findByTestId('scenario-undone')).textContent).toContain('Subject memory not cleaned (vault not open): 1');
  });
});

describe('stopping the filing', () => {
  beforeEach(() => { course = seedCourse(); });

  function holdFirstMove() {
    let release: () => void = () => {};
    const calls: string[] = [];
    course.filing.mockImplementation(async (req: { op: string; files?: string[]; destDir?: string; receiptId?: string | null }) => {
      if (req.op !== 'move') return { success: true, data: { readable: true, courseRoot: COURSE_ROOT, courseRootGone: false, receipts: [] } };
      calls.push(req.destDir!);
      const answer = { success: true, data: { receiptId: 'r1', moved: req.files!.map(f => ({ from: f, to: `${req.destDir}\\x.pdf` })), left: [], cloud: 'checked' } };
      if (calls.length === 1) await new Promise<void>((r) => { release = r; });
      return answer;
    });
    return { calls, release: () => release() };
  }

  it('🚨 stop is heard between two batches: the next subject never moves, and the receipt says stopped', async () => {
    const held = holdFirstMove();
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf', 'C:\\dl\\Cours de chimie.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 2, 'stats, chimie');
    await user.click(validate());
    await screen.findByTestId('scenario-filing');
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    // Where it is: k/n and the subject being filed.
    expect(screen.getByTestId('scenario-filing').textContent).toContain('Filing 0/2 · stats');
    await user.click(screen.getByRole('button', { name: 'Stop after this batch' }));
    expect((screen.getByRole('button', { name: 'Stopping after this batch…' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { held.release(); });
    const card = await screen.findByTestId('scenario-filed');
    expect(within(card).getByText('Filing stopped: the rest stayed where it was.')).toBeTruthy();
    expect(held.calls).toHaveLength(1);
  });

  it('🚨 closing the panel mid-filing moves nothing more', async () => {
    const held = holdFirstMove();
    const user = userEvent.setup();
    picks('C:\\dl\\Cours de stats.pdf', 'C:\\dl\\Cours de chimie.pdf');
    const { unmount } = render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 2, 'stats, chimie');
    await user.click(validate());
    await screen.findByTestId('scenario-filing');
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    unmount();
    await act(async () => { held.release(); await new Promise((r) => { setTimeout(r, 20); }); });
    expect(held.calls).toHaveLength(1);
  });
});

describe('the fixes of the lot 2a check', () => {
  beforeEach(() => { course = seedCourse(); });

  it('vaults that could not be read offer a retry, and the retry reads them again', async () => {
    const tree = course.tree;
    mockMnemo.vault.scanTree = vi.fn()
      .mockResolvedValueOnce({ success: false, nodes: [], error: 'engine down' })
      .mockImplementation((...a: unknown[]) => tree(...a));
    const user = userEvent.setup();
    picks('C:\dl\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(`Filed into: ${COURSE_ROOT}`)).toBeTruthy();
    expect(validate().disabled).toBe(false);
  });

  it('🚨 a chunk past its deadline keeps the undo offered; an undo that finds nothing says so', async () => {
    course.filing.mockImplementation(async (req: { op: string }) => {
      if (req.op === 'move') throw new Error('scenario.filing.move timed out');
      if (req.op === 'undo') return { success: false, error: 'UNKNOWN_RECEIPT' };
      return { success: true, data: { readable: true, courseRoot: COURSE_ROOT, courseRootGone: false } };
    });
    const user = userEvent.setup();
    picks('C:\dl\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(validate());
    expect((await screen.findByTestId('scenario-filed-left')).textContent).toContain('outcome unknown');
    await user.click(screen.getByRole('button', { name: 'Undo the filing' }));
    expect(await screen.findByTestId('scenario-undo-nothing')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo the filing' })).toBeNull();
  });

  it('a refusal she can act on is said in words', async () => {
    course.filing.mockImplementation(async (req: { op: string; files?: string[] }) => (req.op === 'move'
      ? { success: true, data: { receiptId: 'x-receipt', moved: [], left: [{ path: req.files![0]!, reason: 'failed', error: 'DEST_NOT_WATCHED' }], cloud: 'checked' } }
      : { success: true, data: { readable: true, courseRoot: COURSE_ROOT, courseRootGone: false } }));
    const user = userEvent.setup();
    picks('C:\dl\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario} onClose={vi.fn()} />);
    await toPlan(user, 1, 'stats');
    await user.click(validate());
    expect((await screen.findByTestId('scenario-filed-left')).textContent).toContain('(memory does not read that folder)');
  });

  it('a scenario that files nothing never reads the vault tree', async () => {
    const scan = vi.fn().mockResolvedValue({ success: true, nodes: [] });
    mockMnemo.vault.scanTree = scan;
    const planOnly = {
      id: 'plan-only', name: { text: 'Plan only' },
      steps: scenario.steps.filter(s => s.kind !== 'job'),
    } as Scenario;
    render(<ScenarioPanel scenario={planOnly} onClose={vi.fn()} />);
    await act(async () => { await new Promise((r) => { setTimeout(r, 20); }); });
    expect(scan).not.toHaveBeenCalled();
  });
});
