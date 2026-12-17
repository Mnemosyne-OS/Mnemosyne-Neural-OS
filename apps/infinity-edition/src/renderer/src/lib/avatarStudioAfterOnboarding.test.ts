// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, beforeEach } from 'vitest';
import { isAvatarStudioAfterOnboarding, setAvatarStudioAfterOnboarding, takeAvatarStudioAfterOnboarding } from './avatarStudioAfterOnboarding';

describe('the Avatar Studio asked during the onboarding', () => {
  beforeEach(() => localStorage.clear());

  it('is opened once: the first board takes the ask, a later one finds nothing', () => {
    setAvatarStudioAfterOnboarding(true);
    expect(isAvatarStudioAfterOnboarding()).toBe(true);
    expect(takeAvatarStudioAfterOnboarding()).toBe(true);
    expect(takeAvatarStudioAfterOnboarding()).toBe(false);
  });

  it('taken back before the end, nothing opens', () => {
    setAvatarStudioAfterOnboarding(true);
    setAvatarStudioAfterOnboarding(false);
    expect(takeAvatarStudioAfterOnboarding()).toBe(false);
  });
});
