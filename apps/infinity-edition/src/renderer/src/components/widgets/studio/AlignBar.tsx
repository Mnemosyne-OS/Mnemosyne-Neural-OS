// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * AlignBar — what several picked planes can do together (doc 92 §17.6).
 *
 * Shown over the board as soon as two planes are picked, and only then: the
 * gestures here mean nothing for one plane, and a bar of dead buttons reads as
 * broken. Distributing needs three, so its two buttons wait for a third.
 */
import {
  AlignStartVertical, AlignCenterVertical, AlignEndVertical,
  AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter, Group,
} from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import type { AlignHow, DistributeHow } from './planeAlign';

const ALIGN_ICONS: Array<{ how: AlignHow; Icon: typeof Group; key: string }> = [
  { how: 'left', Icon: AlignStartVertical, key: 'imageStudio.alignLeft' },
  { how: 'hcenter', Icon: AlignCenterVertical, key: 'imageStudio.alignHCenter' },
  { how: 'right', Icon: AlignEndVertical, key: 'imageStudio.alignRight' },
  { how: 'top', Icon: AlignStartHorizontal, key: 'imageStudio.alignTop' },
  { how: 'vcenter', Icon: AlignCenterHorizontal, key: 'imageStudio.alignVCenter' },
  { how: 'bottom', Icon: AlignEndHorizontal, key: 'imageStudio.alignBottom' },
];

export default function AlignBar({ count, onAlign, onDistribute, onGroup }: {
  /** How many planes are picked. Under two the bar is not drawn. */
  count: number;
  onAlign: (how: AlignHow) => void;
  onDistribute: (how: DistributeHow) => void;
  onGroup: () => void;
}) {
  const { t } = useI18n();
  if (count < 2) return null;
  const spread = count >= 3;
  return (
    <div data-testid="align-bar" role="toolbar" aria-label={t('imageStudio.alignBar', { count })} style={barStyle}>
      <span style={countStyle}>{t('imageStudio.alignBar', { count })}</span>
      {ALIGN_ICONS.map(({ how, Icon, key }) => (
        <button key={how} type="button" data-testid={`align-${how}`} onClick={() => onAlign(how)}
          aria-label={t(key)} title={t(key)} style={btnStyle}>
          <Icon size={14} />
        </button>
      ))}
      <span style={sepStyle} />
      <button type="button" data-testid="distribute-horizontal" onClick={() => onDistribute('horizontal')} disabled={!spread}
        aria-label={t('imageStudio.distributeH')} title={spread ? t('imageStudio.distributeH') : t('imageStudio.distributeNeedsThree')}
        style={{ ...btnStyle, opacity: spread ? 1 : 0.35 }}>
        <AlignHorizontalDistributeCenter size={14} />
      </button>
      <button type="button" data-testid="distribute-vertical" onClick={() => onDistribute('vertical')} disabled={!spread}
        aria-label={t('imageStudio.distributeV')} title={spread ? t('imageStudio.distributeV') : t('imageStudio.distributeNeedsThree')}
        style={{ ...btnStyle, opacity: spread ? 1 : 0.35 }}>
        <AlignVerticalDistributeCenter size={14} />
      </button>
      <span style={sepStyle} />
      <button type="button" data-testid="align-group" onClick={onGroup}
        aria-label={t('imageStudio.groupSelection')} title={t('imageStudio.groupSelection')} style={btnStyle}>
        <Group size={14} />
      </button>
    </div>
  );
}

const barStyle: React.CSSProperties = {
  position: 'absolute', top: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 30,
  display: 'flex', alignItems: 'center', gap: 2, padding: '4px 6px', borderRadius: 9,
  background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
  boxShadow: '0 4px 14px rgba(0,0,0,0.25)',
};

const countStyle: React.CSSProperties = {
  fontSize: 10.5, color: 'var(--text-secondary)', padding: '0 6px', whiteSpace: 'nowrap',
};

const btnStyle: React.CSSProperties = {
  display: 'flex', padding: 4, borderRadius: 6, cursor: 'pointer',
  background: 'transparent', border: 'none', color: 'var(--text-primary)',
};

const sepStyle: React.CSSProperties = {
  width: 1, alignSelf: 'stretch', margin: '2px 3px', background: 'var(--border-subtle)',
};
