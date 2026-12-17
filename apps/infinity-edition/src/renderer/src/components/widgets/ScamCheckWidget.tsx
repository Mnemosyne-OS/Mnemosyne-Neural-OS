// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ScamCheckWidget — « Check a message » (doc 243 lot 1): the person pastes a
 * message they received, and gets a level among four with the reasons behind
 * it. Rules only, in main (`scamCheck:analyze`); nothing leaves the machine.
 *
 * Hosts, addresses and numbers read in the message are shown as plain text:
 * the window never makes a link of them (doc 243 §7).
 *
 * @module widgets/ScamCheckWidget
 */
import { useState } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { LEVEL_TONE, errorKey, readItems, reasonLine, type ScamCheckData } from './scamCheck/scamCheckModel';
import './scamCheck/scamCheck.css';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;

/** Mirrors SCAM_CHECK_MAX_CHARS in main/ipc/scamCheckHandlers.ts. */
const MAX_CHARS = 20_000;

type Run =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'error'; code: string | undefined }
  | { state: 'done'; data: ScamCheckData };

/** The « Check a message » window of the board. */
export default function ScamCheckWidget(props: Props) {
  const { t, lang } = useI18n();
  const [text, setText] = useState('');
  const [sender, setSender] = useState('');
  const [run, setRun] = useState<Run>({ state: 'idle' });

  const check = async (): Promise<void> => {
    if (!text.trim() || run.state === 'checking') return;
    setRun({ state: 'checking' });
    try {
      const res = await withIpcTimeout(window.mnemo.scamCheck.analyze({ text, sender: sender.trim() || null }), 'scamCheck.analyze');
      setRun(res.success && res.data ? { state: 'done', data: res.data } : { state: 'error', code: res.error });
    } catch (err) {
      console.error('[SCAM-CHECK] analyze call failed:', err instanceof Error ? err.message : String(err));
      setRun({ state: 'error', code: undefined });
    }
  };

  const edit = (setter: (v: string) => void) => (v: string): void => {
    setter(v);
    if (run.state === 'done' || run.state === 'error') setRun({ state: 'idle' });
  };

  return (
    <WidgetShell {...props} icon="⚠" title={t('scamCheck.title').toUpperCase()} initW={640} initH={680} minW={360} minH={420}>
      <div className="scam-root">
        <div className="scam-field">
          <label htmlFor="scam-text">{t('scamCheck.textLabel')}</label>
          <textarea id="scam-text" value={text} spellCheck={false}
            placeholder={t('scamCheck.textPlaceholder')} onChange={(e) => edit(setText)(e.target.value)} />
        </div>
        <div className="scam-field">
          <label htmlFor="scam-sender">{t('scamCheck.senderLabel')}</label>
          <input id="scam-sender" value={sender} autoComplete="off" spellCheck={false}
            placeholder={t('scamCheck.senderPlaceholder')} onChange={(e) => edit(setSender)(e.target.value)} />
        </div>
        <div className="scam-actions">
          <button type="button" className="scam-btn" disabled={!text.trim() || run.state === 'checking'} onClick={() => { void check(); }}>
            {run.state === 'checking' ? t('scamCheck.checking') : t('scamCheck.check')}
          </button>
          {run.state === 'error' && <p className="scam-error" role="alert">{t(errorKey(run.code), { max: MAX_CHARS.toLocaleString(lang) })}</p>}
        </div>
        {run.state === 'done' && <Result data={run.data} t={t} />}
      </div>
    </WidgetShell>
  );
}

function Result({ data, t }: { data: ScamCheckData; t: (key: string, params?: Record<string, string | number>) => string }) {
  const read = readItems(data);
  return (
    <section className={`scam-result tone-${LEVEL_TONE[data.level]}`} aria-live="polite">
      <h3 className="scam-level" data-level={data.level}>{t(`scamCheck.level.${data.level}`)}</h3>
      {data.reasons.length > 0 && (
        <ul className="scam-reasons">
          {data.reasons.map((r) => {
            const line = reasonLine(r);
            return (
              <li key={r.id} className={`is-${r.strength}`}>
                <span>{t(line.key, line.params)}</span>
                {line.excerpt && <span className="scam-chip">{line.excerpt}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {read.length > 0 && (
        <div className="scam-read">
          <span>{t('scamCheck.read')}</span>
          {read.map((item) => <span key={item} className="scam-chip">{item}</span>)}
        </div>
      )}
    </section>
  );
}
