// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EnterpriseStage — what the enterprise mode is, on the stage of « Ton usage »
 * while « Vous l'installez pour une entreprise ? » is ticked (doc 97, Tony 29/10):
 * the organisation's own model server, a vault per department kept apart, and a
 * headless version for servers, on request (the site's contact).
 *
 * @module components/onboarding/EnterpriseStage
 */
import { Building2, FlaskConical, Server, ShieldCheck, Terminal } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';

const CONTACT_URL = 'https://mnemosyne-os.com/';

export default function EnterpriseStage() {
  const { t } = useI18n();
  const card = { padding: '14px 16px', borderRadius: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' } as const;
  const head = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 } as const;
  const body = { fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, margin: 0 } as const;
  const icon = { color: 'var(--accent-info-text)' } as const;
  const contact = () => {
    window.mnemo.openExternal(CONTACT_URL).catch((err: unknown) => console.warn('[EnterpriseStage] contact link failed:', err));
  };

  return (
    <section data-testid="onboarding-enterprise-stage" style={{ position: 'relative', zIndex: 5, flex: 1, minWidth: 0, height: '100%', overflowY: 'auto', padding: '48px 40px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.18em', textTransform: 'uppercase', color: 'var(--accent-info-text)' }}>{t('onboarding.enterprise.eyebrow')}</div>
      <h2 style={{ margin: 0, fontSize: 22, fontWeight: 650, color: 'var(--text-primary)' }}>{t('onboarding.enterprise.title')}</h2>
      <div style={card}>
        <div style={head}><Server size={15} style={icon} />{t('onboarding.enterprise.modelTitle')}</div>
        <p style={body}>{t('onboarding.enterprise.modelBody')}</p>
      </div>
      <div style={card}>
        <div style={head}><Building2 size={15} style={icon} />{t('onboarding.enterprise.vaultsTitle')}</div>
        <p style={body}>{t('onboarding.enterprise.vaultsBody')}</p>
      </div>
      <div style={card}>
        <div style={head}><ShieldCheck size={15} style={icon} />{t('onboarding.enterprise.networkTitle')}</div>
        <p style={body}>{t('onboarding.enterprise.networkBody')}</p>
      </div>
      <div style={card}>
        <div style={head}><FlaskConical size={15} style={icon} />{t('onboarding.enterprise.labTitle')}</div>
        <ul style={{ ...body, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>{t('onboarding.enterprise.labLatex')}</li>
          <li>{t('onboarding.enterprise.labDna')}</li>
        </ul>
      </div>
      <div style={{ ...card, border: '1px solid var(--accent-info-border)', background: 'var(--accent-info-bg)' }}>
        <div style={head}><Terminal size={15} style={icon} />{t('onboarding.enterprise.headlessTitle')}</div>
        <p style={body}>{t('onboarding.enterprise.headlessBody')}</p>
        <button
          type="button"
          onClick={contact}
          style={{ marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 999, cursor: 'pointer', fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', background: 'var(--bg-surface)', border: '1px solid var(--accent-info-text)' }}
        >
          {t('onboarding.enterprise.contact')}
          <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 8px', borderRadius: 999, color: 'var(--accent-info-text)', border: '1px solid var(--accent-info-border)' }}>mnemosyne-os.com</span>
        </button>
      </div>
    </section>
  );
}
