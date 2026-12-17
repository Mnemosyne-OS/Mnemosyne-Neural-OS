// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OffCatalogNotice.test.tsx — the sign over the announced tiles.
 *
 * Assertions are on SENTENCES, resolved from the real en.json: matching a key
 * would pass on a screen rendering "hub.offCatalog.slotTaken" to a human.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { OffCatalogNotice } from './OffCatalogNotice';
import { SlotConfirmDialog } from './SlotConfirmDialog';
import en from '../../../i18n/locales/en.json';

function t(key: string, params?: Record<string, string | number>): string {
  const raw = key.split('.').reduce<unknown>((acc, part) => {
    if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[part];
    return undefined;
  }, en as unknown);
  const text = typeof raw === 'string' ? raw : key;
  return params
    ? text.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole))
    : text;
}

function show(over: Partial<React.ComponentProps<typeof OffCatalogNotice>> = {}) {
  const onGetLicense = vi.fn();
  render(
    <OffCatalogNotice
      t={t}
      status={{ count: 0, allowed: true }}
      count={4}
      onGetLicense={onGetLicense}
      {...over}
    />,
  );
  return { onGetLicense };
}

afterEach(() => { cleanup(); });

describe('the sign follows its tiles', () => {
  it('says how many are on screen', () => {
    show({ count: 3 });
    expect(screen.getByText(/3 cartridges the catalog does not carry/i)).toBeInTheDocument();
  });

  it('🚨 is gone when no announced tile is visible', () => {
    // A standing warning about tiles nobody can see is noise, and it is how a
    // warning stops being read where it matters.
    show({ count: 0 });
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });
});

describe('the confirmation dialog', () => {
  it('🚨 lets go of its Escape listener when it closes', async () => {
    // CONVENTIONS rule 10. A dialog that keeps listening after it is gone
    // answers a keypress meant for whatever is on screen now — and the handler
    // it runs is a CANCEL bound to a press nobody is making any more.
    const onCancel = vi.fn();
    const { unmount } = render(
      <SlotConfirmDialog
        t={t}
        app={{ displayName: 'Ariadne', gitUrl: 'https://x/y' } as never}
        verdict="free"
        onCancel={onCancel}
        onConfirm={vi.fn()}
      />,
    );
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(onCancel).toHaveBeenCalledTimes(1);

    unmount();
    await act(async () => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('the four wordings of one slot', () => {
  it('a free slot says what pressing costs', () => {
    show();
    expect(screen.getByText(/spends your one free external-cartridge slot/i)).toBeInTheDocument();
  });

  it('🚨 an unread quota names its own blindness instead of picking a side', () => {
    show({ status: null });
    expect(screen.getByText(/could not read where yours stands/i)).toBeInTheDocument();
    expect(screen.queryByText(/spends your one free/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/already spent/i)).not.toBeInTheDocument();
  });

  it('a lifted limit talks about the license, never about "your one free slot"', () => {
    show({ status: { count: 3, allowed: true } });
    expect(screen.getByText(/External cartridges already added: 3/)).toBeInTheDocument();
    expect(screen.queryByText(/spends your one free/i)).not.toBeInTheDocument();
  });

  it('🚨 a spent slot offers the one way out that is not "try again"', async () => {
    const { onGetLicense } = show({ status: { count: 1, allowed: false } });
    expect(screen.getByText(/already spent/i)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button')); });
    expect(onGetLicense).toHaveBeenCalled();
  });

  it('the license button is offered ONLY under a refusal', () => {
    show({ status: { count: 0, allowed: true } });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    cleanup();
    show({ status: null });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    cleanup();
    show({ status: { count: 2, allowed: true } });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('SlotConfirmDialog, what the next press costs', () => {
  it('says the next external cartridges will be blocked before the slot is spent', () => {
    render(<SlotConfirmDialog t={t} app={null} verdict="free" onCancel={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByText(en.hub.slotConfirm.blocksNext, { exact: false })).toBeTruthy();
  });

  it('offers the license, purchase prepared, once the slot is taken', () => {
    const onCancel = vi.fn();
    const seen: string[] = [];
    const listen = (e: Event) => seen.push(e.type);
    window.addEventListener('mnemo:wallet-buy-license', listen);
    render(<SlotConfirmDialog t={t} app={null} verdict="taken" count={1} onCancel={onCancel} onConfirm={vi.fn()} />);
    expect(screen.queryByText(en.hub.slotConfirm.blocksNext, { exact: false })).toBeNull();
    fireEvent.click(screen.getByText(en.hub.slotConfirm.getLicense, { exact: false }));
    window.removeEventListener('mnemo:wallet-buy-license', listen);
    expect(seen).toEqual(['mnemo:wallet-buy-license']);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
