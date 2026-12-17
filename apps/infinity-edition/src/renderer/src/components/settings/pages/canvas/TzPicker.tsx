// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TzPicker — adding a world clock without knowing the IANA catalogue.
 *
 * The old field was a raw datalist over ~420 zone ids, so it opened on
 * "Africa/Abidjan, Africa/Accra, Africa/Addis_Ababa" — alphabetical order
 * masquerading as a suggestion. This one takes a CITY, a COUNTRY (EN or FR) or
 * a UTC OFFSET, ranks the matches, and shows the CURRENT TIME in each row:
 * picking a zone is then a recognition, not a guess.
 *
 * An empty field offers a spread of the world rather than the head of the
 * alphabet, and a query that matches nothing says so instead of leaving an
 * empty box that reads as a broken field.
 */
import { useState, useMemo, useEffect } from 'react';
import { Plus } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { listTimeZones, defaultTzLabel } from '../../../canvas/ornaments/tzInfo';
import { searchTimeZones, resolveTypedZone, timeInZone } from '../../../canvas/ornaments/tzSearch';

const inputStyle: React.CSSProperties = {
  padding: '7px 10px', borderRadius: '8px', fontSize: '13px',
  color: 'var(--text-primary)', background: 'var(--bg-surface)',
  border: '1px solid var(--border-subtle)', outline: 'none',
};

export default function TzPicker({ onAdd }: {
  /** Returns false when the store refused (cap reached) — the caller says why. */
  onAdd: (tz: string, label: string) => boolean;
}) {
  const { t, lang } = useI18n();
  const zones = useMemo(() => listTimeZones(), []);
  const [query, setQuery] = useState('');
  const [labelDraft, setLabelDraft] = useState('');
  const [invalid, setInvalid] = useState(false);

  // Eight rows: exactly the default spread, so the empty field shows the whole
  // world it promises instead of cutting it at Dubai.
  const suggestions = useMemo(() => searchTimeZones(query, zones, 8), [query, zones]);

  // The rows show a live clock; one tick a minute is enough for a picker.
  const [, setBeat] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setBeat(b => b + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const add = (tz: string, fallbackLabel: string) => {
    const ok = onAdd(tz, labelDraft.trim() || fallbackLabel);
    if (ok) {
      setQuery('');
      setLabelDraft('');
      setInvalid(false);
    }
  };

  const commitTyped = () => {
    const tz = resolveTypedZone(query, zones);
    if (!tz) {
      setInvalid(true);
      return;
    }
    add(tz, defaultTzLabel(tz));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        <input
          type="text"
          value={query}
          placeholder={t('appearance.tzSearchPlaceholder')}
          onChange={e => { setQuery(e.target.value); setInvalid(false); }}
          onKeyDown={e => { if (e.key === 'Enter') commitTyped(); }}
          style={{ ...inputStyle, flex: 1, minWidth: '180px' }}
        />
        <input
          type="text"
          value={labelDraft}
          placeholder={t('appearance.tzLabelPlaceholder')}
          onChange={e => setLabelDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') commitTyped(); }}
          style={{ ...inputStyle, width: '130px' }}
        />
      </div>

      {suggestions.length === 0 ? (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
          {t('appearance.tzNoMatch')}
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          {suggestions.map(s => (
            <button
              key={s.tz}
              onClick={() => add(s.tz, s.city)}
              title={s.tz}
              style={{
                display: 'flex', alignItems: 'center', gap: '8px',
                padding: '6px 8px', borderRadius: '8px',
                background: 'transparent', border: '1px solid transparent',
                color: 'var(--text-secondary)', fontSize: '12px',
                cursor: 'pointer', textAlign: 'left',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-surface)'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
            >
              <Plus size={12} strokeWidth={1.8} style={{ flexShrink: 0, color: 'var(--text-muted)' }} />
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {s.city}
                <span style={{ color: 'var(--text-muted)', marginLeft: 6, fontSize: '11px' }}>{s.region}</span>
              </span>
              <span style={{ color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                {timeInZone(s.tz, lang)}
              </span>
            </button>
          ))}
        </div>
      )}

      {invalid && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
          {t('appearance.tzInvalid')}
        </p>
      )}
    </div>
  );
}
