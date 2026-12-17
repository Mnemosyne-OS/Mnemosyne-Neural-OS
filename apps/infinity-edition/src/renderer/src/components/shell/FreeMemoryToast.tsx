// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * FreeMemoryToast — what the « Free memory » action did, said in the corner.
 *
 * The action is fired from the palette or a key, with no panel open: without
 * this line a sweep that unloaded three engines and one that failed look the
 * same. It reuses the sentences of Diagnostics › Loaded models, so the two
 * doors of the same sweep say the same thing.
 *
 * An ordinary block: CornerToastColumn (App.tsx) owns the placement.
 */
import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { FREE_MEMORY_EVENT, freeMemoryOutcomeFromEvent, type FreeMemoryOutcome } from '../../lib/freeMemory';

/** How long the line stays before it leaves on its own. */
const TOAST_MS = 5_000;

/** The corner line that reports a « Free memory » sweep. Renders nothing between two sweeps. */
export default function FreeMemoryToast() {
  const { t } = useI18n();
  const [outcome, setOutcome] = useState<FreeMemoryOutcome | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onOutcome = (e: Event) => {
      const next = freeMemoryOutcomeFromEvent(e);
      if (!next) return;
      setOutcome(next);
      clearTimeout(timer);
      timer = setTimeout(() => setOutcome(null), TOAST_MS);
    };
    window.addEventListener(FREE_MEMORY_EVENT, onOutcome);
    return () => {
      window.removeEventListener(FREE_MEMORY_EVENT, onOutcome);
      clearTimeout(timer);
    };
  }, []);

  if (!outcome) return null;

  let line: string;
  // No « nothing in memory » sentence for a sweep that found nothing: the sweep
  // only sees the engines of the registry, and one outside it may still be loaded.
  if (!outcome.ok) line = outcome.error;
  else if (outcome.kept > 0) {
    line = t('devDiagnostics.runtime.sweptSome')
      .replace('{n}', String(outcome.unloaded))
      .replace('{k}', String(outcome.kept));
  } else line = t('devDiagnostics.runtime.swept').replace('{n}', String(outcome.unloaded));

  return (
    <div
      role="status"
      data-testid="free-memory-toast"
      style={{
        background: 'var(--bg-panel)',
        border: `1px solid ${outcome.ok ? 'var(--border-subtle)' : 'var(--accent-warning-text)'}`,
        boxShadow: 'var(--shadow-widget)',
        borderRadius: 8,
        padding: '12px 16px',
        minWidth: 260,
        maxWidth: 380,
      }}
    >
      <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', marginBottom: 4 }}>
        {t('shortcuts.action.freeMemory')}
      </div>
      <div style={{ fontSize: 11.5, lineHeight: 1.45, color: outcome.ok ? 'var(--text-secondary)' : 'var(--accent-warning-text)' }}>
        {line}
      </div>
    </div>
  );
}
