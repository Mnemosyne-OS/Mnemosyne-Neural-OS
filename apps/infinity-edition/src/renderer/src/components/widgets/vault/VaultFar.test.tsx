// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultFar.test.tsx — the vault window drawn, and used, from across the board.
 *
 * The rules it draws are tested next door (vaultFarModel.test.ts). What is
 * checked here is what only the DOM can answer: that the three targets reach
 * their handlers, that the badge wears the vault's colour and a state wears
 * none, that the menu opens OUT of the plane, and that it closes on a press
 * anywhere else.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import VaultFar from './VaultFar';
import type { VaultFarItem } from './vaultFarModel';

/** The real bundle, so a missing key shows up here rather than on the canvas. */
import en from '../../../i18n/locales/en.json';

function t(key: string, params?: Record<string, string | number>): string {
  const raw = key.split('.').reduce<unknown>(
    (acc, k) => (acc && typeof acc === 'object' ? (acc as Record<string, unknown>)[k] : undefined),
    en as unknown,
  );
  const text = typeof raw === 'string' ? raw : key;
  return params
    ? Object.entries(params).reduce((s, [k, v]) => s.replace(`{{${k}}}`, String(v)), text)
    : text;
}

/** The accents a vault carries everywhere it is drawn (vaultAccent). */
const BLUE = 'rgba(10, 132, 255, 1)';
const TEAL = 'rgba(0, 190, 220, 1)';
/** jsdom normalises a fully opaque rgba() to rgb(), so assert on the channels. */
const TEAL_CHANNELS = '0, 190, 220';

const ITEMS: VaultFarItem[] = [
  { id: 'dev', name: 'Dev', count: 1240, isApp: false, accent: BLUE },
  { id: 'perso', name: 'Perso', count: 0, isApp: false, accent: TEAL },
  { id: 'research', name: 'Research', count: null, isApp: false, accent: BLUE },
];

/** Every vault at full attention — the Pad's own default. */
const ALL = { dev: 100, perso: 100, research: 100 };
/** Only Perso answers. */
const SOLO_PERSO = { dev: 0, perso: 100, research: 0 };

function setup(over: Partial<Parameters<typeof VaultFar>[0]> = {}) {
  const handlers = { onCreate: vi.fn(), onSolo: vi.fn(), onAll: vi.fn() };
  const utils = render(
    <VaultFar
      items={ITEMS}
      weights={ALL}
      loading={false}
      canCreate
      t={t}
      {...handlers}
      {...over}
    />,
  );
  return { handlers, ...utils };
}

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { cleanup(); });

describe('VaultFar — the three targets', () => {
  it('puts the frequent act on a button that reaches its handler', () => {
    const { handlers } = setup();
    fireEvent.click(screen.getByTestId('vault-far-create'));
    expect(handlers.onCreate).toHaveBeenCalled();
  });

  it('renders NO create button when there is nowhere to create a vault', () => {
    // A control that leads nowhere is worse than none at all.
    setup({ canCreate: false });
    expect(screen.queryByTestId('vault-far-create')).not.toBeInTheDocument();
    expect(screen.getByTestId('vault-far-all')).toBeInTheDocument();
  });

  it('brings every vault back in one press', () => {
    const { handlers } = setup({ weights: SOLO_PERSO });
    fireEvent.click(screen.getByTestId('vault-far-all'));
    expect(handlers.onAll).toHaveBeenCalled();
  });

  it('sits the two acts side by side, so the selector keeps the height', () => {
    setup();
    const all = screen.getByTestId('vault-far-all');
    const create = screen.getByTestId('vault-far-create');
    expect(all.parentElement).toBe(create.parentElement);
    expect(all.parentElement).not.toBe(screen.getByTestId('vault-far-picker').parentElement);
  });

  it('wears the "all" state rather than offering it as a suggestion', () => {
    setup({ weights: ALL });
    expect(screen.getByTestId('vault-far-all')).toHaveAttribute('aria-pressed', 'true');
    cleanup();
    setup({ weights: SOLO_PERSO });
    expect(screen.getByTestId('vault-far-all')).toHaveAttribute('aria-pressed', 'false');
  });

  it('leaves the create button no pressed state — it is an act, not a state', () => {
    setup();
    expect(screen.getByTestId('vault-far-create')).not.toHaveAttribute('aria-pressed');
  });

  it('has nothing to press when there is no vault at all', () => {
    setup({ items: [] });
    expect(screen.getByTestId('vault-far-picker')).toBeDisabled();
    expect(screen.getByTestId('vault-far-all')).toBeDisabled();
  });
});

describe('VaultFar — the badge', () => {
  it('writes the vault name IN FULL, in the colour that vault wears elsewhere', () => {
    setup({ weights: SOLO_PERSO });
    const badge = screen.getByTestId('vault-far-badge');
    expect(badge).toHaveTextContent('Perso');
    expect(badge.style.color).toContain(TEAL_CHANNELS);
    expect(badge.style.background).toContain(TEAL_CHANNELS);
    // Not clipped: a name cut to three letters is what the badge exists to stop.
    expect(badge.style.textOverflow).not.toBe('ellipsis');
    expect(badge.style.overflowWrap).toBe('anywhere');
  });

  it('gives a STATE no colour — it is not a place you can be', () => {
    for (const weights of [ALL, { dev: 70, perso: 30, research: 100 }, { dev: 0, perso: 0, research: 0 }]) {
      setup({ weights });
      const badge = screen.getByTestId('vault-far-badge');
      expect(badge.style.color).toBe('var(--text-secondary)');
      expect(badge.style.background).toBe('transparent');
      cleanup();
    }
  });

  it('shows the count of the vault it names, and an absence as an absence', () => {
    setup({ weights: { dev: 0, perso: 100, research: 0 } });
    expect(screen.getByTestId('vault-far-picker')).toHaveTextContent('0');
    cleanup();
    setup({ weights: { dev: 0, perso: 0, research: 100 } });
    expect(screen.getByTestId('vault-far-picker')).toHaveTextContent('—');
  });

  it('is centred on the control, so it reads as a badge and not as a row', () => {
    setup({ weights: SOLO_PERSO });
    const picker = screen.getByTestId('vault-far-picker');
    expect(picker.style.alignItems).toBe('center');
    expect(picker.style.textAlign).toBe('center');
  });

  it('says what it is looking at rather than naming a vault it cannot back up', () => {
    setup({ loading: true, items: [] });
    expect(screen.getByTestId('vault-far-badge')).toHaveTextContent(en.vaultWidget.far.loading);
    cleanup();
    setup({ loading: false, items: [] });
    expect(screen.getByTestId('vault-far-badge')).toHaveTextContent(en.vaultWidget.emptyTitle);
  });
});

describe('VaultFar — the menu', () => {
  it('is closed until asked, then lists every vault', () => {
    setup();
    expect(screen.queryByTestId('vault-far-menu')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('vault-far-picker'));
    expect(screen.getByTestId('vault-far-menu')).toBeInTheDocument();
    for (const item of ITEMS) {
      expect(screen.getByTestId(`vault-far-option-${item.id}`)).toBeInTheDocument();
    }
  });

  it('opens OUT of the canvas plane, which is what makes it readable', () => {
    // Rendered inside the widget it would be painted at the board's zoom; at
    // 40% a menu row is three pixels tall. The portal is not in the plane.
    setup();
    fireEvent.click(screen.getByTestId('vault-far-picker'));
    const menu = screen.getByTestId('vault-far-menu');
    expect(menu.closest('[data-testid="vault-far"]')).toBeNull();
    expect(menu.parentElement).toBe(document.body);
  });

  it('marks the one that is answering, and paints it in its own colour', () => {
    setup({ weights: SOLO_PERSO });
    fireEvent.click(screen.getByTestId('vault-far-picker'));
    const row = screen.getByTestId('vault-far-option-perso');
    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(within(row).getByText('Perso').style.color).toContain(TEAL_CHANNELS);
    expect(screen.getByTestId('vault-far-option-dev')).toHaveAttribute('aria-selected', 'false');
  });

  it('marks nothing while the attention is a mix', () => {
    setup({ weights: { dev: 70, perso: 30, research: 100 } });
    fireEvent.click(screen.getByTestId('vault-far-picker'));
    for (const item of ITEMS) {
      expect(screen.getByTestId(`vault-far-option-${item.id}`)).toHaveAttribute('aria-selected', 'false');
    }
  });

  it('solos the vault it is handed, and closes', () => {
    const { handlers } = setup();
    fireEvent.click(screen.getByTestId('vault-far-picker'));
    fireEvent.click(screen.getByTestId('vault-far-option-dev'));
    expect(handlers.onSolo).toHaveBeenCalledWith('dev');
    expect(screen.queryByTestId('vault-far-menu')).not.toBeInTheDocument();
  });

  it('closes on a POINTER press anywhere else', () => {
    // 🪤 The bug this replaces: the listener was on `mousedown`, and the canvas
    // pan calls preventDefault() on its pointerdown — which suppresses the
    // compatibility mouse events. Clicking the plane, the one place you click
    // to dismiss something, never reached it.
    const { handlers } = setup();
    fireEvent.click(screen.getByTestId('vault-far-picker'));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('vault-far-menu')).not.toBeInTheDocument();
    expect(handlers.onSolo).not.toHaveBeenCalled();
  });

  it('does not close on a press inside itself', () => {
    setup();
    fireEvent.click(screen.getByTestId('vault-far-picker'));
    fireEvent.pointerDown(screen.getByTestId('vault-far-option-dev'));
    expect(screen.getByTestId('vault-far-menu')).toBeInTheDocument();
  });

  it('closes on Escape without touching the attention', () => {
    const { handlers } = setup();
    fireEvent.click(screen.getByTestId('vault-far-picker'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('vault-far-menu')).not.toBeInTheDocument();
    expect(handlers.onSolo).not.toHaveBeenCalled();
  });

  it('says whether it is open, for anything that is not looking at pixels', () => {
    setup();
    const picker = screen.getByTestId('vault-far-picker');
    expect(picker).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(picker);
    expect(picker).toHaveAttribute('aria-expanded', 'true');
  });
});
