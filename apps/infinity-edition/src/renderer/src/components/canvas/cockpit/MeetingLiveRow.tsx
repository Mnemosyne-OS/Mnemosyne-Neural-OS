// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MeetingLiveRow — the pills of the card « Pendant la réunion » (doc 154
 * lot 9): the subjects that came back in the meeting, each a search the
 * person asks for.
 *
 * A click on a pill asks the MEMORY (local, free, every line with its source).
 * Under it, « Sur le web » asks the web, as set in Settings › Web, and each
 * result says its page and when it was read. Web search off: nothing is sent,
 * and « Chercher dans le navigateur » opens the capture browser on its chosen
 * engine — another click. 🚨 No search ever starts by itself.
 *
 * Every state is drawn: loading, the lines, « nothing in your memory »,
 * a refusal with its code.
 */
import { useEffect, useRef, useState } from 'react';
import { Globe, Search, X } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { recallSource } from '../../widgets/agenda/meetingPrep';
import { openInCaptureBrowser, recallTerm, searchTermOnWeb, type TermRecall, type TermWeb } from './meetingLiveSearch';
import type { CardLive } from './cockpitModel';

const PILL: React.CSSProperties = {
  fontSize: 10, padding: '2px 8px', borderRadius: 10, cursor: 'pointer',
  border: '1px solid var(--border-subtle)', background: 'none', color: 'var(--text-secondary)',
};
const BTN: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 4, alignSelf: 'flex-start',
  fontSize: 10, padding: '3px 9px', borderRadius: 4, cursor: 'pointer', background: 'none',
  border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};
const SMALL: React.CSSProperties = { fontSize: 9, lineHeight: 1.4 };

/** The pills of a live card, and the searches the person asks for. */
export default function MeetingLiveRow({ live }: { live: CardLive }) {
  const [term, setTerm] = useState<string | null>(null);
  if (live.topics.length === 0 && term === null) return null;
  return (
    <div data-meeting-live="" onPointerDown={(e) => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {live.topics.map((topic) => (
          <button
            key={topic}
            type="button"
            data-testid="meeting-live-pill"
            aria-pressed={term === topic}
            onClick={() => setTerm(term === topic ? null : topic)}
            style={term === topic ? { ...PILL, border: '1px solid var(--accent)', color: 'var(--accent)' } : PILL}
          >
            {topic}
          </button>
        ))}
      </div>
      {term !== null && <TermPanel key={term} term={term} onClose={() => setTerm(null)} />}
    </div>
  );
}

/** What one pill found: the memory at once (the click), the web on its own button. */
function TermPanel({ term, onClose }: { term: string; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [memory, setMemory] = useState<TermRecall | 'loading'>('loading');
  const [web, setWeb] = useState<TermWeb | 'loading' | null>(null);
  const [openFailed, setOpenFailed] = useState<string | null>(null);
  /** The panel is still on screen: an answer that lands after it closed is dropped. */
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    void recallTerm(term).then((r) => { if (alive) setMemory(r); });
    return () => { alive = false; };
  }, [term]);

  const askWeb = async () => {
    setWeb('loading');
    const answer = await searchTermOnWeb(term);
    if (mounted.current) setWeb(answer);
  };
  const open = async (target: string) => {
    const failed = await openInCaptureBrowser(target);
    if (mounted.current) setOpenFailed(failed);
  };
  const fmtTime = (at: number) => new Date(at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });

  return (
    <div data-testid="meeting-live-term" style={{ display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid var(--border-subtle)', paddingTop: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <Search size={10} color="var(--text-muted)" />
        <span style={{ ...SMALL, flex: 1, color: 'var(--text-primary)', fontWeight: 600 }}>{term}</span>
        <button type="button" aria-label={t('meetingLive.close')} onClick={onClose} style={{ ...BTN, border: 'none', padding: 2 }}>
          <X size={10} />
        </button>
      </div>

      {memory === 'loading' && <div style={{ ...SMALL, color: 'var(--text-muted)' }}>{t('meetingLive.memoryLoading')}</div>}
      {memory !== 'loading' && memory.status === 'lines' && memory.lines.length === 0 && (
        <div data-testid="meeting-live-memory-nothing" style={{ ...SMALL, color: 'var(--text-secondary)' }}>{t('meetingLive.memoryNothing', { term })}</div>
      )}
      {memory !== 'loading' && memory.status === 'lines' && memory.lines.map((l, i) => (
        <div key={i} data-testid="meeting-live-memory-line" style={SMALL}>
          <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>{recallSource(l, lang)}</span>
          {' — '}
          <span style={{ color: 'var(--text-secondary)' }}>{l.excerpt}</span>
        </div>
      ))}
      {memory !== 'loading' && memory.status === 'error' && (
        <div role="alert" style={{ ...SMALL, color: 'var(--accent-danger)' }}>{t('meetingLive.memoryError', { code: memory.error })}</div>
      )}

      {web === null && (
        <button type="button" data-testid="meeting-live-web" onClick={() => { void askWeb(); }} style={BTN}>
          <Globe size={10} /> {t('meetingLive.web')}
        </button>
      )}
      {web === 'loading' && <div style={{ ...SMALL, color: 'var(--text-muted)' }}>{t('meetingLive.webLoading')}</div>}
      {web !== null && web !== 'loading' && web.status === 'off' && (
        <>
          <div data-testid="meeting-live-web-off" style={{ ...SMALL, color: 'var(--text-secondary)' }}>{t('meetingLive.webOff')}</div>
          <button type="button" data-testid="meeting-live-browser" onClick={() => { void open(term); }} style={BTN}>
            <Globe size={10} /> {t('meetingLive.webBrowser')}
          </button>
        </>
      )}
      {web !== null && web !== 'loading' && web.status === 'results' && web.results.length === 0 && (
        <div data-testid="meeting-live-web-nothing" style={{ ...SMALL, color: 'var(--text-secondary)' }}>{t('meetingLive.webNothing', { term })}</div>
      )}
      {web !== null && web !== 'loading' && web.status === 'results' && web.results.map((r) => (
        <button
          key={r.url}
          type="button"
          data-testid="meeting-live-web-result"
          onClick={() => { void open(r.url); }}
          style={{ ...SMALL, textAlign: 'left', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
        >
          <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>{t('meetingLive.webSource', { host: r.host, time: fmtTime(web.readAt) })}</span>
          {' — '}
          <span style={{ color: 'var(--text-primary)' }}>{r.title}</span>
          {r.snippet && <span style={{ color: 'var(--text-secondary)' }}>{` · ${r.snippet}`}</span>}
        </button>
      ))}
      {web !== null && web !== 'loading' && web.status === 'error' && (
        <div role="alert" style={{ ...SMALL, color: 'var(--accent-danger)' }}>{t('meetingLive.webError', { code: web.error })}</div>
      )}
      {openFailed && <div role="alert" style={{ ...SMALL, color: 'var(--accent-danger)' }}>{t('agenda.row.openFailed')} ({openFailed})</div>}
    </div>
  );
}
