// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PropertyOfferCard — « these notes have a Status: sort them by it? » (doc 213 §5).
 *
 * When a DocWatch wave of a vault COMPLETES, the card asks main which named
 * properties of that vault could sort its notes and still wait for an answer
 * (`spine:topics:rules { op: 'offer' }`). It only asks: nothing is filed from
 * here. « Choose » opens Settings › Spine Studio on the vault's « sort for me »
 * door, where the person ticks values and sees how many notes would move.
 *
 * Three exits: choose (the studio), later (this session; the studio keeps the
 * reminder), no (an answer per key, kept in the vault, never asked again).
 * Each vault is asked once per session: a folder that keeps changing must not
 * bring the card back after every wave.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ListFilter } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { withDeadlineCode } from '../../lib/ipcTimeout';

/** The offer reads every note of the vault: it gets the long ceiling. */
const OFFER_TIMEOUT_MS = 60_000;

interface Offer {
  vaultId: string;
  vaultName: string;
  properties: SpinePropertySignal[];
}

const btn = (accent: boolean): React.CSSProperties => ({
  flex: accent ? 1.4 : 1,
  padding: '6px 8px', borderRadius: 7, cursor: 'pointer',
  fontSize: 11, fontWeight: accent ? 600 : 400, whiteSpace: 'nowrap',
  background: accent ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'var(--bg-surface)',
  border: accent ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
  color: accent ? 'var(--text-primary)' : 'var(--text-secondary)',
});
const line: React.CSSProperties = { fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-secondary)', margin: 0 };

/** « Read, Reading, Abandoned » — at most four values, then « … ». */
function valuesLine(p: SpinePropertySignal): string {
  const shown = p.values.slice(0, 4).map(v => v.label).join(', ');
  return p.values.length > 4 ? `${shown}, …` : shown;
}

export default function PropertyOfferCard() {
  const { t } = useI18n();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asked = useRef(new Set<string>());
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const stop = window.mnemo.docwatch.onWave((evt) => {
      if (evt.kind !== 'completed' || evt.processed <= 0 || asked.current.has(evt.vaultId)) return;
      asked.current.add(evt.vaultId);
      void (async () => {
        try {
          const res = await withDeadlineCode(
            window.mnemo.spineTopics.rules({ vaultId: evt.vaultId, op: 'offer' }), 'TOPIC_TIMEOUT', OFFER_TIMEOUT_MS,
          );
          if (!alive.current) return;
          if (!res?.success) {
            console.warn('[PropertyOffer] no offer for', evt.vaultName, res?.error);
            return;
          }
          const properties = res.data?.properties ?? [];
          if (properties.length > 0) {
            setOffer({ vaultId: evt.vaultId, vaultName: evt.vaultName, properties });
            setError(null);
          }
        } catch (err) {
          console.warn('[PropertyOffer] offer failed for', evt.vaultName, err);
        }
      })();
    });
    return () => { alive.current = false; stop(); };
  }, []);

  const choose = useCallback(() => {
    if (!offer) return;
    openSettingsAt({ page: 'spineStudio', vaultId: offer.vaultId });
    setOffer(null);
  }, [offer]);

  const no = useCallback(async () => {
    if (!offer) return;
    setBusy(true); setError(null);
    try {
      for (const p of offer.properties) {
        const res = await withDeadlineCode(
          window.mnemo.spineTopics.rules({ vaultId: offer.vaultId, op: 'answer', key: p.key, answer: 'dismissed' }), 'TOPIC_TIMEOUT',
        );
        if (!res?.success) throw new Error(res?.error ?? 'ANSWER_FAILED');
      }
      if (alive.current) setOffer(null);
    } catch (err) {
      if (alive.current) setError(t('propertyOffer.failed', { reason: err instanceof Error ? err.message : String(err) }));
    } finally {
      if (alive.current) setBusy(false);
    }
  }, [offer, t]);

  const first = offer?.properties[0];
  if (!offer || !first) return null;
  return (
    <div data-testid="property-offer" style={{
      // Placement belongs to ShellCardStack; `pointerEvents` opts back in over its `none`.
      pointerEvents: 'auto',
      width: 360, maxWidth: '86vw',
      background: 'var(--bg-menu)', border: '1px solid var(--border-subtle)',
      borderRadius: 12, padding: '13px 14px',
      boxShadow: '0 10px 32px rgba(0,0,0,0.45)',
      display: 'flex', flexDirection: 'column', gap: 8,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <ListFilter size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
        <span style={{ flex: 1, fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('propertyOffer.title', { vault: offer.vaultName })}
        </span>
        <button
          onClick={() => setOffer(null)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 14, padding: 2 }}
          aria-label={t('propertyOffer.later')}
        >×</button>
      </div>
      <p style={line} data-testid="property-offer-first">
        {t('propertyOffer.body', { n: first.files, name: first.label, values: valuesLine(first) })}
      </p>
      {offer.properties.length > 1 && (
        <p style={line}>{t('propertyOffer.others', { names: offer.properties.slice(1).map(p => p.label).join(', ') })}</p>
      )}
      <p style={line}>{t('propertyOffer.how')}</p>
      {error && <p role="alert" style={{ ...line, color: 'var(--accent-danger-text)' }}>{error}</p>}
      <div style={{ display: 'flex', gap: 6 }}>
        <button style={btn(true)} onClick={choose} disabled={busy}>{t('propertyOffer.choose')}</button>
        <button style={btn(false)} onClick={() => setOffer(null)} disabled={busy}>{t('propertyOffer.later')}</button>
        <button style={btn(false)} onClick={() => void no()} disabled={busy}>{t('propertyOffer.no')}</button>
      </div>
    </div>
  );
}
