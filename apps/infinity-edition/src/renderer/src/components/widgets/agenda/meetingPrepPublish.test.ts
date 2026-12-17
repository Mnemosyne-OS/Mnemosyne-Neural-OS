// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The publisher of the meeting card (doc 154 lot 1), on the REAL cockpit
 * store: the human's removal holds, the subject is asked when it can be and
 * only automatically on a local embedder, and the taskbar flash is held and
 * let go.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { publishMeetingPrep, readRecordings, recallTopic, releasePrepAttention, retireMeetingPrep, __resetPrepAttention } from './meetingPrepPublish';
import { getCockpitState, resetCockpitForTests, unpinCard } from '../../canvas/cockpit/cockpitStore';
import { attentionHolders, resetWindowAttention } from '../../../lib/windowAttention';
import { resetAgendaStore } from './agendaStore';
import { resetNotificationPrefs, writeNotificationPref } from '../../../lib/notificationPrefs';
import { prepSourceId, type DuePrep } from './meetingPrep';

const MIN = 60_000;
const t = (k: string, p?: Record<string, string | number>) => (p ? `${k}:${JSON.stringify(p)}` : k);
const recall = () => vi.mocked(window.mnemo.memory.recallLocal);

function due(id: string, title: string): DuePrep {
  const start = Date.now() + 5 * MIN;
  return { event: { id, title, startAt: start, attendees: [{ name: 'Marie', email: 'marie@acme.fr' }] }, start, end: start + 30 * MIN, key: `${id}@${start}` };
}
const cardOf = (d: DuePrep) => getCockpitState().sources[prepSourceId(d.key)]?.cards[0];

beforeEach(() => {
  localStorage.clear();
  resetAgendaStore();
  resetCockpitForTests();
  resetWindowAttention();
  __resetPrepAttention();
  resetNotificationPrefs();
  vi.clearAllMocks();
  recall().mockResolvedValue({ success: true, data: { lines: [], withheld: 0 } });
  vi.mocked(window.mnemo.recorder.list).mockResolvedValue({ success: true, data: { sessions: [], active: null } } as never);
});

describe('readRecordings', () => {
  it('a music take is never the record of a meeting: it is left out (doc 249 §6)', async () => {
    vi.mocked(window.mnemo.recorder.list).mockResolvedValueOnce({ success: true, data: { sessions: [
      { id: 'take1', kind: 'music', startedAt: '2026-10-14T11:00:00.000Z', endedAt: null, systemAudio: true, tracks: {}, dir: '' },
      { id: 's2', kind: 'conversation', startedAt: '2026-10-14T13:00:00.000Z', endedAt: null, systemAudio: true, tracks: {}, dir: '', meeting: { eventId: 'e1', title: 'Point' } },
    ], active: null } } as never);
    expect(await readRecordings()).toEqual([
      { id: 's2', startedAt: '2026-10-14T13:00:00.000Z', meeting: { eventId: 'e1', title: 'Point' } },
    ]);
  });
});

describe('publishMeetingPrep', () => {
  it('asks the memory on the subject, AUTOMATICALLY flagged, and draws the answer with its source', async () => {
    recall().mockResolvedValue({ success: true, data: { withheld: 0, lines: [{ vault: 'NOTES', filePath: 'C:/v/devis.md', excerpt: 'Le devis Acme' }] } });
    const d = due('a', 'Point devis Acme');
    expect(await publishMeetingPrep(d, t, 'fr')).toBe('placed');
    expect(recall()).toHaveBeenCalledWith(expect.objectContaining({ kind: 'topic', text: 'Point devis Acme', auto: true }));
    expect(cardOf(d)?.lines.some((l) => l.startsWith('NOTES · devis.md — '))).toBe(true);
  });

  it('🎭 a title main finds nothing to search in says nothing, and no error line', async () => {
    recall().mockResolvedValueOnce({ success: false, error: 'UNSEARCHABLE' });
    const d = due('b', 'RDV Léa');
    await publishMeetingPrep(d, t, 'fr');
    expect(cardOf(d)?.lines.some((l) => l.startsWith('prep.line.memory'))).toBe(false);
    recall().mockResolvedValueOnce({ success: false, error: 'UNSEARCHABLE' });
    expect(await recallTopic('RDV Léa')).toEqual({ status: 'unsearchable' });
  });

  it('🚨 a remote embedder: the card asks for a click instead of sending the title', async () => {
    recall().mockResolvedValueOnce({ success: false, error: 'REMOTE_EMBEDDER' });
    const d = due('c', 'Point devis Acme');
    await publishMeetingPrep(d, t, 'fr');
    expect(cardOf(d)?.meeting?.askTopic).toBe(true);
    expect(await recallTopic('Point devis Acme', 3, false)).toEqual({ status: 'lines', lines: [] });
    expect(recall().mock.calls.at(-1)?.[0]).not.toHaveProperty('auto');
  });

  it('🚨 a card the human removed is not put back', async () => {
    const d = due('d', 'Point devis Acme');
    await publishMeetingPrep(d, t, 'fr');
    unpinCard(prepSourceId(d.key), d.key);
    expect(await publishMeetingPrep(d, t, 'fr')).toBe('dismissed');
    expect(Object.keys(getCockpitState().pins).some((k) => k.includes(d.key))).toBe(false);
  });

  it('holds the taskbar flash under the card\'s own id, and lets go on a click and on retire', async () => {
    const d = due('e', 'Point devis Acme');
    await publishMeetingPrep(d, t, 'fr');
    expect(attentionHolders()).toContain(prepSourceId(d.key));
    releasePrepAttention(d.key);
    expect(attentionHolders()).not.toContain(prepSourceId(d.key));

    const d2 = due('f', 'Point devis Acme');
    await publishMeetingPrep(d2, t, 'fr');
    retireMeetingPrep(d2.key);
    expect(attentionHolders()).not.toContain(prepSourceId(d2.key));
  });

  it('lets go when the human removes the card', async () => {
    const d = due('g', 'Point devis Acme');
    await publishMeetingPrep(d, t, 'fr');
    unpinCard(prepSourceId(d.key), d.key);
    expect(attentionHolders()).not.toContain(prepSourceId(d.key));
  });

  it('no flash when the person switched taskbar flashing off', async () => {
    writeNotificationPref('alarmTaskbarFlash', false);
    const d = due('h', 'Point devis Acme');
    await publishMeetingPrep(d, t, 'fr');
    expect(attentionHolders()).not.toContain(prepSourceId(d.key));
  });
});
