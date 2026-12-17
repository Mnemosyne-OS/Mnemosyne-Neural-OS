// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CockpitCardView.meter.test.tsx — a card's gauge (MnemoVulns, 2026-10-05).
 *
 * The module gives counts, the host draws coloured squares. The rules: an
 * unreadable meter is dropped (no gauge of invented counts), the squares lit
 * follow the module's own honest-ends rule so the card and the cartridge show
 * the same gauge, and no meter means no gauge at all.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import CockpitCardView from './CockpitCardView';
import { meterLit, sanitizeCard, METER_BLOCKS, METER_BLOCKS_MAX, METER_BLOCKS_MIN } from './cockpitModel';
import { resetCockpitFieldsForTests, setCockpitField } from './useCockpitFields';
import { resetCockpitPaletteForTests } from './useCockpitPalette';

const NOW = new Date('2026-10-05T20:00:00.000Z').getTime();
const base = { id: 'vulns:p', title: 'p', tone: 'alert', seenAt: new Date(NOW).toISOString(), lines: ['57/290 fixed'], snapshot: true };

describe('the meter a module hands', () => {
  it('keeps whole counts, done within total, on the blocks asked (bounded)', () => {
    expect(sanitizeCard({ ...base, meter: { done: 57, total: 290, blocks: 16 } })!.meter).toEqual({ done: 57, total: 290, blocks: 16 });
    expect(sanitizeCard({ ...base, meter: { done: 1, total: 2 } })!.meter!.blocks).toBe(METER_BLOCKS);
    expect(sanitizeCard({ ...base, meter: { done: 1, total: 2, blocks: 999 } })!.meter!.blocks).toBe(METER_BLOCKS_MAX);
    expect(sanitizeCard({ ...base, meter: { done: 1, total: 2, blocks: 1 } })!.meter!.blocks).toBe(METER_BLOCKS_MIN);
  });

  it('drops a meter it cannot read, never draws invented counts', () => {
    for (const meter of [null, 'x', { done: 3, total: 2 }, { done: -1, total: 2 }, { done: 1.5, total: 2 }, { done: 0, total: 0 }, { done: '1', total: 2 }]) {
      expect(sanitizeCard({ ...base, meter })).not.toHaveProperty('meter');
    }
  });

  it('lights squares with honest ends: any progress lights one, only done lights all', () => {
    expect(meterLit({ done: 0, total: 290, blocks: 16 })).toBe(0);
    expect(meterLit({ done: 1, total: 1000, blocks: 16 })).toBe(1);
    expect(meterLit({ done: 57, total: 290, blocks: 16 })).toBe(3);
    expect(meterLit({ done: 289, total: 290, blocks: 16 })).toBe(15);
    expect(meterLit({ done: 290, total: 290, blocks: 16 })).toBe(16);
  });
});

describe('the gauge on the card', () => {
  beforeEach(() => { resetCockpitFieldsForTests(); resetCockpitPaletteForTests(); localStorage.setItem('mnemo_lang', 'en'); });
  afterEach(() => { cleanup(); });

  it('draws the blocks, the lit ones first, and keeps the line in words', () => {
    render(<CockpitCardView card={sanitizeCard({ ...base, meter: { done: 57, total: 290, blocks: 16 } })!} publishedAt={NOW} now={NOW} />);
    const squares = [...screen.getByTestId('cockpit-meter').children].map((el) => (el as HTMLElement).dataset.on);
    expect(squares).toEqual([...Array(3).fill('1'), ...Array(13).fill('0')]);
    expect(screen.getByText('57/290 fixed')).toBeTruthy();
  });

  it('hides the gauge with the lines: a folded card, or the detail line switched off', () => {
    const card = sanitizeCard({ ...base, meter: { done: 57, total: 290, blocks: 16 } })!;
    const folded = render(<CockpitCardView card={card} publishedAt={NOW} now={NOW} collapsed />);
    expect(screen.queryByTestId('cockpit-meter')).toBeNull();
    folded.unmount();
    act(() => { setCockpitField('detail', false); });
    render(<CockpitCardView card={card} publishedAt={NOW} now={NOW} />);
    expect(screen.queryByTestId('cockpit-meter')).toBeNull();
    expect(screen.queryByText('57/290 fixed')).toBeNull();
  });

  it('draws no gauge without a meter', () => {
    render(<CockpitCardView card={sanitizeCard(base)!} publishedAt={NOW} now={NOW} />);
    expect(screen.queryByTestId('cockpit-meter')).toBeNull();
  });
});
