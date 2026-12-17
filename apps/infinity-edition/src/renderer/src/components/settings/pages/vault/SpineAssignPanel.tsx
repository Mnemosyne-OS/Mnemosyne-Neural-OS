// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SpineAssignPanel — assign spines to memory that is already indexed.
 *
 * The alternative it replaces was a full rescan: purge the vault and re-ingest
 * everything, which is expensive and impossible for chronicles no pipeline can
 * rebuild. Every chronicle already carries its embedding, so this asks the
 * engine to sort them instead — geometry over what is already there.
 *
 * The screen is built around one promise: nothing moves until you have seen the
 * numbers, and anything that moved can be put back.
 *
 * @module components/settings/pages/vault/SpineAssignPanel
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useI18n } from '../../../../i18n/useI18n';
import { getSpineColor, spineDisplayName } from '../../../../lib/spineColors';
import { card } from './vaultTypes';

interface SpineRow {
  id: string;
  label: string;
  description: string | null;
  count: number;
}

interface Preview {
  moved: number;
  uncertain: number;
  alreadyBest: number;
  otherSpace: number;
  /** Would have moved, left on the topic the person declared (doc 161 §13). */
  declared: number;
  examined: number;
  prototypeCount: number;
  descriptionsSkipped: number;
  byTarget: Record<string, number>;
}

interface SpineAssignPanelProps {
  vault: { id: string; absolutePath: string };
  /** Narrow host (the Pad's 320px slide-over): stack each row instead of a grid. */
  dense?: boolean;
}

type Translate = ReturnType<typeof useI18n>['t'];

/** Everything the blocks of the panel read. */
interface SpineView {
  t: Translate;
  dense: boolean;
  open: boolean;
  setOpen: (f: (o: boolean) => boolean) => void;
  runs: Array<{ runId: string; moves: number; at: string }>;
  drafts: Record<string, string>;
  setDrafts: (f: (d: Record<string, string>) => Record<string, string>) => void;
  saveDescription: (spineId: string) => Promise<void>;
  preview: Preview | null;
  setPreview: (p: Preview | null) => void;
  busy: boolean;
  apply: () => Promise<void>;
  runPreview: () => Promise<void>;
  undo: (runId: string) => Promise<void>;
}

/** The disclosure button, with the count of runs that can be undone. */
function panelHeader(view: SpineView): React.JSX.Element {
  const { t, open, setOpen, runs } = view;
  return (
    <button
      onClick={() => setOpen(o => !o)}
      style={{
        display: 'flex', alignItems: 'center', gap: '8px', width: '100%',
        background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left',
      }}
    >
      <span style={{
        display: 'inline-block', fontSize: '9px', color: 'var(--text-muted)',
        transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 150ms',
      }}>▸</span>
      <span style={{
        flex: 1, fontSize: '11px', color: 'var(--text-muted)',
        letterSpacing: '0.12em', textTransform: 'uppercase',
      }}>
        {t('spineAssign.title')}
      </span>
      {runs.length > 0 && (
        <span style={{ fontSize: '9px', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
          {t('spineAssign.undoable').replace('{count}', String(runs.length))}
        </span>
      )}
    </button>
  );
}

/** One spine: its colour, its name, its count and its description field. */
function spineRow(s: SpineRow, view: SpineView): React.JSX.Element {
  const { t, dense, drafts, setDrafts, saveDescription } = view;
  return (
    <div key={s.id} style={{
      display: 'flex',
      // Narrow host: the id + count row keeps its line and the input drops
      // below it. Side by side in 320px it collapsed to ~60px — a field
      // you could not read your own sentence in.
      flexDirection: dense ? 'column' : 'row',
      alignItems: dense ? 'stretch' : 'center',
      gap: dense ? '5px' : '8px',
      padding: '6px 8px', borderRadius: '7px', background: 'var(--bg-void)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
        <span style={{
          width: '6px', height: '6px', borderRadius: '50%', flexShrink: 0,
          background: getSpineColor(s.id),
        }} />
        {/* The localized name, with the raw id kept in the tooltip:
            the id is the technical handle, but a row reading
            "COMMITMENT" in a French install is not a name. */}
        <span style={{
          width: dense ? undefined : '132px', flex: dense ? 1 : undefined,
          flexShrink: 0, fontSize: '10.5px',
          color: 'var(--text-secondary)', overflow: 'hidden',
          textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }} title={s.id}>{spineDisplayName(s.id, t, s.label)}</span>
        <span style={{
          width: '38px', flexShrink: 0, fontSize: '9.5px', color: 'var(--text-muted)',
          fontVariantNumeric: 'tabular-nums', textAlign: 'right',
        }}>{s.count}</span>
      </div>
      <input
        value={drafts[s.id] ?? ''}
        onChange={e => setDrafts(d => ({ ...d, [s.id]: e.target.value }))}
        onBlur={() => { if ((drafts[s.id] ?? '') !== (s.description ?? '')) saveDescription(s.id); }}
        placeholder={t('spineAssign.describePlaceholder')}
        style={{
          flex: dense ? undefined : 1, minWidth: 0, background: 'var(--bg-surface)',
          border: '1px solid var(--border-subtle)', borderRadius: '6px',
          padding: '5px 8px', color: 'var(--text-primary)', fontSize: '11px', outline: 'none',
        }}
      />
    </div>
  );
}

/** The numbers before anything moves. */
function previewBlock(preview: Preview, t: Translate): React.JSX.Element {
  return (
    <div style={{
      padding: '9px 11px', borderRadius: '8px', fontSize: '11px', lineHeight: 1.6,
      background: 'var(--accent-danger-bg, rgba(220,80,80,0.08))',
      border: '1px solid var(--accent-danger-border, rgba(220,80,80,0.25))',
      color: 'var(--text-secondary)',
    }}>
      <div>
        {t('spineAssign.preview')
          .replace('{moved}', String(preview.moved))
          .replace('{examined}', String(preview.examined))
          .replace('{uncertain}', String(preview.uncertain))}
      </div>
      {Object.keys(preview.byTarget).length > 0 && (
        <div style={{ marginTop: '4px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {Object.entries(preview.byTarget).map(([spine, n]) => (
            <span key={spine} style={{
              fontSize: '10px', padding: '1px 7px', borderRadius: '8px',
              background: `${getSpineColor(spine)}20`,
              border: `1px solid ${getSpineColor(spine)}`,
              color: getSpineColor(spine), fontVariantNumeric: 'tabular-nums',
            }} title={spine}>{spineDisplayName(spine, t)} +{n}</span>
          ))}
        </div>
      )}
      {/* "0 moved" alone leaves the human between two opposite readings:
          nothing matched, or everything already fits. Say which. */}
      {preview.alreadyBest > 0 && (
        <div style={{ marginTop: '4px', fontSize: '10px', color: 'var(--text-muted)' }}>
          {t('spineAssign.alreadyBest').replace('{count}', String(preview.alreadyBest))}
        </div>
      )}
      {/* An absence has to be visible, and correctly explained. */}
      {preview.otherSpace > 0 && (
        <div style={{ marginTop: '4px', fontSize: '10px', color: 'var(--text-muted)' }}>
          {t('spineAssign.otherSpace').replace('{count}', String(preview.otherSpace))}
        </div>
      )}
      {/* Never a silent skip: a note the person filed stays filed, and says so. */}
      {preview.declared > 0 && (
        <div style={{ marginTop: '4px', fontSize: '10px', color: 'var(--text-muted)' }}>
          {t('spineAssign.declared').replace('{count}', String(preview.declared))}
        </div>
      )}
      {preview.descriptionsSkipped > 0 && (
        <div style={{ marginTop: '2px', fontSize: '10px', color: 'var(--text-muted)' }}>
          {t('spineAssign.descriptionsSkipped').replace('{count}', String(preview.descriptionsSkipped))}
        </div>
      )}
    </div>
  );
}

/** The line saying how the last action went. */
function messageLine(msg: { ok: boolean; text: string }): React.JSX.Element {
  return (
    <div style={{
      padding: '6px 10px', borderRadius: '7px', fontSize: '11px',
      background: msg.ok ? 'var(--accent-success-bg)' : 'var(--accent-danger-bg, rgba(220,80,80,0.08))',
      border: `1px solid ${msg.ok ? 'var(--accent-success-border)' : 'var(--accent-danger-border, rgba(220,80,80,0.25))'}`,
      color: msg.ok ? 'var(--accent-success-text)' : 'var(--accent-danger-text, hsla(0,70%,68%,1))',
    }}>{msg.text}</div>
  );
}

/** Preview or apply, cancel, and one undo button per run. */
function actionRow(view: SpineView): React.JSX.Element {
  const { t, runs, preview, setPreview, busy, apply, runPreview, undo } = view;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
      <button
        onClick={preview ? apply : runPreview}
        disabled={busy}
        style={{
          padding: '6px 14px', borderRadius: '8px', cursor: busy ? 'wait' : 'pointer',
          fontSize: '12px', fontWeight: 500,
          display: 'inline-flex', alignItems: 'center', gap: '6px',
          background: preview
            ? 'var(--accent-danger-bg, rgba(220,80,80,0.12))'
            : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 14%, transparent)',
          border: `1px solid ${preview
            ? 'var(--accent-danger-border, rgba(220,80,80,0.4))'
            : 'color-mix(in srgb, var(--accent-violet, #7c4dff) 40%, transparent)'}`,
          color: preview ? 'var(--accent-danger-text, hsla(0,70%,68%,1))' : 'var(--accent-violet, #7c4dff)',
        }}
      >
        {busy && <Loader2 size={12} className="mnemo-spin" />}
        {preview
          ? t('spineAssign.applyBtn').replace('{count}', String(preview.moved))
          : t('spineAssign.previewBtn')}
      </button>
      {preview && (
        <button
          onClick={() => setPreview(null)}
          style={{
            padding: '6px 12px', borderRadius: '8px', cursor: 'pointer', fontSize: '11.5px',
            background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)',
          }}
        >{t('vaultManager.rebuildCancel')}</button>
      )}
      <span style={{ flex: 1 }} />
      {runs.map(r => (
        <button
          key={r.runId}
          onClick={() => undo(r.runId)}
          disabled={busy}
          title={new Date(`${r.at}Z`).toLocaleString()}
          style={{
            padding: '5px 11px', borderRadius: '8px', cursor: busy ? 'wait' : 'pointer', fontSize: '11px',
            background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          ↺ {t('spineAssign.undoBtn').replace('{count}', String(r.moves))}
        </button>
      ))}
    </div>
  );
}


/**
 * Renders the spine-assignment console for one vault.
 */
export function SpineAssignPanel({ vault, dense = false }: SpineAssignPanelProps) {
  const { t } = useI18n();
  const [spines, setSpines] = useState<SpineRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [runs, setRuns] = useState<Array<{ runId: string; moves: number; at: string }>>([]);
  const [open, setOpen] = useState(false);
  /** The full taxonomy is ~40 rows, nearly all empty — hidden until asked for. */
  const [showAll, setShowAll] = useState(false);
  /** The catalogue could not be read. An unread taxonomy is not an empty one. */
  const [catalogError, setCatalogError] = useState<string | null>(null);
  /**
   * The undo history could not be read.
   *
   * 🚨 This panel's whole promise is "anything that moved can be put back". An
   * unanswered history left `runs` at `[]`, which renders as NO undo buttons —
   * indistinguishable from "there is nothing to undo", on the one screen where
   * that difference is the point.
   */
  const [historyUnknown, setHistoryUnknown] = useState(false);
  /** Two loads can be in flight (a save, a vault switch); only the last one may write. */
  const gen = useRef(0);

  const load = useCallback(async () => {
    const mine = ++gen.current;
    try {
      const [cat, hist] = await Promise.all([
        window.mnemo.vault.spineCatalog(vault.absolutePath),
        window.mnemo.vault.spineAssignRuns(vault.absolutePath),
      ]);
      if (mine !== gen.current) return;   // a fresher load already answered
      if (cat?.success && cat.spines) {
        setSpines(cat.spines);
        setDrafts(Object.fromEntries(cat.spines.map(s => [s.id, s.description ?? ''])));
        setCatalogError(null);
      } else setCatalogError(cat?.error?.trim() || t('common.errNoReason'));
      if (hist?.success && hist.runs) { setRuns(hist.runs); setHistoryUnknown(false); }
      else setHistoryUnknown(true);
    } catch (err) {
      if (mine !== gen.current) return;
      console.warn('[SPINE-ASSIGN] could not load the catalogue or the history:', err);
      setCatalogError(err instanceof Error ? err.message : String(err));
      setHistoryUnknown(true);
    }
  }, [vault.absolutePath, t]);

  useEffect(() => { void load(); }, [load]);

  /** A refusal always says something: a bare `''` painted an empty red bar. */
  const refusal = (error: string | undefined): string => error?.trim() || t('common.errNoReason');

  async function saveDescription(spineId: string) {
    const text = drafts[spineId] ?? '';
    try {
      const res = await window.mnemo.vault.spineDescribe(vault.absolutePath, spineId, text);
      if (!res?.success) { setMsg({ ok: false, text: refusal(res?.error) }); return; }
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
      return;
    }
    // A description changes the prototypes, so any pending preview is stale.
    setPreview(null);
    void load();
  }

  async function runPreview() {
    setBusy(true); setMsg(null);
    try {
      const res = await window.mnemo.vault.spineAssign(vault.absolutePath, { dryRun: true });
      if (!res?.success) {
        setMsg({ ok: false, text: res?.error === 'NO_PROTOTYPES'
          ? t('spineAssign.noPrototypes')
          : res?.error === 'NO_VECTORS' ? t('spineAssign.noVectors') : refusal(res?.error) });
        return;
      }
      setPreview({
        moved: res.moved ?? 0,
        uncertain: res.uncertain ?? 0,
        alreadyBest: res.alreadyBest ?? 0,
        otherSpace: res.otherSpace ?? 0,
        declared: res.declared ?? 0,
        examined: res.examined ?? 0,
        prototypeCount: res.prototypeCount ?? 0,
        descriptionsSkipped: res.descriptionsSkipped ?? 0,
        byTarget: res.byTarget ?? {},
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally { setBusy(false); }
  }

  async function apply() {
    setBusy(true); setMsg(null);
    try {
      const res = await window.mnemo.vault.spineAssign(vault.absolutePath, {});
      // The preview is only dropped once the write actually happened: a refused
      // apply used to erase the numbers the human was still deciding on.
      if (!res?.success) { setMsg({ ok: false, text: refusal(res?.error) }); return; }
      setPreview(null);
      setMsg({ ok: true, text: t('spineAssign.applied').replace('{count}', String(res.moved ?? 0)) });
      void load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally { setBusy(false); }
  }

  async function undo(runId: string) {
    setBusy(true);
    try {
      const res = await window.mnemo.vault.spineAssignUndo(vault.absolutePath, runId);
      setMsg(res?.success
        ? { ok: true, text: t('spineAssign.undone').replace('{count}', String(res.restored ?? 0)) }
        : { ok: false, text: refusal(res?.error) });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally { setBusy(false); }
    void load();
  }

  // What the vault holds comes first, then what you already described; the empty
  // tail of the taxonomy is one click away rather than in the way.
  const relevant = spines
    .filter(s => s.count > 0 || (s.description ?? '').trim() !== '')
    .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  const rest = spines
    .filter(s => !relevant.includes(s))
    .sort((a, b) => a.id.localeCompare(b.id));
  const visibleSpines = showAll ? [...relevant, ...rest] : relevant;
  const hiddenCount = rest.length;

  const view: SpineView = {
    t, dense, open, setOpen, runs, drafts, setDrafts, saveDescription, preview, setPreview, busy, apply, runPreview, undo,
  };

  return (
    <div style={{ ...card, marginTop: '14px' }}>
      {panelHeader(view)}

      {open && (
        <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <p style={{ margin: 0, fontSize: '11.5px', lineHeight: 1.55, color: 'var(--text-secondary)' }}>
            {t('spineAssign.intro')}
          </p>

          {/* The taxonomy could not be read — an empty list would read as an empty vault. */}
          {catalogError && (
            <div style={{
              padding: '6px 10px', borderRadius: '7px', fontSize: '11px', lineHeight: 1.5,
              background: 'var(--accent-danger-bg, rgba(220,80,80,0.08))',
              border: '1px solid var(--accent-danger-border, rgba(220,80,80,0.25))',
              color: 'var(--accent-danger-text, hsla(0,70%,68%,1))', wordBreak: 'break-word',
            }}>
              {t('spineAssign.catalogError').replace('{error}', catalogError)}
            </div>
          )}

          {/* No undo buttons because we could not ASK — never because there is nothing. */}
          {historyUnknown && (
            <div style={{ fontSize: '10.5px', lineHeight: 1.5, color: 'var(--accent-warning-text, hsla(48,90%,60%,1))' }}>
              {t('spineAssign.historyUnknown')}
            </div>
          )}

          {/* Descriptions — the text IS the prototype for a spine with no members.
              Ordered by what the vault actually holds: a taxonomy of ~40 entries,
              nearly all empty, buried the action button under a wall of zeros. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {visibleSpines.map(s => spineRow(s, view))}
            {hiddenCount > 0 && (
              <button
                onClick={() => setShowAll(v => !v)}
                style={{
                  alignSelf: 'flex-start', padding: '3px 9px', borderRadius: '7px', cursor: 'pointer',
                  fontSize: '10.5px', background: 'transparent',
                  border: '1px dashed var(--border-subtle)', color: 'var(--text-muted)',
                }}
              >
                {showAll
                  ? t('spineAssign.showLess')
                  : t('spineAssign.showAll').replace('{count}', String(hiddenCount))}
              </button>
            )}
          </div>

          {/* Preview — the numbers before anything moves */}
          {preview && previewBlock(preview, t)}

          {msg && messageLine(msg)}

          {actionRow(view)}
        </div>
      )}
    </div>
  );
}
