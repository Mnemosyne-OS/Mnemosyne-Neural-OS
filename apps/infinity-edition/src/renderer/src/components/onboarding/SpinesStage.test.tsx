// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpinesStage.test.tsx — the spines step explains on the stage (Tony, 30/10):
 * what a family does, and what the Dream State does at night. The left side
 * only explains, and tells an Obsidian user their filing is kept.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within, fireEvent } from '@testing-library/react';
import SpinesStage from './SpinesStage';
import StepSpines from './steps/StepSpines';

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
  currentLang: () => 'en',
}));

afterEach(() => cleanup());

describe('SpinesStage', () => {
  it('tells the three moments of a family and the three legs of a dream', () => {
    render(<SpinesStage />);
    expect(within(screen.getByTestId('spines-beats')).getAllByRole('listitem')).toHaveLength(3);
    const dream = screen.getByTestId('spines-dream');
    for (const leg of ['leg1', 'leg2', 'leg3']) {
      expect(within(dream).getByText(`onboarding.spinesStage.${leg}`)).toBeTruthy();
    }
  });

  it('places the cards in the groups the dream links, and none under social', () => {
    render(<SpinesStage />);
    expect(within(screen.getByTestId('spines-group-ideas')).getByText('onboarding.spines.types.EPIPHANY.label')).toBeTruthy();
    expect(within(screen.getByTestId('spines-group-reflections')).getByText('onboarding.spines.types.EMOTION.label')).toBeTruthy();
    expect(within(screen.getByTestId('spines-group-social')).getByText('onboarding.spinesStage.socialCards')).toBeTruthy();
    expect(screen.queryByText('onboarding.spines.types.THEOREME.label')).toBeNull();
  });
});

describe('SpinesStage, verified answers', () => {
  it('says how a sentence is proven, and what a check costs', () => {
    render(<SpinesStage />);
    const box = screen.getByTestId('spines-verify');
    for (const k of ['verifyHow', 'verifyRule', 'verifyCost']) {
      expect(within(box).getByText(`onboarding.spinesStage.${k}`)).toBeTruthy();
    }
    expect(within(box).getByText('chat.verifySomeFlagged')).toBeTruthy();
  });
});

describe('StepSpines', () => {
  it('asks nothing: no family to tick, Continue goes on with no data', () => {
    const onNext = vi.fn();
    render(<StepSpines obsidian={false} onNext={onNext} />);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByTestId('spines-obsidian')).toBeNull();
    fireEvent.click(screen.getByTestId('spines-continue'));
    expect(onNext).toHaveBeenCalledWith({});
  });

  it('tells an Obsidian user their filing is kept', () => {
    render(<StepSpines obsidian onNext={vi.fn()} />);
    const box = screen.getByTestId('spines-obsidian');
    for (const k of ['obsidianFrontmatter', 'obsidianTags', 'obsidianUntouched']) {
      expect(within(box).getByText(`onboarding.spines.${k}`)).toBeTruthy();
    }
  });
});
