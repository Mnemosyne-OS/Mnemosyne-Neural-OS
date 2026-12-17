// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * GestureResetCard — puts the whole gesture module back as on a first
 * launch (field report 2026-10-01: « je dois pouvoir faire un reset complet
 * du module »).
 *
 * The page does the reset (it owns the round trip to disk); this card only
 * asks twice. The first press arms the button for {@link ARM_MS}, the second
 * runs it: taught poses and a calibration cannot be brought back.
 *
 * The hand-tracking model ships inside the app, so the reset has no file to
 * delete and nothing to download again. The card says so.
 *
 * @module settings/pages/gestures/GestureResetCard
 */
import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { panelCard, panelBtn } from '../../panelStyles';

/** How long the armed button waits for its confirmation. */
const ARM_MS = 5000;

export interface GestureResetCardProps {
  /** Runs the reset; true when main stored the fresh settings. */
  onReset: () => Promise<boolean>;
}

const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 };

/** The two-press reset of the gesture module. */
export default function GestureResetCard({ onReset }: GestureResetCardProps) {
  const { t } = useI18n();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'done' | 'failed' | null>(null);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (armTimer.current) clearTimeout(armTimer.current);
    };
  }, []);

  const press = async () => {
    if (!armed) {
      setArmed(true);
      setResult(null);
      if (armTimer.current) clearTimeout(armTimer.current);
      armTimer.current = setTimeout(() => setArmed(false), ARM_MS);
      return;
    }
    if (armTimer.current) clearTimeout(armTimer.current);
    setArmed(false);
    setBusy(true);
    const ok = await onReset();
    if (!aliveRef.current) return;
    setBusy(false);
    setResult(ok ? 'done' : 'failed');
  };

  return (
    <div style={panelCard} data-testid="gesture-reset">
      <h3 style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <RotateCcw size={13} />{t('gestures.reset.title')}
      </h3>
      <p style={{ ...hint, marginBottom: '6px' }}>{t('gestures.reset.body')}</p>
      <p style={{ ...hint, marginBottom: '10px' }}>{t('gestures.reset.model')}</p>
      <button
        type="button"
        data-testid="gesture-reset-button"
        disabled={busy}
        onClick={() => void press()}
        style={{
          ...panelBtn,
          ...(armed ? { borderColor: 'var(--accent-red, #e5484d)', color: 'var(--accent-red, #e5484d)' } : {}),
        }}
      >
        {busy ? t('gestures.reset.running') : armed ? t('gestures.reset.confirm') : t('gestures.reset.button')}
      </button>
      {result === 'done' && <p data-testid="gesture-reset-done" style={{ ...hint, marginTop: '8px', color: 'var(--accent-success-text, var(--text-secondary))' }}>{t('gestures.reset.done')}</p>}
      {result === 'failed' && <p data-testid="gesture-reset-failed" style={{ ...hint, marginTop: '8px', color: 'var(--accent-red, #e5484d)' }}>{t('gestures.reset.failed')}</p>}
    </div>
  );
}
