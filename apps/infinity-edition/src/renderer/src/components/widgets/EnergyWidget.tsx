// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * EnergyWidget.tsx — the Energy window of the board (doc 219): the person's
 * EcoFlow batteries, read and switched through EcoFlow's official cloud API.
 *
 *  - The keys are typed here once and sealed in main; the window never sees
 *    them again, only THAT they exist.
 *  - A missing value is a dash, never a zero.
 *  - A command shows what the DEVICE says afterwards (applied, not applied,
 *    did not say), never the API's "Success".
 *  - A model without a documented command set is shown read-only, and says so.
 *  - Readings refresh every 30 s while the window is open; the timer is
 *    cleared on close.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { useI18n } from '../../i18n/useI18n';
import { withDeadline } from './review/reviewPanelModel';
import { errorKey, formatPercent, formatRemain, formatWatts, rawValue } from './energy/energyModel';
import './energy/energy.css';

type Props = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;
type Load<T> = { state: 'reading' } | { state: 'error'; error: string; message?: string } | { state: 'ready'; data: T };

const POLL_MS = 30_000;
/**
 * Main may read, send, wait 2 s and read again, each call bounded at 15 s.
 * Past this, the command may still land: the window says so and re-reads.
 */
const COMMAND_MS = 75_000;
const COMMAND_ORDER: EcoflowCommandId[] = ['acOut', 'dcOut', 'carOut', 'maxChargeSoc', 'minDischargeSoc'];

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The Energy window of the board. */
export default function EnergyWidget(props: Props) {
  const { t } = useI18n();
  const say = useCallback((code: string | null | undefined, message?: string) => {
    const e = errorKey(code);
    const text = t(e.key, e.params);
    return message ? `${text} (${message})` : text;
  }, [t]);

  const [keys, setKeys] = useState<Load<EcoflowKeyState>>({ state: 'reading' });
  const [devices, setDevices] = useState<Load<EcoflowDeviceInfo[]> | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [reading, setReading] = useState<Load<EcoflowReading> | null>(null);

  const loadKeys = useCallback(async function loadKeysImpl() {
    try {
      const r = await withDeadline(window.mnemo.ecoflow.state());
      setKeys(r.success && r.data ? { state: 'ready', data: r.data } : { state: 'error', error: r.error ?? 'UNKNOWN' });
    } catch (err) {
      setKeys({ state: 'error', error: errorOf(err) });
    }
  }, []);

  const loadDevices = useCallback(async function loadDevicesImpl() {
    setDevices({ state: 'reading' });
    try {
      const r = await withDeadline(window.mnemo.ecoflow.devices());
      const list = r.data;
      if (r.success && list) {
        setDevices({ state: 'ready', data: list });
        setSelected((cur) => (cur && list.some((d) => d.sn === cur) ? cur : list[0]?.sn ?? null));
      } else {
        setDevices({ state: 'error', error: r.error ?? 'UNKNOWN', message: r.message });
      }
    } catch (err) {
      setDevices({ state: 'error', error: errorOf(err) });
    }
  }, []);

  const readSelected = useCallback(async function readSelectedImpl(sn: string) {
    try {
      const r = await withDeadline(window.mnemo.ecoflow.read({ sn }));
      setReading(r.success && r.data ? { state: 'ready', data: r.data } : { state: 'error', error: r.error ?? 'UNKNOWN', message: r.message });
    } catch (err) {
      setReading({ state: 'error', error: errorOf(err) });
    }
  }, []);

  useEffect(() => { void loadKeys(); }, [loadKeys]);

  const hasKeys = keys.state === 'ready' && keys.data.present;
  useEffect(() => {
    if (hasKeys) void loadDevices();
    else { setDevices(null); setSelected(null); setReading(null); }
  }, [hasKeys, loadDevices]);

  // Read the chosen device now, then every 30 s while the window is open.
  const readRef = useRef(readSelected);
  readRef.current = readSelected;
  useEffect(() => {
    if (!selected) return undefined;
    setReading({ state: 'reading' });
    void readRef.current(selected);
    const timer = setInterval(() => { void readRef.current(selected); }, POLL_MS);
    return () => clearInterval(timer);
  }, [selected]);

  return (
    <WidgetShell {...props} icon="🔋" title={t('energy.title').toUpperCase()} initW={760} initH={640} minW={420} minH={380} canMaximize>
      <div className="energy-root">
        {keys.state === 'reading' && <p className="energy-muted" data-testid="energy-loading">{t('energy.loading')}</p>}
        {keys.state === 'error' && <p className="energy-error" role="alert">{say(keys.error)}</p>}
        {keys.state === 'ready' && !keys.data.present && <KeySetup onSaved={(s) => setKeys({ state: 'ready', data: s })} say={say} />}
        {keys.state === 'ready' && keys.data.present && (
          <>
            <DeviceBar
              devices={devices}
              selected={selected}
              onSelect={setSelected}
              onReload={() => { void loadDevices(); }}
              onForget={async () => {
                try {
                  const r = await withDeadline(window.mnemo.ecoflow.removeKeys());
                  if (r.success && r.data) setKeys({ state: 'ready', data: r.data });
                  else setKeys({ state: 'error', error: r.error ?? 'UNKNOWN' });
                } catch (err) {
                  setKeys({ state: 'error', error: errorOf(err) });
                }
              }}
              say={say}
            />
            {selected && reading && (
              <DevicePanel
                sn={selected}
                device={devices?.state === 'ready' ? devices.data.find((d) => d.sn === selected) ?? null : null}
                reading={reading}
                onReread={() => { void readSelected(selected); }}
                say={say}
              />
            )}
          </>
        )}
      </div>
    </WidgetShell>
  );
}

type Say = (code: string | null | undefined, message?: string) => string;

function KeySetup({ onSaved, say }: { onSaved: (s: EcoflowKeyState) => void; say: Say }) {
  const { t } = useI18n();
  const [accessKey, setAccessKey] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [region, setRegion] = useState<EcoflowRegion>('eu');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await withDeadline(window.mnemo.ecoflow.setKeys({ accessKey, secretKey, region }));
      if (r.success && r.data) { setSecretKey(''); onSaved(r.data); }
      else setError(say(r.error));
    } catch (err) {
      setError(say(errorOf(err)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="energy-card" aria-label={t('energy.setup.title')}>
      <h3>{t('energy.setup.title')}</h3>
      <p className="energy-muted">{t('energy.setup.how')}</p>
      <label className="energy-field">
        <span>{t('energy.setup.accessKey')}</span>
        <input value={accessKey} onChange={(e) => setAccessKey(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <label className="energy-field">
        <span>{t('energy.setup.secretKey')}</span>
        <input type="password" value={secretKey} onChange={(e) => setSecretKey(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
      <label className="energy-field">
        <span>{t('energy.setup.region')}</span>
        <select value={region} onChange={(e) => setRegion(e.target.value === 'global' ? 'global' : e.target.value === 'us' ? 'us' : 'eu')}>
          <option value="eu">{t('energy.setup.regionEu')}</option>
          <option value="us">{t('energy.setup.regionUs')}</option>
          <option value="global">{t('energy.setup.regionGlobal')}</option>
        </select>
      </label>
      {error && <p className="energy-error" role="alert">{error}</p>}
      <button type="button" className="energy-btn" disabled={busy || !accessKey.trim() || !secretKey.trim()} onClick={() => { void save(); }}>
        {busy ? t('energy.saving') : t('energy.setup.save')}
      </button>
      <p className="energy-muted">{t('energy.setup.sealed')}</p>
    </section>
  );
}

function DeviceBar({ devices, selected, onSelect, onReload, onForget, say }: {
  devices: Load<EcoflowDeviceInfo[]> | null; selected: string | null;
  onSelect: (sn: string) => void; onReload: () => void; onForget: () => void; say: Say;
}) {
  const { t } = useI18n();
  return (
    <section className="energy-bar">
      {(!devices || devices.state === 'reading') && <span className="energy-muted">{t('energy.loading')}</span>}
      {devices?.state === 'error' && <span className="energy-error" role="alert">{say(devices.error, devices.message)}</span>}
      {devices?.state === 'ready' && devices.data.length === 0 && <span className="energy-muted">{t('energy.noDevices')}</span>}
      {devices?.state === 'ready' && devices.data.map((d) => (
        <button key={d.sn} type="button" className={`energy-tab${d.sn === selected ? ' is-on' : ''}`} onClick={() => onSelect(d.sn)}>
          {d.name}
          <span className={`energy-dot ${d.online === true ? 'is-online' : d.online === false ? 'is-offline' : ''}`}
            title={d.online === true ? t('energy.online') : d.online === false ? t('energy.offline') : t('energy.onlineUnknown')} />
        </button>
      ))}
      <span className="energy-spacer" />
      <button type="button" className="energy-btn is-ghost" onClick={onReload}>{t('energy.reload')}</button>
      <button type="button" className="energy-btn is-ghost" onClick={onForget}>{t('energy.forgetKeys')}</button>
    </section>
  );
}

function DevicePanel({ sn, device, reading, onReread, say }: {
  sn: string; device: EcoflowDeviceInfo | null; reading: Load<EcoflowReading>; onReread: () => void; say: Say;
}) {
  const { t } = useI18n();
  const [pending, setPending] = useState<EcoflowCommandId | null>(null);
  const [outcome, setOutcome] = useState<{ command: EcoflowCommandId; text: string; tone: 'ok' | 'warn' | 'error' } | null>(null);

  if (reading.state === 'reading') return <p className="energy-muted">{t('energy.loading')}</p>;
  if (reading.state === 'error') return <p className="energy-error" role="alert">{say(reading.error, reading.message)}</p>;
  const r = reading.data;
  const remain = formatRemain(r.headline.remainMin);

  const run = async (command: EcoflowCommandId, value: number) => {
    setPending(command);
    setOutcome(null);
    try {
      const res = await withDeadline(window.mnemo.ecoflow.command({ sn, command, value }), COMMAND_MS);
      if (res.success && res.data) {
        const v = res.data.verdict;
        setOutcome({
          command,
          text: v === 'applied' ? t('energy.verdict.applied')
            : v === 'not_applied' ? t('energy.verdict.notApplied', { observed: res.data.observed === null ? '—' : String(res.data.observed) })
            : v === 'side_effect' ? t('energy.verdict.sideEffect')
            : t('energy.verdict.unknown'),
          tone: v === 'applied' ? 'ok' : v === 'unknown' ? 'warn' : 'error',
        });
      } else {
        setOutcome({ command, text: say(res.error, res.message), tone: 'error' });
      }
    } catch (err) {
      // Our own deadline: main may still be sending. Never "EcoFlow did not answer".
      const lost = errorOf(err) === 'TIMEOUT';
      setOutcome({ command, text: lost ? t('energy.verdict.lost') : say(errorOf(err)), tone: lost ? 'warn' : 'error' });
    } finally {
      setPending(null);
      // Whatever happened, show what the device says now.
      onReread();
    }
  };

  const ids = COMMAND_ORDER.filter((id) => r.controls[id]);
  return (
    <section className="energy-panel">
      <div className="energy-headline">
        <Reading label={t('energy.soc')} value={formatPercent(r.headline.soc)} big />
        <Reading label={t('energy.in')} value={formatWatts(r.headline.inWatts)} />
        <Reading label={t('energy.out')} value={formatWatts(r.headline.outWatts)} />
        <Reading label={remain?.toward === 'full' ? t('energy.untilFull') : t('energy.untilEmpty')} value={remain?.text ?? '—'} />
      </div>

      {r.model === null ? (
        <p className="energy-muted" data-testid="energy-readonly">{t('energy.readOnly', { product: device?.productName ?? '?' })}</p>
      ) : (
        <div className="energy-controls">
          {ids.map((id) => {
            const control = r.controls[id];
            return control && (
              <Control key={id} id={id} control={control} current={r.current[id] ?? null}
                busy={pending !== null} pending={pending === id} onSend={(v) => { void run(id, v); }} />
            );
          })}
        </div>
      )}
      {outcome && <p className={`energy-outcome is-${outcome.tone}`} role="status">{t(`energy.cmd.${outcome.command}`)} : {outcome.text}</p>}

      <details className="energy-raw">
        <summary>{t('energy.raw', { count: String(Object.keys(r.quotas).length) })}</summary>
        <table>
          <tbody>
            {Object.keys(r.quotas).sort().map((k) => (
              <tr key={k}><td className="mono">{k}</td><td className="mono">{rawValue(r.quotas[k])}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

function Reading({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div className={`energy-reading${big ? ' is-big' : ''}`}>
      <span className="energy-muted">{label}</span>
      <span className="mono">{value}</span>
    </div>
  );
}

function Control({ id, control, current, busy, pending, onSend }: {
  id: EcoflowCommandId; control: EcoflowControl; current: number | null; busy: boolean; pending: boolean; onSend: (v: number) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<string>('');
  useEffect(() => { setDraft(current === null ? '' : String(current)); }, [current]);

  if (control.kind === 'switch') {
    // An unknown state offers both, so a click never means "the opposite of a guess".
    return (
      <div className="energy-control">
        <span>{t(`energy.cmd.${id}`)}</span>
        <span className="energy-muted">{current === 1 ? t('energy.on') : current === 0 ? t('energy.off') : '—'}</span>
        <span className="energy-spacer" />
        {pending ? <span className="energy-muted">{t('energy.sending')}</span> : (
          <>
            {current !== 1 && <button type="button" className="energy-btn" disabled={busy} onClick={() => onSend(1)}>{t('energy.turnOn')}</button>}
            {current !== 0 && <button type="button" className="energy-btn is-ghost" disabled={busy} onClick={() => onSend(0)}>{t('energy.turnOff')}</button>}
          </>
        )}
      </div>
    );
  }
  const n = Number(draft);
  const valid = draft.trim() !== '' && Number.isInteger(n) && n >= control.min && n <= control.max;
  return (
    <div className="energy-control">
      <span>{t(`energy.cmd.${id}`)}</span>
      <span className="energy-muted">{formatPercent(current)}</span>
      <span className="energy-spacer" />
      <input type="number" min={control.min} max={control.max} step={1} value={draft}
        aria-label={t(`energy.cmd.${id}`)} onChange={(e) => setDraft(e.target.value)} />
      {pending ? <span className="energy-muted">{t('energy.sending')}</span> : (
        <button type="button" className="energy-btn" disabled={busy || !valid || n === current} onClick={() => onSend(n)}>
          {t('energy.apply')}
        </button>
      )}
      <span className="energy-muted">{control.min}-{control.max} %</span>
    </div>
  );
}
