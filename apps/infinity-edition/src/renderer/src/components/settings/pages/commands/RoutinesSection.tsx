// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * RoutinesSection — Settings › Commandes › Routines (doc 154 lot 5).
 *
 * A routine = a name, a taught phrase, and steps in order. Each step is picked
 * from LISTS the app owns: the desktops, the windows of the catalogue, the
 * boards cartridges DECLARE, the programs of the OS shelf, and MnemoPlayer's
 * playlist action when it is installed. ⛔ No free field reaches an executor:
 * the only typed value is a playlist's name, which MnemoPlayer's declared
 * action resolves among the person's own playlists (an unknown name is its
 * refusal, said at that step) — the host cannot read the playlists (they live
 * in the cartridge's own state, doc 73).
 *
 * A phrase already used by a command or another routine is refused, said
 * under the field: one phrase, one thing.
 *
 * « Essayer » runs the routine now (the press is the gesture) and shows what
 * each step did. A routine that launches a program asks for confirmation
 * first, the first time (lib/routineConfirm).
 *
 * The two examples are offered once, disabled.
 *
 * @module settings/pages/commands/RoutinesSection
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, FileCheck, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import { useIntentCatalogue } from '../../../../hooks/useIntentCatalogue';
import { useCustomCommands, foldPhrase } from '../../../../lib/customCommands';
import {
  MAX_ROUTINES, MAX_STEPS, PLAYLIST_NAME_MAX, adoptFile, fileState, fileSteps, newRoutineId, phraseOwner, seedExampleRoutines,
  takeNewVersion, useRoutines, writeRoutines, type Routine, type RoutineStep, type RoutineStepKind, ROUTINE_STEP_KINDS,
} from '../../../../lib/routines';
import { refusalText, startSentence, startRoutine, stepLabel, type RoutineStart } from '../../../../lib/routineRun';
import { glassBtn, glassPrimary, planField, planIconBtn, planChip, CHOSEN_GREEN } from '../../../ui/planDialogStyles';
import { panelCard } from '../../panelStyles';
import { settingsCardGrid } from '../../settingsLayout';
import { withIpcTimeout } from '../../../../lib/ipcTimeout';

type T = (key: string, params?: Record<string, string | number>) => string;

interface Props { t: T; lang: string | undefined }

/** A list read once per mount: still reading, could not read, or the items. */
type Listed<I> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; items: I[] };

interface BoardOption { pluginId: string; boardId: string; label: string }

/** MnemoPlayer's id ends with this (bare in dev, scoped once installed). */
const MNEMO_PLAYER = 'mnemo-youtube';

/** Where an agent or an IDE writes a routine file (doc 154 §5.2), until main says the real path. */
const ROUTINES_FOLDER = '~/.mnemosyne/routines';

/** The folder as main read it: its real path on this machine and the cap it read up to. */
type RoutineFolderView = { files: RoutineFileEntry[]; skipped: number; dir: string; max: number };

/**
 * The routine files, read when the section mounts and on « Relire » (an IDE
 * may edit them while Settings is open). Three states, like every list here.
 */
function useRoutineFiles(): { listed: Listed<RoutineFolderView>; reload: () => void; errorText: string | null } {
  const [listed, setListed] = useState<Listed<RoutineFolderView>>({ status: 'loading' });
  const [errorText, setErrorText] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let alive = true;
    setListed({ status: 'loading' });
    withIpcTimeout(window.mnemo.daily.routineFiles(), 'daily.routineFiles')
      .then((r) => {
        if (!alive) return;
        if (r.success && r.data) { setErrorText(null); setListed({ status: 'ready', items: [r.data] }); return; }
        setErrorText(r.error ?? null);
        setListed({ status: 'error' });
      })
      .catch((err: unknown) => {
        console.warn('[routines] the routine folder could not be read:', err);
        if (!alive) return;
        setErrorText(err instanceof Error ? err.message : String(err));
        setListed({ status: 'error' });
      });
    return () => { alive = false; };
  }, [round]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { listed, reload, errorText };
}

function useDesktops(): Listed<{ id: string; name: string }> {
  const [state, setState] = useState<Listed<{ id: string; name: string }>>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [{ callLocalAgentClient }, { BOARD_CARTRIDGE_ID }] = await Promise.all([
          import('../../../widgets/cartridgeAgentClients'),
          import('../../../../../../shared/plugins/boardAgentActions'),
        ]);
        const r = await callLocalAgentClient(BOARD_CARTRIDGE_ID, 'desktops', {});
        if (!alive) return;
        const list = (r.result as { desktops?: Array<{ id?: unknown; name?: unknown }> } | undefined)?.desktops;
        if (!r.ok || !Array.isArray(list)) { console.warn('[routines] desktops unreadable:', r.error); setState({ status: 'error' }); return; }
        setState({ status: 'ready', items: list.filter((d) => typeof d.id === 'string').map((d) => ({ id: d.id as string, name: typeof d.name === 'string' ? d.name : (d.id as string) })) });
      } catch (err) {
        console.warn('[routines] desktops unreadable:', err);
        if (alive) setState({ status: 'error' });
      }
    })();
    return () => { alive = false; };
  }, []);
  return state;
}

function usePrograms(): Listed<ExternalApp> {
  const [state, setState] = useState<Listed<ExternalApp>>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    withIpcTimeout(window.mnemo.externalApps.list(), 'externalApps.list').then((res) => {
      if (!alive) return;
      if (res?.success) setState({ status: 'ready', items: res.data });
      else { console.warn('[routines] programs unreadable:', res?.error); setState({ status: 'error' }); }
    }).catch((err) => {
      console.warn('[routines] programs unreadable:', err);
      if (alive) setState({ status: 'error' });
    });
    return () => { alive = false; };
  }, []);
  return state;
}

/** The declared boards of the installed cartridges, and whether MnemoPlayer is installed. */
function useInstalled(lang: string): Listed<{ boards: BoardOption[]; player: boolean }> {
  const [state, setState] = useState<Listed<{ boards: BoardOption[]; player: boolean }>>({ status: 'loading' });
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [{ readBoards, boardName }, res] = await Promise.all([
          import('../../../../lib/cartridgeBoard'),
          withIpcTimeout(window.mnemo.plugins.getInstalled(), 'plugins.getInstalled'),
        ]);
        if (!alive) return;
        if (!res?.success) { console.warn('[routines] cartridges unreadable:', res?.error); setState({ status: 'error' }); return; }
        const boards: BoardOption[] = [];
        let player = false;
        for (const p of res.plugins ?? []) {
          if (p.id === MNEMO_PLAYER || p.id.endsWith(`/${MNEMO_PLAYER}`)) player = true;
          if (!p.manifest) continue;
          const appName = p.name ?? (typeof p.manifest.name === 'string' ? p.manifest.name : p.id);
          for (const b of readBoards(p.manifest)) boards.push({ pluginId: p.id, boardId: b.id, label: `${appName} · ${boardName(b, lang)}` });
        }
        setState({ status: 'ready', items: [{ boards, player }] });
      } catch (err) {
        console.warn('[routines] cartridges unreadable:', err);
        if (alive) setState({ status: 'error' });
      }
    })();
    return () => { alive = false; };
  }, [lang]);
  return state;
}

/** The new-step row: a kind, then a choice from that kind's list. */
function StepAdder({ t, lang, onAdd, full }: { t: T; lang: string; onAdd: (s: RoutineStep) => void; full: boolean }) {
  const catalogue = useIntentCatalogue(lang);
  const desktops = useDesktops();
  const programs = usePrograms();
  const installed = useInstalled(lang);
  const [kind, setKind] = useState<RoutineStepKind>('open');
  const [value, setValue] = useState('');
  const [playlist, setPlaylist] = useState('');

  const extra = installed.status === 'ready' ? installed.items[0] : undefined;
  const kinds = ROUTINE_STEP_KINDS.filter((k) => k !== 'playlist' || extra?.player === true);

  /** The options of the chosen kind, as `value → step`. */
  const options = useMemo((): Array<{ value: string; label: string; step: RoutineStep }> => {
    switch (kind) {
      case 'desktop': return desktops.status === 'ready'
        ? desktops.items.map((d) => ({ value: d.id, label: d.name, step: { kind: 'desktop', id: d.id, name: d.name } })) : [];
      case 'open': return catalogue.map((e) => ({ value: e.id, label: e.label, step: { kind: 'open', target: e.id, label: e.label } }));
      case 'close': return [
        { value: 'all', label: t('routines.closeAll'), step: { kind: 'close', target: 'all', label: t('routines.closeAll') } },
        ...catalogue.map((e) => ({ value: e.id, label: e.label, step: { kind: 'close' as const, target: e.id, label: e.label } })),
      ];
      case 'board': return (extra?.boards ?? []).map((b) => ({ value: `${b.pluginId}|${b.boardId}`, label: b.label, step: { kind: 'board', pluginId: b.pluginId, boardId: b.boardId, label: b.label } }));
      case 'program': return programs.status === 'ready'
        ? programs.items.map((p) => ({ value: p.id, label: p.name, step: { kind: 'program', appId: p.id, label: p.name } })) : [];
      case 'playlist': return [];
    }
  }, [kind, desktops, catalogue, extra, programs, t]);

  /** 🎭 Three states per list: reading, unreadable, and an empty one said as such. */
  const listState = ((): string | null => {
    const s = kind === 'desktop' ? desktops : kind === 'program' ? programs : kind === 'board' ? installed : null;
    if (!s) return null;
    if (s.status === 'loading') return t('routines.listLoading');
    if (s.status === 'error') return t('routines.listUnreadable');
    return options.length === 0 ? t(`routines.listNone.${kind}`) : null;
  })();

  const chosen = options.find((o) => o.value === value);
  const step: RoutineStep | null = kind === 'playlist'
    ? (playlist.trim() ? { kind: 'playlist', name: playlist.trim() } : null)
    : chosen?.step ?? null;

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      <select aria-label={t('routines.stepKind')} value={kind} onChange={(e) => { setKind(e.target.value as RoutineStepKind); setValue(''); }} style={{ ...planField, flex: '0 0 auto' }}>
        {kinds.map((k) => <option key={k} value={k}>{t(`routines.kind.${k}`)}</option>)}
      </select>
      {kind === 'playlist'
        ? <input aria-label={t('routines.playlistName')} placeholder={t('routines.playlistName')} value={playlist} maxLength={PLAYLIST_NAME_MAX} onChange={(e) => setPlaylist(e.target.value)} style={planField} />
        : listState
          ? <span data-testid="routine-list-state" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{listState}</span>
          : (
            <select aria-label={t('routines.stepTarget')} value={value} onChange={(e) => setValue(e.target.value)} style={planField}>
              <option value="">{t('routines.stepTarget')}</option>
              {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}
      <button type="button" data-testid="routine-add-step" disabled={!step || full} onClick={() => { if (step) { onAdd(step); setValue(''); setPlaylist(''); } }} style={{ ...glassBtn, opacity: step && !full ? 1 : 0.5 }}>
        <Plus size={12} /> {t('routines.addStep')}
      </button>
    </div>
  );
}

/**
 * The file an adopted routine came from (doc 154 §5.2): its name, and what
 * changed since the adoption. « Reprendre » takes the new version's steps; the
 * name, the phrase and the switch stay the person's.
 */
function SourceLine({ r, t, files, onTake }: { r: Routine; t: T; files: RoutineFileEntry[] | null; onTake: (next: Routine) => void }) {
  const [takeFailed, setTakeFailed] = useState(false);
  const source = r.source;
  if (!source) return null;
  const state = files ? fileState(r, files) : null;
  const entry = files?.find((f) => f.file === source.file);
  // 🚨 The new version's steps are SHOWN before « Reprendre »: the click takes what was seen (doc 154 §5.1, §5.2).
  const newSteps = state === 'changed' && entry?.ok ? fileSteps(entry) : null;
  return (
    <div data-testid="routine-source" style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span>{t('routines.source.from', { file: source.file })}</span>
      {state === 'changed' && entry?.ok && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, color: 'var(--accent-warning)' }}>
          <span>{t('routines.source.changed')}</span>
          {newSteps && (
            <ol data-testid="routine-new-steps" style={{ margin: 0, paddingLeft: 18 }}>
              {newSteps.map((s, i) => <li key={i} style={{ color: 'var(--text-secondary)' }}>{stepLabel(s, t)}</li>)}
            </ol>
          )}
          <button
            type="button" data-testid="routine-take-version" style={{ ...glassBtn, alignSelf: 'flex-start' }}
            onClick={() => {
              const next = takeNewVersion(r, entry);
              setTakeFailed(!next);
              if (next) onTake(next);
            }}
          >{t('routines.source.take')}</button>
          {takeFailed && <span role="alert" data-testid="routine-take-failed" style={{ color: 'var(--accent-danger)' }}>{t('routines.source.takeFailed')}</span>}
        </div>
      )}
      {state === 'broken' && entry && !entry.ok && (
        <span data-testid="routine-source-broken" style={{ color: 'var(--accent-danger)' }}>{t('routines.source.broken', { error: entry.error })}</span>
      )}
      {state === 'gone' && <span data-testid="routine-source-gone">{t('routines.source.gone')}</span>}
    </div>
  );
}

/**
 * The files of the folder that no routine came from yet: each readable one
 * with its steps and « Adopter », each unreadable one with its error (what
 * an IDE comes to fix). Adopting makes a routine OFF and without a phrase.
 */
function ProposedFiles({ t, listed, errorText, reload, routines, onAdopt, full }: {
  t: T; listed: Listed<RoutineFolderView>; errorText: string | null; reload: () => void;
  routines: Routine[]; onAdopt: (r: Routine) => void; full: boolean;
}) {
  const adopted = new Set(routines.map((r) => r.source?.file).filter((f): f is string => !!f));
  const view = listed.status === 'ready' ? listed.items[0] : undefined;
  const proposed = (view?.files ?? []).filter((f) => !adopted.has(f.file));
  return (
    <div data-testid="routine-files" style={{ ...panelCard, marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 13 }}>{t('routines.files.title')}</strong>
        <button type="button" data-testid="routine-files-reload" onClick={reload} style={glassBtn}><RefreshCw size={12} /> {t('routines.files.reload')}</button>
      </div>
      <span data-testid="routine-files-hint" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('routines.files.hint', { dir: view?.dir ?? ROUTINES_FOLDER })}</span>
      {listed.status === 'loading' && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('routines.listLoading')}</span>}
      {listed.status === 'error' && <span role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('routines.files.error', { error: errorText ?? '?' })}</span>}
      {listed.status === 'ready' && proposed.length === 0 && <span data-testid="routine-files-none" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('routines.files.none')}</span>}
      {proposed.map((f) => {
        if (!f.ok) {
          return (
            <div key={f.file} data-testid="routine-file-invalid" style={{ fontSize: 11 }}>
              <code>{f.file}</code> <span style={{ color: 'var(--accent-danger)' }}>{f.error}</span>
            </div>
          );
        }
        const steps = fileSteps(f);
        return (
          <div key={f.file} data-testid="routine-file" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span style={{ fontSize: 12, fontWeight: 600 }}>{f.title} <code style={{ fontWeight: 400, color: 'var(--text-muted)' }}>{f.file}</code></span>
            {f.summary && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{f.summary}</span>}
            {steps
              ? <ol style={{ margin: 0, paddingLeft: 18 }}>{steps.map((s, i) => <li key={i} style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{stepLabel(s, t)}</li>)}</ol>
              : <span style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('routines.files.badSteps')}</span>}
            <button
              type="button" data-testid="routine-file-adopt" disabled={!steps || full}
              onClick={() => { const r = adoptFile(f, newRoutineId()); if (r) onAdopt(r); }}
              style={{ ...glassPrimary, alignSelf: 'flex-start', opacity: !steps || full ? 0.5 : 1 }}
            ><FileCheck size={12} /> {t('routines.files.adopt')}</button>
          </div>
        );
      })}
      {view && view.skipped > 0 && <span data-testid="routine-files-skipped" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('routines.files.skipped', { count: view.skipped, max: view.max })}</span>}
    </div>
  );
}

/** One routine: name, phrase, switch, steps, and its two actions. */
function RoutineCard({ r, t, lang, all, files }: { r: Routine; t: T; lang: string; all: Routine[]; files: RoutineFileEntry[] | null }) {
  const commands = useCustomCommands();
  const [name, setName] = useState(r.name);
  const [phrase, setPhrase] = useState(r.phrase);
  const [clash, setClash] = useState<string | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RoutineStart | null>(null);

  useEffect(() => { setName(r.name); setPhrase(r.phrase); }, [r.name, r.phrase]);
  // The delete is armed for a moment only (rule 10: the timer goes with the card).
  useEffect(() => {
    if (!armedDelete) return;
    const id = window.setTimeout(() => setArmedDelete(false), 4_000);
    return () => window.clearTimeout(id);
  }, [armedDelete]);

  const save = (next: Routine | null) => {
    const list = next ? all.map((x) => (x.id === r.id ? next : x)) : all.filter((x) => x.id !== r.id);
    setSaveFailed(!writeRoutines(list));
  };

  const commitName = () => {
    const n = name.trim();
    if (!n) { setName(r.name); return; }
    if (n !== r.name) save({ ...r, name: n });
  };
  const commitPhrase = () => {
    const p = phrase.trim();
    if (p === r.phrase) { setClash(null); return; }
    const owner = phraseOwner(p, commands, all, r.id);
    if (owner) {
      setClash(owner.kind === 'command' ? t('routines.phraseTakenCommand', { label: owner.label }) : t('routines.phraseTakenRoutine', { name: owner.name }));
      return;
    }
    setClash(null);
    save({ ...r, phrase: p });
  };
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= r.steps.length) return;
    const a = r.steps[i];
    const b = r.steps[j];
    if (!a || !b) return;
    const steps = [...r.steps];
    steps[i] = b;
    steps[j] = a;
    save({ ...r, steps });
  };
  const tryIt = async () => {
    setRunning(true);
    setResult(null);
    try {
      setResult(await startRoutine(r.id));
    } catch (err) {
      setResult({ status: 'failed', code: err instanceof Error ? err.message : String(err) });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div data-testid="routine-card" style={{ ...panelCard, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <input aria-label={t('routines.name')} value={name} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => { if (e.key === 'Enter') commitName(); }} style={{ ...planField, fontWeight: 600 }} />
        <button
          type="button" role="switch" aria-checked={r.enabled} data-testid="routine-enabled"
          onClick={() => save({ ...r, enabled: !r.enabled })}
          style={planChip(r.enabled, CHOSEN_GREEN)}
        >{t(r.enabled ? 'routines.enabled' : 'routines.disabled')}</button>
      </div>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('routines.phrase')}</span>
        <input aria-label={t('routines.phrase')} placeholder={t('routines.phrasePlaceholder')} value={phrase} onChange={(e) => setPhrase(e.target.value)} onBlur={commitPhrase} onKeyDown={(e) => { if (e.key === 'Enter') commitPhrase(); }} style={planField} />
      </div>
      {clash && <span role="alert" data-testid="routine-phrase-clash" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{clash}</span>}
      {!foldPhrase(r.phrase) && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('routines.noPhrase')}</span>}
      <SourceLine r={r} t={t} files={files} onTake={save} />

      <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {r.steps.map((s, i) => (
          <li key={i} data-testid="routine-step" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {stepLabel(s, t)}
              <button type="button" aria-label={t('routines.moveUp')} title={t('routines.moveUp')} disabled={i === 0} onClick={() => move(i, -1)} style={planIconBtn}><ArrowUp size={12} /></button>
              <button type="button" aria-label={t('routines.moveDown')} title={t('routines.moveDown')} disabled={i === r.steps.length - 1} onClick={() => move(i, 1)} style={planIconBtn}><ArrowDown size={12} /></button>
              <button type="button" aria-label={t('routines.removeStep')} title={t('routines.removeStep')} onClick={() => save({ ...r, steps: r.steps.filter((_, k) => k !== i) })} style={planIconBtn}><X size={12} /></button>
            </span>
          </li>
        ))}
      </ol>
      {r.steps.length === 0 && <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('routines.noSteps')}</span>}
      <StepAdder t={t} lang={lang} full={r.steps.length >= MAX_STEPS} onAdd={(s) => save({ ...r, steps: [...r.steps, s] })} />

      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" data-testid="routine-try" disabled={running || r.steps.length === 0} onClick={() => void tryIt()} style={{ ...glassPrimary, opacity: running || r.steps.length === 0 ? 0.5 : 1 }}>
          <Play size={12} /> {t('routines.try')}
        </button>
        <button type="button" data-testid="routine-delete" onClick={() => (armedDelete ? save(null) : setArmedDelete(true))} style={glassBtn}>
          <Trash2 size={12} /> {t(armedDelete ? 'routines.deleteConfirm' : 'routines.delete')}
        </button>
      </div>
      {result && (
        <div data-testid="routine-result" style={{ fontSize: 11, color: result.status === 'ran' && result.report.stoppedAt === null ? 'var(--text-secondary)' : 'var(--accent-danger)' }}>
          {startSentence(result, r.name, t)}
          {result.status === 'ran' && result.report.outcomes.map((o) => (
            <div key={o.index} style={{ color: o.ok ? 'var(--text-muted)' : 'var(--accent-danger)' }}>
              {o.ok ? '✓' : '✕'} {o.index + 1}. {stepLabel(o.step, t)}{o.already ? ` · ${t('routines.already')}` : ''}{!o.ok ? ` · ${refusalText(o.code, t, o.detail)}` : ''}
            </div>
          ))}
        </div>
      )}
      {saveFailed && <span role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('routines.saveFailed')}</span>}
    </div>
  );
}

/** The section: the routines, and a button for a new one. */
export default function RoutinesSection({ t, lang }: Props) {
  const routines = useRoutines();
  const [failed, setFailed] = useState(false);
  const { listed, reload, errorText } = useRoutineFiles();
  const files = listed.status === 'ready' ? listed.items[0]?.files ?? [] : null;
  // The examples, once, disabled (the mark is written even when it adds nothing).
  useEffect(() => { seedExampleRoutines(t); }, [t]);

  const add = () => {
    const fresh: Routine = { id: newRoutineId(), name: t('routines.newName'), phrase: '', enabled: true, steps: [], confirmedPrograms: [] };
    setFailed(!writeRoutines([...routines, fresh]));
  };
  const adopt = (r: Routine) => { setFailed(!writeRoutines([...routines, r])); };

  return (
    // The tab is the title (Settings › Commands › Routines): one card per routine, in the page's grid.
    <div data-testid="routines-section" style={{ gridColumn: '1 / -1' }}>
      <div style={settingsCardGrid}>
        {routines.map((r) => <RoutineCard key={r.id} r={r} t={t} lang={lang ?? 'en'} all={routines} files={files} />)}
      </div>
      <button type="button" data-testid="routine-new" disabled={routines.length >= MAX_ROUTINES} onClick={add} style={{ ...glassBtn, marginTop: 12 }}>
        <Plus size={12} /> {t('routines.new')}
      </button>
      {failed && <p role="alert" style={{ fontSize: 11, color: 'var(--accent-danger)' }}>{t('routines.saveFailed')}</p>}
      <ProposedFiles t={t} listed={listed} errorText={errorText} reload={reload} routines={routines} onAdopt={adopt} full={routines.length >= MAX_ROUTINES} />
    </div>
  );
}
