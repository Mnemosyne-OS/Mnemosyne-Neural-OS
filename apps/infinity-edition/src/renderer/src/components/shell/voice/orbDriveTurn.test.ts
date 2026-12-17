// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * orbDriveTurn — the orb says the planner's line, or gives the sentence back
 * to its old route (doc 149 §19).
 */
import { describe, it, expect } from 'vitest';
import { capabilityLine, correctionRefusalLine, driveLogLine, driveOutcome, ORB_DRIVE_CEILING_MS, SPOKEN_TRACKS, type DriveReply } from './orbDriveTurn';
import { DRIVE_TOTAL_MS } from '../../../../../shared/orb/orbDrive';

const t = (k: string) => `<${k}>`;
const reply = (data: Partial<NonNullable<DriveReply['data']>>): DriveReply => ({ success: true, data: { ok: false, apps: [], steps: [], planMs: 0, runMs: 0, ...data } });
const step = (ok: boolean) => ({ cartridgeId: 'x', action: 'focus', ok, ms: 5, ...(ok ? {} : { error: 'FAILED' }) });

describe('driveOutcome', () => {
  it('says the planner line on success, a short line when it wrote none', () => {
    expect(driveOutcome(reply({ ok: true, say: 'Le cœur tourne.', steps: [step(true)] }), false, t)).toEqual({ givenBack: false, spoken: 'Le cœur tourne.' });
    expect(driveOutcome(reply({ ok: true, steps: [step(true)] }), true, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.done>' });
  });

  it('the app’s own line wins: a review verdict on success, a TO_PERSON refusal said instead of « failed »', () => {
    expect(driveOutcome(reply({ ok: true, say: 'Le foie.', spoken: 'Bonne réponse.', steps: [step(true)] }), true, t)).toEqual({ givenBack: false, spoken: 'Bonne réponse.' });
    expect(driveOutcome(reply({ error: 'STEP_REFUSED', say: 'Le cœur.', spoken: 'Ce n’est pas une des réponses.', steps: [step(false)] }), true, t)).toEqual({ givenBack: false, spoken: 'Ce n’est pas une des réponses.' });
    expect(driveOutcome(reply({ error: 'STEP_REFUSED', say: 'Le cœur.', steps: [step(false)] }), true, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.failed>' });
  });

  it('no app could take it: back to the old route, whatever the entry', () => {
    expect(driveOutcome(reply({ error: 'NOT_DRIVABLE' }), false, t)).toEqual({ givenBack: true });
    expect(driveOutcome(reply({ error: 'NOT_DRIVABLE' }), true, t)).toEqual({ givenBack: true });
  });

  it('a sentence from the chat goes back to the chat when the planner did not make it a gesture', () => {
    expect(driveOutcome(reply({ error: 'NO_STEPS', say: 'Atlas ne fait pas de tarte.' }), true, t)).toEqual({ givenBack: true });
    expect(driveOutcome(reply({ error: 'PLAN_FAILED' }), true, t)).toEqual({ givenBack: true });
    expect(driveOutcome(reply({ error: 'BAD_PLAN' }), true, t)).toEqual({ givenBack: true });
    expect(driveOutcome({ success: false, error: 'DRIVE_TIMEOUT' }, true, t)).toEqual({ givenBack: true });
  });

  it('a gesture the app refused is said to have failed, never handed to the chat', () => {
    // Field 2026-10-13: « affiche les poumons » → focus refused → the chat said « c'est affiché ».
    expect(driveOutcome(reply({ error: 'STEP_REFUSED', steps: [step(false)] }), true, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.failed>' });
    expect(driveOutcome(reply({ error: 'SPEND_REFUSED' }), true, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.failed>' });
    expect(driveOutcome(reply({ error: 'TIMEOUT' }), true, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.failed>' });
  });

  it('once something changed on screen, the chat sentence hears how it ended', () => {
    expect(driveOutcome(reply({ error: 'STEP_REFUSED', steps: [step(true), step(false)] }), true, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.failed>' });
    expect(driveOutcome(reply({ error: 'TIMEOUT', steps: [step(true)] }), true, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.failed>' });
  });

  it('a sentence said to the orb (an app named, or its name in front) always hears an answer', () => {
    expect(driveOutcome(reply({ error: 'NO_STEPS', say: 'Atlas ne commande pas de pizza.' }), false, t)).toEqual({ givenBack: false, spoken: 'Atlas ne commande pas de pizza.' });
    expect(driveOutcome(reply({ error: 'NO_STEPS' }), false, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.cannot>' });
    expect(driveOutcome(reply({ error: 'PLAN_FAILED' }), false, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.failed>' });
    expect(driveOutcome({ success: false, error: 'DRIVE_TIMEOUT' }, false, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.failed>' });
  });

  it('a gesture missing a detail is never handed to the chat: the orb asks the planner question (2026-10-15)', () => {
    // Field 2026-10-13/15: « crée une nouvelle scène dans Jardin » came back from the chat as « dis Irina… ».
    const asked = reply({ error: 'NEEDS_DETAIL', ask: 'Quelle pièce ?', say: 'Il manque la pièce.' });
    expect(driveOutcome(asked, true, t)).toEqual({ givenBack: false, spoken: 'Quelle pièce ?' });
    expect(driveOutcome(asked, false, t)).toEqual({ givenBack: false, spoken: 'Quelle pièce ?' });
    // Never the planner's `say` in its place: that line is not a question the next sentence can answer.
    expect(driveOutcome(reply({ error: 'NEEDS_DETAIL', say: 'Il manque la pièce.' }), true, t)).toEqual({ givenBack: false, spoken: '<voiceAgent.drive.cannot>' });
    expect(driveLogLine(reply({ error: 'NEEDS_DETAIL', ask: 'Quelle pièce ?', detail: 'asked «Quelle pièce ?»', planMs: 900 }))).toBe('[voice] drive NEEDS_DETAIL plan=900ms run=0ms steps=- — asked «Quelle pièce ?»');
  });

  it('the orb waits at least the whole drive budget', () => {
    expect(ORB_DRIVE_CEILING_MS).toBeGreaterThan(DRIVE_TOTAL_MS);
  });
});

describe('driveLogLine', () => {
  it('names the outcome, the recipe, the times, each step and the reason', () => {
    const line = driveLogLine(reply({ error: 'STEP_REFUSED', replayed: true, planMs: 0, runMs: 12, steps: [{ cartridgeId: 'x', action: 'focus', ok: false, error: 'FAILED', ms: 12 }], detail: 'focus: FAILED' }));
    expect(line).toBe('[voice] drive STEP_REFUSED (recipe) plan=0ms run=12ms steps=focus✗FAILED — focus: FAILED');
    expect(driveLogLine({ success: false, error: 'boom' })).toBe('[voice] drive door failed: boom');
  });
});

// Field 2026-10-16: « Irina, mets de la musique relaxante » went to the local agent for 50 s and nothing (doc 149 §19.5).
describe('nothing can take it: the orb says where it searched (capabilityLine)', () => {
  const tv = (k: string, v?: Record<string, string | number>) => `<${k}${v ? ` ${Object.entries(v).map(([a, b]) => `${a}=${b}`).join(' ')}` : ''}>`;
  const searched = { apps: 25, programs: 171, hub: 21, music: 44, tracks: [] as Array<{ kind: 'program' | 'hub' | 'music'; name: string; because: string[] }> };

  it('every source read is named with its count, and « nothing » is said once', () => {
    expect(capabilityLine(searched, tv, 'fr')).toBe(
      '<voiceAgent.capability.none searched=<voiceAgent.capability.apps count=25>, <voiceAgent.capability.programs count=171>, <voiceAgent.capability.hub count=21> et <voiceAgent.capability.music count=44>>',
    );
  });

  it('a source not read is said as not read, never counted as empty', () => {
    const line = capabilityLine({ ...searched, programs: null, music: null }, tv, 'en');
    expect(line).toContain('<voiceAgent.capability.none searched=<voiceAgent.capability.apps count=25> and <voiceAgent.capability.hub count=21>>');
    expect(line).toContain('<voiceAgent.capability.unread list=<voiceAgent.capability.programsUnread> and <voiceAgent.capability.musicUnread>>');
    expect(line).not.toMatch(/programs count/);
  });

  it('the best tracks are said, one per source, at most SPOKEN_TRACKS; songs are listed together', () => {
    const line = capabilityLine({ ...searched, tracks: [
      { kind: 'program', name: 'VLC media player', because: ['vlc'] },
      { kind: 'program', name: 'VLC reset', because: ['vlc'] },
      { kind: 'music', name: 'Kill Bill 1', because: ['kill'] },
      { kind: 'music', name: 'Kill Bill 2', because: ['kill'] },
      { kind: 'hub', name: 'MnemoCine', because: ['film'] },
    ] }, tv, 'fr');
    expect(line.startsWith('<voiceAgent.capability.searched ')).toBe(true);
    expect(line).toContain('<voiceAgent.capability.trackProgram name=VLC media player>');
    expect(line).toContain('<voiceAgent.capability.trackHub name=MnemoCine>');
    expect(line).not.toContain('VLC reset');
    expect(line).not.toContain('trackMusic');
    expect(SPOKEN_TRACKS).toBe(2);
    expect(capabilityLine({ ...searched, tracks: [{ kind: 'music', name: 'Kill Bill 1', because: [] }, { kind: 'music', name: 'Kill Bill 2', because: [] }] }, tv, 'fr'))
      .toContain('<voiceAgent.capability.trackMusic names=Kill Bill 1 et Kill Bill 2>');
  });

  it('said on the NAME route only; a question goes back to the chat; no search, no line', () => {
    const none = reply({ error: 'NOT_DRIVABLE', searched });
    expect(driveOutcome(none, false, tv, { viaName: true, lang: 'fr' })).toEqual({ givenBack: false, spoken: capabilityLine(searched, tv, 'fr') });
    expect(driveOutcome(none, true, tv, { viaName: true, lang: 'fr' })).toEqual({ givenBack: true });
    expect(driveOutcome(none, false, tv)).toEqual({ givenBack: true });
    expect(driveOutcome(reply({ error: 'NOT_DRIVABLE' }), false, tv, { viaName: true })).toEqual({ givenBack: true });
  });

  it('a FOUND app that planned nothing is a search that came back empty; a named app that planned nothing still says its line', () => {
    const found = reply({ error: 'NO_STEPS', found: ['@x/player'], say: 'Le lecteur ne masse pas.', searched });
    expect(driveOutcome(found, false, tv, { viaName: true, lang: 'fr' })).toEqual({ givenBack: false, spoken: capabilityLine(searched, tv, 'fr') });
    expect(driveOutcome(found, true, tv, { viaName: true })).toEqual({ givenBack: true });
    expect(driveOutcome(found, false, tv)).toEqual({ givenBack: true });
    expect(driveOutcome(reply({ error: 'NO_STEPS', say: 'Atlas ne fait pas de tarte.' }), false, tv, { viaName: true })).toEqual({ givenBack: false, spoken: 'Atlas ne fait pas de tarte.' });
  });

  it('the journal line names the found apps and what was searched', () => {
    expect(driveLogLine(reply({ ok: true, found: ['@x/player'], steps: [step(true)] }))).toBe('[voice] drive ok found=@x/player plan=0ms run=0ms steps=focus');
    expect(driveLogLine(reply({ error: 'NOT_DRIVABLE', searched: { apps: 3, programs: null, hub: 2, music: 0, tracks: [{ kind: 'program', name: 'VLC', because: ['vlc'] }] } })))
      .toBe('[voice] drive NOT_DRIVABLE plan=0ms run=0ms steps=- · searched apps=3 programs=unread hub=2 music=0 tracks=program:VLC');
  });
});

describe('correctionRefusalLine (doc 168 §12.7)', () => {
  it('names the appointments just written, in the person\'s language, and asks which one', () => {
    const tt = (k: string, p?: Record<string, string | number>) => `<${k}${p ? ` ${JSON.stringify(p)}` : ''}>`;
    expect(correctionRefusalLine(['dentiste', 'mécanicien'], tt, 'fr')).toBe('<voiceAgent.drive.correctionAmbiguous {"titles":"dentiste et mécanicien"}>');
    expect(correctionRefusalLine(['a', 'b', 'c'], tt, 'en')).toBe('<voiceAgent.drive.correctionAmbiguous {"titles":"a, b, and c"}>');
  });
});
