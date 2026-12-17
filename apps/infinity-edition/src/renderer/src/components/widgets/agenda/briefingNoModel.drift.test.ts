// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * ⛔ The morning briefing calls no model, no web, and no cartridge action
 * (doc 154 lot 3): its text is assembled by code from the stores and the
 * board. Read as TEXT — a guard on the modules that build and send it, not a
 * proof about everything they import. Telegram leaves through ONE door
 * (`daily.briefingTelegram`), and only from the publisher.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..', '..', '..', '..', '..');
const FILES = [
  'renderer/src/components/widgets/agenda/briefingModel.ts',
  'renderer/src/components/widgets/agenda/briefingPublish.ts',
  'renderer/src/components/widgets/agenda/useMorningBriefing.ts',
  'renderer/src/components/widgets/agenda/DailyAssistantCanvas.tsx',
  'renderer/src/components/widgets/agenda/dailyPrefs.ts',
  'renderer/src/components/widgets/agenda/briefingStatus.ts',
  'renderer/src/components/widgets/agenda/myDay/myDayModel.ts',
  'renderer/src/components/widgets/agenda/myDay/MyDayScreen.tsx',
  'renderer/src/components/widgets/agenda/myDay/BriefingModule.tsx',
  'renderer/src/components/widgets/agenda/myDay/MyDayHost.tsx',
  'main/hermes/hermesSend.ts',
  'main/ipc/dailyHandlers.ts',
];
const OUTSIDE = /\bfetch\(|hostFetch|XMLHttpRequest|net\.request|socialFetch|\.infer\(|\.chat\(|webSearch|runStart|plugins\.invoke|sdk\.invoke|cartridge\.run/;

describe('the briefing is assembled here, by code', () => {
  it('no module that builds or sends it calls a model, the web or a cartridge', () => {
    for (const f of FILES) {
      const text = readFileSync(join(ROOT, f), 'utf8');
      expect(text.length, f).toBeGreaterThan(200);
      expect(OUTSIDE.test(text), f).toBe(false);
    }
  });

  it('the Telegram door is called from the publisher only', () => {
    const users = FILES.filter((f) => readFileSync(join(ROOT, f), 'utf8').includes('daily.briefingTelegram('));
    expect(users).toEqual(['renderer/src/components/widgets/agenda/briefingPublish.ts']);
  });

  it('the guard bites on a line that would reach out', () => {
    expect(OUTSIDE.test('await fetch(url)')).toBe(true);
    expect(OUTSIDE.test('sdk.invoke("clima.read")')).toBe(true);
    expect(OUTSIDE.test('window.mnemo.hermes.runStart({ input })')).toBe(true);
  });
});
