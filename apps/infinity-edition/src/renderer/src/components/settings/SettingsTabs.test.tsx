// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SettingsTabs.test.tsx — the tab bar and the panel every tabbed settings page uses.
 *
 * Pinned: the arrow keys move between tabs and wrap; a hidden panel is hidden
 * by its STYLE too. An inline `display` beats the `hidden` attribute in a real
 * browser, so the ternary is what hides it on screen — a test that only reads
 * the attribute passes with every panel stacked.
 */
import { useState } from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { Camera, Radar, Siren } from 'lucide-react';
import { SettingsTabs, SettingsTabPanel } from './SettingsTabs';

const TABS = ['one', 'two', 'three'] as const;
type Tab = (typeof TABS)[number];

function Page() {
  const [tab, setTab] = useState<Tab>('one');
  return (
    <>
      <SettingsTabs tabs={TABS} active={tab} onPick={setTab} idPrefix="t" label="Sections" tabLabel={id => id} icons={{ one: Camera, two: Radar, three: Siren }} />
      {TABS.map(id => <SettingsTabPanel key={id} idPrefix="t" id={id} active={tab === id}><p>{id} body</p></SettingsTabPanel>)}
    </>
  );
}

afterEach(cleanup);

describe('SettingsTabs', () => {
  it('the arrow keys move to the next and previous tab, and wrap at both ends', () => {
    render(<Page />);
    const [one, two, three] = screen.getAllByRole('tab');
    fireEvent.keyDown(one!, { key: 'ArrowRight' });
    expect(two).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(two!, { key: 'ArrowRight' });
    fireEvent.keyDown(three!, { key: 'ArrowRight' });
    expect(one).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(one!, { key: 'ArrowLeft' });
    expect(three).toHaveAttribute('aria-selected', 'true');
  });

  it('a hidden panel is hidden by its style, not only by the attribute', () => {
    render(<Page />);
    const panel = (id: string) => document.getElementById(`t-panel-${id}`)!;
    expect(panel('one').style.display).toBe('grid');
    expect(panel('two').style.display).toBe('none');
    expect(panel('two')).toHaveAttribute('hidden');
    // Still mounted: a hidden tab keeps what was typed in it.
    expect(screen.getByText('two body')).toBeInTheDocument();
  });
});
