// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EmbedHoldControl — the title bar's vectorisation pause (main/models/embedHold).
 *
 * What is worth a test: the carried question opens by itself (it is the one
 * thing main waits on), each choice sends what it says, the count is said or
 * its absence is said (never a 0 nobody measured), and a refusal is shown.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../../i18n/useI18n', () => ({
  useI18n: () => ({
    t: (k: string, p?: Record<string, string>) => (p ? `${k}:${Object.values(p).join(',')}` : k),
  }),
}));

import EmbedHoldControl from './EmbedHoldControl';
import { holdMinutesLeft } from './embedHoldModel';

const model = () => window.mnemo.model as unknown as {
  setEmbedHold: ReturnType<typeof vi.fn>;
  embedDebt: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  model().setEmbedHold.mockReset().mockResolvedValue({ success: true, data: { busy: false, paused: false, hold: null, carried: false } });
  model().embedDebt.mockReset().mockResolvedValue({ success: true, data: { owed: 37 } });
});

describe('EmbedHoldControl', () => {
  it('while something vectorises: the menu offers the durations, and each sends what it says', async () => {
    render(<EmbedHoldControl state={{ busy: true, paused: false, hold: null }} />);
    expect(screen.queryByTestId('embed-hold-menu')).toBeNull();
    fireEvent.click(screen.getByTestId('embed-hold-chip'));
    fireEvent.click(screen.getByTestId('embed-hold-60'));
    await waitFor(() => expect(model().setEmbedHold).toHaveBeenCalledWith({ minutes: 60 }));
    fireEvent.click(screen.getByTestId('embed-hold-chip'));
    fireEvent.click(screen.getByTestId('embed-hold-restart'));
    await waitFor(() => expect(model().setEmbedHold).toHaveBeenCalledWith({ untilRestart: true }));
    // Nothing to resume while nothing is held.
    fireEvent.click(screen.getByTestId('embed-hold-chip'));
    expect(screen.queryByTestId('embed-hold-resume')).toBeNull();
  });

  it('while paused: the chip says so, and Resume ends the hold', async () => {
    render(<EmbedHoldControl state={{ busy: false, paused: true, hold: { kind: 'restart' } }} />);
    expect(screen.getByTestId('embed-hold-chip').textContent).toContain('embedHold.pausedRestart');
    fireEvent.click(screen.getByTestId('embed-hold-chip'));
    fireEvent.click(screen.getByTestId('embed-hold-resume'));
    await waitFor(() => expect(model().setEmbedHold).toHaveBeenCalledWith(null));
  });

  it('closed while paused: the question opens by itself with the count, and "catch up" ends the hold', async () => {
    render(<EmbedHoldControl state={{ busy: false, paused: true, hold: { kind: 'restart' }, carried: true }} />);
    expect(screen.getByTestId('embed-hold-menu')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('embed-hold-menu').textContent).toContain('embedHold.owed:37'));
    fireEvent.click(screen.getByTestId('embed-hold-catchup'));
    await waitFor(() => expect(model().setEmbedHold).toHaveBeenCalledWith(null));
  });

  it('"later" keeps the hold until the next restart', async () => {
    render(<EmbedHoldControl state={{ busy: false, paused: true, hold: { kind: 'restart' }, carried: true }} />);
    fireEvent.click(screen.getByTestId('embed-hold-later'));
    await waitFor(() => expect(model().setEmbedHold).toHaveBeenCalledWith({ untilRestart: true }));
  });

  it('🎭 a count nobody could read is said, never shown as a number', async () => {
    model().embedDebt.mockResolvedValue({ success: true, data: { owed: null } });
    render(<EmbedHoldControl state={{ busy: false, paused: true, hold: { kind: 'restart' }, carried: true }} />);
    await waitFor(() => expect(screen.getByTestId('embed-hold-menu').textContent).toContain('embedHold.owedUnknown'));
  });

  it('a refused change is shown, and the menu stays', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    model().setEmbedHold.mockResolvedValue({ success: false, error: 'BAD_REQUEST' });
    render(<EmbedHoldControl state={{ busy: true, paused: false, hold: null }} />);
    fireEvent.click(screen.getByTestId('embed-hold-chip'));
    fireEvent.click(screen.getByTestId('embed-hold-30'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('embedHold.failed'));
    expect(screen.getByTestId('embed-hold-menu')).toBeTruthy();
  });
});

describe('embedHoldModel', () => {
  it('rounds the time left UP, and says nothing past the deadline', () => {
    expect(holdMinutesLeft({ kind: 'timed', until: 1000 + 20_000 }, 1000)).toBe(1);
    expect(holdMinutesLeft({ kind: 'timed', until: 1000 + 60_000 }, 1000)).toBe(1);
    expect(holdMinutesLeft({ kind: 'timed', until: 1000 + 60_001 }, 1000)).toBe(2);
    expect(holdMinutesLeft({ kind: 'timed', until: 500 }, 1000)).toBeNull();
    expect(holdMinutesLeft({ kind: 'restart' }, 1000)).toBeNull();
  });
});

// The mocked t() above never reads the locale, so it could not see that the
// strings said `{h}` where the real interpolate() fills `{{h}}` only: the menu
// showed "{h} h" for 4 days (Tony, 2026-10-04, "j'ai pas le nombre d'heures").
// This reads the real bundles: every placeholder the component passes is there.
describe('EmbedHoldControl — the locale strings carry the placeholders the component fills', () => {
  const PARAMS: Record<string, string[]> = {
    pausedFor: ['time'], leftMinutes: ['m'], leftHours: ['h', 'm'],
    forMinutes: ['m'], forHours: ['h'], owed: ['count'],
  };
  for (const lang of ['fr', 'en', 'es', 'de', 'pt', 'ru', 'zh']) {
    it(`${lang}: every {{param}} is spelled the way interpolate() reads it`, async () => {
      const bundle = (await import(`../../i18n/locales/${lang}.json`)).default as { embedHold: Record<string, string> };
      for (const [key, names] of Object.entries(PARAMS)) {
        for (const name of names) expect(bundle.embedHold[key], `${lang}.embedHold.${key}`).toContain(`{{${name}}}`);
      }
    });
  }
});
