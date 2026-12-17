// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * micDoorDrift — every microphone goes through one door.
 *
 * 🚨 There were EIGHT places that opened the microphone and nothing that knew
 * whether any of them was open. An indicator wired to one of them is silent
 * about the other seven, and a light that is wrong once is a light nobody
 * reads again. So `micDevice.openMic` is the only way in, and this test is
 * what stops a ninth from appearing quietly.
 *
 * 🎭 It reads TEXT and says so: it proves nobody calls `getUserMedia` outside
 * the registry, not that the registry is correct. Its own behaviour is pinned
 * in `micDevice.test.ts`.
 *
 * ⚠️ The camera has its own named exceptions below. They ask for video and are
 * governed by `main/media/cameraGate` plus the Settings switch, a different
 * question from "who is listening".
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname);

/** The registry itself, and the two camera paths. */
const ALLOWED = [
  'components/widgets/chat/micDevice.ts',
  /** Hand tracking: video, decided by the camera gate and the Settings switch. */
  'components/canvas/gesture/gestureEngine.ts',
  /** The live camera preview in Settings — the proof the switch does something. */
  'components/settings/pages/gestures/GestureCameraCard.tsx',
  /** Sentinel's incident photo (doc 152 §5.2): video only, behind the same camera gate. */
  'lib/guard/guardPhoto.ts',
  /** Sentinel's eyes (doc 152 §21.5): video only (`audio: false`), behind the same camera gate. */
  'lib/guard/guardVideo.ts',
];

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) { walk(full, out); continue; }
    if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

describe('the microphone has one door', () => {
  const files = walk(ROOT);

  it('scanned a real number of files, so a broken walk cannot pass', () => {
    // 🪤 A drift test over an empty list is green and means nothing.
    expect(files.length).toBeGreaterThan(200);
  });

  it('is opened nowhere but the registry', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const rel = file.slice(ROOT.length + 1).split('\\').join('/');
      if (ALLOWED.includes(rel)) continue;
      if (readFileSync(file, 'utf-8').includes('getUserMedia(')) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
    // Its own budget: the same scan takes well under a second in plain node but
    // 15-25 s inside the runner on a loaded machine, over the 15 s default.
    // The loop is synchronous and cannot hang, so a longer wait hides nothing.
  }, 120_000);

  it('would notice a new door', () => {
    // The check itself, run against a file that does call it: without this the
    // test above passes for the wrong reason the day the walk stops working.
    const registry = readFileSync(join(ROOT, ALLOWED[0]!), 'utf-8');
    expect(registry.includes('getUserMedia(')).toBe(true);
  });
});
