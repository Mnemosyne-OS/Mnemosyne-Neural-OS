// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StreamPanel.test.tsx — the stream says what it does not draw, and copies
 * lines as the journal file has them.
 *
 * What it draws is bounded on purpose (300 lines while it follows, six columns,
 * 150 lines a column). Each bound is announced on screen: a cut that does not
 * announce itself reads as « that is all there is ».
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import StreamPanel from './StreamPanel';
import { NEW_SESSION, type FaceLookup } from './towerTypes';
import { setLang, translate } from '../../../../i18n/useI18n';
import {
  emptyTower, ingest, journalLine, rankSources, type RawLogEntry, type TowerState,
} from '../../../../lib/logTower/towerState';
import type { IconPackId } from '../../../../theme/iconPacks';
import { mockMnemo } from '../../../../../../test/setup';

const faceOf: FaceLookup = id => ({ face: { label: id, icon: { type: 'tag' } }, name: id });
const line = (ts: number, level: RawLogEntry['level'], text: string): RawLogEntry => ({ ts, level, text });
const rows = () => document.querySelectorAll('.lt-row');

function show(state: TowerState, props: Partial<Parameters<typeof StreamPanel>[0]> = {}) {
  const onView = vi.fn();
  const onLanes = vi.fn();
  const panel = (extra: Partial<Parameters<typeof StreamPanel>[0]> = {}) => (
    <StreamPanel
      entries={state.entries} ranked={rankSources(state, Date.now())} faceOf={faceOf}
      pack={'lucide' as IconPackId} selected={null} view={NEW_SESSION} onView={onView}
      lanes={false} lanesOffered font={1} onLanes={onLanes} onFont={() => {}} onClear={() => {}} t={translate}
      {...props} {...extra}
    />
  );
  const { rerender } = render(panel());
  return { onView, onLanes, again: (extra: Partial<Parameters<typeof StreamPanel>[0]>) => rerender(panel(extra)) };
}

describe('StreamPanel', () => {
  beforeEach(() => { setLang('en'); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('draws the last 300 lines while it follows, says how many are above, and draws them all once asked', () => {
    const state = ingest(emptyTower(), Array.from({ length: 350 }, (_, i) => line(i + 1, 'log', `[RAG] chunk ${i}`)));
    const { onView, again } = show(state);
    expect(rows()).toHaveLength(300);
    // The tail, not the head: the last line written is the last one drawn.
    expect(rows()[299]?.textContent).toContain('chunk 349');
    fireEvent.click(screen.getByRole('button', { name: translate('devLogs.olderHidden', { n: 50 }) }));
    expect(onView).toHaveBeenCalledWith({ follow: false });
    again({ view: { ...NEW_SESSION, follow: false } });
    expect(rows()).toHaveLength(350);
  });

  it('deals six columns at most, and counts the apps that have lines and no column', () => {
    const state = ingest(emptyTower(), Array.from('ABCDEFGH', (c, i) => line(i + 1, 'log', `[ZZ${c}] hello`)));
    const { onLanes } = show(state, { lanes: true });
    expect(document.querySelectorAll('.lt-lane')).toHaveLength(6);
    // Two apps are not drawn: said in words, and one click shows them all in one stream.
    const more = screen.getByRole('button', { name: translate('devLogs.lanesMore', { n: 2 }) });
    expect(more.closest('.lt-lane')).toBeNull();
    fireEvent.click(more);
    expect(onLanes).toHaveBeenCalledWith(false);
  });

  it('says nothing about other apps when every app that has lines has its column', () => {
    const state = ingest(emptyTower(), Array.from('ABC', (c, i) => line(i + 1, 'log', `[ZZ${c}] hello`)));
    show(state, { lanes: true });
    expect(document.querySelectorAll('.lt-lane')).toHaveLength(3);
    expect(document.querySelector('.lt-lanes-more')).toBeNull();
  });

  it('says how many of the lines of a column are not drawn', () => {
    const chatty = Array.from({ length: 160 }, (_, i) => line(i + 1, 'log', `[ZZA] row ${i}`));
    const state = ingest(emptyTower(), [...chatty, line(999, 'log', '[ZZB] hello')]);
    show(state, { lanes: true });
    const lane = [...document.querySelectorAll('.lt-lane')].find(l => l.textContent?.includes('tag:ZZA')) as HTMLElement;
    expect(lane.querySelectorAll('.lt-row')).toHaveLength(150);
    expect(lane.querySelector('.lt-lane-older')?.textContent).toBe(translate('devLogs.olderHidden', { n: 10 }));
    // The quiet column has all its lines, and says nothing.
    const quiet = [...document.querySelectorAll('.lt-lane')].find(l => l.textContent?.includes('tag:ZZB')) as HTMLElement;
    expect(quiet.querySelector('.lt-lane-older')).toBeNull();
  });

  it('copies what is listed as the journal file has it, the renderer marker put back', () => {
    const state = ingest(emptyTower(), [
      line(Date.UTC(2026, 10, 18, 0, 32, 36, 435), 'error', '[renderer] Warning: x'),
      line(Date.UTC(2026, 10, 18, 0, 32, 37, 0), 'log', '[RAG] 12 chunks'),
    ]);
    show(state);
    mockMnemo.dialog.copyText.mockClear();
    fireEvent.click(screen.getByRole('button', { name: translate('devLogs.copyTitle') }));
    expect(mockMnemo.dialog.copyText).toHaveBeenCalledWith([
      '2026-11-18T00:32:36.435Z [ERROR] [renderer] Warning: x',
      '2026-11-18T00:32:37.000Z [LOG] [RAG] 12 chunks',
    ].join('\n'));
    expect(mockMnemo.dialog.copyText.mock.calls[0]?.[0]).toBe(state.entries.map(journalLine).join('\n'));
  });

  it('hands what is typed and chosen to whoever holds it, and keeps none of it', () => {
    const state = ingest(emptyTower(), [line(1, 'log', '[RAG] 12 chunks'), line(2, 'error', '[voice] sidecar died')]);
    const { onView, again } = show(state);
    fireEvent.change(screen.getByPlaceholderText(translate('devLogs.filterPlaceholder')), { target: { value: 'RAG' } });
    expect(onView).toHaveBeenCalledWith({ filter: 'RAG' });
    fireEvent.click(screen.getByRole('button', { name: 'Errors' }));
    expect(onView).toHaveBeenCalledWith({ level: 'error' });
    // Nothing changed on screen until the holder says so.
    expect(rows()).toHaveLength(2);
    again({ view: { ...NEW_SESSION, filter: 'RAG' } });
    expect(rows()).toHaveLength(1);
  });
});
