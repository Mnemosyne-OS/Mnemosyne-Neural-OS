// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * HostnameKeyRecovery — the way back for a wallet key sealed under the Mac's former name.
 *
 * Shown where a message or a report says its key cannot be opened
 * (`KEY_UNREADABLE`). The owner types the name the Mac had before; main tries
 * it on the sealed keys and re-seals what opens (license/hostnameRecovery, which
 * says why the old name is never stored). Kept messages leave on their own once
 * the key opens.
 */
import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

type Phase = 'idle' | 'trying' | 'recovered' | 'noMatch' | 'failed';

export function HostnameKeyRecovery({ onRecovered }: { onRecovered?: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');

  const submit = async (): Promise<void> => {
    if (!name.trim() || phase === 'trying') return;
    setPhase('trying');
    try {
      const res = await withIpcTimeout(window.mnemo.wallet.recoverWithHostname(name), 'wallet.recoverWithHostname');
      if (res.success) { setPhase('recovered'); onRecovered?.(); return; }
      setPhase(res.error === 'NO_MATCH' || res.error === 'BAD_NAME' ? 'noMatch' : 'failed');
      if (res.error !== 'NO_MATCH' && res.error !== 'BAD_NAME') console.warn('[HostnameKeyRecovery] recovery refused:', res.error);
    } catch (err) {
      console.warn('[HostnameKeyRecovery] recovery call failed:', err);
      setPhase('failed');
    }
  };

  if (phase === 'recovered') {
    return <div role="status" style={{ fontSize: 11, color: 'var(--accent-success, #00ff88)' }}>{t('founderMessages.keyRecovery.recovered')}</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-secondary)' }}>
        <KeyRound size={12} />
        <span>{t('founderMessages.keyRecovery.prompt')}</span>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          value={name}
          onChange={(e) => { setName(e.target.value); if (phase !== 'trying') setPhase('idle'); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submit(); } }}
          placeholder={t('founderMessages.keyRecovery.placeholder')}
          aria-label={t('founderMessages.keyRecovery.placeholder')}
          disabled={phase === 'trying'}
          spellCheck={false}
          style={{ flex: 1, minWidth: 0, padding: '5px 8px', fontSize: 12, borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'transparent', color: 'var(--text-primary)', outline: 'none' }}
        />
        <button
          type="button"
          onClick={() => { void submit(); }}
          disabled={phase === 'trying' || !name.trim()}
          style={{ padding: '5px 10px', fontSize: 11, borderRadius: 6, border: '1px solid var(--border-subtle)', background: 'transparent', color: 'var(--text-primary)', cursor: 'pointer', opacity: phase === 'trying' || !name.trim() ? 0.5 : 1 }}
        >
          {phase === 'trying' ? t('founderMessages.keyRecovery.trying') : t('founderMessages.keyRecovery.submit')}
        </button>
      </div>
      {(phase === 'noMatch' || phase === 'failed') && (
        <div role="alert" style={{ fontSize: 11, color: 'var(--warning, #e0a030)' }}>
          {t(phase === 'noMatch' ? 'founderMessages.keyRecovery.noMatch' : 'founderMessages.keyRecovery.failed')}
        </div>
      )}
    </div>
  );
}
