// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * TemplateLibrary — ready-made dashboards placed without an agent (doc 130
 * lot 5), and the ones the human saved (doc 131 lot 2). Opened from the
 * plane's right-click menu.
 *
 * FOLDER FIRST (field, 28/09: « pas buvable » — template, then folder, then
 * columns, and the default folder was empty so it ended on « Place 0 »):
 *   1. the folders already declared for memory, each with its sub-folders, as
 *      cards that say how many lines they hold — an empty one is shown EMPTY,
 *      never offered as a dead end;
 *   2. the dashboards that FIT that folder, columns already guessed, one press
 *      to place; the ones that do not fit are listed apart with what they
 *      lack; « Adjust the columns » is folded away for whoever wants it.
 *
 * 🎭 A role nobody could match stays empty, never « the first column »: a
 * required one keeps the dashboard out of the fitting list, an optional one
 * drops the widgets that need it and the card says how many.
 * 🚨 « Place » goes through main (`dataWidget:placeSpecs`): the same checks as an
 * agent's proposal and the license verdict at creation. The renderer never
 * places a spec main did not return.
 *
 * Escape and Cancel close it; a press outside does not (LinkDialog's rule).
 *
 * @module widgets/dataWidget/TemplateLibrary
 */
import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { LayoutDashboard } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { openDataWidgets } from '../../../lib/dataWidgetDeepLink';
import { TEMPLATES, guessMapping, instantiate, type DataTemplate, type FieldInfo, type Instantiated, type RoleMapping } from '../../../../../shared/widgets/dataWidget/dataWidgetTemplates';
import { deleteUserTemplate, toDataTemplate, useUserTemplates } from '../../../lib/userTemplates';
import { withDeadlineCode } from '../../../lib/ipcTimeout';

/** One card of the library: a shipped template (titles are locale keys) or one the human saved (titles are theirs). */
interface Entry {
  template: DataTemplate;
  name: string;
  desc: string;
  title: (key: string) => string;
  roleLabel: (id: string) => string;
  mine: boolean;
}

type Source = { root: string; sub?: string };
type FolderState = { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'data'; rows: number; fields: FieldInfo[] };
interface Folder { key: string; source: Source; label: string; state: FolderState }
type Load<T> = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error'; error: string } | { kind: 'data'; data: T };
/** One dashboard tried on the chosen folder: the columns it guessed and what it would place. */
type Tried = { entry: Entry; guess: RoleMapping; plan: Instantiated };

/** Rule 9: main has its own 15 s; this covers a bridge that never answers. */
const BRIDGE_DEADLINE_MS = 20_000;
/** Sub-folders read per watched folder: a chooser, not a file manager. */
const MAX_SUBFOLDERS_READ = 24;

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const keyOf = (s: Source): string => `${s.root}\u0000${s.sub ?? ''}`;
const lastPart = (p: string): string => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

const button = (primary = false): React.CSSProperties => ({
  padding: '6px 12px', borderRadius: 7, fontSize: 12, cursor: 'pointer',
  border: primary ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
  background: primary ? 'var(--accent)' : 'transparent',
  color: primary ? 'var(--text-on-accent, var(--text-primary))' : 'var(--text-secondary)',
});
const card = (selected: boolean, dim = false): React.CSSProperties => ({
  textAlign: 'left', padding: '8px 10px', borderRadius: 9, cursor: dim ? 'default' : 'pointer', width: '100%',
  border: selected ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
  background: selected ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : 'transparent',
  opacity: dim ? 0.55 : 1,
});

export default function TemplateLibrary({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const saved = useUserTemplates();
  const entries = useMemo<Entry[]>(() => [
    ...saved.map((u) => {
      const d = toDataTemplate(u);
      return { template: d.template, name: u.name, desc: t('dataWidget.lib.mine'), title: d.title, roleLabel: d.roleLabel, mine: true };
    }),
    ...TEMPLATES.map((tp) => ({
      template: tp, name: t(`dataWidget.tpl.${tp.id}.name`), desc: t(`dataWidget.tpl.${tp.id}.desc`),
      title: (k: string) => t(k), roleLabel: (id: string) => t(`dataWidget.role.${id}`), mine: false,
    })),
  ], [saved, t]);

  const [roots, setRoots] = useState<Load<string[]>>({ kind: 'loading' });
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folderKey, setFolderKey] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [mapping, setMapping] = useState<RoleMapping>({});
  const [adjust, setAdjust] = useState(false);
  const [showUnfit, setShowUnfit] = useState(false);
  const [showOthers, setShowOthers] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [placing, setPlacing] = useState<Load<null>>({ kind: 'idle' });
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  // Every declared folder and its sub-folders, each read once for its line count.
  useEffect(function readFolders() {
    const setFolder = (key: string, state: FolderState) =>
      setFolders((fs) => fs.map((f) => (f.key === key ? { ...f, state } : f)));
    const read = (source: Source) => {
      withDeadlineCode(window.mnemo.dataWidget.inspect(source), 'BRIDGE_TIMEOUT', BRIDGE_DEADLINE_MS).then((r) => {
        if (!alive.current) return;
        if (!r.success) { setFolder(keyOf(source), { kind: 'error', error: r.error }); return; }
        if (!('fields' in r.data)) { setFolder(keyOf(source), { kind: 'error', error: 'UNEXPECTED_ANSWER' }); return; }
        const d = r.data;
        setFolder(keyOf(source), { kind: 'data', rows: d.rows, fields: d.fields });
        if (!source.sub) {
          const subs = d.subfolders.slice(0, MAX_SUBFOLDERS_READ).map((sub) => ({ root: source.root, sub }));
          setFolders((fs) => [...fs, ...subs.filter((s) => !fs.some((f) => f.key === keyOf(s)))
            .map((s) => ({ key: keyOf(s), source: s, label: s.sub, state: { kind: 'loading' } as FolderState }))]);
          subs.forEach(read);
        }
      }, (err: unknown) => { if (alive.current) setFolder(keyOf(source), { kind: 'error', error: errText(err) }); });
    };
    withDeadlineCode(window.mnemo.dataWidget.inspect({}), 'BRIDGE_TIMEOUT', BRIDGE_DEADLINE_MS).then((r) => {
      if (!alive.current) return;
      if (!r.success) { setRoots({ kind: 'error', error: r.error }); return; }
      if (!('roots' in r.data)) { setRoots({ kind: 'error', error: 'UNEXPECTED_ANSWER' }); return; }
      const list = r.data.roots;
      setRoots({ kind: 'data', data: list });
      setFolders(list.map((root) => ({ key: keyOf({ root }), source: { root }, label: lastPart(root), state: { kind: 'loading' } })));
      list.forEach((root) => read({ root }));
    }, (err: unknown) => { if (alive.current) setRoots({ kind: 'error', error: errText(err) }); });
  }, []);

  // How many dashboards find their columns in each folder that was read. A
  // folder where none does is not where a dashboard goes (field, 28/09: forty
  // folders of notes and images drowned the six that hold sales).
  const fitCount = useMemo(function countFits() {
    const out = new Map<string, number>();
    for (const f of folders) {
      if (f.state.kind !== 'data' || f.state.rows === 0) continue;
      const fs = f.state.fields;
      out.set(f.key, entries.filter((e) => {
        const p = instantiate(e.template, f.source, guessMapping(e.template, fs), e.title);
        return p.missing.length === 0 && p.specs.length > 0;
      }).length);
    }
    return out;
  }, [folders, entries]);
  const { fitting, others, stillReading, unusable } = groupFolders(folders, fitCount);
  const folder = folders.find((f) => f.key === folderKey) ?? null;
  const fields = folder?.state.kind === 'data' ? folder.state.fields : null;

  // Every dashboard, tried on this folder with its columns guessed.
  const tried = useMemo(() => {
    if (!folder || !fields) return [];
    return entries.map((e) => {
      const guess = guessMapping(e.template, fields);
      return { entry: e, guess, plan: instantiate(e.template, folder.source, guess, e.title) };
    });
  }, [entries, folder, fields]);
  const fit = tried.filter((x) => x.plan.missing.length === 0 && x.plan.specs.length > 0);
  const unfit = tried.filter((x) => !fit.includes(x));

  const chosen = tried.find((x) => x.entry.template.id === templateId) ?? null;
  const plan: Instantiated | null = chosen && folder ? instantiate(chosen.entry.template, folder.source, mapping, chosen.entry.title) : null;

  const pickFolder = (f: Folder) => {
    setFolderKey(f.key); setTemplateId(null); setAdjust(false); setShowUnfit(false); setPlacing({ kind: 'idle' });
  };
  const pickTemplate = (id: string, guess: RoleMapping) => {
    setTemplateId(id); setMapping(guess); setPlacing({ kind: 'idle' }); setConfirmDelete(null);
  };

  const place = () => {
    if (!plan || plan.specs.length === 0 || plan.missing.length > 0) return;
    setPlacing({ kind: 'loading' });
    withDeadlineCode(window.mnemo.dataWidget.placeSpecs(plan.specs), 'BRIDGE_TIMEOUT', BRIDGE_DEADLINE_MS).then((r) => {
      if (!alive.current) return;
      if (!r.success) { setPlacing({ kind: 'error', error: r.error }); return; }
      openDataWidgets(r.data.specs);
      onClose();
    }, (err: unknown) => { if (alive.current) setPlacing({ kind: 'error', error: errText(err) }); });
  };

  const errorLine = (e: string) => (
    <div role="alert" style={{ fontSize: 12, color: 'var(--accent-danger)' }}>
      {t('dataWidget.lib.failed')} <code style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{e}</code>
    </div>
  );
  const heading = (label: string) => (
    <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6, color: 'var(--text-muted)', margin: '12px 0 6px' }}>{label}</div>
  );
  const deleteButton = (e: Entry) => (!e.mine ? null : confirmDelete === e.template.id ? (
    <button type="button" style={{ fontSize: 10, padding: '2px 6px', borderRadius: 6, border: '1px solid var(--accent-danger)', background: 'var(--bg-panel)', color: 'var(--accent-danger)', cursor: 'pointer' }}
      onClick={() => {
        if (!deleteUserTemplate(e.template.id)) { setPlacing({ kind: 'error', error: 'WRITE_FAILED' }); return; }
        if (templateId === e.template.id) setTemplateId(null);
        setConfirmDelete(null);
      }}>
      {t('dataWidget.lib.deleteConfirm')}
    </button>
  ) : (
    <button type="button" aria-label={t('dataWidget.lib.delete', { name: e.name })} title={t('dataWidget.lib.delete', { name: e.name })}
      style={{ fontSize: 12, lineHeight: 1, padding: '2px 5px', border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer' }}
      onClick={() => setConfirmDelete(e.template.id)}>×</button>
  ));
  const guessedLine = (e: Entry, m: RoleMapping) => e.template.roles
    .filter((r) => m[r.id]).map((r) => t('dataWidget.lib.guessed', { role: e.roleLabel(r.id), column: m[r.id] as string })).join(' · ');

  return createPortal(
    <div style={{
      position: 'fixed', inset: 0, zIndex: 12_100, display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'color-mix(in srgb, var(--bg-void) 42%, transparent)',
    }}>
      <div role="dialog" aria-modal="true" aria-label={t('dataWidget.lib.title')} style={{
        width: 'min(620px, calc(100vw - 32px))', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto',
        padding: 18, borderRadius: 14, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', boxShadow: 'var(--shadow-widget)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <LayoutDashboard size={15} strokeWidth={1.8} style={{ color: 'var(--text-secondary)' }} />
          <span style={{ fontSize: 13.5, color: 'var(--text-primary)' }}>{t('dataWidget.lib.title')}</span>
        </div>

        {!folder && (
          <LibraryFolders errorLine={errorLine} fitCount={fitCount} fitting={fitting} heading={heading} others={others} pickFolder={pickFolder} roots={roots} setShowOthers={setShowOthers} showOthers={showOthers} stillReading={stillReading} t={t} unusable={unusable} />
        )}

        {folder && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
              <button type="button" style={button()} onClick={() => { setFolderKey(null); setTemplateId(null); }}>{t('dataWidget.lib.back')}</button>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                📁 {folder.label} · {t('dataWidget.lib.lines', { count: String(folder.state.kind === 'data' ? folder.state.rows : 0) })}
              </span>
            </div>

            {heading(t('dataWidget.lib.fits'))}
            {fit.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('dataWidget.lib.noFit')}</div>}
            <LibraryFit deleteButton={deleteButton} fit={fit} guessedLine={guessedLine} pickTemplate={pickTemplate} t={t} templateId={templateId} />

            {chosen && plan && (
              <LibraryAdjust adjust={adjust} chosen={chosen} fields={fields} mapping={mapping} plan={plan} setAdjust={setAdjust} setMapping={setMapping} t={t} />
            )}

            {unfit.length > 0 && (
              <LibraryUnfit deleteButton={deleteButton} setShowUnfit={setShowUnfit} showUnfit={showUnfit} t={t} unfit={unfit} />
            )}
          </>
        )}

        {placing.kind === 'error' && <div style={{ marginTop: 8 }}>{errorLine(placing.error)}</div>}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button type="button" style={button()} onClick={onClose}>{t('dataWidget.lib.cancel')}</button>
          {folder && (
            <button type="button" style={button(true)}
              disabled={!plan || plan.specs.length === 0 || plan.missing.length > 0 || placing.kind === 'loading'}
              onClick={place}>
              {placing.kind === 'loading' ? t('dataWidget.loading')
                : plan ? t('dataWidget.lib.place', { count: String(plan.specs.length) }) : t('dataWidget.lib.pickOne')}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * The folders sorted for step one: those that fit a dashboard, most fits
 * first, then most lines; those that hold lines but fit none; how many are
 * still being read; and those that cannot be used (unreadable or empty).
 */
function groupFolders(folders: Folder[], fitCount: Map<string, number>) {
  const fitting = folders.filter((f) => (fitCount.get(f.key) ?? 0) > 0)
    .sort((a, b) => ((fitCount.get(b.key) ?? 0) - (fitCount.get(a.key) ?? 0))
      || ((b.state.kind === 'data' ? b.state.rows : 0) - (a.state.kind === 'data' ? a.state.rows : 0)));
  const others = folders.filter((f) => f.state.kind === 'data' && f.state.rows > 0 && !fitCount.get(f.key));
  const stillReading = folders.filter((f) => f.state.kind === 'loading').length;
  const unusable = folders.filter((f) => f.state.kind === 'error' || (f.state.kind === 'data' && f.state.rows === 0));
  return { fitting, others, stillReading, unusable };
}

/** Step one: the folders that fit a dashboard, the ones that fit none, and the ones that cannot be used. */
function LibraryFolders({ errorLine, fitCount, fitting, heading, others, pickFolder, roots, setShowOthers, showOthers, stillReading, t, unusable }: {
  errorLine: (e: string) => ReactNode;
  fitCount: Map<string, number>;
  fitting: Folder[];
  heading: (label: string) => ReactNode;
  others: Folder[];
  pickFolder: (f: Folder) => void;
  roots: Load<string[]>;
  setShowOthers: Dispatch<SetStateAction<boolean>>;
  showOthers: boolean;
  stillReading: number;
  t: ReturnType<typeof useI18n>['t'];
  unusable: Folder[];
}) {
  return (
    <>
      {heading(t('dataWidget.lib.whichFolder'))}
      {roots.kind === 'loading' && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('dataWidget.loading')}</div>}
      {roots.kind === 'error' && errorLine(roots.error)}
      {roots.kind === 'data' && roots.data.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('dataWidget.lib.noFolder')}</div>}
      {roots.kind === 'data' && stillReading === 0 && fitting.length === 0 && roots.data.length > 0 && (
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('dataWidget.lib.noDataFolder')}</div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {fitting.map((f) => (
          <button key={f.key} type="button" data-testid="lib-folder" onClick={() => pickFolder(f)} title={f.source.sub ? `${f.source.root} › ${f.source.sub}` : f.source.root}
            style={{ ...card(false), display: 'flex', alignItems: 'baseline', gap: 8, padding: '7px 10px' }}>
            <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>📁 {f.label}</span>
            {f.source.sub && <span style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lastPart(f.source.root)}</span>}
            <span style={{ flex: 1 }} />
            <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{t('dataWidget.lib.lines', { count: String(f.state.kind === 'data' ? f.state.rows : 0) })}</span>
            <span style={{ fontSize: 11, color: 'var(--accent)', whiteSpace: 'nowrap' }}>{t('dataWidget.lib.fitCount', { count: String(fitCount.get(f.key) ?? 0) })}</span>
          </button>
        ))}
      </div>
      <div style={{ marginTop: 10, fontSize: 11, color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: 4 }}>
        {stillReading > 0 && <span>{t('dataWidget.lib.reading', { count: String(stillReading) })}</span>}
        {others.length > 0 && (
          <div>
            <button type="button" aria-expanded={showOthers} onClick={() => setShowOthers((s) => !s)} style={{ ...button(), padding: '3px 8px', fontSize: 11 }}>
              {showOthers ? '▾' : '▸'} {t('dataWidget.lib.others', { count: String(others.length) })}
            </button>
            {showOthers && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                {others.map((f) => (
                  <button key={f.key} type="button" data-testid="lib-folder" onClick={() => pickFolder(f)} title={f.source.sub ? `${f.source.root} › ${f.source.sub}` : f.source.root}
                    style={{ ...button(), padding: '3px 8px', fontSize: 11 }}>
                    📁 {f.label} · {t('dataWidget.lib.lines', { count: String(f.state.kind === 'data' ? f.state.rows : 0) })}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {unusable.length > 0 && (
          <span title={unusable.map((f) => `${f.label}: ${f.state.kind === 'error' ? f.state.error.split(':')[0] : t('dataWidget.lib.empty')}`).join('\n')}>
            {t('dataWidget.lib.unusable', { count: String(unusable.length) })}
          </span>
        )}
      </div>
    </>
  );
}

/** Step two: the dashboards that fit the chosen folder, each with the columns it guessed. */
function LibraryFit({ deleteButton, fit, guessedLine, pickTemplate, t, templateId }: {
  deleteButton: (e: Entry) => ReactNode;
  fit: Tried[];
  guessedLine: (e: Entry, m: RoleMapping) => string;
  pickTemplate: (id: string, guess: RoleMapping) => void;
  t: ReturnType<typeof useI18n>['t'];
  templateId: string | null;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {fit.map(({ entry: e, guess, plan: p }) => (
        <div key={e.template.id} style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
          <button type="button" aria-pressed={templateId === e.template.id} onClick={() => pickTemplate(e.template.id, guess)} style={card(templateId === e.template.id)}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{e.template.icon} {e.name}</span>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                {t('dataWidget.lib.widgets', { count: String(p.specs.length) })}
              </span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>{guessedLine(e, guess)}</div>
          </button>
          {deleteButton(e)}
        </div>
      ))}
    </div>
  );
}

/** The chosen dashboard: its columns folded away for whoever wants to adjust them, and what it will place. */
function LibraryAdjust({ adjust, chosen, fields, mapping, plan, setAdjust, setMapping, t }: {
  adjust: boolean;
  chosen: Tried;
  fields: FieldInfo[] | null;
  mapping: RoleMapping;
  plan: Instantiated;
  setAdjust: Dispatch<SetStateAction<boolean>>;
  setMapping: Dispatch<SetStateAction<RoleMapping>>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  return (
    <div style={{ marginTop: 10 }}>
      <button type="button" aria-expanded={adjust} onClick={() => setAdjust((a) => !a)}
        style={{ ...button(), padding: '3px 8px', fontSize: 11 }}>
        {adjust ? '▾' : '▸'} {t('dataWidget.lib.adjust')}
      </button>
      {adjust && fields && (
        <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 10px', alignItems: 'center', marginTop: 8 }}>
          {chosen.entry.template.roles.map((role) => (
            <label key={role.id} style={{ display: 'contents' }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{chosen.entry.roleLabel(role.id)}{role.required ? ' *' : ''}</span>
              <select value={mapping[role.id] ?? ''} aria-label={chosen.entry.roleLabel(role.id)}
                onChange={(ev) => setMapping((m) => ({ ...m, [role.id]: ev.target.value || null }))}
                style={{ padding: 5, fontSize: 12, background: 'var(--bg-surface)', color: 'var(--text-primary)', border: `1px solid ${role.required && !mapping[role.id] ? 'var(--accent-danger)' : 'var(--border-subtle)'}`, borderRadius: 6 }}>
                <option value="">{t('dataWidget.lib.none')}</option>
                {fields.map((f) => <option key={f.name} value={f.name}>{f.name}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}
      <div style={{ marginTop: 8, fontSize: 12, color: plan.missing.length ? 'var(--accent-danger)' : 'var(--text-secondary)' }}>
        {plan.missing.length > 0
          ? t('dataWidget.lib.missing', { roles: plan.missing.map((r) => chosen.entry.roleLabel(r)).join(', ') })
          : t('dataWidget.lib.plan', { count: String(plan.specs.length) })}
        {plan.skipped.length > 0 && plan.missing.length === 0 && (
          <span style={{ color: 'var(--text-muted)' }}> · {t('dataWidget.lib.skipped', { count: String(plan.skipped.length) })}</span>
        )}
      </div>
    </div>
  );
}

/** The dashboards that do not fit the folder, folded, each with what it lacks. */
function LibraryUnfit({ deleteButton, setShowUnfit, showUnfit, t, unfit }: {
  deleteButton: (e: Entry) => ReactNode;
  setShowUnfit: Dispatch<SetStateAction<boolean>>;
  showUnfit: boolean;
  t: ReturnType<typeof useI18n>['t'];
  unfit: Tried[];
}) {
  return (
    <div style={{ marginTop: 12 }}>
      <button type="button" aria-expanded={showUnfit} onClick={() => setShowUnfit((s) => !s)}
        style={{ ...button(), padding: '3px 8px', fontSize: 11 }}>
        {showUnfit ? '▾' : '▸'} {t('dataWidget.lib.unfit', { count: String(unfit.length) })}
      </button>
      {showUnfit && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
          {unfit.map(({ entry: e, plan: p }) => (
            <div key={e.template.id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
              <span>{e.template.icon} {e.name}</span>
              <span style={{ flex: 1 }}>· {p.missing.length
                ? t('dataWidget.lib.lacks', { roles: p.missing.map((r) => e.roleLabel(r)).join(', ') })
                : t('dataWidget.lib.nothingDrawable')}</span>
              {deleteButton(e)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
