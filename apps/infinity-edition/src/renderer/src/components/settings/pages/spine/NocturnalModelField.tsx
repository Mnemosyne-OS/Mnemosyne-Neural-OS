// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * NocturnalModelField — the night sorter's naming model (doc 43 §8).
 *
 * Lists the chat models already downloaded in the app, offers to download a
 * light one when there is none, and keeps the Ollama road (a typed tag) for
 * whoever was on it. Choosing only edits the draft: « Enregistrer » in the
 * panel stays the gesture that writes it.
 *
 * Three states for the list: read / reading / unreadable. A list nobody
 * managed to read is never shown as « no model downloaded ».
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { withDeadlineCode } from '../../../../lib/ipcTimeout';
import { localizeModelError } from '../../../../lib/modelErrors';
import { useMachineRam } from '../../api/useMachineRam';
import { formatBytes } from '../../../shell/updateDownloadFormat';
import { panelBtn as btn, panelField as field } from '../../panelStyles';
import { nocturnalModelChoice } from './nocturnalModelChoice';

/** The select's value for « a model Ollama runs », never a model id. */
const OLLAMA_OPTION = '__ollama__';

type Lists = { registry: unknown[]; installed: unknown[] };

export function NocturnalModelField({ value, onChange }: { value: string; onChange: (model: string) => void }) {
  const { t } = useI18n();
  const ram = useMachineRam();
  const [lists, setLists] = useState<Lists | null | 'error'>(null);
  const [ollamaMode, setOllamaMode] = useState(false);
  /** A download in flight for the offered model; `pct` null while no total is known. */
  const [dl, setDl] = useState<{ id: string; pct: number | null } | null>(null);
  const [dlError, setDlError] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  const read = useCallback(async () => {
    try {
      const [registry, installed] = await Promise.all([
        withDeadlineCode(window.mnemo.model.getRegistry(), 'IPC_TIMEOUT'),
        withDeadlineCode(window.mnemo.model.getInstalled(), 'IPC_TIMEOUT'),
      ]);
      if (aliveRef.current) setLists({ registry: registry ?? [], installed: installed ?? [] });
    } catch (err) {
      console.warn('[SPINE-NOCTURNAL] could not read the local models:', err);
      if (aliveRef.current) setLists('error');
    }
  }, []);
  useEffect(() => { void read(); }, [read]);

  const choice = useMemo(
    () => (lists && lists !== 'error'
      ? nocturnalModelChoice({ registry: lists.registry, installed: lists.installed, saved: value, totalRamGb: ram ?? null })
      : null),
    [lists, value, ram],
  );

  // A download of the offered model started from Settings › Models shows here
  // too, so this button never starts a second one on the same file.
  const offerId = choice?.offer?.id ?? null;
  useEffect(() => {
    if (!offerId) return;
    const off = window.mnemo.model.onDownloadProgress((p) => {
      if (p.modelId !== offerId) return;
      if (p.status === 'ready') { setDl(null); void read(); return; }
      // A cancel ends the download too: the button must not stay parked at 0 %.
      if (p.status === 'error' || p.status === 'cancelled') { setDl(null); return; }
      setDl({ id: offerId, pct: p.bytesTotal > 0 ? Math.round((p.bytesReceived / p.bytesTotal) * 100) : null });
    });
    return off;
  }, [offerId, read]);

  const download = async (id: string) => {
    setDl({ id, pct: null });
    setDlError(null);
    try {
      // No deadline on purpose: a 1 GB download takes minutes, and its
      // progress is what says it is alive. The verdict is read, never assumed.
      const res = await window.mnemo.model.download(id);
      if (!aliveRef.current) return;
      if (res?.success) {
        await read();
        onChange(id);
        setOllamaMode(false);
        setDownloaded(id);
      } else {
        setDlError(res?.error?.trim() ? localizeModelError(res.error.trim(), t) : t('common.errNoReason'));
      }
    } catch (err) {
      if (aliveRef.current) setDlError(err instanceof Error ? err.message : String(err));
    } finally {
      if (aliveRef.current) setDl(null);
    }
  };

  const note: React.CSSProperties = { fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.45 };

  if (lists === null) {
    return (
      <select style={field} disabled aria-label={t('spineStudio.nocturnal.model')}>
        <option>{t('spineStudio.nocturnal.modelReading')}</option>
      </select>
    );
  }
  if (lists === 'error' || !choice) {
    return (
      <span style={{ ...note, display: 'flex', alignItems: 'center', gap: '8px' }} data-testid="nocturnal-model-error">
        {t('spineStudio.nocturnal.modelReadError')}
        <button style={btn} onClick={() => { setLists(null); void read(); }}>{t('spineStudio.retry')}</button>
      </span>
    );
  }

  const { installed, saved, offer } = choice;
  const showOllama = ollamaMode || saved.kind === 'ollama';
  const selectValue = showOllama ? OLLAMA_OPTION : value.trim();

  return (
    <>
      <select
        style={field}
        aria-label={t('spineStudio.nocturnal.model')}
        value={selectValue}
        onChange={(e) => {
          const v = e.target.value;
          setDownloaded(null);
          if (v === OLLAMA_OPTION) {
            setOllamaMode(true);
            onChange(saved.kind === 'ollama' ? saved.tag : '');
          } else {
            setOllamaMode(false);
            onChange(v);
          }
        }}
      >
        <option value="">{t('spineStudio.nocturnal.modelNone')}</option>
        {installed.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
        {saved.kind === 'missing' && (
          <option value={saved.id}>{t('spineStudio.nocturnal.modelMissing', { label: saved.label })}</option>
        )}
        <option value={OLLAMA_OPTION}>{t('spineStudio.nocturnal.modelOllama')}</option>
      </select>

      {showOllama && (
        <input
          style={field}
          aria-label={t('spineStudio.nocturnal.modelOllama')}
          value={saved.kind === 'ollama' ? saved.tag : ''}
          placeholder={t('spineStudio.nocturnal.modelPlaceholder')}
          onChange={e => onChange(e.target.value)}
        />
      )}

      {saved.kind === 'local' && (
        <span style={note}>
          {downloaded === saved.id ? `${t('spineStudio.nocturnal.modelDownloaded')} ` : ''}
          {t('spineStudio.nocturnal.modelLoadedNote')}
        </span>
      )}

      {installed.length === 0 && !offer && saved.kind !== 'ollama' && (
        <span style={note}>{t('spineStudio.nocturnal.modelNoneInstalled')}</span>
      )}

      {offer && (
        <span style={{ ...note, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }} data-testid="nocturnal-model-offer">
          {t('spineStudio.nocturnal.modelOffer', { label: offer.label, size: formatBytes(offer.sizeBytes) })}
          <button style={{ ...btn, display: 'inline-flex', alignItems: 'center', gap: '6px' }} disabled={dl !== null} onClick={() => { void download(offer.id); }}>
            {dl !== null && <Loader2 size={12} className="mnemo-spin" />}
            {/* No total, no percentage: a « 0 % » would say something was measured. */}
            {dl === null
              ? t('spineStudio.nocturnal.modelDownload')
              : dl.pct === null ? t('spineStudio.nocturnal.modelDownloading') : `${dl.pct} %`}
          </button>
        </span>
      )}

      {dlError && (
        <span style={{ ...note, color: 'var(--accent-danger, #ef5350)', wordBreak: 'break-word' }} data-testid="nocturnal-model-dl-error">
          {dlError}
        </span>
      )}
    </>
  );
}
