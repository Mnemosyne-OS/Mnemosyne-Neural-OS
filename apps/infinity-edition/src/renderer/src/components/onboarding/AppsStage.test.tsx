// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AppsStage.test.tsx — the « Deselect all » button over the apps of « Ton usage ».
 *
 * Every app the usages bring is ticked by default; one click unticks them all,
 * the kept choice (`mnemo:onboarding_apps`) follows, and the same button then
 * ticks them back.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import AppsStage from './AppsStage';

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
}));

const app = (id: string) => ({ id, name: id, displayName: id, description: id, category: 'productivity', tier: 'free' as const });

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: { catalog: { get: vi.fn().mockResolvedValue({ success: true, data: { apps: [app('ariadne'), app('loom')] } }) } },
  });
});

afterEach(() => cleanup());

const kept = () => JSON.parse(localStorage.getItem('mnemo:onboarding_apps') ?? 'null') as string[] | null;

describe('AppsStage — deselect all', () => {
  it('unticks every app, keeps that choice, then ticks them back', async () => {
    render(<AppsStage usages={['developer']} />);
    const all = await screen.findByTestId('onboarding-apps-all-apps');
    expect(all.textContent).toBe('onboarding.apps.unpickAll');
    await waitFor(() => expect(kept()).toEqual(['ariadne', 'loom']));

    fireEvent.click(all);
    const boxes = screen.getAllByRole('checkbox') as HTMLInputElement[];
    expect(boxes.every(b => !b.checked)).toBe(true);
    expect(kept()).toEqual([]);
    expect(all.textContent).toBe('onboarding.apps.pickAll');

    fireEvent.click(all);
    expect((screen.getAllByRole('checkbox') as HTMLInputElement[]).every(b => b.checked)).toBe(true);
    expect(kept()).toEqual(['ariadne', 'loom']);
  });
});
