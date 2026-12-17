// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ByokDeclaration — "I have my own APIs, keep the free credits", plus what the
 * provider actually ANSWERED about that claim.
 *
 * It briefly lived in the wallet, which was wrong twice over: a balance panel is
 * not where you declare a routing preference, and the person who needs this box is
 * looking at the quest or at their model settings, not at their money. It now has
 * two homes, both about intelligence — the quest HUD (hung under the step it
 * answers) and Settings › Intelligence (where it survives the HUD retiring).
 *
 * The declaration is never taken on trust: ticking it runs a free catalogue call
 * (see routeCheck — no inference, no tokens) and the line below reports the answer.
 * Six verdicts, and `unverifiable`/`unreachable` are UNKNOWNS, not failures.
 *
 * @module components/beta/ByokDeclaration
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { useCreditOptOut } from '../../lib/creditPreference';
import { checkRoute, hasUsableRoute, type RouteVerdict } from './routeCheck';

interface Props {
  /** HUD sizing (9px, tucked under a step) vs. settings sizing (11px, standalone). */
  compact?: boolean;
}

export function ByokDeclaration({ compact = false }: Props) {
  const { t } = useI18n();
  const [declared, setDeclared] = useCreditOptOut();
  const [verdict, setVerdict] = useState<RouteVerdict | null>(null);
  const [checking, setChecking] = useState(false);
  const aliveRef = useRef(true);
  // 🪤 Raised in the body, not only lowered in the cleanup: written the short
  // way this is a ONE-WAY switch, and any re-run of the effect (a hot reload,
  // a future StrictMode) leaves it false forever, after which every async
  // result is dropped in silence. Cost a night in the image studio, 2026-08-27.
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const runCheck = useCallback(async () => {
    setChecking(true);
    try {
      const v = await checkRoute();
      if (!aliveRef.current) return;
      setVerdict(v);
    } finally {
      if (aliveRef.current) setChecking(false);
    }
  }, []);

  // Confirm on the spot: the answer should be there before anyone acts on it.
  useEffect(() => {
    if (!declared) { setVerdict(null); return; }
    runCheck();
  }, [declared, runCheck]);

  const labelSize = compact ? '9px' : '11px';
  // Settings › Intelligence reads at 11px at least (INT-17, 2026-11-14); the HUD keeps its own sizes.
  const noteSize = compact ? '8.5px' : '11px';

  const verdictColor =
    verdict && !hasUsableRoute(verdict) ? 'var(--accent-orange)'
    : verdict?.state === 'verified' || verdict?.state === 'local' ? 'var(--accent)'
    : 'var(--text-muted)';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? '4px' : '6px' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={declared}
          onChange={e => setDeclared(e.target.checked)}
          style={{ accentColor: 'var(--accent)', cursor: 'pointer' }}
        />
        <span style={{ fontSize: labelSize, color: compact ? 'var(--text-muted)' : 'var(--text-secondary)', lineHeight: 1.3 }}>
          {t('byok.label')}
        </span>
      </label>

      {!compact && (
        <span style={{ fontSize: noteSize, color: 'var(--text-muted)', lineHeight: 1.4, paddingLeft: '20px' }}>
          {t('byok.hint')}
        </span>
      )}

      {declared && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: '6px',
          paddingLeft: compact ? 0 : '20px',
        }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: noteSize, lineHeight: 1.35, color: verdictColor }}>
            {checking || !verdict
              ? t('byok.checking')
              : t((`byok.route.${verdict.state}`) as Parameters<typeof t>[0])
                  .replace('{provider}', 'provider' in verdict ? verdict.provider : '')}
          </span>
          {/* In Settings the action says its name (INT-17, 2026-11-14): a lone ↻
              read as a glyph, not as a button. The HUD, tucked under a step,
              keeps the glyph and its accessible name. */}
          <button
            onClick={() => { runCheck(); }}
            disabled={checking}
            title={t('byok.recheck')}
            aria-label={compact ? t('byok.recheck') : undefined}
            data-testid="byok-recheck"
            style={compact ? {
              background: 'none', border: 'none', padding: 0, flexShrink: 0,
              cursor: checking ? 'progress' : 'pointer',
              color: 'var(--text-muted)', fontSize: '10px', lineHeight: 1,
            } : {
              background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: '6px',
              padding: '3px 8px', flexShrink: 0, whiteSpace: 'nowrap',
              cursor: checking ? 'progress' : 'pointer',
              color: 'var(--text-secondary)', fontSize: '12px', lineHeight: 1.2,
            }}
          >
            {compact ? '↻' : t('byok.recheck')}
          </button>
        </div>
      )}
    </div>
  );
}
