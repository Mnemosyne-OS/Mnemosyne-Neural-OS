// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * BuiltinWidgetsGrid — the « Built-in » category of the store: the OS's own
 * windows (Films, Review, Dubbing, Logs…), one card each, with what it is for
 * and an Open button. Nothing to install: they ship with the app.
 *
 * The list is the dock's catalogue (`ALL_BUILTIN_ITEMS`), so a window added
 * there shows here with no second list to keep. Its name and line come from
 * `hub.builtin.items.<id>`; a test holds every id to a translated entry.
 *
 * Open goes through `requestVoiceAction(id, { open: true })`: the canvas
 * reveals the window and brings the camera to it, and never toggles an open
 * one shut (the dock's launch does).
 *
 * The pin beside it says whether the window sits in the person's dock and
 * puts it in or takes it out (the dock's own config, the same one its
 * right-click menu edits; a change there shows here at once).
 *
 * The keycap in the card's corner is the window's keyboard shortcut
 * (« Ctrl + 1 »), or a dashed « + » when it has none. A click records a new
 * combo with the recorder the Ctrl+K palette and Settings › Shortcuts share,
 * so the three can never disagree: a combo another action holds is named and
 * taken only on « Replace ».
 *
 * @module mnemohub/BuiltinWidgetsGrid
 */
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { Pin, PinOff } from 'lucide-react';
import {
  ALL_ACTIONS, KEYBINDINGS_CHANGED_EVENT, formatCombo, loadKeybindings, requestVoiceAction, saveKeybindings,
  type Keybindings,
} from '../../../lib/keybindings';
import { useShortcutRecorder } from '../../../lib/useShortcutRecorder';
import { DOCK_CHANGED_EVENT, getAllDockedIds, loadDockConfig, saveDockConfig, withDockItem, withoutDockItem } from '../../../lib/dockConfig';
import { useIconPack, renderIcon } from '../../../theme/iconPacks';
import { hubGridStyle } from './hubStyles';
import { matchBuiltin, isIdeDriven, isUnreleasedBuiltin } from './builtinStore';

const IS_MAC = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

const keycap: CSSProperties = {
  flexShrink: 0, padding: '2px 8px', borderRadius: '6px', fontSize: '0.68rem', fontFamily: 'inherit',
  whiteSpace: 'nowrap', cursor: 'pointer',
  color: 'var(--text-secondary)', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
};

const lineButton: CSSProperties = {
  padding: '3px 10px', borderRadius: '6px', fontSize: '0.72rem', cursor: 'pointer', fontFamily: 'inherit',
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)',
};

interface Props {
  t: (key: string, params?: Record<string, string | number>) => string;
  compact: boolean;
  query: string;
  /** Only the windows a coding agent can drive. */
  ideOnly?: boolean;
}

/** The ids in the person's dock, kept current with every dock change. */
function useDockedIds(): Set<string> {
  const [ids, setIds] = useState(() => getAllDockedIds(loadDockConfig()));
  useEffect(() => {
    const refresh = () => setIds(getAllDockedIds(loadDockConfig()));
    window.addEventListener(DOCK_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(DOCK_CHANGED_EVENT, refresh);
  }, []);
  return ids;
}

/** The effective keyboard shortcuts, kept current with every save (here, the palette or Settings). */
function useBindings(): Keybindings {
  const [bindings, setBindings] = useState<Keybindings>(loadKeybindings);
  useEffect(() => {
    const reload = () => setBindings(loadKeybindings());
    window.addEventListener(KEYBINDINGS_CHANGED_EVENT, reload);
    return () => window.removeEventListener(KEYBINDINGS_CHANGED_EVENT, reload);
  }, []);
  return bindings;
}

export function BuiltinWidgetsGrid({ t, compact, query, ideOnly = false }: Props) {
  const { pack } = useIconPack();
  const docked = useDockedIds();
  const bindings = useBindings();
  const recorder = useShortcutRecorder(bindings, useCallback((next: Keybindings) => saveKeybindings(next), []));
  const { recordingId, bareKey, taken } = recorder;
  const items = matchBuiltin(t, query, ideOnly);

  /** Who holds a taken combo: a window by its card name, an action by its shortcut label. */
  const actionLabel = (id: string): string => {
    const action = ALL_ACTIONS.find(a => a.id === id);
    if (action?.labelKey) return t(action.labelKey);
    // The store's own window has no card line (it is not listed): the dock label then.
    const key = `hub.builtin.items.${id}.name`;
    const name = action?.group === 'widget' ? t(key) : key;
    return name !== key ? name : action?.label ?? id;
  };

  if (items.length === 0) {
    return <p style={{ margin: '24px 0', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('hub.empty')}</p>;
  }

  return (
    <div style={hubGridStyle(compact)} data-testid="hub-builtin-grid">
      {items.map(item => {
        const name = t(`hub.builtin.items.${item.id}.name`);
        const pinned = docked.has(item.id);
        const combo = bindings[item.id] ?? '';
        const isRecording = recordingId === item.id;
        const pending = taken?.id === item.id ? taken : null;
        return (
          <div
            key={item.id}
            className="hub-app-card"
            style={{ borderRadius: '12px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}
          >
            <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <div className="hub-card-icon" style={{
                width: '44px', height: '44px', borderRadius: '12px', flexShrink: 0,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)',
              }}>
                {renderIcon(item.id, item.icon, pack, 22)}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.9rem', fontWeight: 500, color: 'var(--text-primary)', lineHeight: 1.25 }}>{name}</div>
                <div style={{ fontSize: '0.65rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginTop: '3px' }}>
                  {t('hub.builtin.badge')}
                </div>
                {isIdeDriven(item.id) && (
                  <span
                    data-testid="hub-ide-badge"
                    title={t('hub.builtin.ideHint')}
                    style={{
                      display: 'inline-block', marginTop: '6px', padding: '1px 7px', borderRadius: '6px',
                      fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.06em',
                      color: 'var(--accent)', background: 'var(--accent-soft)',
                      border: '1px solid color-mix(in srgb, var(--accent) 45%, transparent)',
                    }}
                  >
                    {t('hub.builtin.ideBadge')}
                  </span>
                )}
                {isUnreleasedBuiltin(item.id) && (
                  <span
                    data-testid="hub-next-version-badge"
                    title={t('hub.badge.unpublishedOs')}
                    style={{
                      display: 'inline-block', marginTop: '6px', padding: '1px 7px', borderRadius: '6px',
                      fontSize: '0.62rem', fontWeight: 700, letterSpacing: '0.06em',
                      color: 'var(--warning, var(--text-primary))',
                      background: 'color-mix(in srgb, var(--warning, var(--accent)) 14%, transparent)',
                      border: '1px solid color-mix(in srgb, var(--warning, var(--accent)) 45%, transparent)',
                    }}
                  >
                    {t('hub.badge.nextVersion')}
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid={`hub-shortcut-${item.id}`}
                title={t('shortcuts.paletteEdit')}
                aria-label={`${t('shortcuts.paletteEdit')} ${name}`}
                aria-pressed={isRecording}
                onClick={() => (isRecording ? recorder.stop() : recorder.start(item.id))}
                style={{
                  ...keycap,
                  ...(isRecording
                    ? { background: 'var(--accent)', border: '1px solid var(--accent)', color: 'var(--text-on-accent)' }
                    : combo ? {} : { border: '1px dashed var(--border-subtle)', color: 'var(--text-muted)' }),
                }}
              >
                {isRecording ? t('shortcuts.recording') : combo ? formatCombo(combo, IS_MAC) : '+'}
              </button>
            </div>
            <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.45, color: 'var(--text-secondary)', flex: 1 }}>
              {t(`hub.builtin.items.${item.id}.desc`)}
            </p>
            {/* While recording: the rule, or the bare key it refused. */}
            {isRecording && (
              <div role="status" style={{ fontSize: '0.72rem', lineHeight: 1.5, color: bareKey ? 'var(--accent-warning-text)' : 'var(--text-secondary)' }}>
                {bareKey
                  ? <><span aria-hidden>⚠ </span>{t('shortcuts.bareKey', { key: formatCombo(bareKey, IS_MAC) })}</>
                  : t('shortcuts.recordingHint')}
              </div>
            )}
            {/* A combo another action holds: named, taken only on « Replace ». */}
            {pending && (
              <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.72rem', lineHeight: 1.5, color: 'var(--accent-warning-text)' }}>
                <span style={{ flex: '1 1 160px' }}>
                  {t('shortcuts.takenBy', { combo: formatCombo(pending.combo, IS_MAC), action: actionLabel(pending.otherId) })}
                </span>
                <button
                  type="button"
                  onClick={recorder.replaceTaken}
                  style={{ ...lineButton, background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)' }}
                >
                  {t('shortcuts.replace')}
                </button>
                <button type="button" onClick={recorder.cancelTaken} style={lineButton}>{t('common.cancel')}</button>
              </div>
            )}
            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '12px', display: 'flex', gap: '8px' }}>
              <button
                className="hub-action-btn"
                onClick={() => requestVoiceAction(item.id, { open: true })}
                aria-label={`${t('hub.builtin.open')} ${name}`}
                style={{
                  flex: 1, height: '32px', borderRadius: '999px', fontSize: '0.8rem', fontWeight: 500,
                  background: 'var(--accent-soft)', border: '1px solid color-mix(in srgb, var(--accent) 45%, transparent)',
                  color: 'var(--text-primary)', cursor: 'pointer',
                }}
              >
                {t('hub.builtin.open')}
              </button>
              <button
                className="hub-action-btn"
                aria-pressed={pinned}
                aria-label={`${pinned ? t('hub.unpin') : t('hub.pin')} ${name}`}
                title={pinned ? t('hub.unpin') : t('hub.pin')}
                onClick={() => {
                  const cfg = loadDockConfig();
                  saveDockConfig(pinned ? withoutDockItem(cfg, item.id) : withDockItem(cfg, item));
                }}
                style={{
                  width: '32px', height: '32px', borderRadius: '50%', flexShrink: 0, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
                  background: pinned ? 'var(--accent-soft)' : 'transparent',
                  border: `1px solid ${pinned ? 'var(--accent)' : 'var(--border-subtle)'}`,
                  color: pinned ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                {pinned ? <PinOff size={15} strokeWidth={1.8} /> : <Pin size={15} strokeWidth={1.8} />}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
