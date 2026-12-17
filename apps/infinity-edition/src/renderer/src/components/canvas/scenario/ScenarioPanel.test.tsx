// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The written face of « Back from class », driven like a person would: files
 * picked, subjects typed, plan read, corrected and approved. The rules live in
 * lib/scenarios (tested there); what is asserted here is the SEAM: that the
 * panel hands the right things to them and reads the extractor only where the
 * measured rule says to (doc 164 §12.1).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockMnemo } from '../../../../../test/setup';
import { seedCourse } from '../../../../../test/scenarioCourse';
import ScenarioPanel from './ScenarioPanel';
import { builtinScenario, BACK_FROM_CLASS_ID } from '../../../lib/scenarios/builtinScenarios';
import { normalizeScenario, type Scenario } from '../../../lib/scenarios/scenarioModel';
import { defaultRoutineDeps, runStep, STEP_SETTLE_MS } from '../../../lib/routineRun';
import { withDeadlineCode, withIpcTimeout } from '../../../lib/ipcTimeout';
import { submitPlan } from '../../../lib/scenarios/scenarioRun';
import { EXTRACT_TIMEOUT_MS } from '../../../lib/scenarios/scenarioFiles';

// The routine executor reaches the real board; here it answers what each test says.
vi.mock('../../../lib/routineRun', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/routineRun')>();
  return { ...actual, runStep: vi.fn(), defaultRoutineDeps: vi.fn().mockResolvedValue({}) };
});
// The deadlines, watched as they pass through (the real ones run).
vi.mock('../../../lib/ipcTimeout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/ipcTimeout')>();
  return { ...actual, withIpcTimeout: vi.fn(actual.withIpcTimeout), withDeadlineCode: vi.fn(actual.withDeadlineCode) };
});
// The run's own refusal of a plan cannot come from the screen; one test forces it.
vi.mock('../../../lib/scenarios/scenarioRun', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/scenarios/scenarioRun')>();
  return { ...actual, submitPlan: vi.fn(actual.submitPlan) };
});

const scenario = builtinScenario(BACK_FROM_CLASS_ID);
/** A scenario that opens a window first, then runs the student's steps. */
const withRoutineStep = normalizeScenario({
  id: 'open-then-drop',
  name: { text: 'Open then drop' },
  steps: [
    { kind: 'open', target: 'notes', label: 'Notes' },
    { kind: 'drop', accept: ['pdf'] },
  ],
}) as Scenario;
const originalSelect = mockMnemo.dialog.selectFile;
const originalExtract = mockMnemo.conversation.extractDocument;

function picks(...paths: Array<string | null>) {
  const fn = vi.fn();
  for (const p of paths) fn.mockResolvedValueOnce(p);
  mockMnemo.dialog.selectFile = fn;
  return fn;
}

async function pickAll(user: ReturnType<typeof userEvent.setup>, n: number) {
  for (let i = 0; i < n; i++) {
    await user.click(screen.getByRole('button', { name: 'Add a file' }));
  }
}

async function toPlan(user: ReturnType<typeof userEvent.setup>, subjects: string) {
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await user.type(screen.getByRole('textbox'), subjects);
  await user.click(screen.getByRole('button', { name: 'Continue' }));
}

describe('ScenarioPanel', () => {
  // A machine with a COURS vault and a course root: the plan can be validated and filed.
  let course: ReturnType<typeof seedCourse>;
  beforeEach(() => {
    if (!scenario) throw new Error('the shipped scenario failed its parser');
    course = seedCourse();
  });
  afterEach(() => {
    mockMnemo.dialog.selectFile = originalSelect;
    mockMnemo.conversation.extractDocument = originalExtract;
    course.restore();
  });

  it('runs drop → ask → plan → approved → filed, reading only the file whose name says nothing', async () => {
    const user = userEvent.setup();
    picks('C:\\cours\\Cours de stats.pdf', 'C:\\cours\\liste examen.pdf');
    const extract = vi.fn().mockResolvedValue({ success: true, data: { name: 'x', ext: 'pdf', text: 'Droit : sujets possibles. Droit, droit.', truncated: false } });
    mockMnemo.conversation.extractDocument = extract;
    render(<ScenarioPanel scenario={scenario!} onClose={vi.fn()} />);

    await pickAll(user, 2);
    await toPlan(user, 'stats et droit');

    const rows = await screen.findAllByTestId('scenario-plan-row');
    expect(rows).toHaveLength(2);
    // The name decided the first one: its text was never asked for.
    expect(extract).toHaveBeenCalledTimes(1);
    expect(extract).toHaveBeenCalledWith('C:\\cours\\liste examen.pdf', { full: true });
    expect(within(rows[0]!).getByRole('button', { name: /stats/ }).getAttribute('aria-pressed')).toBe('true');
    expect(within(rows[0]!).getByText('by its name')).toBeTruthy();
    expect(within(rows[1]!).getByRole('button', { name: /droit/ }).getAttribute('aria-pressed')).toBe('true');
    expect(within(rows[1]!).getByText('by its text')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Approve the plan' }));
    expect(await screen.findByText('Files filed')).toBeTruthy();
    expect(screen.getByText('Filed: 2 · left in place: 0 · not placed: 0')).toBeTruthy();
    // Stats already had its folder; « droit » became a sub-vault of COURS.
    expect(course.create).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'droit', parentId: 'cours' }));
    expect(course.moves.map(m => m.destDir.replace(/\\\d{4}-\d{2}-\d{2}$/, ''))).toEqual(['D:\\Cours\\Stats', 'D:\\Cours\\droit']);
    // One receipt for the evening: the id the panel chose, sent with every chunk.
    expect(course.moves[0]!.receiptId).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(course.moves[1]!.receiptId).toBe(course.moves[0]!.receiptId);
  });

  it('🎭 a type the step does not take stays on screen as refused, and never reaches the plan', async () => {
    const user = userEvent.setup();
    picks('C:\\cours\\schemas.zip', 'C:\\cours\\Cours de stats.pdf');
    render(<ScenarioPanel scenario={scenario!} onClose={vi.fn()} />);
    await pickAll(user, 2);
    expect(within(screen.getByTestId('scenario-refused')).getByText(/schemas\.zip · file type not supported/)).toBeTruthy();
    await toPlan(user, 'stats');
    expect(await screen.findAllByTestId('scenario-plan-row')).toHaveLength(1);
  });

  it('nothing picked, no topic typed: the step waits', async () => {
    const user = userEvent.setup();
    picks(null);
    render(<ScenarioPanel scenario={scenario!} onClose={vi.fn()} />);
    await pickAll(user, 1);
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a file that could not be read says so, and she places it by hand', async () => {
    const user = userEvent.setup();
    picks('C:\\cours\\notes.pdf');
    mockMnemo.conversation.extractDocument = vi.fn().mockResolvedValue({ success: false, error: 'broken pdf' });
    render(<ScenarioPanel scenario={scenario!} onClose={vi.fn()} />);
    await pickAll(user, 1);
    await toPlan(user, 'stats');
    const [row] = await screen.findAllByTestId('scenario-plan-row');
    expect(within(row!).getByText('could not read')).toBeTruthy();
    await user.click(within(row!).getByRole('button', { name: 'stats' }));
    expect(within(row!).getByText('by you')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Approve the plan' }));
    expect(await screen.findByText('Filed: 1 · left in place: 0 · not placed: 0')).toBeTruthy();
  });

  it('🚨 stopping the reading leaves the files after the one in flight unread, and says it', async () => {
    const user = userEvent.setup();
    picks('C:\\cours\\a.pdf', 'C:\\cours\\b.pdf');
    let release: (v: unknown) => void = () => {};
    mockMnemo.conversation.extractDocument = vi.fn().mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    render(<ScenarioPanel scenario={scenario!} onClose={vi.fn()} />);
    await pickAll(user, 2);
    await toPlan(user, 'stats');
    await screen.findByTestId('scenario-reading');
    await user.click(screen.getByRole('button', { name: 'Stop reading' }));
    await act(async () => { release({ success: true, data: { name: 'a', ext: 'pdf', text: 'rien', truncated: false } }); });
    const rows = await screen.findAllByTestId('scenario-plan-row');
    expect(within(rows[0]!).getByText('no subject found')).toBeTruthy();
    expect(within(rows[1]!).getByText('reading stopped')).toBeTruthy();
    expect(mockMnemo.conversation.extractDocument).toHaveBeenCalledTimes(1);
  });

  it('🎭 a document the extractor cannot read (.pptx) is placed by its name only, never « could not read »', async () => {
    const user = userEvent.setup();
    picks('C:\\cours\\slides semaine 3.pptx');
    const extract = vi.fn();
    mockMnemo.conversation.extractDocument = extract;
    render(<ScenarioPanel scenario={scenario!} onClose={vi.fn()} />);
    await pickAll(user, 1);
    await toPlan(user, 'stats');
    const [row] = await screen.findAllByTestId('scenario-plan-row');
    expect(within(row!).getByText('no readable text')).toBeTruthy();
    expect(extract).not.toHaveBeenCalled();
  });

  it('a reading that throws (a deadline passed) leaves the file unplaced as « could not read »', async () => {
    const user = userEvent.setup();
    picks('C:\\cours\\notes.pdf');
    vi.mocked(withIpcTimeout).mockClear();
    mockMnemo.conversation.extractDocument = vi.fn().mockRejectedValue(new Error('scenario.extractDocument timed out'));
    render(<ScenarioPanel scenario={scenario!} onClose={vi.fn()} />);
    await pickAll(user, 1);
    await toPlan(user, 'stats');
    const [row] = await screen.findAllByTestId('scenario-plan-row');
    expect(within(row!).getByText('could not read')).toBeTruthy();
    // Rule 9, per file: the measured deadline, never the 15 s default (a scanned PDF goes through OCR).
    expect(withIpcTimeout).toHaveBeenCalledWith(expect.anything(), 'scenario.extractDocument', EXTRACT_TIMEOUT_MS);
  });

  it('the stop button says it heard the press while the file in flight finishes', async () => {
    const user = userEvent.setup();
    picks('C:\\cours\\a.pdf');
    let release: (v: unknown) => void = () => {};
    mockMnemo.conversation.extractDocument = vi.fn().mockImplementation(() => new Promise((resolve) => { release = resolve; }));
    render(<ScenarioPanel scenario={scenario!} onClose={vi.fn()} />);
    await pickAll(user, 1);
    await toPlan(user, 'stats');
    await screen.findByTestId('scenario-reading');
    await user.click(screen.getByRole('button', { name: 'Stop reading' }));
    const stopping = screen.getByRole('button', { name: 'Stopping after this file…' }) as HTMLButtonElement;
    expect(stopping.disabled).toBe(true);
    await act(async () => { release({ success: true, data: { name: 'a', ext: 'pdf', text: 'rien', truncated: false } }); });
    expect(await screen.findAllByTestId('scenario-plan-row')).toHaveLength(1);
  });

  it('🚨 a routine step that refuses stops the scenario there, named with its step and its code', async () => {
    vi.mocked(runStep).mockResolvedValueOnce({ ok: false, code: 'NO_WINDOW' });
    render(<ScenarioPanel scenario={withRoutineStep} onClose={vi.fn()} />);
    const stopped = await screen.findByTestId('scenario-stopped');
    expect(stopped.textContent).toContain('1/2');
    expect(stopped.textContent).toContain('NO_WINDOW');
    expect(screen.queryByTestId('scenario-drop-zone')).toBeNull();
  });

  it('a routine step that runs hands over to the next step', async () => {
    vi.mocked(runStep).mockResolvedValueOnce({ ok: true });
    render(<ScenarioPanel scenario={withRoutineStep} onClose={vi.fn()} />);
    expect(await screen.findByTestId('scenario-drop-zone')).toBeTruthy();
  });

  it('a routine step that THROWS stops the scenario with the code its message carries', async () => {
    vi.mocked(runStep).mockRejectedValueOnce(new Error('NOT_FOUND: no window named notes'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ScenarioPanel scenario={withRoutineStep} onClose={vi.fn()} />);
    expect((await screen.findByTestId('scenario-stopped')).textContent).toContain('NOT_FOUND');
  });

  it('🚨 the routine executor is reached under a deadline; past it the step stops as TIMEOUT', async () => {
    vi.mocked(withDeadlineCode).mockClear();
    vi.mocked(runStep).mockClear();
    vi.mocked(defaultRoutineDeps).mockRejectedValueOnce(new Error('TIMEOUT'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ScenarioPanel scenario={withRoutineStep} onClose={vi.fn()} />);
    expect((await screen.findByTestId('scenario-stopped')).textContent).toContain('TIMEOUT');
    expect(withDeadlineCode).toHaveBeenCalledWith(expect.anything(), 'TIMEOUT');
    expect(runStep).not.toHaveBeenCalled();
  });

  describe('two routine steps in a row', () => {
    const twoOpens = normalizeScenario({
      id: 'opens',
      name: { text: 'Opens' },
      steps: [
        { kind: 'open', target: 'notes' },
        { kind: 'open', target: 'todo' },
        { kind: 'drop', accept: ['pdf'] },
      ],
    }) as Scenario;

    it('are separated by the routines settle', async () => {
      const at: number[] = [];
      vi.mocked(runStep).mockReset();
      vi.mocked(runStep).mockImplementation(async () => { at.push(performance.now()); return { ok: true }; });
      render(<ScenarioPanel scenario={twoOpens} onClose={vi.fn()} />);
      await screen.findByTestId('scenario-drop-zone');
      expect(at).toHaveLength(2);
      expect(at[1]! - at[0]!).toBeGreaterThanOrEqual(STEP_SETTLE_MS - 5);
    });

    it('🚨 closed during the settle, the next step never runs (no window opens for a scenario nobody runs)', async () => {
      vi.mocked(runStep).mockReset();
      vi.mocked(runStep).mockResolvedValue({ ok: true });
      vi.mocked(defaultRoutineDeps).mockClear();
      const { unmount } = render(<ScenarioPanel scenario={twoOpens} onClose={vi.fn()} />);
      await waitFor(() => expect(runStep).toHaveBeenCalledTimes(1));
      unmount();
      await new Promise((r) => { setTimeout(r, STEP_SETTLE_MS + 60); });
      expect(runStep).toHaveBeenCalledTimes(1);
      // Not even the executor's dependencies are fetched for it (the guard right after the settle).
      expect(defaultRoutineDeps).toHaveBeenCalledTimes(1);
    });
  });

  it('a scenario that ends without a plan says it ended, never a blank panel', async () => {
    const user = userEvent.setup();
    picks('C:\\cours\\a.pdf');
    const dropOnly = normalizeScenario({ id: 'drop-only', name: { text: 'Drop only' }, steps: [{ kind: 'drop', accept: ['pdf'] }] }) as Scenario;
    render(<ScenarioPanel scenario={dropOnly} onClose={vi.fn()} />);
    await pickAll(user, 1);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('Scenario finished')).toBeTruthy();
  });

  it('Escape closes; the panel has no click-outside', async () => {
    const onClose = vi.fn();
    render(<ScenarioPanel scenario={scenario!} onClose={onClose} />);
    fireEvent.mouseDown(document.body);
    fireEvent.pointerDown(document.body);
    expect(onClose).not.toHaveBeenCalled();
    // It takes the focus when it opens, so Escape is heard before any click.
    expect(document.activeElement).toBe(screen.getByTestId('scenario-panel'));
    fireEvent.keyDown(screen.getByTestId('scenario-panel'), { key: 'Escape' });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('🚨 an Escape meant for a dialog above it never closes the scenario', () => {
    const onClose = vi.fn();
    render(<ScenarioPanel scenario={scenario!} onClose={onClose} />);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });

  it('🚨 a second question opens empty, never with the answer to the first one', async () => {
    const user = userEvent.setup();
    const two = normalizeScenario({
      id: 'two-asks',
      name: { text: 'Two questions' },
      steps: [
        { kind: 'drop', accept: ['pdf'] },
        { kind: 'ask', id: 'a', question: { text: 'First?' }, answer: 'topics' },
        { kind: 'ask', id: 'b', question: { text: 'Second?' }, answer: 'topics' },
        { kind: 'plan', topicsFrom: 'b' },
      ],
    }) as Scenario;
    picks('C:\\cours\\a.pdf');
    render(<ScenarioPanel scenario={two} onClose={vi.fn()} />);
    await pickAll(user, 1);
    await toPlan(user, 'stats');
    expect(screen.getByText('Second?')).toBeTruthy();
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('');
    expect(screen.queryByTestId('scenario-topics')).toBeNull();
  });

  it('🎭 a plan the run refuses is said on screen, never a button that does nothing', async () => {
    const user = userEvent.setup();
    picks('C:\\cours\\Cours de stats.pdf');
    vi.mocked(submitPlan).mockImplementationOnce((state) => state);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ScenarioPanel scenario={scenario!} onClose={vi.fn()} />);
    await pickAll(user, 1);
    await toPlan(user, 'stats');
    await screen.findAllByTestId('scenario-plan-row');
    await user.click(screen.getByRole('button', { name: 'Approve the plan' }));
    expect(screen.getByTestId('scenario-plan-refused')).toBeTruthy();
    expect(screen.queryByText('Plan approved')).toBeNull();
  });

  it('a step this build cannot run says so, with a way out', () => {
    // runnableScenarios keeps such a scenario off the host: this is the panel's own guard.
    const withJob = normalizeScenario({
      id: 'with-job', name: { text: 'With job' }, steps: [{ kind: 'job', run: ['ocr'] }],
    }) as Scenario;
    render(<ScenarioPanel scenario={withJob} onClose={vi.fn()} />);
    expect(screen.getByTestId('scenario-unrunnable').textContent).toContain('1/1');
    expect(screen.getAllByRole('button', { name: 'Close' }).length).toBeGreaterThan(0);
  });
});
