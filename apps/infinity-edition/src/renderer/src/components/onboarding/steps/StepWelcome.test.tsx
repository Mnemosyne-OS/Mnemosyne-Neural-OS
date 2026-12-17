// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepWelcome.test.tsx — the enterprise door, and the one thing that can break
 * it silently.
 *
 * The door is a declaration on screen one whose whole effect lands four steps
 * later, in StepLlm. Nothing in between typechecks the hand-off by value: the
 * wizard's `next()` takes a `Partial<OnboardingProfile>`, so a renamed or
 * dropped field compiles, ships, and turns the door into a button that lights
 * up and changes nothing. What is pinned here is the payload leaving this
 * screen, not the pixels.
 *
 * 🪤 framer-motion is mocked to plain <div>s by test/setup.ts, so the Continue
 * pill has no button role. It is reached by its testid.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import StepWelcome from './StepWelcome';

// The language i18n resolved (stored choice, else the OS): what the screen is written in.
const lang = vi.hoisted(() => ({ current: 'en' }));
vi.mock('../../../i18n/useI18n', () => ({
  useI18n: () => ({ t: (k: string) => k, tArray: () => [], lang: 'en', setLang: vi.fn(), languages: {} }),
  setLang: vi.fn(),
  currentLang: () => lang.current,
  LANGUAGES: { en: { label: 'English' }, fr: { label: 'Français' } },
}));

beforeEach(() => {
  localStorage.clear();
  lang.current = 'en';
  Object.defineProperty(window, 'mnemo', {
    configurable: true,
    value: { dialog: { selectFile: vi.fn() }, system: { restoreBackup: vi.fn() } },
  });
});

afterEach(() => cleanup());

function mount() {
  const onNext = vi.fn();
  const r = render(<StepWelcome onNext={onNext} />);
  return { onNext, ...r };
}

const cont = () => screen.getByTestId('welcome-continue');

describe('StepWelcome — the language and the look only (doc 192)', () => {
  it('no longer carries the Obsidian, enterprise or agent doors: they moved to the usage step', () => {
    mount();
    expect(screen.queryByTestId('welcome-enterprise')).toBeNull();
    expect(screen.queryByTestId('welcome-doors')).toBeNull();
  });

  it('hands nothing on, so coming back here never resets a declaration made on the usage step', () => {
    const { onNext } = mount();
    fireEvent.click(cont());
    expect(onNext).toHaveBeenCalledWith({});
  });

  it('offers each theme once, under its own name, and a press paints it', () => {
    // A theme row wired to another theme's key would show that name twice and its own never.
    mount();
    for (const key of ['welcome.theme_dark', 'welcome.theme_light', 'welcome.theme_tokyoNight', 'welcome.theme_glass', 'welcome.theme_hud']) {
      expect(screen.getAllByText(new RegExp(`${key.replace('.', '\\.')}$`)), key).toHaveLength(1);
    }
    fireEvent.click(screen.getByText(/welcome\.theme_hud$/));
    expect(document.documentElement.getAttribute('data-theme')).toBe('hud');
  });
});

describe('StepWelcome — the accent', () => {
  it('is violet by default, and a pick becomes the app accent (--accent-violet)', () => {
    mount();
    const swatches = screen.getAllByRole('radio');
    const violet = swatches.find(b => b.getAttribute('aria-label') === 'welcome.accentNames.violet');
    const blue = swatches.find(b => b.getAttribute('aria-label') === 'welcome.accentNames.blue');
    expect(violet?.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(blue!);
    expect(blue?.getAttribute('aria-checked')).toBe('true');
    expect(document.documentElement.style.getPropertyValue('--accent-violet')).toBe('rgb(59,130,246)');
    fireEvent.click(violet!);
    expect(document.documentElement.style.getPropertyValue('--accent-violet')).toBe('');
  });
});

describe('StepWelcome — the language ticked', () => {
  it('is the language the screen is written in, with nothing stored (a French OS ticks Français)', () => {
    lang.current = 'fr';
    mount();
    expect(screen.getByRole('button', { name: /Français/ }).textContent).toContain('✓');
    expect(screen.getByRole('button', { name: /English/ }).textContent).not.toContain('✓');
  });
});
