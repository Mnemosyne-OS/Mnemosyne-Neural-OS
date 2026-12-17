// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * DuplicatesPanel — Governance Layer arbitration UI (MVP).
 *
 * Memory surfaces near-duplicate clusters; the human rules on the source of truth and the relation
 * of each copy (translation / variant / stale / backup). The machine never deletes — 'stale'/'backup'
 * only scope a copy out of default RAG, reversibly. See docs/concepts/mnemosyne_governance_layer_concept.md.
 *
 * Handles the 3 required states (loading / error / data). All strings via t(); colours via CSS vars.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';

type RelationType = 'canonical' | 'translation' | 'variant' | 'stale' | 'backup';

interface DupMember {
  id: number;
  filePath?: string;
  vault?: string;
  vaultId?: string;       // [CROSS-VAULT] owning vault (routes the human's ruling)
  displayName?: string;   // [CROSS-VAULT] vault label for the badge
  spineType?: string;
  bornAt?: string;
  updatedAt?: string;
  simInCluster: number;
}
interface DupCluster {
  key: string;
  signal: 'structural' | 'semantic' | 'mixed';
  members: DupMember[];
}

const RELATIONS: RelationType[] = ['canonical', 'translation', 'variant', 'stale', 'backup'];

/**
 * The formatter of relative ages in the app's language (GOV-4, 2026-11-14).
 * The ages were English letters written here ('today', '3w', '2mo') next to a
 * translated « % similarity »; Intl names the units in every language the app
 * ships. A language Intl refuses falls back to English, and says so.
 */
function relativeTimeFormat(lang: string): Intl.RelativeTimeFormat {
  try {
    return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  } catch (err) {
    console.warn('[Governance] no relative-time format for', lang, err);
    return new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  }
}

/** Relative age of a copy (the LLM-facing tag lives in core; this is just for display). */
function relativeAge(iso: string | undefined, rtf: Intl.RelativeTimeFormat): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const days = Math.max(0, (Date.now() - t) / 86_400_000);
  if (days < 1) return rtf.format(0, 'day');
  if (days < 14) return rtf.format(-Math.round(days), 'day');
  if (days < 60) return rtf.format(-Math.round(days / 7), 'week');
  if (days < 365) return rtf.format(-Math.round(days / 30), 'month');
  return rtf.format(-Math.round(days / 365), 'year');
}

function dirOf(filePath?: string): string {
  if (!filePath) return '';
  const parts = filePath.split(/[/\\]+/);
  parts.pop();
  return parts.join('/');
}

/** The file name of a path, Windows or POSIX separators alike. */
function baseOf(filePath?: string): string {
  if (!filePath) return '';
  const parts = filePath.split(/[/\\]+/);
  return parts[parts.length - 1] ?? '';
}

/** When a copy last changed, for picking the freshest; unknown sorts last. */
function stampOf(m: DupMember): number {
  const t = Date.parse(m.updatedAt ?? m.bornAt ?? '');
  return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
}

/**
 * The group's title (GOV-4). Core keys a group by the file name its copies
 * share; copies with different names (a duplicate by meaning) get a
 * fingerprint (« fp:… ») or « cluster-<n> », which names nothing a person
 * knows. The freshest copy's file name stands in for those.
 */
function clusterTitle(cluster: DupCluster): string {
  if (cluster.members.some(m => baseOf(m.filePath) === cluster.key)) return cluster.key;
  const named = cluster.members.filter(m => baseOf(m.filePath) !== '');
  if (named.length === 0) return cluster.key;
  const freshest = named.reduce((best, m) => (stampOf(m) > stampOf(best) ? m : best));
  return baseOf(freshest.filePath);
}

// [AUTO MODE] LLM verdict per cluster (proposes; the human ratifies).
type VerdictMember = { filePath: string; relation: string; confidence: number; reason: string };
type Verdict = { notDuplicate: boolean; canonicalPath: string | null; summary: string; members: VerdictMember[] };
type Analysis = Record<string, { loading?: boolean; error?: string; verdict?: Verdict }>;

/** Reads the groups; a read whose screen went away writes nothing. */
async function runLoad(
  opts: { force?: boolean; signal?: { cancelled: boolean } } | undefined,
  setState: (v: 'loading' | 'error' | 'data') => void,
  setClusters: (v: DupCluster[]) => void,
): Promise<void> {
  setState('loading');
  try {
    const res = await window.mnemo.governance.getDuplicateClusters(opts?.force ? { force: true } : undefined);
    if (opts?.signal?.cancelled) return;
    if (!res.success) { setState('error'); return; }
    setClusters((res.data?.clusters as DupCluster[]) ?? []);
    setState('data');
  } catch (err) {
    if (opts?.signal?.cancelled) return;
    console.error('[Governance] load duplicates failed:', err);
    setState('error');
  }
}

/** One ruling on one copy, in its own vault. */
async function runApplyRelation(
  cluster: DupCluster, member: DupMember, relationType: RelationType,
  rulings: Record<string, RelationType>,
  setBusy: (v: string | null) => void,
  setRulings: React.Dispatch<React.SetStateAction<Record<string, RelationType>>>,
): Promise<void> {
  if (!member.filePath || !member.vaultId) return;
  const vaultId = member.vaultId;
  setBusy(member.filePath);
  try {
    const canonicalPath = relationType === 'canonical'
      ? member.filePath
      : cluster.members.find(m => rulings[m.filePath ?? ''] === 'canonical')?.filePath ?? null;
    const res = await window.mnemo.governance.setRelation(vaultId, {
      filePath: member.filePath, clusterKey: cluster.key, relationType, canonicalPath,
    });
    if (res.success) {
      setRulings(prev => ({ ...prev, [member.filePath ?? '']: relationType }));
    } else {
      console.error('[Governance] setRelation failed:', res.error);
    }
  } catch (err) {
    console.error('[Governance] setRelation error:', err);
  } finally {
    setBusy(null);
  }
}

/** Asks for the verdict on one group. */
async function runAnalyze(
  cluster: DupCluster,
  t: ReturnType<typeof useI18n>['t'],
  setAnalysis: React.Dispatch<React.SetStateAction<Analysis>>,
): Promise<void> {
  setAnalysis(prev => ({ ...prev, [cluster.key]: { loading: true } }));
  try {
    const res = await window.mnemo.governance.analyzeCluster(
      cluster.key,
      cluster.members.filter(m => m.filePath).map(m => ({ filePath: m.filePath ?? '', id: m.id })),
    );
    setAnalysis(prev => ({
      ...prev,
      // 🚨 The fallback is drawn on screen (see the analysis card below), so it
      // goes through `t()`: the literal 'failed' put an English word inside a
      // French panel, on the one line whose whole job is to explain a refusal.
      // NOT `governance.error`, which says "could not load duplicates" — a
      // different failure, and reusing it would name the wrong thing.
      [cluster.key]: res.success && res.data
        ? { verdict: res.data as Verdict }
        : { error: res.error ?? t('governance.analyzeFailed') },
    }));
  } catch (err) {
    setAnalysis(prev => ({ ...prev, [cluster.key]: { error: String(err) } }));
  }
}

/** Applies the verdict member by member: one refusal does not stop the others. */
async function runApplyVerdict(
  cluster: DupCluster, verdict: Verdict,
  setRulings: React.Dispatch<React.SetStateAction<Record<string, RelationType>>>,
): Promise<void> {
  const valid: RelationType[] = ['canonical', 'translation', 'variant', 'stale', 'backup'];
  for (const vm of verdict.members) {
    const vaultId = cluster.members.find(m => m.filePath === vm.filePath)?.vaultId;
    if (!vaultId) continue; // each file is ruled in its own vault
    const rel = valid.includes(vm.relation as RelationType) ? vm.relation as RelationType : 'variant';
    // Each member is its own IPC round trip: one rejecting must not abort the
    // rest of the verdict, and a failure must never pass in silence.
    try {
      const res = await window.mnemo.governance.setRelation(vaultId, {
        filePath: vm.filePath, clusterKey: cluster.key, relationType: rel,
        canonicalPath: verdict.canonicalPath, decidedBy: 'auto', reason: vm.reason,
      });
      if (res.success) {
        setRulings(prev => ({ ...prev, [vm.filePath]: rel }));
      } else {
        console.error('[Governance] applyVerdict setRelation failed:', vm.filePath, res.error);
      }
    } catch (err) {
      console.error('[Governance] applyVerdict setRelation error:', vm.filePath, err);
    }
  }
}

/** What the cards read. */
interface DuplicatesView {
  t: ReturnType<typeof useI18n>['t'];
  rtf: Intl.RelativeTimeFormat;
  rulings: Record<string, RelationType>;
  busy: string | null;
  analysis: Analysis;
  analyzeCluster: (cluster: DupCluster) => Promise<void>;
  applyVerdict: (cluster: DupCluster, verdict: Verdict) => Promise<void>;
  applyRelation: (cluster: DupCluster, member: DupMember, relationType: RelationType) => Promise<void>;
  signalLabel: (s: DupCluster['signal']) => string;
}

/** One copy: its name, folder, age, the proposal for it, and the ruling controls. */
function memberRow(view: DuplicatesView, cluster: DupCluster, member: DupMember, verdict: Verdict | undefined): JSX.Element {
  const { t, rtf, rulings, busy, applyRelation } = view;
  const vm = verdict?.members.find(x => x.filePath === member.filePath);
  const ruling = member.filePath ? rulings[member.filePath] : undefined;
  const isCanonical = ruling === 'canonical';
  return (
    <div key={member.id} style={{
      display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px',
      borderRadius: 8, marginTop: 6,
      background: isCanonical ? 'var(--accent-soft)' : 'var(--bg-panel, rgba(0,0,0,0.2))',
      border: isCanonical ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
      opacity: (ruling === 'stale' || ruling === 'backup') ? 0.5 : 1,
    }}>
      <span style={{ fontSize: 14 }}>{isCanonical ? '★' : '○'}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* GOV-4: the file name first, its folder second, the whole
            path on hover. The folder alone made two copies of one
            folder two identical rows, and the person had to pick a
            « source of truth » between them blind. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }} title={member.filePath}>
          {member.displayName && <span style={{ ...pill, fontSize: 9, flexShrink: 0 }}>{member.displayName}</span>}
          <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flexShrink: 1, minWidth: 0, maxWidth: '60%' }}>
            {baseOf(member.filePath)}
          </span>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flexShrink: 3, minWidth: 0 }}>
            {dirOf(member.filePath)}
          </span>
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
          {relativeAge(member.updatedAt ?? member.bornAt, rtf)} · {Math.round(member.simInCluster * 100)}% {t('governance.similarity')}
        </div>
        {vm && (
          <div style={{ fontSize: 10, color: 'var(--accent)', marginTop: 2 }}>
            → {t(`governance.rel_${vm.relation}`) || vm.relation} · {vm.reason}
          </div>
        )}
      </div>
      <button
        onClick={() => void applyRelation(cluster, member, 'canonical')}
        disabled={busy === member.filePath || isCanonical}
        style={btn(isCanonical ? 'var(--accent)' : 'transparent')}
      >{t('governance.markCanonical')}</button>
      <select
        value={ruling ?? ''}
        onChange={e => void applyRelation(cluster, member, e.target.value as RelationType)}
        disabled={busy === member.filePath}
        style={select}
      >
        <option value="" disabled>{t('governance.relation')}</option>
        {RELATIONS.map(r => <option key={r} value={r}>{t(`governance.rel_${r}`)}</option>)}
      </select>
    </div>
  );
}

/** One group: its title, the analysis and its copies. */
function clusterCard(view: DuplicatesView, cluster: DupCluster, ci: number): JSX.Element {
  const { t, analysis, analyzeCluster, applyVerdict, signalLabel } = view;
  const clusterAnalysis = analysis[cluster.key];
  const verdict = clusterAnalysis?.verdict;
  return (
    <div key={`${cluster.key}:${ci}`} style={card}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <span style={{ fontWeight: 600, fontSize: 13 }}>{clusterTitle(cluster)}</span>
        <span style={pill}>{cluster.members.length} {t('governance.members')}</span>
        <span style={{ ...pill, opacity: 0.7 }}>{signalLabel(cluster.signal)}</span>
        <span style={{ flex: 1 }} />
        <button
          onClick={() => void analyzeCluster(cluster)}
          disabled={analysis[cluster.key]?.loading}
          style={btn('transparent')}
          title={t('governance.analyzeHint')}
        >{analysis[cluster.key]?.loading ? t('governance.analyzing') : `✨ ${t('governance.analyze')}`}</button>
      </div>

      {/* [AUTO MODE] LLM proposal — the human ratifies */}
      {clusterAnalysis?.error && (
        <div style={{ fontSize: 11, color: 'var(--winbtn-close, #e06c75)', marginBottom: 8 }}>
          {clusterAnalysis.error}
        </div>
      )}
      {verdict && (
        <div style={{
          padding: '8px 10px', borderRadius: 8, marginBottom: 8,
          background: 'var(--accent-soft)', border: '1px solid var(--accent)',
        }}>
          <div style={{ fontSize: 11, marginBottom: 6 }}>✨ {verdict.summary}</div>
          {verdict.notDuplicate ? (
            <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{t('governance.notDuplicate')}</div>
          ) : (
            <button
              onClick={() => void applyVerdict(cluster, verdict)}
              style={btn('var(--accent)')}
            >{t('governance.applyProposal')}</button>
          )}
        </div>
      )}

      {cluster.members.map(member => memberRow(view, cluster, member, verdict))}
    </div>
  );
}

export default function DuplicatesPanel(): JSX.Element {
  const { t, lang } = useI18n();
  const rtf = useMemo(() => relativeTimeFormat(lang), [lang]);
  const [state, setState] = useState<'loading' | 'error' | 'data'>('loading');
  const [clusters, setClusters] = useState<DupCluster[]>([]);
  // file_path → relation, so the UI reflects rulings immediately.
  const [rulings, setRulings] = useState<Record<string, RelationType>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(
    (opts?: { force?: boolean; signal?: { cancelled: boolean } }) => runLoad(opts, setState, setClusters),
    [],
  );

  useEffect(() => {
    const signal = { cancelled: false };
    void load({ signal });
    // [DYNAMIC] Refresh when the count changes (vault mount, post-dream recompute).
    const stop = window.mnemo.governance.onEvent(() => { void load({ signal }); });
    return () => { signal.cancelled = true; stop(); };
  }, [load]);

  const applyRelation = useCallback(
    (cluster: DupCluster, member: DupMember, relationType: RelationType) =>
      runApplyRelation(cluster, member, relationType, rulings, setBusy, setRulings),
    [rulings],
  );

  const [analysis, setAnalysis] = useState<Analysis>({});

  const analyzeCluster = useCallback((cluster: DupCluster) => runAnalyze(cluster, t, setAnalysis), [t]);

  const applyVerdict = useCallback((cluster: DupCluster, verdict: Verdict) => runApplyVerdict(cluster, verdict, setRulings), []);

  const signalLabel = (s: DupCluster['signal']): string =>
    s === 'mixed' ? t('governance.signalMixed')
    : s === 'semantic' ? t('governance.signalSemantic')
    : t('governance.signalStructural');

  const view: DuplicatesView = { t, rtf, rulings, busy, analysis, analyzeCluster, applyVerdict, applyRelation, signalLabel };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', color: 'var(--text-primary)' }}>
      {/* Slim toolbar — WidgetShell already provides the title + close button */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px',
        borderBottom: '1px solid var(--border-subtle)', flexShrink: 0,
      }}>
        <div style={{ flex: 1, fontSize: 11, color: 'var(--text-muted)' }}>{t('governance.subtitle')}</div>
        <button onClick={() => void load({ force: true })} style={btn('transparent')} title={t('governance.scan')}>
          ↻ {t('governance.scan')}
        </button>
      </div>

      {/* Body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: 16, minHeight: 0 }}>
        {state === 'loading' && (
          <div style={center}>{t('governance.loading')}</div>
        )}
        {state === 'error' && (
          <div style={{ ...center, color: 'var(--winbtn-close, #e06c75)' }}>
            {t('governance.error')} · <button onClick={() => void load({ force: true })} style={btn('transparent')}>↻</button>
          </div>
        )}
        {state === 'data' && clusters.length === 0 && (
          <div style={{ ...center, color: 'var(--text-muted)' }}>{t('governance.empty')}</div>
        )}

        {state === 'data' && clusters.map((cluster, ci) => clusterCard(view, cluster, ci))}
      </div>
    </div>
  );
}

// ── Inline styles (CSS variables only — CLAUDE rule 12) ──────────────────────
const center: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center', height: '60%', fontSize: 12, color: 'var(--text-secondary)' };
const card: React.CSSProperties = { padding: 14, borderRadius: 12, border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', marginBottom: 12 };
const pill: React.CSSProperties = { fontSize: 10, padding: '2px 8px', borderRadius: 999, background: 'var(--bg-panel, rgba(0,0,0,0.25))', color: 'var(--text-secondary)' };
const select: React.CSSProperties = { background: 'var(--bg-void, rgba(0,0,0,0.25))', border: '1px solid var(--border-subtle)', borderRadius: 6, color: 'var(--text-secondary)', fontSize: 11, padding: '3px 6px', cursor: 'pointer' };
function btn(bg: string): React.CSSProperties {
  return { background: bg, border: '1px solid var(--border-subtle)', borderRadius: 6, color: 'var(--text-primary)', fontSize: 11, padding: '4px 10px', cursor: 'pointer' };
}
