// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LearnedCorrections — the pairs the orb learned from the person's repairs
 * (doc 158 §23.4): what Whisper wrote, the word meant, how many times it was
 * seen, how many times it served, and a × to forget it.
 *
 * Nothing is added here by hand: a pair written by the person goes in
 * « Corrections d'écoute » above, which applies everywhere. A pair seen fewer
 * than LEARN_AFTER times is shown as waiting, never hidden: the person sees
 * what the orb is about to learn before it applies.
 *
 * @module components/settings/pages/voice/LearnedCorrections
 */
import { useEffect, useState } from 'react';
import {
  LEARN_AFTER, readLearned, removeLearned, STT_LEARNED_EVENT, writeLearned, type LearnedRule,
} from '../../../shell/voice/transcriptLearn';
import { sectionLabel } from './voiceSharedValues';

type T = (key: string, vars?: Record<string, string | number>) => string;

/** Applied pairs first, the most used on top; waiting ones after. */
function ordered(rules: readonly LearnedRule[]): LearnedRule[] {
  return [...rules].sort((a, b) =>
    Number(b.seen >= LEARN_AFTER) - Number(a.seen >= LEARN_AFTER) || b.used - a.used || b.lastAt - a.lastAt);
}

export function LearnedCorrections({ t }: { t: T }) {
  const [rules, setRules] = useState<LearnedRule[]>(() => readLearned());
  const [notSaved, setNotSaved] = useState(false);

  // The orb learns while this page is open: it announces every write.
  useEffect(() => {
    const onChange = () => setRules(readLearned());
    window.addEventListener(STT_LEARNED_EVENT, onChange);
    return () => window.removeEventListener(STT_LEARNED_EVENT, onChange);
  }, []);

  const forget = (r: LearnedRule) => {
    const next = removeLearned(rules, r.from, r.to);
    const ok = writeLearned(next);
    setNotSaved(!ok);
    if (ok) setRules(next);
  };

  const status = (r: LearnedRule): string => {
    if (r.seen < LEARN_AFTER) return t('voice.learnedPending', { seen: r.seen, need: LEARN_AFTER });
    if (r.used === 0) return t('voice.learnedReady');
    return r.used === 1 ? t('voice.learnedUsedOne') : t('voice.learnedUsed', { count: r.used });
  };

  const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', marginTop: -2, marginBottom: 8 };
  const cell: React.CSSProperties = { fontSize: 12, color: 'var(--text-primary)' };

  return (
    <div data-testid="learned-corrections">
      <p style={sectionLabel}>{t('voice.learned')}</p>
      <p style={hint}>{t('voice.learnedHint', { need: LEARN_AFTER })}</p>
      {rules.length === 0 && <p style={{ ...hint, marginTop: 0 }}>{t('voice.learnedEmpty')}</p>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {ordered(rules).map((r) => (
          <div key={`${r.from}→${r.to}`} data-testid="learned-row" data-waiting={r.seen < LEARN_AFTER}
            style={{ display: 'flex', gap: 8, alignItems: 'center', opacity: r.seen < LEARN_AFTER ? 0.65 : 1 }}>
            <span style={cell}>« {r.from} »</span>
            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>→</span>
            <span style={cell}>« {r.to} »</span>
            <span style={{ flex: 1, fontSize: 11, color: 'var(--text-muted)' }}>{status(r)}</span>
            <button type="button" onClick={() => forget(r)} title={t('voice.learnedForget')} aria-label={t('voice.learnedForget')}
              style={{ flexShrink: 0, width: 30, height: 30, borderRadius: 8, cursor: 'pointer', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)', fontSize: 14 }}
            >×</button>
          </div>
        ))}
      </div>
      {notSaved && <p role="status" style={{ ...hint, marginTop: 6, color: 'var(--accent-danger)' }}>{t('voice.learnedNotSaved')}</p>}
    </div>
  );
}
