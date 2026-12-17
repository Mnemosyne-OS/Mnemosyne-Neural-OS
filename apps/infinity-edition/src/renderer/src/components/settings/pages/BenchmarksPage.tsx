// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BenchmarksPage — Settings › Benchmarks, a page of its own in the rail
 * (doc 291; Tony 2026-12-04: « a direct menu in Settings »).
 *
 * One card per bench: the person's local model (LocalModelBenchSection: speed,
 * notebook recall, tool calls), then the memory engine (EngineBenchSection).
 */
import { Suspense } from 'react';
import { Gauge } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { settingsCardGrid } from '../settingsLayout';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import { SettingsLoader } from '../SettingsLoader';

const EngineBenchSection = lazyWithRetry(() => import('./EngineBenchSection'), { name: 'EngineBenchSection' });
const LocalModelBenchSection = lazyWithRetry(() => import('./LocalModelBenchSection'), { name: 'LocalModelBenchSection' });

export default function BenchmarksPage(): JSX.Element {
  const { t } = useI18n();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-testid="benchmarks-page">
      <SettingsPageHeader icon={<Gauge size={18} />} title={t('nav.benchmarks')} />
      <div style={settingsCardGrid}>
        <ErrorBoundary fallbackLabel="LocalModelBenchSection" surface="settings:benchmarks:local-model">
          <Suspense fallback={<SettingsLoader />}><LocalModelBenchSection /></Suspense>
        </ErrorBoundary>
        <ErrorBoundary fallbackLabel="EngineBenchSection" surface="settings:benchmarks:engine-bench">
          <Suspense fallback={<SettingsLoader />}><EngineBenchSection /></Suspense>
        </ErrorBoundary>
      </div>
    </div>
  );
}
