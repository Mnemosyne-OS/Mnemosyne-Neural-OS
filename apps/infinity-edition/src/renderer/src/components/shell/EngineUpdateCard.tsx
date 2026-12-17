// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EngineUpdateCard — says, outside Settings, that an installed local engine
 * runs on another recipe than this app asks for (main/models/engineRecipe.ts).
 *
 * People rarely open Settings, so the line there alone reached almost nobody
 * (field report 2026-10-20). This card is the same narrow exception as the
 * security advisory card (doc 39 §8), with the same rules:
 *
 * ⚠️ IT INSTALLS NOTHING. Each row opens the Settings page where the engine's
 * own "Update" button runs the install, by the human's gesture.
 *
 * ⚖️ TWO WAYS OUT: `×` hides it until the next launch and writes nothing;
 * "don't tell me again" records the shown recipes, and the next pin change is a
 * new key that speaks again. A REQUIRED update has no "don't tell me again":
 * the engine no longer works, and main refuses that dismissal anyway.
 *
 * Opening a row also hides the card for the session: the Settings line takes
 * over from there.
 *
 * @module components/shell/EngineUpdateCard
 */
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { isPrimaryShellWindow } from '../../lib/shellWindow';
import { openSettingsAt } from '../../lib/settingsDeepLink';

/** After the advisory card's own delay: boot is defended ground (doc 37). */
const ASK_DELAY_MS = 6_000;

export default function EngineUpdateCard(): React.JSX.Element | null {
  const { t } = useI18n();
  const [items, setItems] = useState<EngineUpdateItem[]>([]);
  /** `×`, or a row opened: hidden for this session, nothing written. */
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    // Secondary display windows evaluate this too; one card per machine.
    if (!isPrimaryShellWindow()) return;
    let alive = true;
    const timer = setTimeout(() => {
      const fail = (why: unknown): void => {
        const text = `[engine-updates] status failed: ${why instanceof Error ? why.message : String(why)}`;
        console.warn(text);
        try { window.mnemo.logs?.error?.(text); } catch (err) { console.warn('[engine-updates] journal unreachable:', err); }
      };
      let call: Promise<HubSecurityResult<{ items: EngineUpdateItem[] }>>;
      try {
        call = window.mnemo.engineUpdates.status();
      } catch (err) {
        fail(err); // a preload without the bridge throws synchronously
        return;
      }
      call
        .then(res => {
          if (!alive) return;
          if (res.success) setItems(res.data.items);
          else fail(res.error);
        })
        .catch(fail);
    }, ASK_DELAY_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  const open = useCallback((item: EngineUpdateItem) => {
    setHidden(true);
    openSettingsAt({ page: item.page });
  }, []);

  const never = useCallback((shown: EngineUpdateItem[]) => {
    setHidden(true);
    // Optimistic: a failed write brings the card back at the next launch,
    // which is the safe side, and main's journal carries the failure.
    for (const item of shown) {
      window.mnemo.engineUpdates.dismiss(item.key)
        .then(res => { if (!res.success) console.warn('[engine-updates] dismiss failed:', item.key, res.error); })
        .catch(err => console.warn('[engine-updates] dismiss failed:', item.key, err));
    }
  }, []);

  if (hidden || items.length === 0) return null;
  const required = items.some(i => i.level === 'required');
  const tone = required ? 'var(--accent-danger-text, #f08080)' : 'var(--accent-warning-text, #e0a030)';

  return (
    <div data-testid="engine-update-card" data-level={required ? 'required' : 'proposed'} style={{
      pointerEvents: 'auto',
      width: 340, maxWidth: '86vw',
      background: 'var(--bg-menu)', border: `1px solid ${tone}`,
      borderRadius: 12, padding: '13px 14px',
      boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
      display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {required
          ? <AlertTriangle size={15} style={{ color: tone, flexShrink: 0 }} aria-hidden />
          : <RefreshCw size={15} style={{ color: tone, flexShrink: 0 }} aria-hidden />}
        <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t(required ? 'engineUpdate.cardTitleRequired' : 'engineUpdate.cardTitle')}
        </span>
        <button
          onClick={() => setHidden(true)}
          data-testid="engine-update-hide"
          aria-label={t('engineUpdate.cardHide')}
          title={t('engineUpdate.cardHide')}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2 }}
        >×</button>
      </div>

      <div style={{ fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
        {t(required ? 'engineUpdate.requiredHint' : 'engineUpdate.proposedHint')}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {items.map(item => (
          <div key={item.key} data-testid="engine-update-row" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1, fontSize: 12, color: 'var(--text-primary)' }}>
              {item.label}
              {item.level === 'required' && (
                <span style={{ color: 'var(--accent-danger-text, #f08080)', fontSize: 10.5 }}> · {t('engineUpdate.required')}</span>
              )}
            </span>
            <button
              onClick={() => open(item)}
              data-testid="engine-update-open"
              style={{
                padding: '5px 10px', borderRadius: 8, cursor: 'pointer',
                border: '1px solid var(--border-subtle)', background: 'var(--accent-violet, #7c4dff)',
                color: 'var(--text-on-accent, #fff)', fontSize: 11, fontFamily: 'var(--font-family)', fontWeight: 500,
              }}
            >
              {t('engineUpdate.action')}
            </button>
          </div>
        ))}
      </div>

      {!required && (
        <button
          onClick={() => never(items)}
          data-testid="engine-update-never"
          style={{
            alignSelf: 'flex-start', padding: '4px 0', background: 'none', border: 'none', cursor: 'pointer',
            color: 'var(--text-muted)', fontSize: 10.5, fontFamily: 'var(--font-family)',
          }}
        >
          {t('engineUpdate.cardNever')}
        </button>
      )}
    </div>
  );
}
