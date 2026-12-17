// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { normalizeScenario, type Scenario } from './scenarioModel';
import {
  startRun, currentStep, isFinished, submitDrop, submitAsk, planTopics, proposeRow, correctRow,
  submitPlan, planSummary, completeRoutineStep, acceptedFiles, needsText, completeFileJob, type DroppedFile,
} from './scenarioRun';
import type { FileJobResult } from './fileJob';
import { fileFamily } from './scenarioFiles';

const scenario = normalizeScenario({
  id: 'evening',
  name: { text: 'Soirée' },
  steps: [
    { kind: 'open', target: 'notes' },
    { kind: 'drop', accept: ['pdf', 'doc', 'text', 'image', 'audio'] },
    { kind: 'ask', id: 'subjects', question: { text: 'Quels cours ?' }, answer: 'topics' },
    { kind: 'plan', topicsFrom: 'subjects' },
  ],
}) as Scenario;

const file = (path: string): DroppedFile => ({ path, name: path.split('/').pop() as string, family: fileFamily(path) });
const PDF = file('/d/Cours de stats.pdf');
const MEMO = file('/d/memo 14h.m4a');
const PHOTO = file('/d/IMG_0042.jpg');
const ZIP = file('/d/schemas.zip');

function atPlan() {
  let s = completeRoutineStep(startRun(scenario), { ok: true });
  s = submitDrop(s, [PDF, MEMO, PHOTO, ZIP]);
  return submitAsk(s, ['stats', 'droit']);
}

describe('a run', () => {
  it('a routine step runs through the routine executor, then the scenario moves on', () => {
    const s = startRun(scenario);
    expect(currentStep(s)?.kind).toBe('open');
    expect(currentStep(completeRoutineStep(s, { ok: true }))?.kind).toBe('drop');
  });

  it('🚨 a refused routine step stops the scenario there, named', () => {
    const s = completeRoutineStep(startRun(scenario), { ok: false, code: 'NO_WINDOW' });
    expect(s.stopped).toEqual({ index: 0, code: 'NO_WINDOW' });
    expect(currentStep(s)).toBeNull();
    expect(isFinished(s)).toBe(false);
  });

  it('a drop keeps the families it accepts; a refused file never enters the plan', () => {
    const s = completeRoutineStep(startRun(scenario), { ok: true });
    expect(acceptedFiles(currentStep(s), [PDF, ZIP]).map(f => f.path)).toEqual([PDF.path]);
    const next = submitDrop(s, [PDF, ZIP, PDF]);
    expect(next.files.map(f => f.path)).toEqual([PDF.path]);
    expect(currentStep(next)?.kind).toBe('ask');
  });

  it('an empty drop and an empty answer leave the step waiting', () => {
    const s = completeRoutineStep(startRun(scenario), { ok: true });
    expect(submitDrop(s, [ZIP])).toBe(s);
    const asked = submitDrop(s, [PDF]);
    expect(submitAsk(asked, ['  '])).toBe(asked);
  });

  it('an answer given to the wrong step changes nothing', () => {
    const s = startRun(scenario);
    expect(submitAsk(s, ['stats'])).toBe(s);
    expect(submitDrop(atPlan(), [PDF])).toEqual(atPlan());
  });

  it('the plan files into the subjects she gave', () => {
    expect(planTopics(atPlan())).toEqual(['stats', 'droit']);
  });
});

describe('a proposed row', () => {
  const topics = ['stats', 'droit'];

  it('placed by name, said so', () => {
    expect(proposeRow(PDF, null, 'none', topics)).toMatchObject({ topic: 'stats', by: 'name' });
  });

  it('🎭 an unplaced file says why: nothing matched, no text yet, or reading failed', () => {
    expect(proposeRow(file('/d/notes.pdf'), 'rien', 'read', topics)).toMatchObject({ topic: null, reason: 'no-match' });
    expect(proposeRow(PHOTO, null, 'none', topics)).toMatchObject({ topic: null, reason: 'no-text' });
    expect(proposeRow(MEMO, null, 'none', topics)).toMatchObject({ topic: null, reason: 'no-text' });
    expect(proposeRow(file('/d/notes.pdf'), null, 'failed', topics)).toMatchObject({ topic: null, reason: 'read-failed' });
  });

  it('🎭 « nothing matched » is said only of a text that was read', () => {
    expect(proposeRow(file('/d/notes.pdf'), null, 'stopped', topics)).toMatchObject({ topic: null, reason: 'not-read' });
    expect(proposeRow(file('/d/notes.pdf'), null, 'none', topics)).toMatchObject({ topic: null, reason: 'not-read' });
    // A text handed over without being read never decides.
    expect(proposeRow(file('/d/notes.pdf'), 'stats stats stats', 'stopped', topics)).toMatchObject({ topic: null });
  });

  it('reads a text only when the name cannot place the file and the app reads its type', () => {
    expect(needsText(PDF, topics)).toBe(false);
    expect(needsText(file('/d/notes.pdf'), topics)).toBe(true);
    expect(needsText(PHOTO, topics)).toBe(false);
  });

  it('🎭 a document the extractor does not read is « no readable text », never « reading stopped »', () => {
    for (const name of ['/d/slides.pptx', '/d/notes.odt', '/d/old.doc', '/d/deck.odp']) {
      expect(needsText(file(name), topics), name).toBe(false);
      expect(proposeRow(file(name), null, 'none', topics), name).toMatchObject({ topic: null, reason: 'no-text' });
    }
    expect(needsText(file('/d/notes.docx'), topics)).toBe(true);
  });

  it('her correction is hers', () => {
    const rows = [proposeRow(PHOTO, null, 'none', topics)];
    expect(correctRow(rows, PHOTO.path, 'droit')[0]).toEqual({ path: PHOTO.path, name: PHOTO.name, topic: 'droit', by: 'person' });
    expect(correctRow(rows, PHOTO.path, null)[0]?.topic).toBeNull();
  });
});

describe('validating the plan', () => {
  it('finishes the scenario with her plan', () => {
    const s = atPlan();
    const rows = s.files.map(f => proposeRow(f, null, 'none', planTopics(s)));
    const done = submitPlan(s, correctRow(rows, PHOTO.path, 'droit'));
    expect(isFinished(done)).toBe(true);
    expect(planSummary(done.plan!)).toEqual({ files: 3, subjects: 2, unplaced: 1 });
  });

  it('🚨 refuses a subject she never typed', () => {
    const s = atPlan();
    const rows = s.files.map(f => ({ ...proposeRow(f, null, 'none', planTopics(s)), topic: 'chimie' }));
    expect(submitPlan(s, rows)).toBe(s);
  });

  it('🚨 refuses rows that are not exactly her files', () => {
    const s = atPlan();
    const [first, ...rest] = s.files.map(f => proposeRow(f, null, 'none', planTopics(s)));
    if (!first) throw new Error('fixture has no file');
    expect(submitPlan(s, rest)).toBe(s);
    expect(submitPlan(s, [first, ...rest, { ...first }])).toBe(s);
    expect(submitPlan(s, [...rest, { ...first, path: '/elsewhere.pdf' }])).toBe(s);
  });

  it('accepts a subject written with other accents or case', () => {
    const s = atPlan();
    const rows = s.files.map(f => ({ ...proposeRow(f, null, 'none', planTopics(s)), topic: 'STATS' }));
    expect(isFinished(submitPlan(s, rows))).toBe(true);
  });
});

describe('the file job', () => {
  const withJob = normalizeScenario({
    id: 'evening-file',
    name: { text: 'Soirée' },
    steps: [
      { kind: 'drop', accept: ['pdf'] },
      { kind: 'ask', id: 'subjects', question: { text: 'Quels cours ?' }, answer: 'topics' },
      { kind: 'plan', topicsFrom: 'subjects' },
      { kind: 'job', run: ['file'] },
    ],
  }) as Scenario;
  const result: FileJobResult = { receiptId: 'r1', moved: [], left: [], created: [], subjectErrors: [], unplaced: 0, cloud: 'checked', stopped: false };

  it('keeps the job’s outcome and finishes the scenario', () => {
    let s = submitDrop(startRun(withJob), [PDF]);
    s = submitAsk(s, ['stats']);
    s = submitPlan(s, s.files.map(f => proposeRow(f, null, 'none', planTopics(s))));
    expect(currentStep(s)?.kind).toBe('job');
    const done = completeFileJob(s, result);
    expect(isFinished(done)).toBe(true);
    expect(done.filed).toEqual(result);
  });

  it('a job outcome given to another step changes nothing', () => {
    const s = startRun(withJob);
    expect(completeFileJob(s, result)).toBe(s);
  });
});

describe('fileFamily', () => {
  it('reads the family from the extension; audio follows the Recorder\'s list', () => {
    expect(fileFamily('a.PDF')).toBe('pdf');
    expect(fileFamily('a.pptx')).toBe('doc');
    expect(fileFamily('a.md')).toBe('text');
    expect(fileFamily('a.heic')).toBe('image');
    expect(fileFamily('a.m4a')).toBe('audio');
    expect(fileFamily('a.zip')).toBeNull();
  });
});
