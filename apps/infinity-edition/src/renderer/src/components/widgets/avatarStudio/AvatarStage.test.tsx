// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AvatarStage.test.tsx — the stage says it is loading (doc 181 §11.7): from the
 * moment it opens until its scene has drawn a first frame, the map's fetch and
 * the shader's compile included.
 *
 * jsdom has no WebGL, so the scene is a stand-in. Whether the line is PAINTED
 * before the compile blocks is a browser fact, measured by the probe of §11.7.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_AI_FACE } from '../../../theme/aiFaceConfig';

const built = vi.hoisted(() => ({ calls: 0, statusAtBuild: null as boolean | null, frames: 0 }));
/** What the stage hands the real animator, frame by frame (doc 180 §46: what she hears). */
const stepped = vi.hoisted(() => ({ inputs: [] as Array<{ addressed?: unknown; words?: { text: string } | null; lookGoal: { x: number; y: number }; watching?: boolean; active?: boolean }> }));

vi.mock('@mnemosyne_os/avatar/faceAnimator', async (orig) => {
  const mod = await orig<typeof import('@mnemosyne_os/avatar/faceAnimator')>();
  return {
    ...mod,
    createFaceAnimator: (...args: Parameters<typeof mod.createFaceAnimator>) => {
      const a = mod.createFaceAnimator(...args);
      const step = a.step.bind(a);
      a.step = (dt, input) => { stepped.inputs.push({ addressed: input.addressed, words: input.words, lookGoal: { ...input.lookGoal }, watching: input.watching, active: input.active }); return step(dt, input); };
      return a;
    },
  };
});

vi.mock('@mnemosyne_os/avatar/brainScene', () => ({
  createBrainScene: () => {
    built.calls += 1;
    built.statusAtBuild = document.querySelector('[role="status"]') !== null;
    return {
      render: () => { built.frames += 1; },
      resize: () => {},
      dispose: () => {},
      projectEyes: () => null,
    };
  },
}));

import { AvatarStage } from './AvatarStage';
import { loadPortraitMap } from '@mnemosyne_os/avatar/portraitMaps';
import { __resetUserVoiceForTests, markUserVoice, noteUserWords } from '../../../lib/userVoice';

beforeEach(() => {
  built.calls = 0;
  built.statusAtBuild = null;
  built.frames = 0;
  stepped.inputs = [];
});

describe('AvatarStage — the loading line', () => {
  it('shows the loading line while the face is on its way, and still while its scene is built', async () => {
    render(<AvatarStage face={{ ...DEFAULT_AI_FACE, face: 'woman' }} figure={null} cue={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the face…');
    await waitFor(() => expect(built.calls).toBe(1));
    expect(built.statusAtBuild).toBe(true);
  });

  it('builds the scene after a frame, never in the render that shows the line', async () => {
    await loadPortraitMap('woman');
    render(<AvatarStage face={{ ...DEFAULT_AI_FACE, face: 'woman' }} figure={null} cue={null} />);
    // The map is there and the effects have run: the build waits for the line to be painted.
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(built.calls).toBe(0);
    await waitFor(() => expect(built.calls).toBe(1));
  });

  it('takes the line away once the scene has drawn its first frame', async () => {
    render(<AvatarStage face={{ ...DEFAULT_AI_FACE, face: 'woman' }} figure={null} cue={null} />);
    await waitFor(() => expect(built.frames).toBeGreaterThan(0));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.getByTestId('avatar-stage')).toHaveAttribute('data-state', 'live');
  });

  it('says nothing for no face', () => {
    render(<AvatarStage face={{ ...DEFAULT_AI_FACE, face: 'none' }} figure={null} cue={null} />);
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('AvatarStage — what she hears', () => {
  it('the person speaking to her and their words reach the Studio’s face, not only that someone is heard', async () => {
    __resetUserVoiceForTests();
    try {
      render(<AvatarStage face={{ ...DEFAULT_AI_FACE, face: 'woman' }} figure={null} cue={null} />);
      await waitFor(() => expect(stepped.inputs.length).toBeGreaterThan(0));
      markUserVoice();
      noteUserWords('Merci, c’est parfait');
      await waitFor(() => expect(stepped.inputs.some(i => i.words?.text === 'Merci, c’est parfait' && i.addressed)).toBe(true));
    } finally {
      __resetUserVoiceForTests();
    }
  });
});

describe('AvatarStage — a look from outside', () => {
  it('the guard’s camera look is watched, and smoothed before the eyes: it comes in steps, her eyes glide', async () => {
    const lookRef: { current: { x: number; y: number } | null } = { current: null };
    render(<AvatarStage face={{ ...DEFAULT_AI_FACE, face: 'woman' }} figure={null} cue={null} lookRef={lookRef} />);
    await waitFor(() => expect(stepped.inputs.length).toBeGreaterThan(2));
    expect(stepped.inputs.at(-1)!.watching).toBe(false);
    lookRef.current = { x: 0, y: 0 };
    await waitFor(() => expect(stepped.inputs.at(-1)!.watching).toBe(true));
    // A step of the camera's look, as its samples arrive (one every 200 ms across windows).
    const from = stepped.inputs.length;
    lookRef.current = { x: 0.8, y: 0 };
    await waitFor(() => expect(stepped.inputs.length).toBeGreaterThan(from + 40));
    const xs = stepped.inputs.slice(from).map(i => i.lookGoal.x);
    const end = xs.at(-1)!;
    expect(end).toBeGreaterThan(0.2);
    // Not at once: the first frame after the step has gone less than half the way, and it never goes back.
    expect(xs[0]!).toBeLessThan(end * 0.5);
    for (let i = 1; i < xs.length; i++) expect(xs[i]!).toBeGreaterThanOrEqual(xs[i - 1]! - 1e-9);
    // Each new sample that moved, even a little, says someone is there (the smoothed look alone moves
    // too little a frame to count): she neither waits nor dozes off watching a slow walker.
    const at = stepped.inputs.length;
    lookRef.current = { x: 0.81, y: 0 };
    await waitFor(() => expect(stepped.inputs.length).toBeGreaterThan(at + 3));
    expect(stepped.inputs.slice(at).filter(i => i.active).length).toBe(1);
    // The camera gone: nothing watched any more.
    lookRef.current = null;
    await waitFor(() => expect(stepped.inputs.at(-1)!.watching).toBe(false));
  });
});
