// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * What LocalEnginePanel draws once the catalogue is read: the machine, the
 * notices, the engine install, the account door and the model catalogue. The
 * panel owns every state and every action and hands them down.
 */
import type { Dispatch, SetStateAction } from 'react';
import { Download, Loader2, Cpu } from 'lucide-react';
import type { useI18n } from '../../../i18n/useI18n';
import ModelCatalogue from './ModelCatalogue';
import HfAccountRow from './HfAccountRow';
import type { Catalogue, SortMode } from './localModels';
import { statusRowStyle, retryBtnStyle, rowStyle, btnStyle } from './LocalEnginePanel.styles';

type T = ReturnType<typeof useI18n>['t'];

/** The panel's body once the catalogue is read. */
export default function LocalEngineBody({ add, busy, cancel, cat, confirmingDelete, deleteModel, download, error, install, load, notice, pct, pickSort, remove, setConfirmingDelete, setError, setNotice, setSource, sort, sorted, source, stage, t }: {
  add: () => Promise<void>;
  busy: string | null;
  cancel: () => Promise<void>;
  cat: Catalogue;
  confirmingDelete: string | null;
  deleteModel: (id: string) => Promise<void>;
  download: (id: string) => Promise<void>;
  error: string | null;
  install: () => Promise<void>;
  load: (alive?: () => boolean) => Promise<void>;
  notice: string | null;
  pct: number | null;
  pickSort: (mode: SortMode) => void;
  remove: (id: string) => Promise<void>;
  setConfirmingDelete: Dispatch<SetStateAction<string | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setNotice: Dispatch<SetStateAction<string | null>>;
  setSource: Dispatch<SetStateAction<string>>;
  sort: SortMode;
  sorted: Catalogue['models'];
  source: string;
  stage: string;
  t: T;
}) {
  return (
    <>
      <div style={rowStyle}>
        <Cpu size={13} />
        <span style={{ fontSize: 11 }}>
          {/* What we measured, including what we could not: an unreadable GPU
              is said as unknown, never as "no GPU". */}
          {t('imageStudio.localMachine')
            .replace('{ram}', String(cat.machine.totalRamGb))
            .replace('{vram}', cat.machine.vramGb === null ? t('imageStudio.vramUnknown') : `${cat.machine.vramGb} GB`)}
        </span>
      </div>

      {notice && (
        <div style={{ ...statusRowStyle, fontSize: 11.5, padding: '8px 12px' }}>
          <span style={{ flex: 1 }}>{notice}</span>
          <button onClick={() => setNotice(null)} style={retryBtnStyle}>{t('imageStudio.close')}</button>
        </div>
      )}

      {error && (
        <div style={{ ...statusRowStyle, color: 'var(--accent-danger-text, #ef4444)' }}>
          <span style={{ flex: 1 }}>{error}</span>
          <button onClick={() => { setError(null); void load(); }} style={retryBtnStyle}>
            {t('theia.retry')}
          </button>
        </div>
      )}

      {!cat.engineInstalled && (
        <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{t('imageStudio.localEngineHint')}</div>
      )}

      {cat.engineInstalled && !cat.depsReady && (
        <button onClick={() => void install()} disabled={!!busy} style={btnStyle}>
          {busy === 'deps' ? <Loader2 size={12} className="mnemo-spin" /> : <Download size={12} />}
          {busy === 'deps' ? `${t('imageStudio.localInstalling')} ${pct === null ? '' : `${pct}% `}${stage}` : t('imageStudio.localInstall')}
        </button>
      )}

      {/* The account door, shown when it is DOING something: a gated model is
          on the list, or a token is already stored. On a catalogue with
          neither, it would be a credential field asking for a credential
          nothing here needs (doc 90). */}
      {cat.depsReady && cat.hf && (cat.hf.present || cat.models.some(m => m.gated)) && (
        <HfAccountRow hf={cat.hf} onChanged={() => { void load(); }} />
      )}

      {cat.depsReady && (
        <ModelCatalogue
          cat={cat}
          busy={busy}
          pct={pct}
          stage={stage}
          sort={sort}
          sorted={sorted}
          onSort={pickSort}
          onDownload={id => void download(id)}
          onCancel={() => void cancel()}
          onDelete={id => void deleteModel(id)}
          confirmingDelete={confirmingDelete}
          onArmDelete={setConfirmingDelete}
          onRemove={id => void remove(id)}
          source={source}
          onSource={setSource}
          onAdd={() => void add()}
        />
      )}
    </>
  );
}
