// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbListenSourceForm — « + ajouter » a source to the orb's listen (doc 31
 * §14.7): a name the person types and an icon they pick in a closed list.
 *
 * Shown by OrbRingTools in place of the listen icon's menu. Enter adds,
 * Escape and « Annuler » close; nothing is written while the name is empty.
 *
 * @module shell/floatingOrb/OrbListenSourceForm
 */
import { useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { LISTEN_SOURCE_ICONS, LISTEN_SOURCE_ICON_KEYS, LISTEN_SOURCE_NAME_MAX, cleanSourceName, type ListenSourceIcon } from './orbListenSources';

export interface OrbListenSourceFormProps {
  /** A name the person typed (never empty here) and an icon of the closed list. */
  onSave: (name: string, icon: ListenSourceIcon) => void;
  onCancel: () => void;
}

/** A name and an icon, then « Ajouter ». */
export default function OrbListenSourceForm({ onSave, onCancel }: OrbListenSourceFormProps) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<ListenSourceIcon>(LISTEN_SOURCE_ICON_KEYS[0] as ListenSourceIcon);
  const ready = cleanSourceName(name).length > 0;
  const save = () => { if (ready) onSave(name, icon); };

  return (
    <form
      data-testid="orb-listen-source-form"
      onSubmit={e => { e.preventDefault(); save(); }}
      onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); } }}
      style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{t('voice.listenSource.formTitle')}</span>
      <input
        data-testid="orb-listen-source-name"
        autoFocus
        value={name}
        maxLength={LISTEN_SOURCE_NAME_MAX}
        onChange={e => setName(e.target.value)}
        placeholder={t('voice.listenSource.namePlaceholder')}
        aria-label={t('voice.listenSource.name')}
        style={inputStyle}
      />
      <div role="radiogroup" aria-label={t('voice.listenSource.icon')} style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 4 }}>
        {LISTEN_SOURCE_ICON_KEYS.map(key => {
          const Icon = LISTEN_SOURCE_ICONS[key];
          const on = key === icon;
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={t(`voice.listenSource.icons.${key}`)}
              title={t(`voice.listenSource.icons.${key}`)}
              data-testid={`orb-listen-source-icon-${key}`}
              onClick={() => setIcon(key)}
              style={{ ...iconStyle, ...(on ? { borderColor: 'var(--accent-violet)', color: 'var(--accent-violet)' } : {}) }}
            >
              <Icon size={14} />
            </button>
          );
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
        <button type="button" data-testid="orb-listen-source-cancel" onClick={onCancel} style={buttonStyle}>{t('voice.listenSource.cancel')}</button>
        <button type="submit" data-testid="orb-listen-source-save" disabled={!ready} style={{ ...buttonStyle, opacity: ready ? 1 : 0.45, cursor: ready ? 'pointer' : 'default' }}>
          {t('voice.listenSource.save')}
        </button>
      </div>
    </form>
  );
}

const inputStyle: CSSProperties = {
  padding: '6px 8px', borderRadius: 8, fontSize: 12, outline: 'none',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
};

const iconStyle: CSSProperties = {
  height: 24, padding: 0, borderRadius: 6, cursor: 'pointer',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};

const buttonStyle: CSSProperties = {
  padding: '5px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};
