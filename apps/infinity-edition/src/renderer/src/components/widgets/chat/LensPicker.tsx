// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LensPicker — the sixteen archetypes, one click from the chat.
 *
 * A popover rather than another cycling rail button: cycling through sixteen values is
 * a joke. Hovering a cell says what that archetype sounds like — and ONLY that. Since
 * 2026-08-03 a lens shapes the voice and never touches memory retrieval: the coupling
 * was benched at up to −31 pts on factual recall and removed (see
 * docs/papers/personality-conditioned-retrieval/). The tooltip promises exactly what
 * the control delivers, in the shell's own tooltip rather than a native `title`.
 *
 * @module chat/LensPicker
 */
import { MBTI_TYPES, type MbtiLens, type MbtiType } from './mbtiLens';
import { useHoverTip } from './useHoverTip';

interface Props {
  value: MbtiLens;
  onChange: (lens: MbtiLens) => void;
  onClose: () => void;
  t: (key: string) => string;
}

export function LensPicker({ value, onChange, onClose, t }: Props): JSX.Element {
  const tip = useHoverTip();

  /** Two lines: who it is, how it sounds. Voice only — nothing else to disclose. */
  const tipFor = (type: MbtiType): JSX.Element => (
    <span>
      <strong style={{ letterSpacing: '0.06em' }}>{type}</strong>
      <br />
      {t(`chat.lensTone.${type}`)}
    </span>
  );

  const cell = (active: boolean): React.CSSProperties => ({
    padding: '7px 0', borderRadius: 7, fontSize: 11, fontWeight: 700, cursor: 'pointer',
    letterSpacing: '0.04em', textAlign: 'center',
    color: active ? 'var(--accent-violet, #7c4dff)' : 'var(--text-secondary)',
    background: active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)' : 'transparent',
    border: `1px solid ${active ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 45%, transparent)' : 'var(--border-subtle)'}`,
  });

  return (
    <div
      // The rail is draggable; a pointer-down inside the panel must not start a drag.
      onPointerDown={e => e.stopPropagation()}
      style={{
        position: 'absolute', right: 'calc(100% + 8px)', top: 0, width: 232, zIndex: 40,
        padding: 12, borderRadius: 12,
        // --bg-elevated does not exist — an overlay needs the OPAQUE themed panel
        // colour (the one Appearance overrides) + blur, or it ignores the theme.
        background: 'var(--bg-panel)', backdropFilter: 'blur(14px)',
        border: '1px solid var(--border-subtle)',
        boxShadow: '0 8px 28px rgba(0,0,0,0.45)',
      }}
    >
      <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 3 }}>
        {t('chat.lensTitle') || 'Cognitive lens'}
      </div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)', lineHeight: 1.45, marginBottom: 10 }}>
        {t('chat.lensHint')}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
        {MBTI_TYPES.map(type => (
          <button
            key={type}
            type="button"
            onMouseEnter={e => tip.show(e, tipFor(type))}
            onMouseLeave={tip.hide}
            onClick={() => { tip.hide(); onChange(type); onClose(); }}
            style={cell(value === type)}
          >{type}</button>
        ))}
      </div>

      <button
        type="button"
        onMouseEnter={e => tip.show(e, t('chat.lensOffTip'))}
        onMouseLeave={tip.hide}
        onClick={() => { tip.hide(); onChange('off'); onClose(); }}
        style={{
          width: '100%', marginTop: 10, padding: '6px 0', borderRadius: 7,
          fontSize: 11, fontWeight: 600, cursor: 'pointer',
          color: value === 'off' ? 'var(--text-primary)' : 'var(--text-muted)',
          background: 'transparent', border: '1px solid var(--border-subtle)',
        }}
      >{t('chat.lensOff') || 'No lens'}</button>

      {tip.node}
    </div>
  );
}
