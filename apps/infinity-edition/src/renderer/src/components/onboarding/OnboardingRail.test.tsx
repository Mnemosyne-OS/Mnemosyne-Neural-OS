// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The steps' rail of the full-screen onboarding (doc 192 §2): where the person
 * is, what is done, what is left; and the width of the steps' column.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import OnboardingRail from './OnboardingRail';
import { stepsColumnWidth } from './onboardingAvatarPanel';

describe('OnboardingRail', () => {
  it('marks the steps before the current one done and the current one as the step', () => {
    render(<OnboardingRail steps={['welcome', 'identity', 'llm', 'voice']} current="llm" />);
    const items = screen.getAllByRole('listitem');
    expect(items.map(li => li.getAttribute('aria-current'))).toEqual([null, null, 'step', null]);
    expect(items[0]?.textContent).toContain('✓');
    expect(items[1]?.textContent).toContain('✓');
    expect(items[3]?.textContent).not.toContain('✓');
  });
});

describe('stepsColumnWidth', () => {
  it('is half the window, never narrower than a step card nor wider than the widest', () => {
    expect(stepsColumnWidth(1100)).toBe(640);
    expect(stepsColumnWidth(1920)).toBe(998);
    expect(stepsColumnWidth(4000)).toBe(1120);
  });
});
