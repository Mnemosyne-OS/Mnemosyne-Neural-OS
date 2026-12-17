// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * PiperVoiceBrowser — browse & install any voice from the HuggingFace
 * piper-voices catalogue (rhasspy/piper-voices), on demand. Grouped by language
 * (the UI language first), with search, per-voice download progress, a test
 * button once installed, and "Use" to make it the active Piper voice.
 *
 * The whole catalogue is free; only the download is license-gated (main side).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import CustomSelect from '../../../ui/CustomSelect';
import { Loader2, Check, Search, X, Volume2 } from 'lucide-react';
import { playPcmBase64 } from '../../../widgets/chat/useTextToSpeech';
import { readLocalSpeed } from '../../../widgets/chat/localTtsEngines';
import { explainIpcError, orNoReason } from '../../../../lib/ipcErrors';
import { VOICE_ERROR_KEYS, voiceRepairText } from './voiceErrors';

interface CatalogVoice {
  id: string; langCode: string; langName: string; langNative: string; name: string; quality: string; numSpeakers: number;
}

interface PiperVoiceBrowserProps {
  t: (key: string) => string;
  lang?: string;              // UI language (its voices are shown first)
  volume: number;             // 0..1, for the test button
  currentVoice: string;       // active piper voice id
  onPick: (id: string) => void;
  onClose: () => void;
}

export function PiperVoiceBrowser({ t, lang, volume, currentVoice, onPick, onClose }: PiperVoiceBrowserProps) {
  const [catalog, setCatalog] = useState<CatalogVoice[] | null>(null);
  const [installed, setInstalled] = useState<Set<string>>(new Set());
  /**
   * The on-disk list could not be read.
   *
   * An empty set renders every installed voice with a Download button and no
   * Test/Use — so an unanswered probe told the user to fetch, again, voices
   * they already have.
   */
  const [installedUnknown, setInstalledUnknown] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState('all');       // langName, or 'all'
  const [qualityFilter, setQualityFilter] = useState('all'); // x_low|low|medium|high, or 'all'
  const [dl, setDl] = useState<{ id: string; pct: number } | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const playbackRef = useRef<{ stop: () => void } | null>(null);

  // Load the catalogue + what's already on disk.
  useEffect(() => {
    let alive = true;
    void loadCatalogue({
      lang, t, isAlive: () => alive, setCatalog, setLangFilter, setErr, setInstalled, setInstalledUnknown,
    });
    return () => { alive = false; playbackRef.current?.stop(); };
    // Load once on mount; `lang` is only read for the initial pre-filter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const download = async (id: string) => {
    setErr(null); setDl({ id, pct: 0 });
    const off = window.mnemo.tts.onLocalProgress(({ engine, data }) => {
      if (engine !== 'piper') return;
      const p = data as { voiceId?: string; progress?: number };
      if (p?.voiceId === id && typeof p.progress === 'number') setDl({ id, pct: Math.round(p.progress) });
    });
    try {
      const res = await window.mnemo.tts.piperDownloadVoice(id);
      if (res?.success) { setInstalled(prev => new Set(prev).add(id)); onPick(id); }
      // ALREADY_RUNNING reaches here on a second click (main's runInstallJob);
      // it used to arrive as that word, in capitals.
      else setErr((voiceRepairText(res?.error, t) ?? explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS)));
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { off(); setDl(null); }
  };

  const test = async (id: string) => {
    setErr(null); setTesting(id);
    try {
      playbackRef.current?.stop();
      const say = t('voice.elevenTestText');
      const res = await window.mnemo.tts.localSpeak('piper', say, id, readLocalSpeed());
      if (res?.success && res.pcmBase64) {
        playbackRef.current = playPcmBase64(res.pcmBase64, res.sampleRate ?? 22050, volume, () => { playbackRef.current = null; });
      } else setErr((voiceRepairText(res?.error, t) ?? explainIpcError(res?.error, t, orNoReason(t), VOICE_ERROR_KEYS)));
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setTesting(null); }
  };

  // Languages present in the catalogue (for the filter dropdown), UI lang first.
  const languages = useMemo(() => {
    return languageList(catalog, lang);
  }, [catalog, lang]);

  const QUALITIES = ['high', 'medium', 'low', 'x_low'];

  // Filter (search + language + quality) then group by language, UI language first.
  const groups = useMemo(() => {
    return groupVoices(catalog, query, langFilter, qualityFilter, lang);
  }, [catalog, query, langFilter, qualityFilter, lang]);

  const view: BrowserView = {
    t, installed, currentVoice, dl, testing, test, download, onPick, onClose, err, installedUnknown, catalog, groups,
  };

  // PORTALED to body: on the canvas plane, a transformed ancestor turns
  // `position: fixed` into plane-relative placement (see CreateVaultModal).
  return createPortal(
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 14000, background: 'rgba(6,6,10,0.6)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(560px, 92vw)', maxHeight: '82vh', display: 'flex', flexDirection: 'column',
          background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: 14,
          boxShadow: '0 12px 48px rgba(0,0,0,0.5)', overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 16px', borderBottom: '1px solid var(--border-subtle)' }}>
          <div style={{ flex: 1, fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
            {t('voice.piperBrowseTitle')}
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}><X size={18} /></button>
        </div>

        {/* Search */}
        <div style={{ padding: '10px 16px 0', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Search size={14} color="var(--text-muted)" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t('voice.piperSearch')}
            style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: 'var(--text-primary)', fontSize: 13 }}
          />
        </div>

        {/* Filters: language + quality */}
        <div style={{ padding: '8px 16px 10px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', gap: 8 }}>
          <div style={{ flex: 1 }}>
            <CustomSelect
              value={langFilter}
              onChange={setLangFilter}
              options={[
                { value: 'all', label: t('voice.piperAllLangs') },
                ...languages.map(l => ({ value: l.name, label: l.native })),
              ]}
            />
          </div>
          <CustomSelect
            width={130}
            value={qualityFilter}
            onChange={setQualityFilter}
            options={[
              { value: 'all', label: t('voice.piperAllQualities') },
              ...QUALITIES.map(q => ({ value: q, label: q })),
            ]}
          />
        </div>

        {/* List */}
        <div style={{ overflowY: 'auto', padding: '6px 8px' }}>
          {voiceList(view)}
        </div>
      </div>
    </div>,
    document.body,
  );
}

type Translate = PiperVoiceBrowserProps['t'];

/** What the read of the catalogue writes, and how it knows the browser is still open. */
interface LoadCtx {
  lang: string | undefined;
  t: Translate;
  isAlive: () => boolean;
  setCatalog: (v: CatalogVoice[]) => void;
  setLangFilter: (v: string) => void;
  setErr: (v: string | null) => void;
  setInstalled: (v: Set<string>) => void;
  setInstalledUnknown: (v: boolean) => void;
}

/** Everything the list reads. */
interface BrowserView {
  t: Translate;
  installed: Set<string>;
  currentVoice: string;
  dl: { id: string; pct: number } | null;
  testing: string | null;
  test: (id: string) => Promise<void>;
  download: (id: string) => Promise<void>;
  onPick: (id: string) => void;
  onClose: () => void;
  err: string | null;
  installedUnknown: boolean;
  catalog: CatalogVoice[] | null;
  groups: Array<[string, CatalogVoice[]]>;
}

/** Loads the catalogue + what's already on disk. */
async function loadCatalogue(c: LoadCtx): Promise<void> {
  const { lang, t, isAlive, setCatalog, setLangFilter, setErr, setInstalled, setInstalledUnknown } = c;
  try {
    const [cat, inst] = await Promise.all([
      window.mnemo.tts.piperCatalog(),
      window.mnemo.tts.piperInstalled(),
    ]);
    if (!isAlive()) return;
    if (cat?.success && cat.data) {
      setCatalog(cat.data);
      // Pre-filter to the UI language if it has voices — no scrolling 40 langs.
      const uiPrefix = (lang ?? '').slice(0, 2).toLowerCase();
      const mine = cat.data.find(v => v.langCode.toLowerCase().startsWith(uiPrefix));
      if (mine) setLangFilter(mine.langName);
    }
    else setErr(explainIpcError(cat?.error, t, orNoReason(t), VOICE_ERROR_KEYS));
    if (inst?.success && inst.data) { setInstalled(new Set(inst.data.voices)); setInstalledUnknown(false); }
    else setInstalledUnknown(true);
  } catch (e) { if (isAlive()) setErr(e instanceof Error ? e.message : String(e)); }
}

/** Languages present in the catalogue (for the filter dropdown), UI lang first. */
function languageList(catalog: CatalogVoice[] | null, lang: string | undefined): Array<{ name: string; native: string }> {
  if (!catalog) return [];
  const seen = new Map<string, string>(); // langName → langNative
  for (const v of catalog) if (!seen.has(v.langName)) seen.set(v.langName, v.langNative || v.langName);
  const uiPrefix = (lang ?? '').slice(0, 2).toLowerCase();
  const mineName = catalog.find(v => v.langCode.toLowerCase().startsWith(uiPrefix))?.langName;
  return [...seen.entries()]
    .map(([name, native]) => ({ name, native }))
    .sort((a, b) => (a.name === mineName ? -1 : b.name === mineName ? 1 : a.native.localeCompare(b.native)));
}

/** Filter (search + language + quality) then group by language, UI language first. */
function groupVoices(
  catalog: CatalogVoice[] | null,
  query: string,
  langFilter: string,
  qualityFilter: string,
  lang: string | undefined,
): Array<[string, CatalogVoice[]]> {
  if (!catalog) return [];
  const q = query.trim().toLowerCase();
  const filtered = catalog.filter(v =>
    (langFilter === 'all' || v.langName === langFilter) &&
    (qualityFilter === 'all' || v.quality === qualityFilter) &&
    (!q || `${v.langName} ${v.langNative} ${v.name} ${v.id}`.toLowerCase().includes(q)));
  const byLang = new Map<string, CatalogVoice[]>();
  for (const v of filtered) {
    const arr = byLang.get(v.langName) ?? [];
    arr.push(v); byLang.set(v.langName, arr);
  }
  const uiPrefix = (lang ?? '').slice(0, 2).toLowerCase();
  return [...byLang.entries()].sort(([, a], [, b]) => {
    const ua = a[0]?.langCode.toLowerCase().startsWith(uiPrefix) ? 0 : 1;
    const ub = b[0]?.langCode.toLowerCase().startsWith(uiPrefix) ? 0 : 1;
    return ua - ub || (a[0]?.langName ?? '').localeCompare(b[0]?.langName ?? '');
  });
}

/** The error, the loading line, the voices grouped by language, or no match. */
function voiceList(view: BrowserView): JSX.Element {
  const { t, err, installedUnknown, catalog, groups } = view;
  return (
    <>
      {err && <div style={{ fontSize: 12, color: 'var(--accent-danger-hover, #ff6666)', padding: '8px 12px', whiteSpace: 'pre-wrap' }}>⚠ {err}</div>}
      {installedUnknown && (
        <div style={{ fontSize: 11.5, color: 'var(--accent-warning-text, #e0a030)', padding: '4px 12px 8px', lineHeight: 1.45 }}>
          {t('voice.piperInstalledUnknown')}
        </div>
      )}
      {!catalog && !err && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '16px', color: 'var(--text-muted)', fontSize: 13 }}>
          <Loader2 size={14} className="mnemo-spin" /> {t('voice.piperLoading')}
        </div>
      )}
      {groups.map(([langName, voices]) => (
        <div key={langName} style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', padding: '8px 12px 4px' }}>
            {voices[0]?.langNative || langName} <span style={{ opacity: 0.6 }}>· {voices.length}</span>
          </div>
          {voices.map(v => voiceRow(view, v))}
        </div>
      ))}
      {catalog && groups.length === 0 && (
        <div style={{ padding: '16px', color: 'var(--text-muted)', fontSize: 13 }}>{t('voice.piperNoMatch')}</div>
      )}
    </>
  );
}

/** One voice: its name and quality, then test and use, or download. */
function voiceRow(view: BrowserView, v: CatalogVoice): JSX.Element {
  const { t, installed, currentVoice, dl, testing, test, download, onPick, onClose } = view;
  const isInstalled = installed.has(v.id);
  const isActive = currentVoice === v.id;
  const pct = dl?.id === v.id ? dl.pct : null;
  return (
    <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 8, background: isActive ? 'var(--nav-btn-active)' : 'transparent' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, color: 'var(--text-primary)', textTransform: 'capitalize', display: 'flex', alignItems: 'center', gap: 6 }}>
          {v.name}
          {isActive && <span style={{ fontSize: 10, color: 'var(--accent)' }}>● {t('voice.active')}</span>}
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
          {v.quality}{v.numSpeakers > 1 ? ` · ${v.numSpeakers} ${t('voice.piperSpeakers')}` : ''}
        </div>
      </div>
      {isInstalled ? (
        <>
          <button
            onClick={() => test(v.id)}
            disabled={testing !== null}
            title={t('voice.elevenTest')}
            style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '5px 8px', borderRadius: 7, cursor: 'pointer', fontSize: 11, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            {testing === v.id ? <Loader2 size={12} className="mnemo-spin" /> : <Volume2 size={12} />}
          </button>
          <button
            onClick={() => { onPick(v.id); onClose(); }}
            disabled={isActive}
            style={{ padding: '5px 12px', borderRadius: 7, cursor: isActive ? 'default' : 'pointer', fontSize: 11, background: isActive ? 'var(--bg-surface)' : 'var(--accent-soft)', border: `1px solid ${isActive ? 'var(--border-subtle)' : 'var(--accent)'}`, color: 'var(--text-primary)', opacity: isActive ? 0.5 : 1 }}
          >
            {isActive ? (t('voice.piperInUse')) : (t('voice.piperUse'))}
          </button>
        </>
      ) : (
        <button
          onClick={() => download(v.id)}
          disabled={dl !== null}
          style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 12px', borderRadius: 7, cursor: dl !== null ? 'default' : 'pointer', fontSize: 11, background: 'var(--accent-soft)', border: '1px solid var(--accent)', color: 'var(--text-primary)', opacity: dl && dl.id !== v.id ? 0.4 : 1 }}
        >
          {pct !== null ? <><Loader2 size={12} className="mnemo-spin" /> {pct}%</> : (t('voice.download'))}
        </button>
      )}
      {isInstalled && !isActive && <Check size={13} color="var(--accent-positive, #39d98a)" />}
    </div>
  );
}
