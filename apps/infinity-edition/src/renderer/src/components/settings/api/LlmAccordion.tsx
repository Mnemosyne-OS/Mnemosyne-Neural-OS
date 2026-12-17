// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * LlmAccordion.tsx — the LLM provider accordion of Settings › Intelligence.
 *
 * Provider groups collapse/expand; the API key input appears inline directly
 * below the selected model card. The onboarding step named in the old header
 * stopped importing this months ago; ApiSettings col02 is the only consumer.
 *
 * The group table lives in `llmProviderGroups.ts` and is imported from there by
 * everyone who needs it. This module used to RE-EXPORT it, which made a `.tsx`
 * export both components and a plain value — the pair React Fast Refresh
 * refuses, so every save on this file reloaded the whole Settings tree instead
 * of hot-swapping it (docs/architecture/59, the vault-tile lesson). The type
 * re-exports stay: types are erased and cost Fast Refresh nothing.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useI18n } from '../../../i18n/useI18n';
import { CLOUD_PROVIDERS, LLM_LOCAL_OPTIONS, providerForUiModel, runnableLocalRows, type DownloadState } from './models.catalog';
import { DownloadBar } from './EmbedModelList';
import { partitionLocalRows, fitsMachine, SIZE_FILTERS, type SizeFilter } from './localModelFilter';
import { useMachineRam } from './useMachineRam';
import { useLocalServerRuns } from './useLocalServerRuns';
import { MnemoCreditsCard } from './MnemoCreditsCard';
import { LLM_CLOUD_GROUPS, type LlmProviderGroup, type LlmModelEntry } from './llmProviderGroups';
import { InlineKeyInput, CloudModelPicker, ProviderRateInput } from './CloudModelPicker';
import { SelfHostedCard } from './SelfHostedCard';
import NpuChip from './npu/NpuChip';

export type { LlmProviderGroup, LlmModelEntry };

/**
 * A model the person added (a Hugging Face link or a .gguf of theirs), with what
 * its removal needs to say (INT-15, 2026-11-14): the weight it frees, and whether
 * the file is theirs, which main never deletes.
 */
export type CustomModelEntry = LlmModelEntry & {
  /** Weight of its file, when main knows it. */
  sizeBytes?: number;
  /** The .gguf is the person's own file: removing the row leaves it in place. */
  userFile?: boolean;
};


// ── Main export ───────────────────────────────────────────────────────────────
interface LlmAccordionProps {
  /** Currently selected model value */
  selectedModel: string;
  /** Per-model API keys: Record<modelValue, keyString> */
  apiKeys: Record<string, string>;
  /** Called when user picks a different model */
  onModelChange: (value: string) => void;
  /** Called when user edits an API key */
  onKeyChange: (modelValue: string, key: string) => void;
  /** Model values whose provider already has an encrypted key (masked "saved" state). */
  storedKeys?: Set<string>;
  /**
   * Per-catalogue-id model override: what actually goes to the provider as the
   * model name. Absent/empty falls back to the id's default. Optional so the
   * onboarding step can mount this accordion without carrying the state.
   */
  modelOverrides?: Record<string, string>;
  onModelOverrideChange?: (catalogueId: string, model: string) => void;
  /**
   * Address of the user's own OpenAI-compatible server (doc 97 §4). Optional
   * because a mount that cannot persist it must not offer the row at all: a field
   * that forgets what was typed is worse than an absent one, so the whole
   * self-hosted group is hidden unless `onSelfHostedBaseUrlChange` is given.
   */
  selfHostedBaseUrl?: string;
  onSelfHostedBaseUrlChange?: (v: string) => void;
  /** The server's declared context window, as typed. The field shows only with its setter. */
  selfHostedContextWindow?: string;
  onSelfHostedContextWindowChange?: (v: string) => void;
}

export function LlmAccordion({
  selectedModel, apiKeys, onModelChange, onKeyChange, storedKeys,
  modelOverrides, onModelOverrideChange,
  selfHostedBaseUrl, onSelfHostedBaseUrlChange,
  selfHostedContextWindow, onSelfHostedContextWindowChange,
}: LlmAccordionProps) {
  const { t } = useI18n();
  // Auto-open the group that contains the currently selected model on mount
  const initialGroup = LLM_CLOUD_GROUPS.find(g => g.models.some(m => m.value === selectedModel))?.id ?? 'google';
  const [openGroup, setOpenGroup] = useState<string>(initialGroup);
  const groups = onSelfHostedBaseUrlChange
    ? LLM_CLOUD_GROUPS
    : LLM_CLOUD_GROUPS.filter(g => g.id !== 'selfhosted');

  const c: AccordionCtx = {
    selectedModel, apiKeys, onModelChange, onKeyChange, storedKeys, modelOverrides, onModelOverrideChange,
    selfHostedBaseUrl, onSelfHostedBaseUrlChange, selfHostedContextWindow, onSelfHostedContextWindowChange, t, openGroup, setOpenGroup,
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {groups.map(group => groupCard(groupView(c, group)))}
    </div>
  );
}

type Setter<V> = React.Dispatch<React.SetStateAction<V>>;
type T = ReturnType<typeof useI18n>['t'];
type CloudProvider = (typeof CLOUD_PROVIDERS)[string];

/** What the accordion's pieces read. */
interface AccordionCtx {
  selectedModel: string;
  apiKeys: LlmAccordionProps['apiKeys'];
  onModelChange: LlmAccordionProps['onModelChange'];
  onKeyChange: LlmAccordionProps['onKeyChange'];
  storedKeys: LlmAccordionProps['storedKeys'];
  modelOverrides: LlmAccordionProps['modelOverrides'];
  onModelOverrideChange: LlmAccordionProps['onModelOverrideChange'];
  selfHostedBaseUrl: LlmAccordionProps['selfHostedBaseUrl'];
  onSelfHostedBaseUrlChange: LlmAccordionProps['onSelfHostedBaseUrlChange'];
  selfHostedContextWindow: LlmAccordionProps['selfHostedContextWindow'];
  onSelfHostedContextWindowChange: LlmAccordionProps['onSelfHostedContextWindowChange'];
  t: T;
  openGroup: string;
  setOpenGroup: Setter<string>;
}

/** The accordion's context, with what one group derives from the selection. */
interface GroupCtx extends AccordionCtx {
  group: LlmProviderGroup;
  isOpen: boolean;
  hasSelected: boolean;
  badge: string | undefined;
  keyId: string;
  keyProv: CloudProvider | undefined;
  pickerProvider: string | undefined;
}


/** What one provider group shows, derived from the selection. */
function groupView(c: AccordionCtx, group: LlmProviderGroup): GroupCtx {
  const { selectedModel, modelOverrides, t, openGroup } = c;
  const isOpen = openGroup === group.id;
  const hasSelected = group.models.some(m => m.value === selectedModel);
  // The badge names what will actually be sent. Showing the card's label while
  // an override is set would put a second, wrong answer on screen — the exact
  // way "Claude 3.7 Sonnet" survived months past that model's retirement.
  const override = modelOverrides?.[selectedModel]?.trim();
  const selectedRow = group.models.find(m => m.value === selectedModel);
  const badge = override || (selectedRow && (selectedRow.labelKey ? t(selectedRow.labelKey) : selectedRow.label));

  /**
   * The key belongs to the PROVIDER, not to a model row — it is stored per
   * provider and every row of a group shares it. Rendering it under whichever
   * model happened to be selected said the opposite, and MiniMax made it
   * obvious: two rows, one key, and the field jumping between them.
   *
   * The id is still a model value because that is what onKeyChange and the
   * "already saved" set are keyed by; the selected row wins when this group
   * holds the selection, so nothing about persistence changes.
   */
  const keyId = hasSelected ? selectedModel : (group.models[0]?.value ?? '');
  const keyProv = keyId ? CLOUD_PROVIDERS[keyId] : undefined;
  // The model list is the provider's, not a sub-choice of one of its rows. It
  // used to render only once a hardcoded row was selected, which buried the
  // free choice inside the fixed one — you had to pick a canned model before
  // you were allowed to pick a real one. It belongs to the open group now, and
  // clicking a model selects the provider on the way.
  const pickerProvider = keyId ? providerForUiModel(keyId) : undefined;
  return { ...c, group, isOpen, hasSelected, badge, keyId, keyProv, pickerProvider };
}

/** One provider group: its header, and its controls once open. */
function groupCard(c: GroupCtx): JSX.Element {
  const { group, hasSelected, isOpen } = c;
  return (
    <div key={group.id} style={{
      border: `1px solid ${hasSelected ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
      borderRadius: '10px', overflow: 'hidden',
      transition: 'border-color 200ms ease-out',
      background: 'var(--bg-panel)',
    }}>
      {/* Group header */}
      {groupHeader(c)}

      {/* Expanded model list */}
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            style={{ overflow: 'hidden' }}
          >
            {groupBody(c)}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The header of a group: its name, the selected model's badge, the fold arrow. */
function groupHeader(c: GroupCtx): JSX.Element {
  const { group, isOpen, hasSelected, badge, setOpenGroup, t } = c;
  return (
    <button
      onClick={() => setOpenGroup(isOpen ? '' : group.id)}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: '10px',
        padding: '11px 13px', background: 'transparent', border: 'none',
        cursor: 'pointer', textAlign: 'left',
      }}
    >
      <span style={{ fontSize: '15px', width: '22px', textAlign: 'center', flexShrink: 0 }}>{group.icon}</span>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)' }}>{group.nameKey ? t(group.nameKey) : group.name}</div>
        {(group.hintKey || group.hint) && (
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '1px' }}>{group.hintKey ? t(group.hintKey) : group.hint}</div>
        )}
      </div>
      {hasSelected && badge && (
        <span
          title={badge}
          style={{
            fontSize: '11px', padding: '2px 8px', borderRadius: '10px',
            color: 'var(--accent-info-text)', background: 'var(--accent-info-bg)',
            maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
        >
          {badge}
        </span>
      )}
      <span style={{
        color: 'var(--text-muted)', fontSize: '11px',
        transition: 'transform 220ms',
        transform: isOpen ? 'rotate(180deg)' : 'none',
        display: 'inline-block',
      }}>▾</span>
    </button>
  );
}

/** The open body of a group: the self-hosted card, or the provider's controls. */
function groupBody(c: GroupCtx): JSX.Element {
  const { group, onSelfHostedBaseUrlChange } = c;
  return (
    <div style={{ padding: '0 8px 8px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
      {/* The one group whose address and model list we do not know.
          It carries its own card instead of the four controls below:
          there is no canned row to pick, no endpoint to list models
          from, and no price to enter for someone's own hardware. */}
      {group.id === 'selfhosted' && onSelfHostedBaseUrlChange ? selfHostedCard(c, onSelfHostedBaseUrlChange) : providerControls(c)}
    </div>
  );
}

/** The card of the user's own server (doc 97 §4). */
function selfHostedCard(c: GroupCtx, onSelfHostedBaseUrlChange: (v: string) => void): JSX.Element {
  const { selfHostedBaseUrl, selfHostedContextWindow, onSelfHostedContextWindowChange, modelOverrides, onModelOverrideChange, apiKeys, onKeyChange, storedKeys, selectedModel, onModelChange } = c;
  return (
    <SelfHostedCard
      baseUrl={selfHostedBaseUrl ?? ''}
      onBaseUrlChange={onSelfHostedBaseUrlChange}
      contextWindow={selfHostedContextWindow}
      onContextWindowChange={onSelfHostedContextWindowChange}
      model={modelOverrides?.['selfhosted'] ?? ''}
      onModelChange={v => onModelOverrideChange?.('selfhosted', v)}
      apiKey={apiKeys['selfhosted'] ?? ''}
      onApiKeyChange={key => onKeyChange('selfhosted', key)}
      hasStoredKey={storedKeys?.has('selfhosted') ?? false}
      selected={selectedModel === 'selfhosted'}
      onSelect={() => onModelChange('selfhosted')}
    />
  );
}

/** A provider's controls: use it, its key, its rows, its model, its rate. */
function providerControls(c: GroupCtx): JSX.Element {
  const { group, keyId, keyProv, onModelOverrideChange, pickerProvider, t } = c;
  return (
    <>
    {/* 0. 2026-11-14, INT-04: a provider whose models come from its
          own list has no canned row, so nothing on screen chose it:
          pasting a key did not, and the default row of the list
          looked chosen already. The person then saved, and the chat
          stayed on the previous provider. The self-hosted card's
          button, for every such provider, chosen in the app accent. */}
    {group.dynamic && keyId && providerUseButton(c, keyId)}

    {/* 1. The key, once, for the whole provider — before the models,
          because that is the order the work happens in: you hold a
          key for a provider, then you pick what to run with it. */}
    {keyProv && keyId && keyInput(c, keyProv, keyId)}

    {/* 2. Canned rows only where the provider publishes no list.
          Everywhere else they were a model name written down by us,
          i.e. the thing that goes stale — and someone holding an API
          key does not need to be told which model to want. */}
    {!group.dynamic && group.models.map(m => modelRow(c, m))}

    {/* 3. Which model — always, for whichever provider is open.
          Vertex is left out on purpose: its model is already derived
          from the tier picked above, and a second source of truth
          would fight the first. */}
    {onModelOverrideChange && pickerProvider && keyId && modelPicker(c, onModelOverrideChange, pickerProvider, keyId)}

    {/* 4. What it costs YOU. Only where we cannot know it ourselves:
          Mnemosyne Cloud is metered and debited by the gate. */}
    {pickerProvider && pickerProvider !== 'mnemo' && pickerProvider !== 'openrouter' && (
      <ProviderRateInput provider={pickerProvider} />
    )}
    {/* OpenRouter prices each call itself (`usage.cost`), and one
        typed rate could not be right for a key that reaches
        hundreds of models — so the field is replaced by the
        sentence that says where the figure comes from. */}
    {pickerProvider === 'openrouter' && (
      <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: '2px 0 6px', padding: '0 12px' }}>
        {t('api.costs.rate_from_provider')}
      </p>
    )}
    </>
  );
}

/** The « use this provider » button of a provider with its own model list. */
function providerUseButton(c: GroupCtx, keyId: string): JSX.Element {
  const { group, hasSelected, onModelChange, t } = c;
  return (
    <button
      type="button"
      data-testid={`llm-use-${group.id}`}
      aria-pressed={hasSelected}
      onClick={() => { if (!hasSelected) onModelChange(keyId); }}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
        margin: '4px 0 2px', padding: '8px 12px', borderRadius: '8px', fontSize: '12px',
        cursor: hasSelected ? 'default' : 'pointer',
        fontWeight: hasSelected ? 500 : 400,
        background: hasSelected ? 'var(--accent-soft)' : 'var(--bg-surface-hover)',
        border: `1px solid ${hasSelected ? 'var(--accent)' : 'var(--border-subtle)'}`,
        color: hasSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
        transition: 'all 150ms ease-out',
      }}
    >
      {hasSelected ? `✓ ${t('api.providerActive')}` : t('api.providerUse')}
    </button>
  );
}

/** The provider's key, once for the whole group. */
function keyInput(c: GroupCtx, keyProv: CloudProvider, keyId: string): JSX.Element {
  const { apiKeys, onKeyChange, storedKeys } = c;
  return (
    <InlineKeyInput
      modelValue={keyId}
      providerLabel={keyProv.label}
      prefix={keyProv.prefix}
      value={apiKeys[keyId] ?? ''}
      onChange={key => onKeyChange(keyId, key)}
      hasStoredKey={storedKeys?.has(keyId) ?? false}
    />
  );
}

/** A canned model row, and the credits card under the active Mnemosyne Cloud row. */
function modelRow(c: GroupCtx, m: LlmModelEntry): JSX.Element {
  const { selectedModel, onModelChange, t } = c;
  const isActive = selectedModel === m.value;

  return (
    <div key={m.value}>
      {/* Model row */}
      <button
        onClick={() => { onModelChange(m.value); }}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: '10px',
          padding: '9px 10px', borderRadius: '7px', cursor: 'pointer',
          border: `1px solid ${isActive ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
          background: isActive ? 'var(--bg-surface)' : 'transparent',
          transition: 'all 150ms ease-out', textAlign: 'left',
        }}
      >
        <span style={{ fontSize: '14px', width: '18px', textAlign: 'center', flexShrink: 0 }}>{m.icon}</span>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '12px', fontWeight: isActive ? 500 : 400, color: 'var(--text-primary)' }}>{m.labelKey ? t(m.labelKey) : m.label}</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '1px' }}>{m.descriptionKey ? t(m.descriptionKey) : m.description}</div>
        </div>
        {/* Radio indicator */}
        <div style={{
          width: '14px', height: '14px', borderRadius: '50%', flexShrink: 0,
          border: `1.5px solid ${isActive ? 'var(--text-primary)' : 'var(--border-subtle)'}`,
          background: isActive ? 'var(--text-primary)' : 'transparent',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 150ms ease-out',
        }}>
          {isActive && (
            <svg width="6" height="4" viewBox="0 0 6 4" fill="none">
              <path d="M1 2L2.4 3.4L5 1" stroke="var(--bg-void)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          )}
        </div>
      </button>

      {/* Mnemosyne Cloud is keyless: the live credit balance
          stands where a key field would be. */}
      <AnimatePresence>
        {isActive && m.value.startsWith('mnemo-cloud') && <MnemoCreditsCard />}
      </AnimatePresence>
    </div>
  );
}

/** The model list of the open provider. */
function modelPicker(c: GroupCtx, onModelOverrideChange: (catalogueId: string, model: string) => void, pickerProvider: string, keyId: string): JSX.Element {
  const { group, hasSelected, modelOverrides, onModelChange, apiKeys, storedKeys } = c;
  return (
    <CloudModelPicker
      provider={pickerProvider}
      value={modelOverrides?.[keyId] ?? ''}
      onChange={v => {
        // Picking a model is picking its provider. Otherwise the
        // choice would sit on a provider that is not in use and
        // nothing would happen — a setting that silently does not.
        if (!hasSelected) onModelChange(keyId);
        onModelOverrideChange(keyId, v);
      }}
      apiKey={apiKeys[keyId] ?? ''}
      hasStoredKey={storedKeys?.has(keyId) ?? false}
      defaultLabel={group.models.find(m => m.value === keyId)?.label}
      isActiveProvider={hasSelected}
    />
  );
}


interface LocalModelListProps {
  selected: string;
  onChange: (value: string) => void;
  /** Optional slot rendered right below the selected model card (e.g. DownloadControl) */
  renderAfterSelected?: React.ReactNode;
  /** Model ids present on disk — drives the "downloaded" badge per row. */
  downloadedIds?: Set<string>;
  /**
   * Live download state per model id. Drives a progress chip and bar ON THE ROW,
   * whichever model is selected: the full control only renders under the selected
   * card, so a download started on Mistral used to vanish from sight the moment
   * another row was clicked — running, and nowhere on screen.
   */
  downloads?: Record<string, DownloadState>;
  /** User-added custom models, rendered after the built-ins with a remove control. */
  customModels?: CustomModelEntry[];
  /** Remove a custom model by its value/id. The verdict is said on the list. */
  onRemoveCustom?: (value: string) => Promise<{ success: boolean; error?: string; data?: { unloaded: boolean; file: 'deleted' | 'kept' | 'none'; freedBytes: number } }>;
  /** Delete a downloaded catalogue model's file; `error` is an ERR_MODEL_* code. */
  onDeleteModel?: (value: string) => Promise<{ success: boolean; error?: string; data?: { freedBytes: number } }>;
  /**
   * The local model the chat answers with, as main runs it. A delete
   * confirmation on it says so first (INT-14, 2026-11-14). Absent while that is
   * unknown: a removal then never claims its file left the disk (second pass).
   */
  inUseIds?: ReadonlySet<string>;
  /**
   * Whether the on-disk list was read. The « Downloaded » position counts only a
   * list that was: an unread one is an unknown, never « 0 on disk » (second pass, F7).
   */
  presence?: 'known' | 'reading' | 'unknown';
}

/** ERR_MODEL_* code → locale key under api.localModelDelete. */
const DELETE_ERROR_KEYS: Record<string, string> = {
  ERR_MODEL_IN_USE: 'errInUse',
  ERR_MODEL_FILE_LOCKED: 'errLocked',
  ERR_MODEL_USER_FILE: 'errUserFile',
};

/** How long the result of a delete stays said under its row. */
const DELETE_NOTICE_MS = 6000;

/** A row of the local list: a catalogue row carries the filter's numbers, a custom one does not. */
type LocalRow = CustomModelEntry & { sizeGb?: number; minRamGb?: number; legacy?: boolean; serverOnly?: true; custom: boolean };

/** A state chip on a row (« Too heavy », « Downloaded »…), at a size that reads (INT-17). */
const chip: React.CSSProperties = {
  fontSize: '11px', fontWeight: 600, flexShrink: 0,
  padding: '2px 8px', borderRadius: '10px',
};

/** Marks the two spans of an armed delete (`data-armed-delete`); a press anywhere else disarms it. */
const ARMED_DELETE_SELECTOR = '[data-armed-delete]';

/**
 * The list of local models, with its size selector. The rows the selected position keeps are shown,
 * with the selected, downloaded and downloading ones. The others wait behind a button.
 * A row shows its download state, and deleting a model takes two clicks.
 */
export function LocalModelList({ selected, onChange, renderAfterSelected, downloadedIds, downloads, customModels, onRemoveCustom, onDeleteModel, inUseIds, presence = 'known' }: LocalModelListProps) {
  const { t, lang } = useI18n();
  const ramGb = useMachineRam();
  const serverRuns = useLocalServerRuns();
  const [filter, setFilter] = useState<SizeFilter>('fits');
  const [showOthers, setShowOthers] = useState(false);
  // Delete is two clicks: the trash arms the row, the armed chip deletes.
  const [armedDelete, setArmedDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteNotice, setDeleteNotice] = useState<{ id: string; text: string; failed: boolean } | null>(null);

  /** A weight in GB, with the language's unit and decimal mark (« 4,4 Go »). */
  const gb = useCallback(
    (value: number) => t('api.sizeGb', { gb: new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(value) }),
    [t, lang],
  );

  // 2026-11-14, INT-14: an armed delete no longer disarms on a timer. The 9px
  // chip vanished after five seconds, before it could be read. It now stays
  // until « Cancel », Escape, or a press anywhere else on the screen.
  useEffect(() => followArmedDelete(armedDelete, setArmedDelete), [armedDelete]);

  useEffect(() => expireNotice(deleteNotice, setDeleteNotice), [deleteNotice]);

  const confirmDelete = useCallback(
    (id: string) => runDelete(id, { onDeleteModel, setArmedDelete, setDeleting, setDeleteNotice, t, gb }),
    [onDeleteModel, t, gb],
  );

  /**
   * 2026-11-14, INT-15: the ✕ of an added model used to act on the first click
   * and say nothing, while main also deletes the file it downloaded (8 GB from
   * a Hugging Face link). Two clicks now, like a catalogue model, and the list
   * says what happened. What is said rests on what the renderer knows: a .gguf
   * of the person's own stays; a downloaded file is deleted, unless the chat had
   * it loaded, when main may not get it off the disk, so only the removal is said.
   */
  const confirmRemoveCustom = useCallback(
    (row: LocalRow) => runRemoveCustom(row, { onRemoveCustom, downloadedIds, inUseIds, setArmedDelete, setDeleting, setDeleteNotice, t, gb }),
    [onRemoveCustom, downloadedIds, inUseIds, t, gb],
  );

  const rows: LocalRow[] = useMemo(() => [
    ...LLM_LOCAL_OPTIONS.map(m => ({ ...m, custom: false })),
    ...(customModels ?? []).map(m => ({ ...m, custom: true })),
  ], [customModels]);

  const { shown, hidden } = useMemo(
    () => partitionShown({ rows, filter, ramGb, selected, downloadedIds, downloads, deleteNotice, serverRuns }),
    [rows, filter, ramGb, selected, downloadedIds, downloads, deleteNotice, serverRuns],
  );

  /** What sits on this disk, for the « Downloaded » position: how many, and their weight. */
  const onDisk = useMemo(() => diskTotal(rows, downloadedIds), [rows, downloadedIds]);

  /** The confirmation an armed row shows: what goes, and first whether the chat uses it. */
  const confirmText = (row: LocalRow, onDiskNow: boolean): string => {
    const weight = row.sizeGb ?? (row.sizeBytes ? row.sizeBytes / 1e9 : undefined);
    const what = row.custom && (row.userFile || !onDiskNow)
      ? t('api.customRemoveConfirm')
      : weight !== undefined
        ? t('api.localModelDelete.confirmSize', { size: gb(weight) })
        : t('api.localModelDelete.confirm');
    return inUseIds?.has(String(row.value)) ? `${t('api.localModelInUse')} ${what}` : what;
  };

  const visible = showOthers ? [...shown, ...hidden] : shown;

  const c: ListCtx = {
    t, gb, filter, setFilter, setShowOthers, showOthers, presence, onDisk, hidden, ramGb, selected, onChange,
    downloadedIds, downloads, onDeleteModel, onRemoveCustom, deleting, armedDelete, setArmedDelete, deleteNotice,
    setDeleteNotice, confirmRemoveCustom, confirmDelete, confirmText, renderAfterSelected,
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {/* Size selector — the default position is « for my machine ». */}
      <div role="radiogroup" aria-label={t('api.localFilter.label')} style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
        {SIZE_FILTERS.map(f => filterButton(c, f))}
      </div>
      {/* What « my machine » means, measured — or said to be unknown. */}
      {ramGb !== undefined && machineLine(c, ramGb)}
      {/* The disk, counted: what the « Downloaded » position is for (INT-14).
          Only once the list was read (second pass, F7): before, or after a read
          that failed, a count would be a zero said for an unknown. */}
      {filter === 'downloaded' && diskLine(c)}
      {shown.length === 0 && !(filter === 'downloaded' && presence !== 'known') && (
        <span style={{ fontSize: '11px', color: 'var(--text-muted)', padding: '6px 2px' }}>{t('api.localFilter.none')}</span>
      )}

      {visible.map(m => localRow(c, m))}

      {/* An added model removed: its row is gone, so the result is said here. */}
      {deleteNotice && !rows.some(r => r.value === deleteNotice.id) && (
        <div role="status" style={{
          margin: '0 12px', fontSize: '12px',
          color: deleteNotice.failed ? 'var(--accent-danger-text)' : 'var(--text-secondary)',
        }}>{deleteNotice.text}</div>
      )}

      {/* The rest is one press away, never removed from sight. */}
      {hidden.length > 0 && showMoreButton(c)}
    </div>
  );
}

type DeleteNotice = { id: string; text: string; failed: boolean };

/** What a catalogue delete needs. */
interface DeleteDeps {
  onDeleteModel: LocalModelListProps['onDeleteModel'];
  setArmedDelete: Setter<string | null>;
  setDeleting: Setter<string | null>;
  setDeleteNotice: Setter<DeleteNotice | null>;
  t: T;
  gb: (value: number) => string;
}

/** What the removal of an added model needs. */
interface RemoveDeps extends Omit<DeleteDeps, 'onDeleteModel'> {
  onRemoveCustom: LocalModelListProps['onRemoveCustom'];
  downloadedIds: Set<string> | undefined;
  inUseIds: ReadonlySet<string> | undefined;
}

/** What the shown / hidden partition reads. */
interface ShownInput {
  rows: LocalRow[];
  filter: SizeFilter;
  ramGb: number | null | undefined;
  selected: string;
  downloadedIds: Set<string> | undefined;
  downloads: Record<string, DownloadState> | undefined;
  deleteNotice: DeleteNotice | null;
  serverRuns: boolean | undefined;
}

/** What the local list's pieces read. */
interface ListCtx {
  t: T;
  gb: (value: number) => string;
  filter: SizeFilter;
  setFilter: Setter<SizeFilter>;
  setShowOthers: Setter<boolean>;
  showOthers: boolean;
  presence: NonNullable<LocalModelListProps['presence']>;
  onDisk: { count: number; weightGb: number };
  hidden: LocalRow[];
  ramGb: number | null | undefined;
  selected: string;
  onChange: (value: string) => void;
  downloadedIds: Set<string> | undefined;
  downloads: Record<string, DownloadState> | undefined;
  onDeleteModel: LocalModelListProps['onDeleteModel'];
  onRemoveCustom: LocalModelListProps['onRemoveCustom'];
  deleting: string | null;
  armedDelete: string | null;
  setArmedDelete: Setter<string | null>;
  deleteNotice: DeleteNotice | null;
  setDeleteNotice: Setter<DeleteNotice | null>;
  confirmRemoveCustom: (row: LocalRow) => Promise<void>;
  confirmDelete: (id: string) => Promise<void>;
  confirmText: (row: LocalRow, onDiskNow: boolean) => string;
  renderAfterSelected: React.ReactNode;
}


/** An armed delete stays until « Cancel », Escape, or a press anywhere else on the screen. */
function followArmedDelete(armedDelete: string | null, setArmedDelete: Setter<string | null>): (() => void) | undefined {
  if (!armedDelete) return undefined;
  const onPointerDown = (e: Event) => {
    const target = e.target as Element | null;
    if (typeof target?.closest === 'function' && target.closest(ARMED_DELETE_SELECTOR)) return;
    setArmedDelete(null);
  };
  const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setArmedDelete(null); };
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKeyDown);
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKeyDown);
  };
}

/** The result of a delete is said for DELETE_NOTICE_MS, then cleared. */
function expireNotice(deleteNotice: DeleteNotice | null, setDeleteNotice: Setter<DeleteNotice | null>): (() => void) | undefined {
  if (!deleteNotice) return;
  const timer = setTimeout(() => setDeleteNotice(null), DELETE_NOTICE_MS);
  return () => clearTimeout(timer);
}

/** Deletes a downloaded catalogue model's file and says the result under its row. */
async function runDelete(id: string, d: DeleteDeps): Promise<void> {
  const { onDeleteModel, setArmedDelete, setDeleting, setDeleteNotice, t, gb } = d;
  if (!onDeleteModel) return;
  setArmedDelete(null);
  setDeleting(id);
  try {
    const r = await onDeleteModel(id);
    const freed = r.data?.freedBytes;
    // Decimal GB, the base of the catalogue's sizes and of the « Downloaded »
    // total (second pass, F6): in 1024³ the same file was « Delete 4.4 GB? »,
    // then « 4.1 GB freed ».
    setDeleteNotice(r.success
      ? { id, text: t('api.localModelDelete.freed', { size: typeof freed === 'number' && Number.isFinite(freed) ? gb(freed / 1e9) : '—' }), failed: false }
      : { id, text: t(`api.localModelDelete.${DELETE_ERROR_KEYS[r.error ?? ''] ?? 'errFailed'}`), failed: true });
  } catch (err) {
    console.error('[LocalModelList] model delete failed:', err);
    setDeleteNotice({ id, text: t('api.localModelDelete.errFailed'), failed: true });
  } finally {
    setDeleting(null);
  }
}

/** Removes an added model (two clicks, INT-15) and says what happened to its file. */
async function runRemoveCustom(row: LocalRow, d: RemoveDeps): Promise<void> {
  const { onRemoveCustom, downloadedIds, inUseIds, setArmedDelete, setDeleting, setDeleteNotice, t, gb } = d;
  if (!onRemoveCustom) return;
  const id = String(row.value);
  const wasOnDisk = downloadedIds?.has(id) ?? false;
  // Unknown (main not read) counts as loaded: the deletion is then not claimed.
  const mayBeLoaded = inUseIds ? inUseIds.has(id) : true;
  setArmedDelete(null);
  setDeleting(id);
  try {
    const r = await onRemoveCustom(id);
    if (!r?.success) {
      // A loaded model answering, or a file Windows keeps locked: main kept the entry, and says why.
      const key = DELETE_ERROR_KEYS[r?.error ?? ''];
      setDeleteNotice({ id, text: key ? t(`api.localModelDelete.${key}`) : t('api.customRemoveFailed'), failed: true });
      return;
    }
    // Main says what it did since doc 169 §11.7: the file deleted (and the
    // bytes freed) or kept, and whether the chat's model was unloaded first.
    // Without its answer, the guess of the second pass stays.
    const done = r.data;
    let text: string;
    if (done) {
      text = done.file === 'kept' ? t('api.customRemovedKeepFile')
        : done.file === 'deleted'
          ? (done.freedBytes > 0 ? t('api.customRemovedFileDeletedSize', { size: gb(done.freedBytes / 1e9) }) : t('api.customRemovedFileDeleted'))
          : t('api.customRemoved');
      if (done.unloaded) text = `${text} ${t('api.customRemovedUnloaded')}`;
    } else {
      // The weight freed rides along when main knew it (INT-15, second pass).
      text = row.userFile ? t('api.customRemovedKeepFile')
        : wasOnDisk && !mayBeLoaded
          ? (row.sizeBytes ? t('api.customRemovedFileDeletedSize', { size: gb(row.sizeBytes / 1e9) }) : t('api.customRemovedFileDeleted'))
        : t('api.customRemoved');
    }
    setDeleteNotice({ id, text, failed: false });
  } catch (err) {
    console.error('[LocalModelList] custom model removal failed:', err);
    setDeleteNotice({ id, text: t('api.customRemoveFailed'), failed: true });
  } finally {
    setDeleting(null);
  }
}

/** The rows the selected position shows, and those waiting behind « show more ». */
function partitionShown(p: ShownInput): ReturnType<typeof partitionLocalRows<LocalRow>> {
  const { rows, filter, ramGb, selected, downloadedIds, downloads, deleteNotice, serverRuns } = p;
  const pinned = new Set<string>([selected, ...(downloadedIds ?? [])]);
  // A failed download stays pinned too: its row is where the failure is said.
  for (const [id, d] of Object.entries(downloads ?? {})) if (d.status === 'downloading' || d.status === 'error') pinned.add(id);
  // A row just deleted stays in place while its result is said under it.
  if (deleteNotice) pinned.add(deleteNotice.id);
  // `undefined` (still asking) filters like `null` (unknown): nothing is hidden
  // on the strength of a reading nobody has yet. A server-only row is the
  // exception: it is absent until the machine is known to run it.
  return partitionLocalRows({ rows: runnableLocalRows(rows, serverRuns, pinned), filter, totalRamGb: ramGb ?? null, pinned, downloaded: downloadedIds });
}

/** What sits on this disk, for the « Downloaded » position: how many, and their weight. */
function diskTotal(rows: LocalRow[], downloadedIds: Set<string> | undefined): { count: number; weightGb: number } {
  const present = rows.filter(r => downloadedIds?.has(String(r.value)));
  const weightGb = present.reduce((sum, r) => sum + (r.sizeGb ?? (r.sizeBytes ? r.sizeBytes / 1e9 : 0)), 0);
  return { count: present.length, weightGb };
}

/** One position of the size selector. */
function filterButton(c: ListCtx, f: SizeFilter): JSX.Element {
  const { filter, setFilter, setShowOthers, t } = c;
  const on = filter === f;
  return (
    <button
      key={f} role="radio" aria-checked={on}
      onClick={() => { setFilter(f); setShowOthers(false); }}
      style={{
        fontSize: '11px', padding: '4px 10px', borderRadius: '12px', cursor: 'pointer',
        border: `1px solid ${on ? 'var(--accent-info-border)' : 'var(--border-subtle)'}`,
        background: on ? 'var(--accent-info-bg)' : 'transparent',
        color: on ? 'var(--accent-info-text)' : 'var(--text-muted)',
        fontWeight: on ? 600 : 400, transition: 'all 150ms ease-out',
      }}
    >{f === 'downloaded' ? t('api.localFilterDownloaded') : t(`api.localFilter.${f}`)}</button>
  );
}

/** What « my machine » means, measured — or said to be unknown. */
function machineLine(c: ListCtx, ramGb: number | null): JSX.Element {
  const { t } = c;
  return (
    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
      {ramGb === null
        ? t('api.localFilter.machineUnknown')
        : t('api.localFilter.machine', { gb: Math.round(ramGb) })}
    </span>
  );
}

/** The disk, counted, once the list was read. */
function diskLine(c: ListCtx): JSX.Element {
  const { presence, t, onDisk, gb } = c;
  return (
    <span data-testid="local-on-disk-total" style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
      {presence === 'known' ? t('api.localFilterOnDisk', { count: onDisk.count, size: gb(onDisk.weightGb) })
        : presence === 'reading' ? t('api.localFilterOnDiskReading')
        : t('api.localFilterOnDiskUnknown')}
    </span>
  );
}

/** The button that shows or hides the rows the position keeps out of sight. */
function showMoreButton(c: ListCtx): JSX.Element {
  const { setShowOthers, showOthers, t, hidden } = c;
  return (
    <button
      onClick={() => setShowOthers(v => !v)}
      aria-expanded={showOthers}
      style={{
        marginTop: '2px', padding: '7px 12px', borderRadius: '8px', cursor: 'pointer',
        fontSize: '12px', color: 'var(--text-secondary)', background: 'transparent',
        border: '1px dashed var(--border-subtle)', textAlign: 'center',
      }}
    >
      {showOthers ? t('api.localFilter.showLess') : t('api.localFilter.showMore', { n: hidden.length })}
    </button>
  );
}

/** One local model: its name, its state chips, its delete control, its notice and slot. */
function localRow(c: ListCtx, m: LocalRow): JSX.Element {
  const { ramGb, selected, downloadedIds, downloads, onDeleteModel, onRemoveCustom, onChange, t, deleteNotice, renderAfterSelected } = c;
  const custom = m.custom;
  const tooHeavy = tooHeavyHere(m, ramGb);
  const isActive = selected === m.value;
  const isDownloaded = downloadedIds?.has(m.value) ?? false;
  const dl = downloads?.[m.value as string];
  const isDownloading = dl?.status === 'downloading';
  const hasFailed = dl?.status === 'error';
  // Catalogue rows delete their file once it is on disk; an added row can
  // always be removed (its file goes with it, unless it is the person's own).
  const canDelete = !custom && isDownloaded && !isDownloading && !!onDeleteModel;
  const canRemove = custom && !!onRemoveCustom;
  return (
    <div key={m.value}>
      <button
        onClick={() => onChange(m.value as string)}
        style={rowButtonStyle(isActive)}
      >
        <span style={{ fontSize: '16px', width: '22px', textAlign: 'center' }}>{m.icon}</span>
        {rowLabel(c, m, custom, isActive)}
        {/* The machine was measured and this model asks for more. Said on the
            row, never enforced: the person may be about to add RAM. */}
        {tooHeavy && !isDownloaded && !isDownloading && (
          <span title={t('api.localFilter.tooHeavyHint', { gb: m.minRamGb ?? 0 })} style={{
            ...chip,
            color: 'var(--accent-warning-text)', background: 'var(--accent-warning-bg)',
            border: '1px solid var(--accent-warning-border)',
          }}>{t('api.localFilter.tooHeavy')}</span>
        )}
        {/* In-flight download — a percentage only when one was MEASURED; an
            unknown size shows a dash, never 0 % (doc 91 §7). */}
        {isDownloading && (
          <span style={{
            ...chip,
            color: 'var(--accent-info-text)', background: 'var(--accent-info-bg)',
            border: '1px solid var(--accent-info-border)',
            display: 'inline-flex', alignItems: 'center', gap: '3px',
          }}>↓ {dl.progress === null ? '—' : `${Math.floor(dl.progress)} %`}</span>
        )}
        {hasFailed && !isDownloaded && (
          <span style={{
            ...chip,
            color: 'var(--accent-danger-text)', background: 'var(--accent-danger-bg)',
            border: '1px solid var(--accent-danger-border)',
          }}>{t('api.download_failed')}</span>
        )}
        {/* The model the Intel NPU card runs (doc 294): one chip, on its row only. */}
        <NpuChip modelId={m.value} style={chip} />
        {/* Downloaded badge — at-a-glance, no click needed */}
        {isDownloaded && !isDownloading && (
          <span style={{
            ...chip,
            color: 'var(--accent-success-text)', background: 'var(--accent-success-bg)',
            border: '1px solid var(--accent-success-border)',
            display: 'inline-flex', alignItems: 'center', gap: '3px',
          }}>✓ {t('api.downloaded')}</span>
        )}
        {/* Delete (catalogue rows: the file) or remove (added rows: the entry,
            and the file it downloaded). Two clicks, at 12px (INT-14): the
            first arms, the armed chip acts. Spans, to avoid nesting buttons. */}
        {(canDelete || canRemove) && deleteControl(c, m, custom, isDownloaded)}
        {radioDot(isActive)}
      </button>
      {deleteNotice?.id === m.value && rowNotice(deleteNotice)}
      {/* A thin bar under a NON-selected row that is downloading; the selected
          row already carries the full control with its own bar below. */}
      {isDownloading && !isActive && rowBar(dl)}
      {/* Inline slot — download control appears directly below selected model */}
      {isActive && renderAfterSelected && (
        <div style={{ marginTop: '4px' }}>
          {renderAfterSelected}
        </div>
      )}
    </div>
  );
}

/** The machine was measured and this model asks for more than it has. */
function tooHeavyHere(m: LocalRow, ramGb: number | null | undefined): boolean {
  return m.minRamGb !== undefined && fitsMachine(m.minRamGb, ramGb ?? null) === false;
}

/** The frame of a local row, outlined when it is the selected one. */
function rowButtonStyle(isActive: boolean): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: '12px',
    padding: '10px 12px', borderRadius: '8px', cursor: 'pointer',
    border: `1px solid ${isActive ? 'var(--border-focus)' : 'var(--border-subtle)'}`,
    background: isActive ? 'var(--bg-surface)' : 'transparent',
    transition: 'all 150ms ease-out', textAlign: 'left',
    width: '100%',
  };
}

/** The name of a local row, and the « custom » chip of an added one. */
function rowLabel(c: ListCtx, m: LocalRow, custom: boolean, isActive: boolean): JSX.Element {
  const { t } = c;
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: '12px', fontWeight: isActive ? 500 : 400, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
        {m.label}
        {custom && (
          <span style={{ fontSize: '11px', fontWeight: 600, padding: '1px 6px', borderRadius: '8px', background: 'var(--chip-bg)', color: 'var(--chip-text)' }}>
            {t('api.col02.custom')}
          </span>
        )}
      </div>
      <div style={{ fontSize: '11px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.description}</div>
    </div>
  );
}

/** Delete or remove: the trash arms, the armed chip acts, « Cancel » disarms. */
function deleteControl(c: ListCtx, m: LocalRow, custom: boolean, isDownloaded: boolean): JSX.Element {
  const { deleting, armedDelete, setArmedDelete, setDeleteNotice, confirmRemoveCustom, confirmDelete, confirmText, t } = c;
  return (
    deleting === m.value ? (
      <span style={{ fontSize: '12px', color: 'var(--text-muted)', flexShrink: 0 }}>{t('api.localModelDelete.deleting')}</span>
    ) : armedDelete === m.value ? (
      <span data-armed-delete="" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
        <span
          role="button" tabIndex={0} data-testid={`local-delete-confirm-${m.value}`}
          onClick={e => { e.stopPropagation(); void (custom ? confirmRemoveCustom(m) : confirmDelete(m.value as string)); }}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); void (custom ? confirmRemoveCustom(m) : confirmDelete(m.value as string)); } }}
          style={{
            fontSize: '12px', fontWeight: 600, cursor: 'pointer',
            padding: '3px 9px', borderRadius: '8px',
            color: 'var(--accent-danger-text)', background: 'var(--accent-danger-bg)',
            border: '1px solid var(--accent-danger-border)',
          }}
        >{confirmText(m, isDownloaded)}</span>
        <span
          role="button" tabIndex={0} data-testid={`local-delete-cancel-${m.value}`}
          onClick={e => { e.stopPropagation(); setArmedDelete(null); }}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setArmedDelete(null); } }}
          style={{
            fontSize: '12px', cursor: 'pointer', padding: '3px 8px', borderRadius: '8px',
            color: 'var(--text-secondary)', border: '1px solid var(--border-subtle)',
          }}
        >{t('api.localModelDelete.cancel')}</span>
      </span>
    ) : (
      <span
        role="button" tabIndex={0}
        data-testid={custom ? `local-remove-${m.value}` : `local-delete-${m.value}`}
        title={custom ? t('api.col02.removeModel') : t('api.localModelDelete.button')}
        aria-label={custom ? t('api.col02.removeModel') : t('api.localModelDelete.button')}
        onClick={e => { e.stopPropagation(); setDeleteNotice(null); setArmedDelete(m.value as string); }}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setDeleteNotice(null); setArmedDelete(m.value as string); } }}
        style={{
          flexShrink: 0, width: '24px', height: '24px', borderRadius: '6px',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '14px', lineHeight: 1,
        }}
        onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-danger-text)')}
        onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-secondary)')}
      >{custom ? '✕' : <Trash2 size={14} />}</span>
    )
  );
}

/** The radio dot of a local row. */
function radioDot(isActive: boolean): JSX.Element {
  return (
    <div style={{
      width: '14px', height: '14px', borderRadius: '50%', flexShrink: 0,
      border: `1.5px solid ${isActive ? 'var(--text-primary)' : 'var(--border-subtle)'}`,
      background: isActive ? 'var(--text-primary)' : 'transparent',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {isActive && (
        <svg width="6" height="4" viewBox="0 0 6 4" fill="none">
          <path d="M1 2L2.4 3.4L5 1" stroke="var(--bg-void)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      )}
    </div>
  );
}

/** The result of a delete, said under its row. */
function rowNotice(deleteNotice: DeleteNotice): JSX.Element {
  return (
    <div role="status" style={{
      margin: '3px 12px 0', fontSize: '12px',
      color: deleteNotice.failed ? 'var(--accent-danger-text)' : 'var(--text-secondary)',
    }}>{deleteNotice.text}</div>
  );
}

/** The thin bar under a non-selected row that is downloading. */
function rowBar(dl: DownloadState): JSX.Element {
  return (
    <div style={{ margin: '3px 10px 0' }}>
      <DownloadBar progress={dl.progress} height={2} />
    </div>
  );
}
