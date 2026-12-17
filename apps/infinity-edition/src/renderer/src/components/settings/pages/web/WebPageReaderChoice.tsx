// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WebPageReaderChoice — who reads a page in full: Jina, or this machine.
 *
 * Deep mode and a link pasted in the chat both read whole pages. Through Jina
 * the page's address leaves for Jina's servers, whatever the search provider,
 * so the SearXNG "confidential" route was only confidential in fast mode. The
 * person picks: Jina reads script-heavy sites better, this machine keeps the
 * addresses at home. It sits in the simple view because it is a privacy
 * choice, not a quality lever.
 *
 * @module settings/pages/web/WebPageReaderChoice
 */
import { useI18n } from '../../../../i18n/useI18n';
import { hint, labelStyle, row, warn } from './webStyles';

export type PageReaderId = 'jina' | 'local';

interface Props {
  /** Absent in the config = 'jina', the behaviour before the choice existed. */
  reader: PageReaderId;
  /** The confidential provider gets a warning while pages still go to Jina. */
  provider: string;
  onChange: (reader: PageReaderId) => void;
  busy?: boolean;
}

const OPTIONS: readonly PageReaderId[] = ['jina', 'local'];

export function WebPageReaderChoice({ reader, provider, onChange, busy }: Props): JSX.Element {
  const { t } = useI18n();
  return (
    <div style={row}>
      <div style={labelStyle}>{t('web.readerTitle')}</div>
      <div role="radiogroup" aria-label={t('web.readerTitle')} style={{ display: 'flex', gap: 6 }}>
        {OPTIONS.map(id => {
          const active = reader === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`web-reader-${id}`}
              disabled={busy}
              onClick={() => { if (!active) onChange(id); }}
              style={{
                flex: 1, padding: '8px 10px', borderRadius: 8, fontSize: 12, fontWeight: 600,
                cursor: busy ? 'wait' : 'pointer',
                background: active ? 'var(--accent-soft)' : 'transparent',
                border: `1px solid ${active ? 'var(--accent)' : 'var(--border-subtle)'}`,
                color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              {t(id === 'jina' ? 'web.readerJina' : 'web.readerLocal')}
            </button>
          );
        })}
      </div>
      <div style={hint}>{t(reader === 'jina' ? 'web.readerJinaHint' : 'web.readerLocalHint')}</div>
      {provider === 'searxng' && reader === 'jina' && (
        <div style={warn} data-testid="web-reader-searxng-warn">{t('web.readerSearxngWarn')}</div>
      )}
    </div>
  );
}
