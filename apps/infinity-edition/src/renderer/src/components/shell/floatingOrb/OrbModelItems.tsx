// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * OrbModelItems — the « Model » part of the board orb's right-click menu
 * (doc 31 §14.15): the intelligences that can answer right now, the active
 * one checked, one click to switch.
 *
 * It switches the APP's model, the one the chat uses too (one model is loaded
 * at a time on this machine; an orb with its own local model would reload a
 * whole GGUF at every hop between the chat and the orb). The list and the
 * cloud switch come from widgets/chat/chatModelOptions, the same as the chat's
 * model pill. A local model goes through the pill's loading ritual
 * (`LocalLoadModal`), which the menu's host draws: the menu closes first.
 *
 * Three states: reading, unreadable, the list.
 */
import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { menuItemStyle } from '../../ui/ContextMenuShell';
import { loadModelOptions, modelOptionTitle, pickModel, type ModelOption } from '../../widgets/chat/chatModelOptions';

type Load = { state: 'reading' } | { state: 'error' } | { state: 'ready'; options: ModelOption[]; activeId: string | null };

/** The « Model » rows of the orb's right-click menu, read when the menu opens. */
export default function OrbModelItems({ t, onPickLocal, onClose }: {
  t: (key: string) => string;
  /** The host shows the local loading ritual for this option. */
  onPickLocal: (option: ModelOption) => void;
  onClose: () => void;
}) {
  const [load, setLoad] = useState<Load>({ state: 'reading' });

  useEffect(() => {
    let alive = true;
    loadModelOptions(t)
      .then((r) => { if (alive) setLoad({ state: 'ready', options: r.options, activeId: r.activeId }); })
      .catch((err: unknown) => {
        console.warn('[orb] could not read the models for the menu:', err);
        if (alive) setLoad({ state: 'error' });
      });
    return () => { alive = false; };
  }, [t]);

  const pick = (o: ModelOption, activeId: string | null) => {
    onClose();
    pickModel(o, activeId, onPickLocal);
  };

  const heading: React.CSSProperties = {
    padding: '6px 10px 2px', fontSize: 10, fontWeight: 600, letterSpacing: '0.08em',
    textTransform: 'uppercase', color: 'var(--text-muted)',
  };
  const quiet: React.CSSProperties = { padding: '4px 10px 6px', fontSize: 12, color: 'var(--text-muted)' };

  const row = (o: ModelOption, activeId: string | null) => {
    const active = o.id === activeId;
    return (
      <button
        key={o.id}
        role="menuitemradio"
        aria-checked={active}
        data-testid={`orb-model-${o.id}`}
        title={modelOptionTitle(o)}
        onClick={() => pick(o, activeId)}
        style={{ ...menuItemStyle, color: active ? 'var(--text-primary)' : menuItemStyle.color }}
      >
        <span style={{ width: 13, display: 'inline-flex', flexShrink: 0 }}>
          {active && <Check size={13} strokeWidth={2} />}
        </span>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{o.label}</span>
      </button>
    );
  };

  return (
    <div role="group" aria-label={t('voice.floatOrb.model')} style={{ borderTop: '1px solid var(--border-subtle)', marginTop: 4, paddingTop: 2 }}>
      <div style={heading}>{t('voice.floatOrb.model')}</div>
      {load.state === 'reading' && <div style={quiet}>{t('voice.floatOrb.modelLoading')}</div>}
      {load.state === 'error' && <div role="alert" style={quiet}>{t('voice.floatOrb.modelError')}</div>}
      {load.state === 'ready' && load.options.length === 0 && <div style={quiet}>{t('voice.floatOrb.modelNone')}</div>}
      {load.state === 'ready' && load.options.some((o) => o.group === 'cloud') && (
        <>
          <div style={heading}>{t('chat.modelPillCloud')}</div>
          {load.options.filter((o) => o.group === 'cloud').map((o) => row(o, load.activeId))}
        </>
      )}
      {load.state === 'ready' && load.options.some((o) => o.group === 'local') && (
        <>
          <div style={heading}>{t('chat.modelPillLocal')}</div>
          {load.options.filter((o) => o.group === 'local').map((o) => row(o, load.activeId))}
        </>
      )}
    </div>
  );
}
