// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MeetingPrepRow — the part of a meeting card a hand acts on (doc 154 lot 1):
 * the participants (each opens their sheet), « Rejoindre » and « Enregistrer ».
 *
 * 🚨 Both buttons resolve the appointment BY ID in the local agenda, never
 * from anything the card carries: « Rejoindre » opens the link the
 * appointment holds (through the one external-open path, `urlGuard` in main),
 * « Enregistrer » asks the Recorder to record that appointment by its id
 * (doc 153 §5, declared, not guessed from the clock).
 *
 * 🎭 An appointment that is no longer in the agenda (deleted since the card
 * went up) draws no button rather than a button that does nothing, and a
 * refused open is said under the buttons.
 *
 * When the card could not search the subject on its own (the embedder is off
 * this machine, doc 154 §1.1), « Chercher dans ma mémoire » asks: the click is
 * the consent. Its three states are drawn here, every line with its source.
 *
 * Any press on this row lets go of the taskbar flash the card holds.
 */
import { useState } from 'react';
import { Mic, Search, Video } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { requestRecording } from '../../../lib/recorderDeepLink';
import { useAgendaStore } from '../../widgets/agenda/agendaStore';
import PeopleChips from '../../widgets/agenda/PeopleChips';
import { prepKey, recallSource, type TopicRecall } from '../../widgets/agenda/meetingPrep';
import { recallTopic, releasePrepAttention } from '../../widgets/agenda/meetingPrepPublish';
import type { CardMeeting } from './cockpitModel';

/** What a meeting card draws under its lines: the meeting block and the card's title. */
export interface MeetingPrepRowProps {
  meeting: CardMeeting;
  title: string;
}

const BTN: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 4,
  fontSize: 10, padding: '3px 9px', borderRadius: 4, cursor: 'pointer',
  background: 'none',
};

/** The hands of a meeting card: participants, « Rejoindre », « Enregistrer », and the asked search. */
export default function MeetingPrepRow({ meeting, title }: MeetingPrepRowProps) {
  const { t, lang } = useI18n();
  const [asked, setAsked] = useState<TopicRecall | 'loading' | null>(null);
  const search = async () => {
    setAsked('loading');
    // `auto: false`: this is the click, and the click consents.
    setAsked(await recallTopic(title, 3, false));
  };
  const { data, status } = useAgendaStore();
  const [failure, setFailure] = useState<string | null>(null);
  const event = status === 'ready' ? data.events.find((e) => e.id === meeting.eventId) ?? null : null;

  const join = async () => {
    if (!event?.meetUrl) return;
    setFailure(null);
    try {
      const res = await withIpcTimeout(window.mnemo.openExternal(event.meetUrl), 'openExternal');
      // 🎭 A preload that answers nothing is an unknown, never a failure.
      if (res && res.success === false) setFailure(res.error ?? 'OPEN_FAILED');
    } catch (err) {
      console.warn('[MeetingPrepRow] open failed:', err instanceof Error ? err.message : 'error');
      setFailure('OPEN_FAILED');
    }
  };

  const record = () => {
    if (!event) return;
    requestRecording({ eventId: event.id, title: event.title || title, ...(event.sourceId ? { sourceId: event.sourceId } : {}) });
  };

  return (
    <div
      data-meeting-prep=""
      onPointerDown={(e) => { e.stopPropagation(); releasePrepAttention(prepKey(meeting.eventId, meeting.startAt)); }}
      style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
    >
      <PeopleChips people={meeting.people} />
      {event && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {event.meetUrl && (
            <button
              type="button"
              data-testid="meeting-prep-join"
              onClick={() => { void join(); }}
              style={{ ...BTN, border: '1px solid var(--accent)', color: 'var(--accent)' }}
            >
              <Video size={11} /> {t('agenda.row.join')}
            </button>
          )}
          <button
            type="button"
            data-testid="meeting-prep-record"
            onClick={record}
            style={{ ...BTN, border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <Mic size={11} /> {t('prep.record')}
          </button>
        </div>
      )}
      {meeting.askTopic && asked === null && (
        <button
          type="button"
          data-testid="meeting-prep-search"
          onClick={() => { void search(); }}
          style={{ ...BTN, alignSelf: 'flex-start', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          <Search size={11} /> {t('prep.searchMemory')}
        </button>
      )}
      {asked === 'loading' && (
        <div style={{ fontSize: 9, color: 'var(--text-muted)' }}>{t('person.memoryLoading')}</div>
      )}
      {asked !== null && asked !== 'loading' && asked.status === 'lines' && asked.lines.length === 0 && (
        <div data-testid="meeting-prep-search-nothing" style={{ fontSize: 9, color: 'var(--text-secondary)' }}>{t('prep.line.memoryNothing')}</div>
      )}
      {asked !== null && asked !== 'loading' && asked.status === 'lines' && asked.lines.map((l, i) => (
        <div key={i} data-testid="meeting-prep-search-line" style={{ fontSize: 9, lineHeight: 1.4 }}>
          <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>{recallSource(l, lang)}</span>
          {' — '}
          <span style={{ color: 'var(--text-secondary)' }}>{l.excerpt}</span>
        </div>
      ))}
      {asked !== null && asked !== 'loading' && asked.status === 'error' && (
        <div role="alert" style={{ fontSize: 9, color: 'var(--accent-danger)' }}>{t('prep.line.memoryError', { code: asked.error })}</div>
      )}
      {failure && (
        <div role="alert" style={{ fontSize: 9, color: 'var(--accent-danger)' }}>
          {t('agenda.row.openFailed')} ({failure})
        </div>
      )}
    </div>
  );
}
