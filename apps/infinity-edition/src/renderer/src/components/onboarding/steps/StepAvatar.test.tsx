// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepAvatar.test.tsx — the onboarding's last step (doc 192 §16): the word of
 * prevention is always in view, its two definitions slide open on a click and
 * by themselves on the first face picked, and Finish hands over exactly once
 * (the last step's onNext is the async finalize).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import StepAvatar from './StepAvatar';
import { AVATAR_FAMILIES, ringLayout } from '../avatarFamilies';

vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k }),
}));
vi.mock('../../../lib/useLicensed', () => ({ useLicensed: () => true }));
vi.mock('../../widgets/avatarStudio/FaceThumb', () => ({ FaceThumbById: () => null }));

const face = vi.hoisted(() => ({ current: { face: 'none', colors: 'theme' } as { face: string; colors: string } }));
vi.mock('../../../theme/useAiFace', async () => {
  const { useState } = await import('react');
  return {
    useAiFace: () => {
      const [cfg, setCfg] = useState(face.current);
      return [cfg, (patch: Partial<typeof cfg>) => setCfg(c => ({ ...c, ...patch }))];
    },
  };
});

beforeEach(() => { localStorage.clear(); face.current = { face: 'none', colors: 'theme' }; });
afterEach(() => cleanup());

const toggle = () => screen.getByRole('button', { name: /onboarding\.finale\.whatToggle/ });

describe('StepAvatar', () => {
  it('shows the prevention and the relationship before any face is picked', () => {
    render(<StepAvatar onNext={vi.fn()} onStage />);
    expect(screen.getByText('onboarding.finale.notice')).toBeTruthy();
    expect(screen.getByText('onboarding.finale.relation')).toBeTruthy();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('slides the definitions open on a click', () => {
    render(<StepAvatar onNext={vi.fn()} onStage />);
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('opens them by itself the first time a face is picked', () => {
    render(<StepAvatar onNext={vi.fn()} onStage={false} />);
    fireEvent.click(screen.getByRole('radio', { name: 'profile.face.woman' }));
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('draws the faces in the step only when the stage is not there', () => {
    const { unmount } = render(<StepAvatar onNext={vi.fn()} onStage />);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    unmount();
    render(<StepAvatar onNext={vi.fn()} onStage={false} />);
    expect(screen.getAllByRole('radio')).toHaveLength(AVATAR_FAMILIES.reduce((n, f) => n + f.faces.length, 0));
  });

  it('hands over the name given, or Mnemosyne when left empty', () => {
    const onNext = vi.fn();
    const { unmount } = render(<StepAvatar onNext={onNext} onStage />);
    fireEvent.click(screen.getByTestId('onboarding-avatar-finish'));
    expect(onNext).toHaveBeenLastCalledWith({ aiName: 'Mnemosyne', userName: undefined });
    unmount();
    render(<StepAvatar onNext={onNext} onStage />);
    fireEvent.change(screen.getByTestId('onboarding-ai-name'), { target: { value: '  Irina ' } });
    fireEvent.click(screen.getByTestId('onboarding-avatar-finish'));
    expect(onNext).toHaveBeenLastCalledWith({ aiName: 'Irina', userName: undefined });
  });

  it('asks what she calls the person, and hands it over trimmed', () => {
    const onNext = vi.fn();
    render(<StepAvatar onNext={onNext} onStage initialUserName="Alex" />);
    const input = screen.getByTestId('onboarding-user-name') as HTMLInputElement;
    expect(input.value).toBe('Alex');
    fireEvent.change(input, { target: { value: '  Tony ' } });
    fireEvent.click(screen.getByTestId('onboarding-avatar-finish'));
    expect(onNext).toHaveBeenLastCalledWith({ aiName: 'Mnemosyne', userName: 'Tony' });
  });

  it('hands over once, however many clicks', () => {
    const onNext = vi.fn();
    render(<StepAvatar onNext={onNext} onStage />);
    const finish = screen.getByTestId('onboarding-avatar-finish');
    fireEvent.click(finish);
    fireEvent.click(finish);
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});

describe('StepAvatar, the last button', () => {
  it('wakes the assistant up when it ends the onboarding', () => {
    render(<StepAvatar onNext={vi.fn()} onStage />);
    expect(screen.getByTestId('onboarding-avatar-finish').textContent).toBe('onboarding.finale.awaken');
  });

  it('only continues when the enterprise handover follows', () => {
    render(<StepAvatar onNext={vi.fn()} onStage last={false} />);
    expect(screen.getByTestId('onboarding-avatar-finish').textContent).toBe('onboarding.continue');
  });
});

describe('ringLayout', () => {
  it('places every face once, each family in one run', () => {
    const { faces, labels } = ringLayout();
    const all = AVATAR_FAMILIES.flatMap(f => f.faces);
    expect(faces.map(f => f.id)).toEqual(all);
    expect(new Set(faces.map(f => `${f.x.toFixed(2)},${f.y.toFixed(2)}`)).size).toBe(all.length);
    expect(labels.map(l => l.family)).toEqual(AVATAR_FAMILIES.map(f => f.id));
  });

  it('centres the first family at the top', () => {
    const { faces } = ringLayout();
    const humans = faces.filter(f => f.family === 'humans');
    const midX = humans.reduce((s, f) => s + f.x, 0) / humans.length;
    expect(midX).toBeCloseTo(50, 5);
    expect(Math.min(...faces.map(f => f.y))).toBe(Math.min(...humans.map(f => f.y)));
  });
});
