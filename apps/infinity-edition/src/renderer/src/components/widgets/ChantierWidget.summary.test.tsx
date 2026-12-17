// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierWidget.summary.test.tsx — the IDE Timeline's summary in sections
 * (doc 158 §23): « for you » first, then each zone with its agents and its last
 * commit; a name opens what it names.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRef } from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ChantierWidget from './ChantierWidget';
import { resetCockpitForTests, publishCards } from '../canvas/cockpit/cockpitStore';
import { agentSourceId } from '../canvas/cockpit/agentDoor';
import { mockMnemo } from '../../../../test/setup';

vi.mock('../../hooks/useFarView', () => ({ useFarView: () => false }));

const TREE = 'C:/repo';
const read = () => mockMnemo.chantier.read as unknown as ReturnType<typeof vi.fn>;
const NOW = Date.now();
const robot = (session: string, title: string) => ({
  session, transcript: `C:/t/${session}.jsonl`, tree: TREE, title, seenAt: NOW - 60_000,
  result: { ok: true, paths: [`${TREE}/docs/architecture/31_voice.md`], capped: false, subagents: [], receipt: false, shas: [] },
});

function mount() {
  return render(
    <ChantierWidget id="chantier" initialX={0} initialY={0} zIndex={1} canvasRef={createRef<HTMLDivElement>()} others={[]}
      onFocus={vi.fn()} onClose={vi.fn()} onDragEnd={vi.fn()} onResizeEnd={vi.fn()} onGuide={vi.fn()} />,
  );
}

beforeEach(() => {
  resetCockpitForTests();
  localStorage.clear();
  localStorage.setItem('mnemo_lang', 'en');
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('the summary in sections', () => {
  it('« for you » names the agent that waits; the zone lists its agents and its last commit', async () => {
    publishCards(agentSourceId('w1'), [{
      id: 'w1', title: 'Voice: ask about the wake word', tone: 'live', state: 'waiting', tree: TREE,
      seenAt: new Date(NOW - 60_000).toISOString(), stats: { files: 1, subagents: 0, transcript: 'C:/t/w1.jsonl' },
    }], NOW);
    read().mockResolvedValue({
      success: true,
      data: {
        commits: [{ sha: 'a'.repeat(40), at: NOW - 4 * 60_000, type: 'fix', scope: 'tts', subject: 'fix(tts): the lead is kept (doc 31)', files: [], onHead: true }],
        docTitles: { 31: 'Voice' }, gitErrors: {}, trees: [TREE], windowHours: 24, commitsCapped: false, mail: [], views: [],
        sessions: { w1: { ok: true, paths: [`${TREE}/docs/architecture/31_voice.md`], capped: false, subagents: [], receipt: false, shas: [] } },
        discovered: [robot('l1', 'Voice: remove the gap')],
      },
    });
    const { container } = mount();
    const yours = await screen.findByTestId('chantier-summary-yours');
    expect(yours.textContent).toContain('Voice: ask about the wake word');
    // The card comes from the cockpit store at once, the zone from the mocked
    // read: under a loaded suite the second lands later, so wait for it.
    await waitFor(() => expect(screen.getByTestId('chantier-summary-zone').textContent).toContain('Voice: remove the gap'));
    const zone = screen.getByTestId('chantier-summary-zone');
    expect(zone.textContent).toContain('Voice');
    expect(zone.textContent).toContain('last commit: fix(tts): the lead is kept (doc 31)');
    // A name opens the robot it names.
    const inZone = [...zone.querySelectorAll('button')].find(b => b.textContent === 'Voice: remove the gap');
    fireEvent.click(inZone as Element);
    await waitFor(() => expect(container.querySelector('[data-testid="chantier-robot-l1"]')?.getAttribute('aria-pressed')).toBe('true'));
    expect(screen.queryByTestId('chantier-summary')).toBeNull();
  });

  it('nothing moving: the « in progress » section says so, and the activity is still counted', async () => {
    read().mockResolvedValue({
      success: true,
      data: { commits: [], docTitles: {}, sessions: {}, gitErrors: {}, trees: [TREE], windowHours: 24, commitsCapped: false, mail: [], views: [],
        discovered: [{ ...robot('q', 'Quiet'), seenAt: NOW - 3 * 3_600_000 }] },
    });
    mount();
    expect((await screen.findByTestId('chantier-summary-active')).textContent).toContain('No agent seen in the last 5 minutes.');
    expect(screen.getByTestId('chantier-summary-activity').textContent).toContain('0 commits in the last 24 h.');
  });
});
