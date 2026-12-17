// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamWakeReport — a night that sorted nothing must not look like a night with
 * nothing to sort.
 *
 * The pill used to render only when `updated > 0`, so a run that read 200
 * memories and filed NONE showed no pill at all, which reads as "the sorter had
 * no work". Both numbers are shown now, and the invariant the scanner enforces
 * (updated + refused === scanned) makes "0/200" say the whole thing.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import DreamWakeReport, { type DreamNightRun } from './DreamWakeReport';

/** The component takes `t` as a prop, so the keys come back verbatim. */
function renderNight(night: DreamNightRun) {
  return render(
    <DreamWakeReport
      night={night}
      nightTopics={[]}
      nightMinutes={0}
      onGreet={() => {}}
      t={(k: string) => k}
    />,
  );
}

describe('DreamWakeReport — the spine-sort pill', () => {
  it('shows filed over read when the night filed nothing', () => {
    renderNight({ spineSort: { updated: 0, scanned: 200 } });
    expect(screen.getByText(/dreamlab\.sorted: 0\/200/)).toBeInTheDocument();
  });

  it('shows both numbers on a successful night too', () => {
    renderNight({ spineSort: { updated: 173, scanned: 200 } });
    expect(screen.getByText(/dreamlab\.sorted: 173\/200/)).toBeInTheDocument();
  });

  it('stays silent when the sorter genuinely read nothing', () => {
    // Nothing scanned is the one case where no pill is the honest answer.
    renderNight({ spineSort: { updated: 0, scanned: 0 } });
    expect(screen.queryByText(/dreamlab\.sorted/)).not.toBeInTheDocument();
  });

  it('stays silent when a night carries no sort at all', () => {
    renderNight({ spineSort: null });
    expect(screen.queryByText(/dreamlab\.sorted/)).not.toBeInTheDocument();
  });

  it('does not invent a total for an older record that has no scanned', () => {
    // Records written before `scanned` was carried must not render "0/undefined".
    renderNight({ spineSort: { updated: 5 } });
    expect(screen.queryByText(/dreamlab\.sorted/)).not.toBeInTheDocument();
  });
});
