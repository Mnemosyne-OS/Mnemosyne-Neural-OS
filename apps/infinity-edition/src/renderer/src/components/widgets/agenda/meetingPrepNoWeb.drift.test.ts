// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ⛔ The person's sheet and the meeting card never reach the web (doc 154):
 * they say what THIS machine remembers. Read as TEXT — a guard on the modules
 * that build them, not a proof about everything they import: no `fetch`, no
 * `hostFetch`, no web request primitive, and the one channel to memory is the
 * local recall. Opening a Meet link is the person's click, through
 * `openExternal`, and only in the card's « Rejoindre ».
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..', '..', '..');
const FILES = [
  'renderer/src/components/widgets/agenda/meetingPrep.ts',
  'renderer/src/components/widgets/agenda/meetingPrepPublish.ts',
  'renderer/src/components/widgets/agenda/useMeetingPrep.ts',
  'renderer/src/components/widgets/agenda/PersonSheet.tsx',
  'renderer/src/components/widgets/agenda/PeopleChips.tsx',
  'renderer/src/components/canvas/cockpit/MeetingPrepRow.tsx',
  'main/retrieval/localRecall.ts',
  'main/ipc/memoryRecallHandler.ts',
];
const WEB = /\bfetch\(|hostFetch|XMLHttpRequest|net\.request|socialFetch|\.infer\(|\.chat\(|webSearch/;

describe('the sheet and the card stay on this machine', () => {
  it('no module that builds them calls the web or a model', () => {
    for (const f of FILES) {
      const text = readFileSync(join(ROOT, f), 'utf8');
      expect(text.length, f).toBeGreaterThan(200);
      expect(WEB.test(text), f).toBe(false);
    }
  });

  it('openExternal appears only where a human clicks « Rejoindre »', () => {
    const users = FILES.filter((f) => readFileSync(join(ROOT, f), 'utf8').includes('openExternal('));
    expect(users).toEqual(['renderer/src/components/canvas/cockpit/MeetingPrepRow.tsx']);
  });

  it('the guard bites on a line that would reach out', () => {
    expect(WEB.test('await fetch(url)')).toBe(true);
    expect(WEB.test('modelManager.infer(x)')).toBe(true);
  });
});
