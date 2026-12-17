// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ShortcutsSettings — Remap keyboard shortcuts for widgets, apps and actions.
 *
 * Click a shortcut to record a new combo (Esc cancels, Backspace clears); the
 * line under the row says the rule while it records. A combo another action
 * holds is named and taken from it only on « Replace ». Conflicting bindings
 * are highlighted. « Default shortcuts » restores the factory defaults after
 * a question that says how many were changed.
 */
import { useCallback, useState, type CSSProperties } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsCard } from '../SettingsCard';
import { settingsCardGrid } from '../settingsLayout';
import { SettingsConfirmDialog } from './appearance/SettingsConfirmDialog';
import {
  ALL_ACTIONS,
  SYSTEM_ACTIONS,
  WIDGET_ACTIONS,
  DEFAULT_KEYBINDINGS,
  loadKeybindings,
  saveKeybindings,
  resetKeybindings,
  findConflicts,
  formatCombo,
  type BindableAction,
  type Keybindings,
} from '../../../lib/keybindings';
import { useShortcutRecorder } from '../../../lib/useShortcutRecorder';

const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

/** How many actions differ from their factory combination: what « Default shortcuts » undoes. */
function changedCount(bindings: Keybindings): number {
  return ALL_ACTIONS.filter(a => (bindings[a.id] ?? '') !== (DEFAULT_KEYBINDINGS[a.id] ?? '')).length;
}

const lineButton: CSSProperties = {
  padding: '4px 10px', borderRadius: 6, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};

export default function ShortcutsSettings() {
  const { t } = useI18n();
  const [bindings, setBindings] = useState<Keybindings>(() => loadKeybindings());
  const [confirmingReset, setConfirmingReset] = useState(false);

  const conflicts = findConflicts(bindings);
  const changed = changedCount(bindings);

  const labelFor = (a: BindableAction): string =>
    a.labelKey ? t(a.labelKey as Parameters<typeof t>[0]) : (a.label ?? a.id);

  // Persist + notify the global hook whenever bindings change.
  const apply = useCallback((next: Keybindings) => {
    setBindings(next);
    saveKeybindings(next);
  }, []);

  // The rules (modifier required, « already used by » asked, Esc / Backspace)
  // live in the shared recorder, which the command palette uses too.
  const recorder = useShortcutRecorder(bindings, apply);
  const { recordingId, bareKey, taken, replaceTaken } = recorder;
  const startRecording = recorder.start;
  const stopRecording = recorder.stop;

  const closeResetQuestion = useCallback(() => setConfirmingReset(false), []);
  // 2026-11-14 (shortcuts-reset-no-confirm): the header button wrote the
  // factory combos on the first click, and its French label « Réinitialiser »
  // was the red entry's word at the bottom of the rail. It now asks first,
  // with the count of what goes.
  const restoreDefaults = () => {
    setConfirmingReset(false);
    recorder.cancelTaken();
    recorder.stop();
    setBindings(resetKeybindings());
  };

  const renderRow = (action: BindableAction) => {
    const combo = bindings[action.id] ?? '';
    const isRecording = recordingId === action.id;
    const inConflict = !!combo && (conflicts.get(combo)?.length ?? 0) > 1;
    const pending = taken?.id === action.id ? taken : null;
    const holder = pending ? ALL_ACTIONS.find(a => a.id === pending.otherId) : undefined;

    return (
      <div key={action.id} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div
          style={{
            display: 'flex', alignItems: 'center', gap: '12px',
            padding: '10px 12px', borderRadius: '8px',
            background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
          }}
        >
          <span style={{ fontSize: '15px', width: '20px', textAlign: 'center', color: 'var(--text-secondary)' }}>{action.icon}</span>
          <span style={{ flex: 1, fontSize: '13px', color: 'var(--text-primary)' }}>{labelFor(action)}</span>

          {inConflict && (
            <span title={t('shortcuts.conflict')} style={{ fontSize: '11px', color: 'var(--accent-warning-text)' }}>⚠</span>
          )}

          <button
            onClick={() => (isRecording ? stopRecording() : startRecording(action.id))}
            style={{
              minWidth: '110px',
              padding: '6px 10px',
              borderRadius: '6px',
              fontSize: '11px',
              cursor: 'pointer',
              fontFamily: 'var(--font-family, inherit)',
              background: isRecording ? 'var(--accent-violet)' : 'var(--bg-void)',
              border: `1px solid ${inConflict ? 'var(--accent-warning-border)' : isRecording ? 'var(--accent-violet)' : 'var(--border-subtle)'}`,
              // The ink made for the accent fill: white in hand read about
              // 1.5:1 on a light accent picked in Appearance (second pass, 2026-11-14).
              color: isRecording ? 'var(--text-on-accent)' : combo ? 'var(--text-primary)' : 'var(--text-muted)',
              transition: 'all 150ms',
            }}
          >
            {isRecording ? t('shortcuts.recording') : combo ? formatCombo(combo, IS_MAC) : t('shortcuts.unbound')}
          </button>
        </div>

        {/* Under the row that records, where the eyes are: the rule, which
            turns into a warning naming the key when one is pressed alone. */}
        {isRecording && (
          <div
            role="status"
            style={{ padding: '0 12px', fontSize: 12, lineHeight: 1.5, color: bareKey ? 'var(--accent-warning-text)' : 'var(--text-secondary)' }}
          >
            {bareKey
              ? <><span aria-hidden>⚠ </span>{t('shortcuts.bareKey', { key: formatCombo(bareKey, IS_MAC) })}</>
              : t('shortcuts.recordingHint')}
          </div>
        )}

        {pending && holder && (
          <div
            role="status"
            style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '0 12px', fontSize: 12, lineHeight: 1.5, color: 'var(--accent-warning-text)' }}
          >
            <span style={{ flex: '1 1 200px' }}>
              {t('shortcuts.takenBy', { combo: formatCombo(pending.combo, IS_MAC), action: labelFor(holder) })}
            </span>
            <button
              type="button"
              onClick={replaceTaken}
              style={{ ...lineButton, background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)' }}
            >
              {t('shortcuts.replace')}
            </button>
            <button type="button" onClick={recorder.cancelTaken} style={lineButton}>
              {t('common.cancel')}
            </button>
          </div>
        )}
      </div>
    );
  };

  // 2026-10-23, the shape of the other settings pages: one card per group,
  // side by side when they fit.
  const renderGroup = (title: string, actions: BindableAction[]) => (
    <SettingsCard title={title}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {actions.map(renderRow)}
      </div>
    </SettingsCard>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SettingsPageHeader
        title={t('shortcuts.title')}
        subtitle={t('shortcuts.subtitle')}
        actions={
          <button
            onClick={() => { stopRecording(); recorder.cancelTaken(); setConfirmingReset(true); }}
            // Nothing differs from the factory combos: the button has nothing to restore.
            disabled={changed === 0}
            style={{
              flexShrink: 0,
              padding: '8px 14px', borderRadius: '8px', fontSize: '12px',
              cursor: changed === 0 ? 'default' : 'pointer', opacity: changed === 0 ? 0.5 : 1,
              background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
            }}
          >
            {t('shortcuts.reset')}
          </button>
        }
      />

      <div style={settingsCardGrid}>
        {ALL_ACTIONS.length > 0 && renderGroup(t('shortcuts.groupSystem'), SYSTEM_ACTIONS)}
        {renderGroup(t('shortcuts.groupWidgets'), WIDGET_ACTIONS)}
      </div>

      <p style={{ margin: 0, fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        {t('shortcuts.hint')}
      </p>

      {confirmingReset && (
        <SettingsConfirmDialog
          title={t('shortcuts.reset')}
          body={t('shortcuts.resetConfirm', { count: changed })}
          confirmLabel={t('shortcuts.resetConfirmButton')}
          cancelLabel={t('common.cancel')}
          onConfirm={restoreDefaults}
          onCancel={closeResetQuestion}
        />
      )}
    </div>
  );
}
