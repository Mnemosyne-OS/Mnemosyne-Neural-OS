// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GovernanceWidget — the Governance Layer as a spatial widget.
 *
 * Mnemosyne is a spatial OS: governance lives in a draggable/resizable WidgetShell window, not a
 * fullscreen takeover.
 *
 * 🚨 Field, 2026-09-16: the health panel first went into Settings › Governance, and the answer was
 * "le nom a pas changé, l'interface pareil". This window is the door a human actually opens, and a
 * surface nobody reaches is the same as a surface that does not exist — the lesson the overlap
 * resolver already taught by sitting in Settings unpressed for weeks. So the READING comes first
 * here, and duplicate arbitration is one section under it.
 */
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import HealthSection from '../governance/HealthSection';
import DuplicatesPanel from '../governance/DuplicatesPanel';
import VersionFamiliesSection from '../governance/VersionFamiliesSection';
import { useI18n } from '../../i18n/useI18n';

type GovernanceWidgetProps = Omit<WidgetShellProps, 'title' | 'children' | 'icon'>;

export default function GovernanceWidget(props: GovernanceWidgetProps): JSX.Element {
  const { t } = useI18n();
  return (
    <WidgetShell
      {...props}
      icon="🛡"
      title={t('governance.title')}
      initW={780}
      initH={600}
      minW={460}
      minH={320}
      canMaximize
      canResize
    >
      {/* The shell body clips (overflow hidden), so the window scrolls HERE: a long health
          report pushed the duplicates under the bottom edge with no way to reach them. */}
      {/* The shell body has no inset of its own (every widget brings one): without this the
          first letters sat under the rounded border and were cut (field, 2026-11-26). */}
      <div data-testid="governance-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 16px' }}>
        <HealthSection />
        <div style={{ height: '1px', background: 'var(--border-subtle)', margin: '20px 0 12px' }} />
        {/* Doc 261: answers already step older versions aside on their own; this is where
            the person sees which, and says « not a version » when the name misled the rule. */}
        <VersionFamiliesSection />
        <div style={{ height: '1px', background: 'var(--border-subtle)', margin: '20px 0 12px' }} />
        {/* The window used to be NAMED after this section, which is how it went
            unlabelled the moment it stopped being the only thing in here. */}
        <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '2px' }}>
          {t('governance.sectionTitle')}
        </div>
        {/* DuplicatesPanel sizes itself to 100% and scrolls its own list; a floor keeps it
            usable once the outer scroll brings it into view. */}
        <div style={{ height: '100%', minHeight: 360 }}>
          <DuplicatesPanel />
        </div>
      </div>
    </WidgetShell>
  );
}
