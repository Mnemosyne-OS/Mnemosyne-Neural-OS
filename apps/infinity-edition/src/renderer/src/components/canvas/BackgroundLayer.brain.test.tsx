// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BackgroundLayer.brain.test.tsx — where the brain layer is mounted, and where
 * it is not.
 *
 * Nothing mounted BackgroundLayer in a test, so two promises of doc 173 were
 * held by nothing: the light mode removes the brain (it is a heavy layer), and
 * the intensity is the effects' light and never the layer's opacity, so the
 * points stay whole even at zero (Tony, 24/10: a faded layer looked dull). The brain itself is a stub here: jsdom has no WebGL.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

vi.mock('./brain/BrainBackdrop', () => ({
  default: ({ quality, speed, intensity, shape, trueColor, overWallpaper }: { quality: string; speed: number; intensity?: number; shape?: string; trueColor?: boolean; overWallpaper?: boolean }) => (
    <div data-testid="brain-backdrop" data-quality={quality} data-speed={speed} data-intensity={intensity} data-shape={shape} data-true-color={String(trueColor)} data-over-wallpaper={String(overWallpaper)} />
  ),
}));

import BackgroundLayer from './BackgroundLayer';
import { DEFAULT_BG_CONFIG, type BackgroundConfig, type BackgroundId } from '../../theme/useBackground';

afterEach(() => cleanup());

const withBrain = (brain: Partial<BackgroundConfig['brain']>): BackgroundConfig =>
  ({ ...DEFAULT_BG_CONFIG, brain: { ...DEFAULT_BG_CONFIG.brain, ...brain } });

describe('BackgroundLayer — the brain', () => {
  it('mounts the brain with its quality and speed', async () => {
    render(<BackgroundLayer layers={new Set<BackgroundId>(['brain'])} config={withBrain({ quality: 'lite', speed: 2 })} />);
    const el = await screen.findByTestId('brain-backdrop');
    expect(el.dataset.quality).toBe('lite');
    expect(el.dataset.speed).toBe('2');
  });

  it('the light mode removes it, and the plane falls back to the grid', async () => {
    const { container } = render(<BackgroundLayer layers={new Set<BackgroundId>(['brain'])} config={DEFAULT_BG_CONFIG} perfLite />);
    await new Promise(r => setTimeout(r, 0));
    expect(screen.queryByTestId('brain-backdrop')).toBeNull();
    expect((container.firstChild as HTMLElement).style.backgroundImage).toContain('linear-gradient');
  });

  it('the intensity reaches the effects, and the layer itself is never faded', async () => {
    const { container } = render(<BackgroundLayer layers={new Set<BackgroundId>(['brain'])} config={withBrain({ opacity: 0 })} />);
    const brain = await screen.findByTestId('brain-backdrop');
    expect(brain.getAttribute('data-intensity')).toBe('0');
    const layer = container.querySelector('.mnemo-bg-layer') as HTMLElement;
    expect(layer.style.opacity === '' || layer.style.opacity === '1').toBe(true);
  });

  it('is told it sits over the board’s wallpaper, and stands right under its layer', async () => {
    render(<BackgroundLayer layers={new Set<BackgroundId>(['brain'])} config={DEFAULT_BG_CONFIG} />);
    const brain = await screen.findByTestId('brain-backdrop');
    expect(brain.dataset.overWallpaper).toBe('true');
    // globals.css blends `.mnemo-bg-layer:has(> [data-through-wallpaper])`: the
    // scene's host must be the layer's own child, or its mark is never read.
    expect((brain.parentElement as HTMLElement).className).toBe('mnemo-bg-layer');
  });
});

describe('BackgroundLayer — the assistant’s face', () => {
  afterEach(() => localStorage.clear());

  it('a face set in the profile takes the particle layer’s place, even with the brain layer off', async () => {
    localStorage.setItem('mnemo_ai_face', JSON.stringify({ face: 'man', colors: 'theme', presence: 60 }));
    render(<BackgroundLayer layers={new Set<BackgroundId>(['grid'])} config={DEFAULT_BG_CONFIG} />);
    const el = await screen.findByTestId('brain-backdrop');
    expect(el.dataset.shape).toBe('man');
    expect(el.dataset.trueColor).toBe('false');
    expect((el.parentElement as HTMLElement).style.opacity).toBe('0.6');
  });

  it('with the brain layer on, the face replaces it: one particle scene', async () => {
    localStorage.setItem('mnemo_ai_face', JSON.stringify({ face: 'woman' }));
    render(<BackgroundLayer layers={new Set<BackgroundId>(['brain'])} config={withBrain({ shape: 'skull' })} />);
    const all = await screen.findAllByTestId('brain-backdrop');
    expect(all).toHaveLength(1);
    expect(all[0]!.dataset.shape).toBe('woman');
  });

  it('the face is told it sits over the wallpaper, right under the layer that carries its opacity', async () => {
    localStorage.setItem('mnemo_ai_face', JSON.stringify({ face: 'woman', presence: 60 }));
    render(<BackgroundLayer layers={new Set<BackgroundId>(['grid'])} config={DEFAULT_BG_CONFIG} />);
    const el = await screen.findByTestId('brain-backdrop');
    expect(el.dataset.overWallpaper).toBe('true');
    // The blend is read on the element that carries the opacity: set deeper it would be isolated.
    const layer = el.parentElement as HTMLElement;
    expect(layer.className).toBe('mnemo-bg-layer');
    expect(layer.style.opacity).toBe('0.6');
  });

  it('the light mode removes the face too', async () => {
    localStorage.setItem('mnemo_ai_face', JSON.stringify({ face: 'woman' }));
    render(<BackgroundLayer layers={new Set<BackgroundId>(['grid'])} config={DEFAULT_BG_CONFIG} perfLite />);
    await new Promise(r => setTimeout(r, 0));
    expect(screen.queryByTestId('brain-backdrop')).toBeNull();
  });
});
