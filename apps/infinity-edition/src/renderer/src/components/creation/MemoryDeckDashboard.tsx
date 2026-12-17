// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * MemoryDeckDashboard — what the person sets before a memory deck is made
 * (doc 270 §13.9): how deep the deck reads (numbers, passages, a written
 * summary), how the period is cut for the summaries, which local model writes
 * them, the look, the motion, and the extras of installed cartridges.
 *
 * Every value is the person's: nothing here is decided for them, and the last
 * settings are kept for the next deck (memoryDeckDashboardModel). Main checks
 * them again (creationDeckSettings.readDeckSettings).
 *
 * It reads two lists itself, with their loading and error states: the local
 * chat models installed (the summary level is offered only when there is
 * one), and the cartridges installed (an extra appears only when its
 * cartridge is there). Both through channels that already exist.
 *
 * @module components/creation/MemoryDeckDashboard
 */
import { useEffect, useState } from 'react';
import {
  DECK_ALLURES, DECK_LEVELS, DECK_MODULE_CARTRIDGE, DECK_MODULES, DECK_MOTIONS, DECK_SPLITS, SUMMARY_MAX_CALLS,
  DEFAULT_MASCOT, type DeckModule, type DeckSettings,
} from '../../../../shared/creation/creationDeckSettings';
import { useI18n } from '../../i18n/useI18n';
import { withIpcTimeout } from '../../lib/ipcTimeout';
import { openSettingsAt } from '../../lib/settingsDeepLink';
import { useMascotEngine } from '../canvas/mascots/mascotEngine';
import { summariesAsked } from './memoryDeckDashboardModel';
import './memoryDeckDashboard.css';

interface LocalModel { id: string; label: string }
type Load<T> = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'data'; data: T };

/** The local chat models installed. */
async function loadModels(): Promise<LocalModel[]> {
  const list = await withIpcTimeout(window.mnemo.model.getInstalled(), 'model.getInstalled');
  return (Array.isArray(list) ? list : [])
    .filter((m): m is { id: string; label?: unknown; task?: unknown } => typeof (m as { id?: unknown } | null)?.id === 'string')
    .filter((m) => m.task === 'chat')
    .map((m) => ({ id: m.id, label: typeof m.label === 'string' && m.label ? m.label : m.id }));
}

/** The extras whose cartridge is installed. */
async function loadExtras(): Promise<DeckModule[]> {
  const res = await withIpcTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled');
  if (!res.success) throw new Error(res.error ?? 'unknown');
  const ids = new Set((res.plugins ?? []).map((p) => p.id));
  return DECK_MODULES.filter((m) => ids.has(DECK_MODULE_CARTRIDGE[m]));
}

/** One row of choices, one segment chosen. */
function Seg<V extends string>({ label, values, value, name, disabled, onPick, isOff }: {
  label: string; values: readonly V[]; value: V; name: (v: V) => string; disabled: boolean; onPick(v: V): void; isOff?: (v: V) => boolean;
}) {
  return (
    <div className="mdd-row">
      <span className="mdd-label">{label}</span>
      <span className="cs-seg mdd-seg" role="group" aria-label={label}>
        {values.map((v) => (
          <button
            key={v}
            type="button"
            className={`cs-seg-btn${v === value ? ' is-chosen' : ''}`}
            aria-pressed={v === value}
            disabled={disabled || isOff?.(v) === true}
            onClick={() => onPick(v)}
          >
            {name(v)}
          </button>
        ))}
      </span>
    </div>
  );
}

const PALETTES = ['host', 'plan'] as const;

interface MemoryDeckDashboardProps {
  value: DeckSettings;
  onChange(next: DeckSettings): void;
  disabled: boolean;
  /** How many vaults are ticked. */
  vaults: number;
  /** The period chosen, `YYYY-MM-DD` both included. */
  period: { from: string; to: string };
}

/** One list read once, its answer kept only while the dashboard is mounted. */
function readInto<T>(
  load: () => Promise<T>,
  warn: string,
  isLive: () => boolean,
  setState: (s: Load<T>) => void,
): void {
  load()
    .then((data) => { if (isLive()) setState({ kind: 'data', data }); })
    .catch((err: unknown) => {
      console.warn(warn, err);
      if (isLive()) setState({ kind: 'error', error: err instanceof Error ? err.message : String(err) });
    });
}

/** The patch that keeps the summary model installed, or null when it already is. */
function modelFix(summary: boolean, localModels: LocalModel[] | null, value: DeckSettings): Partial<DeckSettings> | null {
  const first = localModels?.[0];
  if (!summary || !localModels || !first) return null;
  if (!value.summaryModel || !localModels.some((m) => m.id === value.summaryModel)) return { summaryModel: first.id };
  return null;
}

/** The patch that drops extras whose cartridge is gone, or null when every one is there. */
function extrasFix(extras: Load<DeckModule[]>, value: DeckSettings): Partial<DeckSettings> | null {
  if (extras.kind !== 'data') return null;
  const kept = value.modules.filter((m) => extras.data.includes(m));
  if (kept.length !== value.modules.length) return { modules: kept, ...(kept.includes('mascots') ? {} : { mascot: null }) };
  return null;
}

/** What the parts of the dashboard read. */
interface DeckView {
  t: ReturnType<typeof useI18n>['t'];
  value: DeckSettings;
  disabled: boolean;
  set: (patch: Partial<DeckSettings>) => void;
  summary: boolean;
  models: Load<LocalModel[]>;
  localModels: LocalModel[] | null;
  calls: number | null;
  extras: Load<DeckModule[]>;
}

/** How deep the deck reads, and what the summary level needs. */
function levelBlock(view: DeckView): JSX.Element {
  const { t, value, disabled, set, summary, models, localModels } = view;
  return (
    <>
      <Seg
        label={t('creation.deckBoard.level')}
        values={DECK_LEVELS}
        value={value.level}
        name={(v) => t(`creation.deckBoard.levels.${v}`)}
        disabled={disabled}
        onPick={(level) => set({ level })}
      />
      <p className="cs-muted mdd-hint">{t(`creation.deckBoard.levelHints.${value.level}`)}</p>
      {summary && models.kind === 'loading' && <p className="cs-muted mdd-hint" role="status">{t('creation.deckBoard.modelsLoading')}</p>}
      {summary && models.kind === 'error' && <p className="cs-error mdd-hint" role="alert">{t('creation.deckBoard.modelsError', { error: models.error })}</p>}
      {summary && localModels?.length === 0 && (
        <p className="cs-error mdd-hint" role="alert">
          {t('creation.deckBoard.noLocalModel')}{' '}
          <button type="button" className="cs-link" onClick={() => openSettingsAt({ page: 'api', tab: 'model' })}>{t('creation.openModels')}</button>
        </p>
      )}
    </>
  );
}

/** The summary: its local model, its cut, how many it writes. */
function summaryBlock(view: DeckView, localModels: LocalModel[]): JSX.Element {
  const { t, value, disabled, set, calls } = view;
  // Worked out here, beside its use, so the compiler sees `calls` is a number when it is not too many.
  const tooMany = calls === null || calls > SUMMARY_MAX_CALLS;
  return (
    <>
      <div className="mdd-row">
        <span className="mdd-label">{t('creation.deckBoard.model')}</span>
        <select
          className="cs-select"
          value={value.summaryModel ?? ''}
          disabled={disabled}
          aria-label={t('creation.deckBoard.model')}
          onChange={(e) => set({ summaryModel: e.target.value })}
        >
          {localModels.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      </div>
      <Seg
        label={t('creation.deckBoard.split')}
        values={DECK_SPLITS}
        value={value.split}
        name={(v) => t(`creation.deckBoard.splits.${v}`)}
        disabled={disabled}
        onPick={(split) => set({ split })}
      />
      <p className={tooMany ? 'cs-error mdd-hint' : 'cs-muted mdd-hint'} role="status">
        {tooMany ? t('creation.deckBoard.tooMany', { n: calls ?? '?', max: SUMMARY_MAX_CALLS }) : t('creation.deckBoard.calls', { n: calls })}
      </p>
    </>
  );
}

/** The look and the motion. */
function lookBlock(view: DeckView): JSX.Element {
  const { t, value, disabled, set } = view;
  return (
    <>
      <Seg
        label={t('creation.deckBoard.palette')}
        values={PALETTES}
        value={value.look.palette}
        name={(v) => t(`creation.deckBoard.palettes.${v}`)}
        disabled={disabled}
        onPick={(palette) => set({ look: { ...value.look, palette } })}
      />
      <Seg
        label={t('creation.deckBoard.allure')}
        values={DECK_ALLURES}
        value={value.look.allure}
        name={(v) => t(`creation.deckBoard.allures.${v}`)}
        disabled={disabled}
        onPick={(allure) => set({ look: { ...value.look, allure } })}
      />
      <Seg
        label={t('creation.deckBoard.motion')}
        values={DECK_MOTIONS}
        value={value.motion}
        name={(v) => t(`creation.deckBoard.motions.${v}`)}
        disabled={disabled}
        onPick={(motion) => set({ motion })}
      />
    </>
  );
}

/** The extras of installed cartridges, toggled one by one. */
function extrasRow(view: DeckView, data: DeckModule[]): JSX.Element {
  const { t, value, disabled, set } = view;
  return (
    <div className="mdd-row">
      <span className="mdd-label">{t('creation.deckBoard.extras')}</span>
      <span className="cs-vaults">
        {data.map((m) => {
          const on = value.modules.includes(m);
          return (
            <button
              key={m}
              type="button"
              className={`cs-vault${on ? ' is-chosen' : ''}`}
              aria-pressed={on}
              disabled={disabled}
              onClick={() => set(on
                ? { modules: value.modules.filter((x) => x !== m), ...(m === 'mascots' ? { mascot: null } : {}) }
                : { modules: [...value.modules, m], ...(m === 'mascots' ? { mascot: value.mascot ?? DEFAULT_MASCOT } : {}) })}
            >
              {t(`creation.deckBoard.extraNames.${m}`)}
            </button>
          );
        })}
      </span>
    </div>
  );
}

/** The extras: loading, unreadable, or their row. */
function extrasBlock(view: DeckView): JSX.Element {
  const { t, extras } = view;
  return (
    <>
      {extras.kind === 'loading' && <p className="cs-muted mdd-hint" role="status">{t('creation.deckBoard.extrasLoading')}</p>}
      {extras.kind === 'error' && <p className="cs-muted mdd-hint">{t('creation.deckBoard.extrasError', { error: extras.error })}</p>}
      {extras.kind === 'data' && extras.data.length > 0 && extrasRow(view, extras.data)}
    </>
  );
}

/** The character of the Mascot Studio extra. */
function mascotRow(view: DeckView, engine: NonNullable<ReturnType<typeof useMascotEngine>>): JSX.Element {
  const { t, value, disabled, set } = view;
  return (
    <div className="mdd-row">
      <span className="mdd-label">{t('creation.deckBoard.mascot')}</span>
      <select
        className="cs-select"
        value={value.mascot ?? DEFAULT_MASCOT}
        disabled={disabled}
        aria-label={t('creation.deckBoard.mascot')}
        onChange={(e) => set({ mascot: e.target.value })}
      >
        {engine.MASCOTS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
    </div>
  );
}

export default function MemoryDeckDashboard({ value, onChange, disabled, vaults, period }: MemoryDeckDashboardProps) {
  const { t, lang } = useI18n();
  const [models, setModels] = useState<Load<LocalModel[]>>({ kind: 'loading' });
  const [extras, setExtras] = useState<Load<DeckModule[]>>({ kind: 'loading' });
  const mascotsOn = value.modules.includes('mascots');
  // The characters come from the cartridge's own engine, loaded only once the person asks for them.
  const engine = useMascotEngine();

  useEffect(() => {
    let live = true;
    readInto(loadModels, '[CREATION] local models unreadable:', () => live, setModels);
    readInto(loadExtras, '[CREATION] cartridges unreadable:', () => live, setExtras);
    return () => { live = false; };
  }, []);

  const set = (patch: Partial<DeckSettings>) => onChange({ ...value, ...patch });
  const summary = value.level === 'summary';
  const localModels = models.kind === 'data' ? models.data : null;

  // A summary model no longer installed is not kept: the first one installed takes its place.
  useEffect(() => {
    const fix = modelFix(summary, localModels, value);
    if (fix) onChange({ ...value, ...fix });
  }, [summary, localModels, value, onChange]);

  // An extra kept from an earlier deck whose cartridge is gone: dropped, or main would refuse every deck.
  useEffect(() => {
    const fix = extrasFix(extras, value);
    if (fix) onChange({ ...value, ...fix });
  }, [extras, value, onChange]);

  const calls = summariesAsked(value, vaults, period, lang);

  const view: DeckView = { t, value, disabled, set, summary, models, localModels, calls, extras };

  return (
    <div className="mdd" role="group" aria-label={t('creation.deckBoard.title')}>
      {levelBlock(view)}
      {summary && localModels && localModels.length > 0 && summaryBlock(view, localModels)}
      {lookBlock(view)}
      {extrasBlock(view)}
      {mascotsOn && engine && mascotRow(view, engine)}
    </div>
  );
}
