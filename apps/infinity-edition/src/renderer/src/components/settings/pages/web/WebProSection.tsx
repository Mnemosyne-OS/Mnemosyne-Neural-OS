// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * WebProSection — the settings whose wrong value is invisible in the UI but ruins
 * every answer.
 *
 * They live behind a disclosure on purpose. Reformulation and the relevance guard are
 * ON by default because both were added in response to a measured failure; turning
 * either off is legitimate but never casual, so each carries an inline warning naming
 * what breaks, and a restore button appears as soon as anything deviates.
 *
 * @module settings/pages/web/WebProSection
 */
import CustomSelect from '../../../ui/CustomSelect';
import { HairlineToggle } from '../../../ui/HairlineToggle';
import { useI18n } from '../../../../i18n/useI18n';
import { parseTriggerList } from '../../../widgets/chat/webTriggers';
import { labelStyle, inputStyle, row, switchRow, hint, warn, button } from './webStyles';
import { RECOMMENDED, isOffRecommended } from './webProRecommended';

interface Props {
  reformulate: boolean;
  strictRelevance: boolean;
  depth: 'fast' | 'deep';
  maxResults: number;
  /** Editable text of the trigger textarea; the parsed list lives in the config. */
  triggersText: string;
  onTriggersTextChange: (v: string) => void;
  onPatch: (patch: {
    reformulate?: boolean;
    strictRelevance?: boolean;
    depth?: 'fast' | 'deep';
    maxResults?: number;
    triggerWords?: string[];
  }) => void;
}

export function WebProSection(p: Props): JSX.Element {
  const { t } = useI18n();
  const offRecommended = isOffRecommended(p.reformulate, p.strictRelevance);

  return (
    <div style={{ paddingTop: '10px' }}>
      <div style={{ ...hint, marginBottom: '18px' }}>{t('web.proModeHint')}</div>

      {/* The provider is no longer chosen here: it is the tiles at the top of the page. */}
      {/* The highest-leverage lever on this page: it turns the query shape the hosted
          backend fails on into the one it answers reliably. */}
      <div style={switchRow}>
        <div style={{ paddingRight: '12px' }}>
          <div style={labelStyle}>{t('web.reformulate')}</div>
          <div style={hint}>{t('web.reformulateHint')}</div>
          {!p.reformulate && <div style={warn}>{t('web.reformulateWarn')}</div>}
        </div>
        <HairlineToggle on={p.reformulate} onToggle={() => p.onPatch({ reformulate: !p.reformulate })} />
      </div>

      <div style={switchRow}>
        <div style={{ paddingRight: '12px' }}>
          <div style={labelStyle}>{t('web.relevance')}</div>
          <div style={hint}>{t('web.relevanceHint')}</div>
          {!p.strictRelevance && <div style={warn}>{t('web.relevanceWarn')}</div>}
        </div>
        <HairlineToggle on={p.strictRelevance} onToggle={() => p.onPatch({ strictRelevance: !p.strictRelevance })} />
      </div>

      <div style={row}>
        <label style={labelStyle}>{t('web.depth')}</label>
        <CustomSelect
          width="240px"
          value={p.depth}
          onChange={v => p.onPatch({ depth: v as 'fast' | 'deep' })}
          options={[
            { value: 'fast', label: t('web.depthFast') },
            { value: 'deep', label: t('web.depthDeep') },
          ]}
        />
        <div style={hint}>{p.depth === 'deep' ? t('web.depthDeepHint') : t('web.depthFastHint')}</div>
        {/* Deep reads the top results IN FULL — without the guard it amplifies a bad SERP. */}
        {p.depth === 'deep' && !p.strictRelevance && <div style={warn}>{t('web.depthDeepWarn')}</div>}
      </div>

      {/* The escape hatch for every language whose keywords we did not ship. */}
      <div style={row}>
        <label style={labelStyle}>{t('web.triggers')}</label>
        <textarea
          rows={3}
          style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
          value={p.triggersText}
          placeholder={t('web.triggersPlaceholder')}
          onChange={e => p.onTriggersTextChange(e.target.value)}
          onBlur={e => {
            const parsed = parseTriggerList(e.target.value);
            p.onTriggersTextChange(parsed.join('\n'));   // show back exactly what was kept
            p.onPatch({ triggerWords: parsed });
          }}
        />
        <div style={hint}>{t('web.triggersHint')}</div>
        <div style={hint}>{t('web.triggersScope')}</div>
      </div>

      <div style={row}>
        <label style={labelStyle}>{t('web.maxResults')}</label>
        <CustomSelect
          width="120px"
          value={String(p.maxResults)}
          onChange={v => p.onPatch({ maxResults: Number(v) })}
          options={[3, 5, 8, 10].map(n => ({ value: String(n), label: String(n) }))}
        />
        <div style={hint}>{t('web.maxResultsHint')}</div>
      </div>

      {offRecommended && (
        <button type="button" onClick={() => p.onPatch({ ...RECOMMENDED })} style={{ ...button, padding: '7px 14px' }}>
          {t('web.resetRecommended')}
        </button>
      )}
    </div>
  );
}
