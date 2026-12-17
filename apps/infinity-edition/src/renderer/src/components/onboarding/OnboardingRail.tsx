// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OnboardingRail — the steps of the full-screen onboarding as a column at the
 * far left (doc 192 §2, zone ①): where the person is, what is done, what is
 * left. Reading only: going back is the step's own button, so a click here
 * never skips the checks a step makes before it hands over.
 *
 * @module components/onboarding/OnboardingRail
 */
import { useI18n } from '../../i18n/useI18n';

interface Props {
  /** The steps this profile walks, in order (activeSteps). */
  steps: readonly string[];
  current: string;
}

export default function OnboardingRail({ steps, current }: Props) {
  const { t } = useI18n();
  const at = steps.indexOf(current);
  return (
    <nav
      data-testid="onboarding-rail"
      aria-label={t('onboarding.rail.title')}
      style={{
        width: 210, flexShrink: 0, height: '100%', padding: '56px 14px 24px 22px',
        display: 'flex', flexDirection: 'column', gap: 4, borderRight: '1px solid var(--border-subtle)',
      }}
    >
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 14 }}>
        {t('onboarding.rail.title')}
      </div>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {steps.map((s, i) => {
          const done = at > i;
          const here = i === at;
          return (
            <li
              key={s}
              aria-current={here ? 'step' : undefined}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '7px 10px', borderRadius: 8,
                fontSize: 12.5, fontWeight: here ? 600 : 500,
                color: here ? 'var(--text-primary)' : done ? 'var(--text-secondary)' : 'var(--text-muted)',
                background: here ? 'var(--bg-surface)' : 'transparent',
                border: `1px solid ${here ? 'var(--accent)' : 'transparent'}`,
                transition: 'background 300ms ease-out, border-color 300ms ease-out, color 300ms ease-out',
              }}
            >
              <span aria-hidden style={{
                width: 20, height: 20, borderRadius: '50%', flexShrink: 0, fontSize: 10, fontWeight: 700,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: here ? 'var(--accent)' : 'transparent',
                color: here ? 'var(--bg-void)' : done ? 'var(--accent)' : 'var(--text-muted)',
                border: `1px solid ${here || done ? 'var(--accent)' : 'var(--border-subtle)'}`,
              }}>
                {done ? '✓' : i + 1}
              </span>
              {t(`onboarding.rail.${s}` as Parameters<typeof t>[0])}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
