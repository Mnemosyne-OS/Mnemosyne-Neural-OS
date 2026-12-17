// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PhoneBoxWidget — the PhoneBox window of the board (doc 263, lot 1): is
 * PhoneBox's agent on this computer, is a phone on it, is it linked to
 * Mnemosyne OS, and the phone's remotes with every call that no longer
 * matches an action an app declares. Read only; the agent is read by main
 * (`phonebox:overview`). « Advanced settings » opens PhoneBox's own editor.
 *
 * @module widgets/PhoneBoxWidget
 */
import { useCallback, useEffect, useState } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import type { PhoneBoxOverview, PhoneBoxRemote } from '../../../../shared/types/phonebox/phoneboxOverview';
import './phonebox/phonebox.css';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;

/** Where PhoneBox comes from, for a computer without it. */
const PHONEBOX_HOME = 'https://github.com/ersinkoc/phonebox';

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; data: PhoneBoxOverview };

/** The PhoneBox window. */
export default function PhoneBoxWidget(props: Props) {
  const { t } = useI18n();
  const [load, setLoad] = useState<Load>({ state: 'loading' });

  const read = useCallback(async (): Promise<void> => {
    setLoad({ state: 'loading' });
    try {
      const res = await withIpcTimeout(window.mnemo.phonebox.overview(), 'phonebox.overview');
      setLoad(res.success && res.data ? { state: 'ready', data: res.data } : { state: 'error', message: res.error ?? '' });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[PHONEBOX] overview call failed:', message);
      setLoad({ state: 'error', message });
    }
  }, []);

  useEffect(() => { void read(); }, [read]);

  const open = (url: string): void => {
    void window.mnemo.openExternal(url).then((r) => {
      if (!r.success) console.warn('[PHONEBOX] could not open', url, r.error);
    });
  };

  return (
    <WidgetShell {...props} icon="📱" title={t('phonebox.title').toUpperCase()} initW={560} initH={640} minW={340} minH={360}>
      <div className="pbx-root">
        {load.state === 'loading' && <p className="pbx-muted">{t('phonebox.loading')}</p>}
        {load.state === 'error' && (
          <div className="pbx-block" role="alert">
            <p>{t('phonebox.error')}</p>
            {load.message && <p className="pbx-muted pbx-code">{load.message}</p>}
            <button type="button" className="pbx-btn" onClick={() => { void read(); }}>{t('phonebox.refresh')}</button>
          </div>
        )}
        {load.state === 'ready' && !load.data.reachable && (
          <div className="pbx-block">
            <p>{t('phonebox.notRunning', { port: load.data.port })}</p>
            <p className="pbx-muted">{t('phonebox.what')}</p>
            <div className="pbx-actions">
              <button type="button" className="pbx-btn" onClick={() => open(PHONEBOX_HOME)}>{t('phonebox.getIt')}</button>
              <button type="button" className="pbx-btn pbx-quiet" onClick={() => { void read(); }}>{t('phonebox.refresh')}</button>
            </div>
          </div>
        )}
        {load.state === 'ready' && load.data.reachable && (
          <Ready data={load.data} onRefresh={() => { void read(); }} onAdvanced={() => open(`http://127.0.0.1:${load.data.port}/`)} />
        )}
      </div>
    </WidgetShell>
  );
}

type Reachable = Extract<PhoneBoxOverview, { reachable: true }>;

function Ready({ data, onRefresh, onAdvanced }: { data: Reachable; onRefresh: () => void; onAdvanced: () => void }) {
  const { t } = useI18n();
  const broken = data.remotes.reduce((n, r) => n + r.broken.length, 0);
  return (
    <>
      <section className="pbx-block">
        <ul className="pbx-state">
          <li className={data.phone.connected ? 'is-on' : 'is-off'}>
            {data.phone.connected
              ? t('phonebox.phoneOn', { model: data.phone.model ?? t('phonebox.aPhone'), via: data.phone.via ?? '' })
              : t('phonebox.phoneOff')}
          </li>
          <li className={data.link === 'ready' ? 'is-on' : 'is-off'}>{t(`phonebox.link.${data.link}`)}</li>
          <li className={data.followApp ? 'is-on' : 'is-off'}>{t(data.followApp ? 'phonebox.followOn' : 'phonebox.followOff')}</li>
        </ul>
        <div className="pbx-actions">
          <button type="button" className="pbx-btn" onClick={onAdvanced}>{t('phonebox.advanced')}</button>
          <button type="button" className="pbx-btn pbx-quiet" onClick={onRefresh}>{t('phonebox.refresh')}</button>
          {data.version && <span className="pbx-muted">{t('phonebox.version', { version: data.version })}</span>}
        </div>
      </section>
      <section className="pbx-block">
        <h3>{t('phonebox.remotes', { n: data.remotes.length })}</h3>
        {!data.checked && <p className="pbx-muted">{t('phonebox.unchecked')}</p>}
        {data.checked && data.remotes.length > 0 && (
          <p className={broken ? 'pbx-warn' : 'pbx-muted'}>{broken ? t('phonebox.brokenTotal', { n: broken }) : t('phonebox.allGood')}</p>
        )}
        {data.remotes.length === 0 && <p className="pbx-muted">{t('phonebox.noRemote')}</p>}
        <ul className="pbx-remotes">
          {data.remotes.map((r) => <Remote key={r.pageId} remote={r} home={r.pageId === data.homePage} />)}
        </ul>
      </section>
    </>
  );
}

function Remote({ remote, home }: { remote: PhoneBoxRemote; home: boolean }) {
  const { t } = useI18n();
  const tags = [
    home ? t('phonebox.tagHome') : null,
    !remote.shown ? t('phonebox.tagHidden') : null,
    remote.shown && !remote.inSwipe ? t('phonebox.tagButton') : null,
  ].filter(Boolean);
  return (
    <li className={`pbx-remote${remote.broken.length ? ' has-broken' : ''}`}>
      <div className="pbx-remote-head">
        <strong>{remote.title}</strong>
        {tags.map((tag) => <span key={tag} className="pbx-tag">{tag}</span>)}
        <span className="pbx-muted">{t('phonebox.calls', { n: remote.calls })}</span>
      </div>
      {remote.apps.length > 0 && <div className="pbx-muted">{remote.apps.map((a) => a.name).join(' · ')}</div>}
      {remote.broken.length > 0 && (
        <ul className="pbx-broken">
          {remote.broken.map((c, i) => (
            <li key={`${c.cartridgeId}/${c.action}/${i}`}>
              {t(c.problem === 'app-missing' ? 'phonebox.appMissing' : 'phonebox.actionMissing', { where: c.where, action: c.action, app: c.cartridgeId })}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
