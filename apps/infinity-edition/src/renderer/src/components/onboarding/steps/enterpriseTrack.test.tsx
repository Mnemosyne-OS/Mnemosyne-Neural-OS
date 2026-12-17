// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * enterpriseTrack.test.tsx — the departments: which vocabulary the identity
 * screen speaks, and which ids count as enterprise.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import StepIdentity from './StepIdentity';
import {
  ENTERPRISE_OPTION_KEYS, isEnterpriseProfile,
} from './enterpriseTrack';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

afterEach(() => cleanup());

describe('StepIdentity — which vocabulary the screen speaks', () => {
  it('offers personas by default', () => {
    render(<StepIdentity onNext={vi.fn()} />);
    expect(screen.queryByTestId('identity-developer')).not.toBeNull();
    expect(screen.queryByTestId('identity-legal')).toBeNull();
  });

  it('offers departments on the enterprise track', () => {
    // The screenshot that started this: an organisation reaching screen two and
    // being asked to choose between Student, Maker and "Personal — journal,
    // reflections, daily life".
    render(<StepIdentity onNext={vi.fn()} enterprise />);
    for (const key of ENTERPRISE_OPTION_KEYS) {
      expect(screen.queryByTestId(`identity-${key}`)).not.toBeNull();
    }
    expect(screen.queryByTestId('identity-personal')).toBeNull();
  });

  it('hands the department ids onward, in the order they were picked', () => {
    const onNext = vi.fn();
    render(<StepIdentity onNext={onNext} enterprise />);
    fireEvent.click(screen.getByTestId('identity-legal'));
    fireEvent.click(screen.getByTestId('identity-engineering'));
    fireEvent.click(screen.getByText('onboarding.continue'));
    expect(onNext).toHaveBeenCalledWith(
      expect.objectContaining({ identity: ['legal', 'engineering'] }),
    );
  });
});

describe('isEnterpriseProfile', () => {
  it('does not claim a consumer persona', () => {
    expect(isEnterpriseProfile('personal')).toBe(false);
    expect(isEnterpriseProfile('developer')).toBe(false);
  });

  it('claims every department it introduced', () => {
    for (const key of ENTERPRISE_OPTION_KEYS) expect(isEnterpriseProfile(key)).toBe(true);
  });
});
