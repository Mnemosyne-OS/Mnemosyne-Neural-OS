// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * CustomCommandsSection — Settings › Voice › "Commandes personnalisées".
 *
 * The person types a phrase and picks ONE action from a closed list: a window
 * to open (built-ins in their language, installed cartridges), an operation
 * on the front window, or a system command. The pair is written to
 * lib/customCommands, which both routers (spoken and typed) read first.
 *
 * ⛔ No free-form field ever reaches an executor: the action is an id chosen
 * from lists the app already owns. Teaching « ouvre Discord » to launch an
 * .exe is the out-of-app door, a separate design with its own permission.
 *
 * A phrase taught twice replaces itself (one action per phrase). A failed
 * write is shown, not swallowed: a phrase that forgets itself at the next boot
 * reads as a broken feature.
 *
 * Programs of the computer (2026-09-18, « pourquoi je peux pas faire Discord »):
 * a fourth group, read from main's `externalApps:list` — the OS launcher shelf,
 * never a typed path. 🎭 Three states, told apart on screen: still reading,
 * could not read (a refused read is not an empty shelf), and the list.
 */
import { useEffect, useMemo, useState } from 'react';
import { SYSTEM_ACTIONS } from '../../../../lib/keybindings';
import { useIntentCatalogue } from '../../../../hooks/useIntentCatalogue';
import {
  useCustomCommands, writeCustomCommands, foldPhrase, type CustomCommand, type CustomCommandOp,
} from '../../../../lib/customCommands';
import { readRoutines, phraseOwner } from '../../../../lib/routines';

interface Props {
  t: (key: string, params?: Record<string, string | number>) => string;
  lang: string | undefined;
}

/** One selectable action: what the <select> encodes, and what is stored. */
interface ActionOption {
  value: string;
  op: CustomCommandOp;
  target: string | null;
  label: string;
}

const FRONT_OPS: Array<{ op: CustomCommandOp; key: string }> = [
  { op: 'close', key: 'voice.custom.opClose' },
  { op: 'fullscreen', key: 'voice.custom.opFullscreen' },
  { op: 'restore', key: 'voice.custom.opRestore' },
];

type ShelfState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; apps: ExternalApp[] };

function useExternalApps(): ShelfState {
  const [state, setState] = useState<ShelfState>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    const read = window.mnemo?.externalApps?.list;
    if (typeof read !== 'function') { setState({ status: 'error' }); return () => { alive = false; }; }
    read().then(res => {
      if (!alive) return;
      if (res?.success) setState({ status: 'ready', apps: res.data });
      else {
        console.warn('[customCommands] programs unreadable:', res?.error ?? 'no reason given');
        setState({ status: 'error' });
      }
    }).catch(err => {
      console.warn('[customCommands] programs read threw:', err);
      if (alive) setState({ status: 'error' });
    });
    return () => { alive = false; };
  }, []);
  return state;
}

export function CustomCommandsSection({ t, lang }: Props) {
  const commands = useCustomCommands();
  const catalogue = useIntentCatalogue(lang);
  const shelf = useExternalApps();
  const [phrase, setPhrase] = useState('');
  const [value, setValue] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  /** A routine already answers to this phrase: refused, never two meanings for one phrase. */
  const [clash, setClash] = useState<string | null>(null);

  const groups = useMemo(() => {
    const open: ActionOption[] = catalogue.map(e => ({ value: `open|${e.id}`, op: 'open', target: e.id, label: e.label }));
    const window_: ActionOption[] = FRONT_OPS.map(({ op, key }) => ({ value: `${op}|`, op, target: null, label: t(key) }));
    const system: ActionOption[] = SYSTEM_ACTIONS
      // FRONT_OPS' close already closes the front window AND says whether one
      // was there; the shortcut's action would be the same words, silent.
      .filter(a => a.id !== 'cmd.palette' && a.id !== 'cmd.closeWindow')
      .map(a => ({ value: `system|${a.id}`, op: 'system', target: a.id, label: a.labelKey ? t(a.labelKey) : (a.label ?? a.id) }));
    const apps: ActionOption[] = shelf.status === 'ready'
      ? shelf.apps.map(a => ({ value: `launch|${a.id}`, op: 'launch', target: a.id, label: a.name }))
      : [];
    return { open, window: window_, system, apps };
  }, [catalogue, t, shelf]);
  const all = useMemo(() => [...groups.open, ...groups.window, ...groups.system, ...groups.apps], [groups]);

  const chosen = all.find(o => o.value === value) ?? null;
  const canAdd = foldPhrase(phrase).length > 0 && chosen !== null;

  const add = () => {
    if (!chosen || !canAdd) return;
    const owner = phraseOwner(phrase, [], readRoutines());
    if (owner?.kind === 'routine') { setClash(owner.name); return; }
    setClash(null);
    const next: CustomCommand = { phrase: phrase.trim(), op: chosen.op, target: chosen.target, label: chosen.label };
    const key = foldPhrase(next.phrase);
    const kept = commands.filter(c => foldPhrase(c.phrase) !== key);
    const ok = writeCustomCommands([...kept, next]);
    setSaveFailed(!ok);
    if (ok) { setPhrase(''); setValue(''); }
  };

  const remove = (cmd: CustomCommand) => {
    const ok = writeCustomCommands(commands.filter(c => c !== cmd));
    setSaveFailed(!ok);
  };

  const input: React.CSSProperties = { flex: 1, minWidth: 0, background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: '7px 10px', color: 'var(--text-primary)', fontSize: 12, outline: 'none' };
  const hint: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', margin: '0 0 8px', lineHeight: 1.5 };

  return (
    <div>
      <p style={hint}>{t('voice.custom.hint')}</p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {commands.length === 0 && (
          <p style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>{t('voice.custom.empty')}</p>
        )}
        {commands.map(cmd => (
          <div key={`${cmd.op}|${cmd.target ?? ''}|${foldPhrase(cmd.phrase)}`} data-testid="custom-command-row" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ ...input, cursor: 'default' }}>« {cmd.phrase} »</span>
            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>→</span>
            <span style={{ ...input, cursor: 'default', color: 'var(--text-secondary)' }}>{cmd.label}</span>
            <button
              onClick={() => remove(cmd)}
              title={t('voice.custom.remove')}
              aria-label={t('voice.custom.remove')}
              style={{ flexShrink: 0, width: 30, height: 30, borderRadius: 8, cursor: 'pointer', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)', fontSize: 14 }}
            >×</button>
          </div>
        ))}

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
          <input
            value={phrase}
            onChange={e => setPhrase(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') add(); }}
            placeholder={t('voice.custom.phrase')}
            aria-label={t('voice.custom.phrase')}
            style={input}
          />
          <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>→</span>
          <select
            value={value}
            onChange={e => setValue(e.target.value)}
            aria-label={t('voice.custom.action')}
            style={{ ...input, cursor: 'pointer' }}
          >
            <option value="">{t('voice.custom.action')}</option>
            <optgroup label={t('voice.custom.groupOpen')}>
              {groups.open.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </optgroup>
            <optgroup label={t('voice.custom.groupWindow')}>
              {groups.window.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </optgroup>
            <optgroup label={t('voice.custom.groupSystem')}>
              {groups.system.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </optgroup>
            <optgroup label={t('voice.custom.groupApps')}>
              {shelf.status === 'loading' && <option value="" disabled>{t('voice.custom.appsLoading')}</option>}
              {shelf.status === 'error' && <option value="" disabled>{t('voice.custom.appsUnavailable')}</option>}
              {shelf.status === 'ready' && shelf.apps.length === 0 && <option value="" disabled>{t('voice.custom.appsNone')}</option>}
              {groups.apps.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </optgroup>
          </select>
          <button
            onClick={add}
            disabled={!canAdd}
            style={{ flexShrink: 0, padding: '7px 14px', borderRadius: 8, cursor: canAdd ? 'pointer' : 'not-allowed', fontSize: 12, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: canAdd ? 'var(--text-secondary)' : 'var(--text-muted)' }}
          >+ {t('voice.custom.add')}</button>
        </div>

        {clash !== null && (
          <p role="alert" data-testid="custom-command-clash" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('routines.phraseTakenRoutine', { name: clash })}</p>
        )}
        {saveFailed && (
          <p role="alert" style={{ fontSize: 11, color: 'var(--accent-warning-text, #ff9800)' }}>{t('voice.custom.saveFailed')}</p>
        )}
      </div>
    </div>
  );
}
