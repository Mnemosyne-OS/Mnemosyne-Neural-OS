// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * onboardingSteps.test.ts — which screens an install actually runs.
 *
 * This is the file that replaces three copies of `identity.includes('developer')`
 * and two `goTo(stepIndex + 2)` jumps. The reason it deserves its own tests is
 * that every bug this shape produces is invisible in one direction: a wrong skip
 * forward still reaches the end of the wizard, and only the Back button, or a
 * profile missing a value nobody was asked for, shows it.
 */
import { describe, it, expect } from 'vitest';
import { activeSteps } from './Onboarding';
import { hasDevProfile } from './steps/enterpriseTrack';

describe('activeSteps — the consumer track', () => {
  it('keeps the Git dot until the person has actually answered', () => {
    // An unanswered identity is an UNKNOWN. Reading it as "no repositories"
    // would make the progress row shrink by one dot on the welcome screen and
    // grow again two screens later.
    expect(activeSteps({})).toContain('git');
  });

  it('drops Git once someone says they are not a developer', () => {
    expect(activeSteps({ identity: ['creative'] })).not.toContain('git');
  });

  it('keeps Git for a developer', () => {
    expect(activeSteps({ identity: ['developer'] })).toContain('git');
  });

  it('runs the voice screen and never the enterprise closing screen', () => {
    const steps = activeSteps({ identity: ['creative'] });
    expect(steps).toContain('voice');
    expect(steps).not.toContain('handover');
  });

  it('ends on the face, after the protection screen', () => {
    // Doc 192 §16: the faces come at the very end, around the brain.
    const steps = activeSteps({ identity: ['creative'] });
    expect(steps[steps.length - 1]).toBe('avatar');
    expect(steps.indexOf('avatar')).toBeGreaterThan(steps.indexOf('protection'));
  });
});

describe('activeSteps — the enterprise track', () => {
  it('skips voice: the heavy engines are off and they stay off', () => {
    expect(activeSteps({ enterprise: true, identity: ['legal'] })).not.toContain('voice');
  });

  it('skips documents, vision and gestures too: the OCR and image engines and the camera are heavy engines', () => {
    expect(activeSteps({ enterprise: true, identity: ['legal'] })).not.toContain('documents');
    expect(activeSteps({ identity: ['creative'] })).toContain('documents');
    expect(activeSteps({ enterprise: true, identity: ['legal'] })).not.toContain('vision');
    expect(activeSteps({ enterprise: true, identity: ['legal'] })).not.toContain('gestures');
    expect(activeSteps({ identity: ['creative'] })).toContain('vision');
    expect(activeSteps({ identity: ['creative'] })).toContain('gestures');
  });

  it('ends on the closing screen, after the protection one', () => {
    const steps = activeSteps({ enterprise: true, identity: ['legal'] });
    expect(steps[steps.length - 1]).toBe('handover');
    expect(steps.indexOf('handover')).toBeGreaterThan(steps.indexOf('protection'));
    // The face comes just before: the handover stays the enterprise's closing screen.
    expect(steps[steps.length - 2]).toBe('avatar');
  });

  it('keeps Git for the engineering department', () => {
    // The trap this exists for: the enterprise track calls that department
    // `engineering`, and a literal 'developer' test would skip the repository
    // screen for the only department that has repositories.
    expect(activeSteps({ enterprise: true, identity: ['engineering'] })).toContain('git');
  });

  it('drops Git for a department that has none', () => {
    expect(activeSteps({ enterprise: true, identity: ['finance'] })).not.toContain('git');
  });

  it('changes nothing else: the other eight screens are the same ones', () => {
    // Enterprise is a profile, not a fork (doc 97 §1). If this list starts
    // drifting, the two tracks have quietly become two products.
    const consumer = activeSteps({ identity: ['developer'] }).filter(s => s !== 'voice' && s !== 'documents' && s !== 'vision' && s !== 'gestures');
    const enterprise = activeSteps({ enterprise: true, identity: ['engineering'] })
      .filter(s => s !== 'handover');
    expect(enterprise).toEqual(consumer);
  });
});

describe('hasDevProfile', () => {
  it('answers for both tracks', () => {
    expect(hasDevProfile(['developer'])).toBe(true);
    expect(hasDevProfile(['engineering'])).toBe(true);
    expect(hasDevProfile(['legal', 'engineering'])).toBe(true);
  });

  it('is false for an empty declaration, which is an ANSWER', () => {
    // Someone who created only custom vaults said something: no department.
    expect(hasDevProfile([])).toBe(false);
  });

  it('is false, not a crash, for a profile that was never asked', () => {
    expect(hasDevProfile(undefined)).toBe(false);
  });
});

describe('activeSteps — the tour of an install already set up', () => {
  it('shows no screen that creates or replaces', () => {
    const steps = activeSteps({ identity: ['creative'] }, true);
    expect(steps).not.toContain('vault');
    expect(steps).not.toContain('protection');
    expect(steps).not.toContain('handover');
    expect(steps).toContain('voice');
    expect(steps).toContain('avatar');
  });

  it('leaves the first run as it was', () => {
    expect(activeSteps({ identity: ['creative'] })).toContain('vault');
  });
});

