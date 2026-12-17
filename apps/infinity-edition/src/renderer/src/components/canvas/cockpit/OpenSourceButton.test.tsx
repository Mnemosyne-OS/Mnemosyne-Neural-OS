// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const launchAppById = vi.fn(async () => ({ success: true as const }));
vi.mock('../../widgets/launchApp', () => ({ launchAppById: (...a: unknown[]) => launchAppById(...(a as [])) }));

import OpenSourceButton from './OpenSourceButton';
import { COCKPIT_CARD_OPENED_EVENT, cockpitState } from './cockpitBridge';

describe('OpenSourceButton', () => {
  it('opens the cartridge that published the card, and says which card it came from', () => {
    const heard: unknown[] = [];
    const on = (e: Event) => heard.push((e as CustomEvent).detail);
    window.addEventListener(COCKPIT_CARD_OPENED_EVENT, on);
    render(<OpenSourceButton sourceId="mnemo-vulns" cardId="vulns:app-1" />);
    fireEvent.click(screen.getByRole('button'));
    window.removeEventListener(COCKPIT_CARD_OPENED_EVENT, on);
    expect(launchAppById).toHaveBeenCalledWith('mnemo-vulns');
    expect(heard).toEqual([{ sourceId: 'mnemo-vulns', cardId: 'vulns:app-1' }]);
    expect(cockpitState('mnemo-vulns').opened).toMatchObject({ id: 'vulns:app-1' });
    expect(cockpitState('other').opened).toBeNull();
  });

  it('is absent on an agent card: an agent session has no app to open', () => {
    const { container } = render(<OpenSourceButton sourceId="agent:abc" cardId="agent:abc" />);
    expect(container.querySelector('button')).toBeNull();
  });
});
