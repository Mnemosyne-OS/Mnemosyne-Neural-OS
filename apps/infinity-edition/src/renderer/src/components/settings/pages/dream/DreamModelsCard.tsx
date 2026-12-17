// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DreamModelsCard — Settings › Dream › Models: which model does each task of
 * the dream.
 *
 * One select per task. It offers what this machine can actually run: the local
 * models downloaded in Settings › Intelligence, and the models of the cloud
 * provider configured there (listed with the stored key, `model:listCloudModels`).
 * A cloud pin swaps the model on the CURRENT provider only (ModelManager
 * `inferCloud`), so the list never mixes providers.
 *
 * No new IPC: `tasks:getRouting` / `tasks:setRouting` are the routing table the
 * Dream widget already edits. Beside each select, main's own resolution says
 * which model will run now.
 *
 * @module settings/pages/dream/DreamModelsCard
 */
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useI18n } from '../../../../i18n/useI18n';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';
import { openSettingsAt } from '../../../../lib/settingsDeepLink';
import { keyProviderName } from '../../api/keyProviderNames';
import { SettingsCard } from '../../SettingsCard';
import { DREAM_TASK_IDS, choiceOf, entryOf, readResolved, type DreamTaskId, type RouteEntry } from './dreamRoutingModel';

type Routing = NonNullable<Awaited<ReturnType<Window['mnemo']['tasks']['getRouting']>>['data']>;

/** The part of model-config.json this card reads; null when it could not be read. */
type CloudConfig = { cloud?: { provider?: string; baseUrl?: string } } | null;

type CloudList =
  | { phase: 'loading' }
  | { phase: 'ready'; models: { id: string; label?: string }[] }
  | { phase: 'error'; code: string };

const TASK_KEY: Record<DreamTaskId, string> = {
  'spine.sort': 'dreamSettings.models.taskSort',
  'dream.consolidate': 'dreamSettings.models.taskConsolidate',
  'dream.interpret': 'dreamSettings.models.taskInterpret',
};

const selectStyle = {
  fontSize: 12, padding: '5px 8px', borderRadius: 8, minWidth: 0, maxWidth: 260, flex: '1 1 180px',
  background: 'var(--bg-input, var(--bg-surface))', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)',
} as const;

const linkButton = {
  padding: '4px 10px', borderRadius: 8, fontSize: 11, cursor: 'pointer',
  background: 'var(--bg-surface)', color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)',
} as const;

/** Settings › Dream › Models: one select per dream task, saved in the routing table. */
export default function DreamModelsCard({ onInterpretLeg, interpretEnabled = true }: {
  /** The interpretation keeps its own local/cloud fact in the dream config: an explicit choice here sets it too. */
  onInterpretLeg: (leg: 'local' | 'cloud') => void;
  /** Off, the interpretation runs no call at all: its row says so instead of naming a model. */
  interpretEnabled?: boolean;
}) {
  const { t } = useI18n();
  const [routing, setRouting] = useState<Routing | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** undefined while reading (or unread), null when no cloud provider is configured. */
  const [provider, setProvider] = useState<string | null | undefined>(undefined);
  /** The model config could not be read: the provider is UNKNOWN, never « none ». */
  const [configUnread, setConfigUnread] = useState(false);
  const [cloud, setCloud] = useState<CloudList>({ phase: 'loading' });
  const [saving, setSaving] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    void readModels(alive, { setRouting, setError, setProvider, setConfigUnread, setCloud });
    return () => { alive.current = false; };
  }, []);

  const choose = async (taskId: DreamTaskId, choice: string): Promise<void> => {
    if (!routing) return;
    const chosen = entryOf(choice, routing.tasks[taskId] as RouteEntry | undefined);
    const tasks: Record<string, RouteEntry> = {};
    for (const id of DREAM_TASK_IDS) {
      tasks[id] = id === taskId ? chosen : ((routing.tasks[id] as RouteEntry | undefined) ?? { route: 'auto' });
    }
    setSaving(true);
    setError(null);
    try {
      const res = await withIpcTimeout(window.mnemo.tasks.setRouting({ tasks }), 'tasks.setRouting');
      if (!alive.current) return;
      if (res.success && res.data) {
        setRouting(res.data);
        if (taskId === 'dream.interpret' && chosen.route !== 'auto') onInterpretLeg(chosen.route);
      } else {
        setError(res.error ?? 'tasks.setRouting');
      }
    } catch (err) {
      console.warn('[DreamModels] routing save failed:', err);
      if (alive.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setSaving(false);
    }
  };

  const providerLabel = providerLabelOf(provider, t);
  const localModels = routing?.localModels ?? [];
  const cloudModels = cloud.phase === 'ready' ? cloud.models : [];
  const localName = (id: string): string => localModels.find(m => m.id === id)?.label ?? id;

  const usesLine = (label: string | undefined): string => {
    const r = readResolved(label);
    if (r.leg === 'local') return r.model ? t('dreamSettings.models.usesLocal', { model: localName(r.model) }) : t('dreamSettings.models.usesNoLocal');
    if (r.leg === 'cloud') return r.model ? t('dreamSettings.models.usesCloud', { model: r.model }) : t('dreamSettings.models.usesCloudDefault');
    return '—';
  };

  const view: ModelsView = {
    t, routing, provider, configUnread, cloud, saving, choose, interpretEnabled, providerLabel, localModels, cloudModels, usesLine,
  };

  return (
    <SettingsCard title={t('dreamSettings.models.title')} wide>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="dream-models">
        {error && <div role="alert" style={{ fontSize: 11, color: 'var(--accent-danger-text)' }}>{t('dreamSettings.models.error')} <code>{error}</code></div>}
        {!routing && !error && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('dreamSettings.loading')}</div>}

        {routing && DREAM_TASK_IDS.map(id => taskRow(view, routing, id))}

        {routing && notes(view)}
      </div>
    </SettingsCard>
  );
}

type Translate = ReturnType<typeof useI18n>['t'];

/** The setters the reads write. */
interface ReadSetters {
  setRouting: (v: Routing) => void;
  setError: (v: string | null) => void;
  setProvider: (v: string | null) => void;
  setConfigUnread: (v: boolean) => void;
  setCloud: (v: CloudList) => void;
}

/** Everything the rows and the notes read. */
interface ModelsView {
  t: Translate;
  routing: Routing | null;
  provider: string | null | undefined;
  configUnread: boolean;
  cloud: CloudList;
  saving: boolean;
  choose: (taskId: DreamTaskId, choice: string) => Promise<void>;
  interpretEnabled: boolean;
  providerLabel: string;
  localModels: Routing['localModels'];
  cloudModels: { id: string; label?: string }[];
  usesLine: (label: string | undefined) => string;
}

/** Reads the routing, then the model config, then the provider's list of models. */
async function readModels(alive: MutableRefObject<boolean>, s: ReadSetters): Promise<void> {
  const { setRouting, setError, setProvider, setConfigUnread, setCloud } = s;
  try {
    const res = await withIpcTimeout(window.mnemo.tasks.getRouting(), 'tasks.getRouting');
    if (!alive.current) return;
    if (res.success && res.data) setRouting(res.data);
    else setError(res.error ?? 'tasks.getRouting');
  } catch (err) {
    console.warn('[DreamModels] routing unreadable:', err);
    if (alive.current) setError(err instanceof Error ? err.message : String(err));
  }

  let cfg: CloudConfig = null;
  try {
    cfg = await withIpcTimeout(window.mnemo.model.getConfig() as Promise<CloudConfig>, 'model.getConfig');
  } catch (err) {
    console.warn('[DreamModels] model config unreadable:', err);
  }
  if (!alive.current) return;
  if (!cfg || typeof cfg !== 'object') {
    setConfigUnread(true);
    setCloud({ phase: 'ready', models: [] });
    return;
  }
  const prov = cfg?.cloud?.provider?.trim() || null;
  setProvider(prov);
  // The credits route serves one model: there is no list to ask for.
  if (!prov || prov === 'mnemo') { setCloud({ phase: 'ready', models: [] }); return; }
  try {
    const base = prov === 'selfhosted' ? cfg?.cloud?.baseUrl : undefined;
    const list = await withIpcTimeout(window.mnemo.model.listCloudModels(prov, undefined, base), 'model.listCloudModels');
    if (!alive.current) return;
    setCloud(list.success ? { phase: 'ready', models: list.models } : { phase: 'error', code: list.code });
  } catch (err) {
    console.warn('[DreamModels] cloud models unreadable:', err);
    // withIpcTimeout rejects with « … timed out »: a deadline is not a network failure.
    const code = err instanceof Error && /timed out/.test(err.message) ? 'TIMEOUT' : 'NETWORK';
    if (alive.current) setCloud({ phase: 'error', code });
  }
}

/** The provider as the select's group says it: the credits route, self-hosted, or its name. */
function providerLabelOf(provider: string | null | undefined, t: Translate): string {
  return provider === 'mnemo'
    ? t('dreamSettings.models.providerMnemo')
    : provider === 'selfhosted' ? t('dreamSettings.models.providerSelfHosted') : provider ? keyProviderName(provider) : '';
}

/** One task: its select (auto, the local models, the provider's), and what runs now. */
function taskRow(view: ModelsView, routing: Routing, id: DreamTaskId): JSX.Element {
  const { t, provider, cloud, saving, choose, interpretEnabled, providerLabel, localModels, cloudModels, usesLine } = view;
  const entry = routing.tasks[id] as RouteEntry | undefined;
  const value = choiceOf(entry);
  const resolved = routing.resolved.find(r => r.id === id)?.resolved;
  const localPin = entry?.localModelId;
  const cloudPin = entry?.cloudModelId;
  const localPinMissing = !!localPin && !localModels.some(m => m.id === localPin);
  const cloudPinMissing = !!cloudPin && !cloudModels.some(m => m.id === cloudPin);
  return (
    <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
      <label htmlFor={`dream-model-${id}`} style={{ flex: '1 1 160px', fontSize: 12.5, color: 'var(--text-primary)' }}>
        {t(TASK_KEY[id])}
      </label>
      <select
        id={`dream-model-${id}`}
        data-testid={`dream-model-${id}`}
        value={value}
        disabled={saving}
        onChange={e => void choose(id, e.target.value)}
        style={selectStyle}
      >
        <option value="auto">{t('dreamSettings.models.auto')}</option>
        <optgroup label={t('dreamSettings.models.groupLocal')}>
          <option value="local:">{t('dreamSettings.models.localActive')}</option>
          {localModels.map(m => (
            <option key={m.id} value={`local:${m.id}`}>
              {m.ready ? m.label : t('dreamSettings.models.notReady', { model: m.label })}
            </option>
          ))}
          {localPinMissing && <option value={`local:${localPin}`}>{t('dreamSettings.models.missing', { model: localPin })}</option>}
        </optgroup>
        {(provider || value.startsWith('cloud:')) && (
          <optgroup label={providerLabel ? t('dreamSettings.models.groupCloud', { provider: providerLabel }) : t('dreamSettings.models.groupCloudBare')}>
            <option value="cloud:">{t('dreamSettings.models.cloudDefault')}</option>
            {cloud.phase === 'loading' && provider && provider !== 'mnemo' && (
              <option value="" disabled>{t('dreamSettings.models.cloudLoading')}</option>
            )}
            {cloudModels.map(m => <option key={m.id} value={`cloud:${m.id}`}>{m.label ?? m.id}</option>)}
            {cloudPinMissing && (
              <option value={`cloud:${cloudPin}`}>
                {cloud.phase === 'ready' ? t('dreamSettings.models.missing', { model: cloudPin }) : cloudPin}
              </option>
            )}
          </optgroup>
        )}
      </select>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', flex: '1 1 140px' }} data-testid={`dream-model-uses-${id}`}>
        {id === 'dream.interpret' && !interpretEnabled ? t('dreamSettings.models.interpretOff') : usesLine(resolved)}
      </span>
    </div>
  );
}

/** Under the rows: no local model, the config unread, no provider, the cloud list refused. */
function notes(view: ModelsView): JSX.Element {
  const { t, provider, configUnread, cloud, providerLabel, localModels } = view;
  return (
    <>
      {localModels.length === 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--text-secondary)' }} data-testid="dream-models-no-local">
          <span>{t('dreamSettings.models.noLocal')}</span>
          <button type="button" style={linkButton} onClick={() => openSettingsAt({ page: 'api', tab: 'model' })}>{t('dreamSettings.models.downloadLocal')}</button>
        </div>
      )}
      {configUnread && (
        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }} data-testid="dream-models-config-unread">
          {t('dreamSettings.models.configUnreadable')}
        </div>
      )}
      {provider === null && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--text-secondary)' }} data-testid="dream-models-no-cloud">
          <span>{t('dreamSettings.models.noCloud')}</span>
          <button type="button" style={linkButton} onClick={() => openSettingsAt({ page: 'api', tab: 'keys' })}>{t('dreamSettings.models.addKey')}</button>
        </div>
      )}
      {provider && cloud.phase === 'error' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--text-secondary)' }} data-testid="dream-models-cloud-error">
          {cloud.code === 'NO_KEY' ? (
            <>
              <span>{t('dreamSettings.models.noKey', { provider: providerLabel })}</span>
              <button type="button" style={linkButton} onClick={() => openSettingsAt({ page: 'api', tab: 'keys' })}>{t('dreamSettings.models.addKey')}</button>
            </>
          ) : (
            <span>{t('dreamSettings.models.cloudListFailed', { provider: providerLabel })} <code>{cloud.code}</code></span>
          )}
        </div>
      )}
    </>
  );
}
