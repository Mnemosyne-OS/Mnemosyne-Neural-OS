// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpineStudio — the taxonomy to the foreground.
 *
 * Reads the governed spine taxonomy (natures → sub-spines) over IPC and lets the
 * user shape it: add sub-spines, recolor, remove user ones. Plus the acronym lens
 * — a living glossary of every acronym defined across memory.
 *
 * Layout (Tony, 2026-10-17: « fais le ménage, minimum de scroll, l'info en
 * premier, panneaux dépliables ») : the topic studio comes first, because it is
 * what a person comes here to do; the taxonomy, the two sorters and the acronym
 * lens are folds, closed by default, mounted only when opened (a closed fold
 * starts no poll and fetches no chunk), their open state remembered per viewer.
 *
 * Three tabs since 2026-10-18 (doc 161 §15: the first screen was unreadable, too much noise):
 * the dashboard first, the board card by card, and Advanced, where the folds
 * live with the studio's rules, history and archived topics. The tab is held
 * HERE, outside the studio's error boundary, so a crash in the board leaves the
 * folds reachable; the studio stays mounted across tabs (it only draws
 * another view), so a correction not yet applied survives a look at the dashboard.
 *
 * All three data states are handled (loading / error / data). Strings via t().
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LayoutDashboard, ListChecks, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { lazyWithRetry } from '../../../lib/lazyWithRetry';
import { useI18n } from '../../../i18n/useI18n';
import { spineDisplayName } from '../../../lib/spineColors';
import { withDeadlineCode } from '../../../lib/ipcTimeout';
import { SettingsPageHeader } from '../SettingsPageHeader';
import { SettingsTabs } from '../SettingsTabs';
import { ErrorBoundary } from '../../ui/ErrorBoundary';
import type { TopicStudioView } from './spine/TopicStudioPanel';
import { OPEN_SETTINGS_EVENT, consumeSettingsDeepLink, peekSettingsDeepLink } from '../../../lib/settingsDeepLink';
import { AcronymLensPanel } from './spine/AcronymLensPanel';
import { RenameField } from './spine/RenameField';
import { takenBy, type NamedTaxon } from './spine/takenName';

type T = (k: string, p?: Record<string, string | number>) => string;

/** How long a « Remove » stays armed, waiting for its second click (the house two-step). */
const ARM_MS = 4000;

/**
 * The code a taxonomy call rejects with when main does not answer in time
 * (rule 9, review F5): said as a sentence, and the card's buttons come back.
 */
const SPINE_TIMEOUT = 'SPINE_TIMEOUT';

// three.js stays out of the boot bundle — only fetched when the user opens 3D.
const Spine3DView = lazyWithRetry(() => import('./Spine3DView'), { name: 'Spine3DView' });
const SpineNocturnalPanel = lazyWithRetry(() => import('./SpineNocturnalPanel'), { name: 'SpineNocturnalPanel' });
const SpineSensePanel = lazyWithRetry(() => import('./SpineSensePanel'), { name: 'SpineSensePanel' });
// The topic studio (doc 161): what a note is ABOUT. Its own boundary — a crash
// in the board must not take the taxonomy above it down.
const TopicStudioPanel = lazyWithRetry(() => import('./spine/TopicStudioPanel'), { name: 'TopicStudioPanel' });

type StudioTab = TopicStudioView;
const STUDIO_TABS: readonly StudioTab[] = ['dashboard', 'board', 'advanced'];
const STUDIO_TAB_ICON: Record<StudioTab, LucideIcon> = { dashboard: LayoutDashboard, board: ListChecks, advanced: SlidersHorizontal };

type Tree = SpineTreeNode[];

export default function SpineStudio() {
  const { t } = useI18n();
  const [tree, setTree] = useState<Tree | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<'2d' | '3d'>('2d');
  const [tab, setTab] = useState<StudioTab>('dashboard');
  // The property offer card opens « sort for me » on its vault (doc 213 §5).
  const [openAuto, setOpenAuto] = useState<{ vaultId: string; at: number } | null>(null);
  useEffect(() => {
    const take = () => {
      const link = peekSettingsDeepLink();
      if (link?.page !== 'spineStudio' || !link.vaultId) return;
      consumeSettingsDeepLink();
      setTab('board');
      setOpenAuto({ vaultId: link.vaultId, at: Date.now() });
    };
    take();
    window.addEventListener(OPEN_SETTINGS_EVENT, take);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, take);
  }, []);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineStudio.tree(), SPINE_TIMEOUT);
      if (res.success && res.data) setTree(res.data);
      else setError(res.error ?? 'error');
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  // 2026-11-14 (SPINE-1): a rename, a removal or an approved proposal made in the
  // folds below changes the topics the studio names. The tick tells the studio to
  // read its page again; the tree alone would leave the dashboard on the old names.
  const [taxonomyTick, setTaxonomyTick] = useState(0);
  const onTaxonomy = useCallback((next: Tree) => {
    setTree(next);
    setTaxonomyTick(x => x + 1);
  }, []);

  // 2026-11-14 (SPINE-8): the night sort's proposals waited in a closed fold, behind
  // the Advanced tab, with nothing saying they were there. Read once here, then
  // kept current by the panel after Approve or Dismiss. Unknown (null) shows nothing.
  const [nightPending, setNightPending] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await withDeadlineCode(window.mnemo.nocturnal.status(), 'NOCTURNAL_TIMEOUT');
        if (!alive) return;
        if (res?.success && res.data) setNightPending(res.data.pending);
        else console.warn('[SpineStudio] night sort status refused:', res?.error);
      } catch (err) {
        console.warn('[SpineStudio] night sort status unreadable:', err);
      }
    })();
    return () => { alive = false; };
  }, []);
  const nightLine = nightPending ? t('spineStudio.nightPending', { n: nightPending }) : undefined;

  // Every name in the taxonomy, natures and sub-spines alike: a rename is checked
  // against all of them, by id and by name (review F3).
  const taxa = useMemo<NamedTaxon[]>(() => (tree ?? []).flatMap(n => [n, ...n.subspines]).map(x => {
    const shown = spineDisplayName(x.id, t, x.label);
    return { id: x.id, label: shown, names: [x.label, shown] };
  }), [tree, t]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await withDeadlineCode(window.mnemo.spineStudio.tree(), SPINE_TIMEOUT);
        if (!alive) return;
        if (res.success && res.data) setTree(res.data);
        else setError(res.error ?? 'error');
      } catch (e) {
        if (alive) setError(String(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  return (
    <div style={{ color: 'var(--text-primary)' }}>
      <SettingsPageHeader
        title={t('spineStudio.title')}
        subtitle={t('spineStudio.subtitle')}
        style={{ marginBottom: '20px' }}
      />

      {/* The tab bar of every settings page (2026-10-23). One panel element:
          the studio draws the view the tab names (it stays mounted across tabs). */}
      <SettingsTabs
        tabs={STUDIO_TABS}
        active={tab}
        onPick={setTab}
        idPrefix="spineStudio"
        label={t('spineTopics.tab.label')}
        tabLabel={id => t(`spineTopics.tab.${id}`)}
        icons={STUDIO_TAB_ICON}
        badges={nightLine ? { advanced: nightLine } : undefined}
      />
      {/* The two tabs not shown get an empty hidden panel, so every tab's
          aria-controls names an element. */}
      {STUDIO_TABS.filter(k => k !== tab).map(k => (
        <div key={k} role="tabpanel" id={`spineStudio-panel-${k}`} aria-labelledby={`spineStudio-tab-${k}`} hidden />
      ))}
      <div role="tabpanel" id={`spineStudio-panel-${tab}`} aria-labelledby={`spineStudio-tab-${tab}`} style={{ marginTop: 16 }}>

      <ErrorBoundary fallbackLabel="TopicStudioPanel" surface="settings:spineStudio:topics">
        <Suspense fallback={null}>
          {/* Creating a topic adds a sub-spine, so the taxonomy fold is stale. */}
          <TopicStudioPanel onTopicsChanged={reload} view={tab} onView={setTab} openAuto={openAuto} taxonomyTick={taxonomyTick} />
        </Suspense>
      </ErrorBoundary>

      {tab === 'advanced' && (<>
      <Fold
        id="taxonomy"
        title={t('spineStudio.fold.taxonomy')}
        meta={tree ? t('spineStudio.fold.natures', { n: tree.length }) : undefined}
      >
      {!loading && !error && tree && tree.length > 0 && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '12px' }}>
          <div style={{ display: 'flex', gap: '2px', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '2px', flexShrink: 0 }}>
            {(['2d', '3d'] as const).map(v => (
              <button key={v} onClick={() => setView(v)} style={{
                ...btnStyle, border: 'none',
                background: view === v ? 'var(--bg-surface-hover)' : 'transparent',
                color: view === v ? 'var(--text-primary)' : 'var(--text-muted)',
              }}>{t(v === '2d' ? 'spineStudio.view2d' : 'spineStudio.view3d')}</button>
            ))}
          </div>
        </div>
      )}

      {loading && <div style={{ color: 'var(--text-muted)' }}>{t('spineStudio.loading')}</div>}

      {!loading && error && (
        <div style={{ color: 'var(--accent-danger-text)' }}>
          {t('spineStudio.error')}{' '}
          <button onClick={reload} style={btnStyle}>{t('spineStudio.retry')}</button>
        </div>
      )}

      {!loading && !error && tree && tree.length === 0 && (
        <div style={{ color: 'var(--text-muted)' }}>{t('spineStudio.empty')}</div>
      )}

      {!loading && !error && tree && tree.length > 0 && view === '2d' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
          {tree.map(nature => (
            <NatureCard key={nature.id} nature={nature} taxa={taxa} onTree={onTaxonomy} t={t} />
          ))}
        </div>
      )}

      {!loading && !error && tree && tree.length > 0 && view === '3d' && (
        <div style={{ border: '1px solid var(--border-subtle)', borderRadius: '12px', overflow: 'hidden', background: 'var(--bg-surface)' }}>
          <Suspense fallback={<div style={{ height: '520px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>{t('spineStudio.loading')}</div>}>
            <Spine3DView tree={tree} />
          </Suspense>
        </div>
      )}

      </Fold>

      <Fold id="sense" title={t('spineStudio.sense.title')}>
        <Suspense fallback={null}>
          {/* A finished sort creates llm sub-spines, so the taxonomy is stale. */}
          <SpineSensePanel onDone={reload} embedded />
        </Suspense>
      </Fold>

      <Fold id="nocturnal" title={t('spineStudio.nocturnal.title')} meta={nightLine}>
        <Suspense fallback={null}>
          <SpineNocturnalPanel onTree={onTaxonomy} onPending={setNightPending} embedded />
        </Suspense>
      </Fold>

      <Fold id="acronyms" title={t('spineStudio.acronymsTitle')}>
        <AcronymLensPanel t={t} />
      </Fold>
      </>)}
      </div>
    </div>
  );
}

// ── Folds ────────────────────────────────────────────────────────────────────

/** Where the open folds are remembered — a per-viewer convenience, never needed. */
const FOLDS_KEY = 'mnemo:spineStudio:openFolds';

function readOpenFolds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(FOLDS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch (err) {
    console.warn('[SpineStudio] open folds not readable, all closed:', err);
    return new Set();
  }
}

function writeOpenFolds(open: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(FOLDS_KEY, JSON.stringify([...open]));
  } catch (err) {
    console.warn('[SpineStudio] open folds not saved:', err);
  }
}

/**
 * One closed-by-default section. Its children mount only while it is open, so a
 * closed fold costs nothing (no poll, no lazy chunk, no WebGL).
 */
function Fold({ id, title, meta, children }: { id: string; title: string; meta?: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => readOpenFolds().has(id));
  const toggle = () => {
    setOpen(o => {
      const next = !o;
      const all = readOpenFolds();
      if (next) all.add(id); else all.delete(id);
      writeOpenFolds(all);
      return next;
    });
  };
  return (
    <section style={{ marginTop: '14px', borderTop: '1px solid var(--border-subtle)' }}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        data-testid={`spine-fold-${id}`}
        style={{
          display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '12px 2px',
          background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', textAlign: 'left',
        }}
      >
        <span aria-hidden style={{ display: 'inline-block', width: '12px', color: 'var(--text-muted)', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>›</span>
        <span style={{ fontSize: '15px', fontWeight: 500 }}>{title}</span>
        {meta && <span style={{ marginLeft: 'auto', fontSize: '12px', color: 'var(--text-muted)' }}>{meta}</span>}
      </button>
      {open && <div style={{ paddingBottom: '8px' }}>{children}</div>}
    </section>
  );
}

// ── Nature card ──────────────────────────────────────────────────────────────

function NatureCard({ nature, taxa, onTree, t }: {
  nature: SpineTreeNode;
  /** Every nature and sub-spine of the taxonomy: a new name is checked against all of them. */
  taxa: readonly NamedTaxon[];
  onTree: (tree: Tree) => void;
  t: T;
}) {
  const [subId, setSubId] = useState('');
  const [subLabel, setSubLabel] = useState('');
  const [busy, setBusy] = useState(false);
  /** The sub-spine whose name is being edited in place (SPINE-1). */
  const [renaming, setRenaming] = useState<string | null>(null);
  /**
   * 2026-11-14 (SPINE-2): « Remove » was a bare × of 11 px that erased at the
   * first click. Now the house two-step: the first click arms the button for
   * ARM_MS and says what the removal does, the second one removes.
   */
  const [armed, setArmed] = useState<string | null>(null);
  const armTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (armTimer.current) clearTimeout(armTimer.current); }, []);
  /** What the last button on this card did NOT do. `spineStudio:*` are
   *  `ipcMain.handle`s: they report a refusal as `{ success: false }` and never
   *  throw, so `if (res.success) …` with no else made Add, × and the colour
   *  swatch into controls that could fail in complete silence — the taxonomy
   *  simply did not change and nothing said why. */
  const [error, setError] = useState<string | null>(null);
  const said = (err: string | undefined): string => err?.trim() || t('common.errNoReason');
  /** A call that threw: a deadline is said as a sentence, anything else as its message. */
  const failed = (err: unknown): void => {
    const message = err instanceof Error ? err.message : String(err);
    setError(message === SPINE_TIMEOUT ? t('spineTopics.err.timeout') : message);
  };

  const addSub = async () => {
    if (!subId.trim() || !subLabel.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineStudio.addSubspine({
        id: subId.trim(), parentId: nature.id, label: subLabel.trim(),
        color: nature.color, origin: 'user',
      }), SPINE_TIMEOUT);
      if (res.success && res.data) { onTree(res.data); setSubId(''); setSubLabel(''); }
      else setError(said(res.error));
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  };

  const removeSub = async (id: string) => {
    setError(null);
    setBusy(true);
    try {
      const res = await withDeadlineCode(window.mnemo.spineStudio.removeSubspine(id), SPINE_TIMEOUT);
      if (res.success && res.data) onTree(res.data);
      else setError(said(res.error));
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  };

  /** First click arms (and re-arms for another row), the second click within ARM_MS removes. */
  const onRemoveClick = (id: string) => {
    if (armTimer.current) clearTimeout(armTimer.current);
    if (armed !== id) {
      setArmed(id);
      armTimer.current = setTimeout(() => setArmed(null), ARM_MS);
      return;
    }
    armTimer.current = null;
    setArmed(null);
    void removeSub(id);
  };

  /**
   * SPINE-1: `spine:studio:setLabel` answers no tree, so the taxonomy is read
   * again for the new name to show (and the studio above re-reads its page).
   *
   * Review F3: only the label changes, the id keeps the first name folded. A
   * name that already belongs to another nature or sub-spine (its id or its
   * name) would give two of the same name in every picker: refused here, said
   * on the card, and the row keeps its name. main refuses it too (NAME_TAKEN,
   * doc 169 §11.7), for a name taken in another window since this one read.
   */
  const rename = async (id: string, label: string) => {
    setRenaming(null);
    setError(null);
    const other = takenBy(label, id, taxa);
    if (other) { setError(t('spineStudio.nameTaken', { name: label, other: other.label })); return; }
    setBusy(true);
    try {
      const res = await withDeadlineCode(window.mnemo.spineStudio.setLabel(id, label), SPINE_TIMEOUT);
      if (res && !res.success && res.error === 'NAME_TAKEN') {
        setError(t('spineStudio.nameTaken', { name: label, other: res.detail ?? '' }));
        return;
      }
      if (!res?.success) { setError(said(res?.error)); return; }
      const next = await withDeadlineCode(window.mnemo.spineStudio.tree(), SPINE_TIMEOUT);
      if (next?.success && next.data) onTree(next.data);
      else setError(said(next?.error));
    } catch (err) {
      failed(err);
    } finally {
      setBusy(false);
    }
  };

  /**
   * Commits a colour, ONCE.
   *
   * Called from the swatch's `onBlur` rather than its `onChange`: a native
   * colour picker fires change continuously while the cursor moves across the
   * gradient, so the old wiring wrote the whole taxonomy to disk on every pixel
   * of a drag. The picker closing is the moment the human chose.
   *
   * The swatch is uncontrolled (`defaultValue`), so a refusal leaves the new
   * colour on screen over a stored colour that never changed — hence the line.
   */
  const recolor = async (id: string, color: string) => {
    setError(null);
    try {
      const res = await withDeadlineCode(window.mnemo.spineStudio.setColor(id, color), SPINE_TIMEOUT);
      if (!res?.success) setError(said(res?.error));
    } catch (err) {
      failed(err);
    }
  };

  return (
    <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '12px', padding: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
        <span style={{ width: '11px', height: '11px', borderRadius: '3px', background: nature.color, flexShrink: 0 }} />
        {/* The taxonomy's own label is the ENGLISH seed default; an llm-created
            sub-spine has no locale key at all, so it rides the fallback. */}
        <span style={{ fontWeight: 500, fontSize: '14px' }}>
          {spineDisplayName(nature.id, t, nature.label)}
        </span>
        <span style={{ marginLeft: 'auto', fontSize: '12px', color: 'var(--text-muted)' }}>
          {nature.subspines.length} {t('spineStudio.subspineCount')}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingLeft: '6px', borderLeft: '2px solid var(--border-subtle)' }}>
        {nature.subspines.map(s => {
          const name = spineDisplayName(s.id, t, s.label);
          const isArmed = armed === s.id;
          return (
            <div key={s.id} data-testid={`subspine-${s.id}`} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--text-secondary)' }}>
                <input
                  type="color" defaultValue={toHex(s.color)}
                  onBlur={e => recolor(s.id, e.target.value)}
                  aria-label={name}
                  style={{ width: '18px', height: '18px', padding: 0, border: 'none', background: 'none', cursor: 'pointer', flexShrink: 0 }}
                />
                {renaming === s.id ? (
                  <RenameField
                    initial={name}
                    label={t('spineStudio.newName')}
                    onSave={label => { void rename(s.id, label); }}
                    onCancel={() => setRenaming(null)}
                    style={inputStyle}
                  />
                ) : (
                  <span
                    title={s.id}
                    style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
                  >{name}</span>
                )}
                {/* A system sub-spine is named by the locales (spine.<ID>): a new
                    label would never show, so it is neither renamed nor removed. */}
                {s.origin === 'system' ? (
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('spineStudio.system')}</span>
                ) : renaming !== s.id && (
                  <>
                    <button type="button" disabled={busy} onClick={() => { setArmed(null); setRenaming(s.id); }} style={btnStyle}>
                      {t('spineStudio.rename')}
                    </button>
                    <button type="button" disabled={busy} onClick={() => onRemoveClick(s.id)} style={isArmed ? armedBtnStyle : btnStyle}>
                      {isArmed ? t('spineStudio.removeConfirm') : t('spineStudio.remove')}
                    </button>
                  </>
                )}
              </div>
              {isArmed && (
                <div role="status" style={{ paddingLeft: '24px', fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  {t('spineStudio.removeAsk', { name })}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', gap: '4px', marginTop: '10px' }}>
        <input value={subId} onChange={e => setSubId(e.target.value)} placeholder={t('spineStudio.idPlaceholder')} style={inputStyle} />
        <input value={subLabel} onChange={e => setSubLabel(e.target.value)} placeholder={t('spineStudio.labelPlaceholder')} style={inputStyle} />
        <button onClick={addSub} disabled={busy} style={btnStyle}>{t('spineStudio.add')}</button>
      </div>

      {error && (
        <div
          data-testid={`nature-error-${nature.id}`}
          style={{ marginTop: '8px', fontSize: '12px', color: 'var(--accent-danger-text)', lineHeight: 1.4 }}
        >
          {error}
        </div>
      )}
    </div>
  );
}

// ── Shared styles ─────────────────────────────────────────────────────────────

const btnStyle: React.CSSProperties = {
  background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-secondary)', borderRadius: '6px', padding: '4px 10px',
  fontSize: '12px', cursor: 'pointer',
};

/** « Remove » once armed: the danger colours say the next click removes. */
const armedBtnStyle: React.CSSProperties = {
  ...btnStyle,
  background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-text)', color: 'var(--accent-danger-text)',
};

const inputStyle: React.CSSProperties = {
  flex: 1, minWidth: 0, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)',
  color: 'var(--text-primary)', borderRadius: '6px', padding: '4px 8px', fontSize: '12px',
};

/** Coerces any stored color to a #rrggbb value the native color input accepts. */
function toHex(color: string): string {
  return /^#[0-9a-f]{6}$/i.test(color) ? color : '#546e7a';
}
