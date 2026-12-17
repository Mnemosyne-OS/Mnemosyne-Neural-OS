// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The Obsidian and enterprise declarations, made on the usage step since doc 192
 * (they moved off the welcome screen, 2026-10-29). What is pinned is the
 * payload leaving this screen: StepLlm reads `enterprise` four steps later, and
 * nothing in between typechecks the hand-off by value.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import StepIdentity from './StepIdentity';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

afterEach(() => cleanup());

const door = () => screen.getByTestId('welcome-enterprise');
const cont = () => screen.getByText('onboarding.continue');

describe('StepIdentity — the enterprise and Obsidian doors', () => {
  it('are offered beside the usage tiles, off until someone says so', () => {
    const onNext = vi.fn();
    render(<StepIdentity onNext={onNext} />);
    expect(door().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(screen.getByTestId('identity-student'));
    fireEvent.click(cont());
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ obsidianUser: false, enterprise: false, identity: ['student'] }));
  });

  it('hand the enterprise declaration on under the field StepLlm reads, with the departments', () => {
    const onNext = vi.fn();
    render(<StepIdentity onNext={onNext} />);
    fireEvent.click(door());
    // The tiles speak departments now.
    expect(screen.queryByTestId('identity-legal')).not.toBeNull();
    fireEvent.click(screen.getByTestId('identity-legal'));
    fireEvent.click(cont());
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ enterprise: true, identity: ['legal'] }));
  });

  it('a persona picked before switching to enterprise is not carried into the departments', () => {
    const onNext = vi.fn();
    render(<StepIdentity onNext={onNext} />);
    fireEvent.click(screen.getByTestId('identity-student'));
    fireEvent.click(door());
    fireEvent.click(screen.getByTestId('identity-legal'));
    fireEvent.click(cont());
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ identity: ['legal'] }));
  });

  it('are independent: an organisation may use Obsidian too', () => {
    const onNext = vi.fn();
    render(<StepIdentity onNext={onNext} />);
    fireEvent.click(screen.getByTestId('welcome-source-obsidian'));
    fireEvent.click(door());
    fireEvent.click(screen.getByTestId('identity-legal'));
    fireEvent.click(cont());
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ obsidianUser: true, enterprise: true }));
  });

  it('coming back to the screen, the declarations made before are still on', () => {
    render(<StepIdentity onNext={vi.fn()} enterprise obsidianUser />);
    expect(door().getAttribute('aria-pressed')).toBe('true');
  });
});

describe('StepIdentity — the graphify door (doc 208 §5.11)', () => {
  const tile = () => screen.queryByTestId('welcome-source-graphify');

  it('is offered to a developer only, consumer or enterprise track', () => {
    render(<StepIdentity onNext={vi.fn()} />);
    expect(tile()).toBeNull();
    fireEvent.click(screen.getByTestId('identity-student'));
    expect(tile()).toBeNull();
    fireEvent.click(screen.getByTestId('identity-developer'));
    expect(tile()).not.toBeNull();
    cleanup();
    render(<StepIdentity onNext={vi.fn()} />);
    fireEvent.click(door());
    fireEvent.click(screen.getByTestId('identity-engineering'));
    expect(tile()).not.toBeNull();
  });

  it('hands graphifyUser on, and tells the stage', () => {
    const onNext = vi.fn();
    const onSourcesChange = vi.fn();
    render(<StepIdentity onNext={onNext} onSourcesChange={onSourcesChange} />);
    fireEvent.click(screen.getByTestId('identity-developer'));
    fireEvent.click(tile()!);
    expect(onSourcesChange).toHaveBeenLastCalledWith(expect.objectContaining({ graphify: true }));
    fireEvent.click(cont());
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ graphifyUser: true, identity: ['developer'] }));
  });

  it('is dropped with the developer profile: no hidden graphify user leaves this screen', () => {
    const onNext = vi.fn();
    const onSourcesChange = vi.fn();
    render(<StepIdentity onNext={onNext} onSourcesChange={onSourcesChange} />);
    fireEvent.click(screen.getByTestId('identity-developer'));
    fireEvent.click(tile()!);
    fireEvent.click(screen.getByTestId('identity-student'));
    fireEvent.click(screen.getByTestId('identity-developer')); // unticked
    expect(tile()).toBeNull();
    expect(onSourcesChange).toHaveBeenLastCalledWith(expect.objectContaining({ graphify: false }));
    fireEvent.click(cont());
    expect(onNext).toHaveBeenCalledWith(expect.objectContaining({ graphifyUser: false, identity: ['student'] }));
  });
});
