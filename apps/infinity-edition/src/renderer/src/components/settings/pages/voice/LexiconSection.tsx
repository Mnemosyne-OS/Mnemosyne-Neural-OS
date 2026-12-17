// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LexiconSection — two user maps for the voice layer:
 *   ✦ Pronunciation (word → how it's SPOKEN), applied to all TTS output.
 *   ✦ Hearing corrections (mis-heard → correct), applied to every STT transcript
 *     so consistently mis-transcribed names/jargon are fixed at the source.
 *   ✦ Phantoms (one column): phrases ignored when they are the WHOLE transcript,
 *     the user's own Whisper-on-silence inventions. Never stripped mid-sentence.
 *   ✦ Learned corrections: what the orb learned from the person's repairs
 *     (LearnedCorrections, doc 158 §23.4), applied only where they change its route.
 *
 * Two parts since the page took tabs (2026-10-22): `speak` is the pronunciation
 * table (the reading tab, under its card's title), `hear` is everything that
 * corrects what was heard (the listening tab).
 */
import { useState } from 'react';
import { readLexicon, writeLexicon } from '../../../widgets/chat/useTextToSpeech';
import { readSttCorrections, readSttPhantoms, writeSttCorrections, writeSttPhantoms } from '../../../widgets/chat/sttCorrections';
import { sectionLabel } from './voiceSharedValues';
import { LearnedCorrections } from './LearnedCorrections';

interface LexiconSectionProps {
  t: (key: string, vars?: Record<string, string | number>) => string;
  part: 'speak' | 'hear';
}

/** A reusable editable table: two columns "key → value", or one (keys only) without `rightPlaceholder`. */
function PairTable({
  rows, onChange, leftPlaceholder, rightPlaceholder, addLabel, removeLabel,
}: {
  rows: Array<{ k: string; v: string }>;
  onChange: (rows: Array<{ k: string; v: string }>) => void;
  leftPlaceholder: string; rightPlaceholder?: string; addLabel: string; removeLabel: string;
}) {
  const input: React.CSSProperties = { flex: 1, background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: '7px 10px', color: 'var(--text-primary)', fontSize: 12, outline: 'none' };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {rows.map((row, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input value={row.k} onChange={e => onChange(rows.map((r, j) => j === i ? { ...r, k: e.target.value } : r))} placeholder={leftPlaceholder} style={input} />
          {rightPlaceholder !== undefined && (<>
            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>→</span>
            <input value={row.v} onChange={e => onChange(rows.map((r, j) => j === i ? { ...r, v: e.target.value } : r))} placeholder={rightPlaceholder} style={input} />
          </>)}
          <button
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
            title={removeLabel}
            style={{ flexShrink: 0, width: 30, height: 30, borderRadius: 8, cursor: 'pointer', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)', fontSize: 14 }}
          >×</button>
        </div>
      ))}
      <button
        onClick={() => onChange([...rows, { k: '', v: '' }])}
        style={{ alignSelf: 'flex-start', padding: '7px 14px', borderRadius: 8, cursor: 'pointer', fontSize: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
      >+ {addLabel}</button>
    </div>
  );
}

export function LexiconSection({ t, part }: LexiconSectionProps) {
  const [lexicon, setLexicon] = useState<Array<{ k: string; v: string }>>(
    () => Object.entries(readLexicon()).map(([k, v]) => ({ k, v })),
  );
  const [corrections, setCorrections] = useState<Array<{ k: string; v: string }>>(
    () => Object.entries(readSttCorrections()).map(([k, v]) => ({ k, v })),
  );

  const [phantoms, setPhantoms] = useState<Array<{ k: string; v: string }>>(
    () => readSttPhantoms().map((k) => ({ k, v: '' })),
  );

  const saveLexicon = (rows: Array<{ k: string; v: string }>) => {
    setLexicon(rows);
    const map: Record<string, string> = {};
    for (const r of rows) if (r.k.trim()) map[r.k.trim()] = r.v;
    writeLexicon(map);
  };
  const saveCorrections = (rows: Array<{ k: string; v: string }>) => {
    setCorrections(rows);
    const map: Record<string, string> = {};
    for (const r of rows) if (r.k.trim()) map[r.k.trim()] = r.v;
    writeSttCorrections(map);
  };

  // Blank or punctuation-only rows stay on screen while typed; writeSttPhantoms never saves them.
  const savePhantoms = (rows: Array<{ k: string; v: string }>) => {
    setPhantoms(rows);
    writeSttPhantoms(rows.map((r) => r.k));
  };

  const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', marginTop: -2, marginBottom: 8 };

  // The pronunciation table sits under its card's title: no second heading.
  if (part === 'speak') {
    return (
      <div>
        <p style={hint}>{t('voice.lexiconHint')}</p>
        <PairTable
          rows={lexicon}
          onChange={saveLexicon}
          leftPlaceholder={t('voice.lexiconWord')}
          rightPlaceholder={t('voice.lexiconSay')}
          addLabel={t('voice.lexiconAdd')}
          removeLabel={t('voice.lexiconRemove')}
        />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <p style={sectionLabel}>{t('voice.sttCorr')}</p>
        <p style={hint}>{t('voice.sttCorrHint')}</p>
        <PairTable
          rows={corrections}
          onChange={saveCorrections}
          leftPlaceholder={t('voice.sttCorrHeard')}
          rightPlaceholder={t('voice.sttCorrFix')}
          addLabel={t('voice.sttCorrAdd')}
          removeLabel={t('voice.lexiconRemove')}
        />
      </div>

      <LearnedCorrections t={t} />

      <div>
        <p style={sectionLabel}>{t('voice.sttPhantom')}</p>
        <p style={hint}>{t('voice.sttPhantomHint')}</p>
        <PairTable
          rows={phantoms}
          onChange={savePhantoms}
          leftPlaceholder={t('voice.sttPhantomPhrase')}
          addLabel={t('voice.sttPhantomAdd')}
          removeLabel={t('voice.lexiconRemove')}
        />
      </div>
    </div>
  );
}
