// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * SkillsWidget — the "wiki of skills".
 *
 * Lists the built-in capabilities (read-only, from capability:list) and the user's
 * declarative skills (composed pipelines), which can be created, edited, deleted and
 * run. A declarative skill chains fetch_url / synthesize / write_note steps with
 * `{{…}}` templating, executed by the main-process engine.
 */
import { useState, useEffect, useCallback } from 'react';
import WidgetShell, { type WidgetShellProps } from './WidgetShell';
import { Play, Pencil, Trash2, Plus, FileText } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import SkillBuilder from './SkillBuilder';
import PromptModal from './notes/PromptModal';
import type { PromptState } from './notes/NotesAppTypes';
import { builtinLabel, type DeclarativeSkill } from './skillTypes';

type SkillsWidgetProps = Omit<WidgetShellProps, 'title' | 'icon' | 'children'>;

interface BuiltinDescriptor {
  id: string;
  title: string;
  description: string;
  args: Record<string, { type: string; required?: boolean; description: string }>;
}

interface VaultOpt { id: string; name: string }

interface RunResult {
  ok: boolean;
  steps: Array<{ type: string; ok: boolean; summary: string; error?: string }>;
  notePath?: string;
  finalText?: string;
  error?: string;
}

const uid = () => `skill-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

/** A ready-to-edit "consult a URL → synthesize → save" pipeline (the common case). */
function templateSkill(): DeclarativeSkill {
  return {
    id: uid(),
    title: '',
    description: '',
    inputs: [{ key: 'url', label: 'URL', type: 'string', required: true }],
    steps: [
      { type: 'fetch_url', as: 'page', url: '{{inputs.url}}' },
      { type: 'synthesize', as: 'summary', prompt: 'Synthesize the following page into a clear, structured Markdown note:\n\n{{steps.page.content}}' },
      { type: 'write_note', vaultId: '', subdir: '', filename: 'note', content: '{{steps.summary.text}}' },
    ],
  };
}

function flattenVaults(nodes: unknown[]): VaultOpt[] {
  const out: VaultOpt[] = [];
  const walk = (ns: unknown[]) => {
    for (const n of ns as Array<{ manifest?: { id?: string; displayName?: string }; children?: unknown[] }>) {
      if (n?.manifest?.id) out.push({ id: n.manifest.id, name: n.manifest.displayName ?? n.manifest.id });
      if (Array.isArray(n?.children)) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

const ghostBtn: React.CSSProperties = {
  background: 'transparent', border: '1px solid var(--border-subtle)', borderRadius: 6,
  color: 'var(--text-secondary)', fontSize: 11, padding: '4px 8px', cursor: 'pointer',
  display: 'inline-flex', alignItems: 'center', gap: 4,
};
const sectionLbl: React.CSSProperties = {
  fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em',
  margin: '10px 0 4px',
};

export default function SkillsWidget(props: SkillsWidgetProps) {
  const { t } = useI18n();
  const builtinText = (id: string, field: 'title' | 'description', fallback: string): string =>
    builtinLabel(t, id, field, fallback);

  /** Localized label for a pipeline step type (used in the preview line). */
  const stepLabel = (type: string): string =>
    type === 'fetch_url' ? t('skills.stepFetch')
      : type === 'synthesize' ? t('skills.stepSynthesize')
      : type === 'write_note' ? t('skills.stepWriteNote')
      : type;
  const [builtins, setBuiltins] = useState<BuiltinDescriptor[]>([]);
  const [customs, setCustoms] = useState<DeclarativeSkill[]>([]);
  const [vaults, setVaults] = useState<VaultOpt[]>([]);
  const [loading, setLoading] = useState(true);
  /** The LIST could not be read — there is nothing to draw, so this replaces it. */
  const [error, setError] = useState<string | null>(null);
  /**
   * A single ACTION was refused (a save, a delete).
   *
   * 🚨 Its own state, because it is not the same failure. Both used to write
   * `error`, which the list is rendered behind (`!loading && !error`): one
   * refused delete therefore blanked the whole panel, and every skill you own
   * looked deleted. And a refused SAVE never appeared at all — it happens with
   * the builder open, which is the other render branch entirely, so the message
   * only surfaced later, as an empty list, once the builder was closed.
   */
  const [actionError, setActionError] = useState<string | null>(null);
  const [draft, setDraft] = useState<DeclarativeSkill | null>(null);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [inputPrompt, setInputPrompt] = useState<PromptState | null>(null);

  const refresh = useCallback(async function refreshImpl() {
    setLoading(true);
    setError(null);
    setActionError(null);
    try {
      const [b, c, v] = await Promise.all([
        window.mnemo.capability.list(),
        window.mnemo.capability.listDeclarative(),
        window.mnemo.vault.scanTree(),
      ]);
      if (b.success && b.data) setBuiltins(b.data as BuiltinDescriptor[]);
      if (c.success && c.data) setCustoms(c.data as DeclarativeSkill[]);
      const nodes = (v as { success?: boolean; nodes?: unknown[] })?.nodes ?? [];
      setVaults(flattenVaults(nodes));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const saveDraft = useCallback(async function saveDraftImpl() {
    if (!draft) return;
    setActionError(null);
    const res = await window.mnemo.capability.saveDeclarative(draft);
    if (res.success && res.data) {
      setCustoms(res.data as DeclarativeSkill[]);
      setDraft(null);
    } else {
      // Kept in the builder, where the work still is: closing it on a refusal
      // would throw away what the human just typed.
      setActionError(res.error ?? 'save failed');
    }
  }, [draft]);

  const deleteSkill = useCallback(async function deleteSkillImpl(id: string) {
    // 🚨 The `else` is half the fix: a refused delete used to do NOTHING — the
    // row stayed, no message, no log, and pressing the bin again did nothing
    // again, because rule 8 means the handler answers with a verdict instead of
    // throwing and nobody read it. The other half is WHERE it lands: writing to
    // `error` would have blanked the list (see `actionError`).
    setActionError(null);
    const res = await window.mnemo.capability.deleteDeclarative(id);
    if (res.success && res.data) setCustoms(res.data as DeclarativeSkill[]);
    else setActionError(res.error ?? 'delete failed');
  }, []);

  const execute = useCallback(async function executeImpl(id: string, inputs: Record<string, string>) {
    setBusy(true);
    setRunResult(null);
    try {
      const res = await window.mnemo.capability.runDeclarative(id, inputs);
      if (res.success && res.data) setRunResult(res.data as RunResult);
      else setRunResult({ ok: false, steps: [], error: res.error ?? 'run failed' });
    } finally {
      setBusy(false);
    }
  }, []);

  const runSkill = useCallback(function runSkillImpl(skill: DeclarativeSkill) {
    if (skill.inputs.length === 0) { execute(skill.id, {}); return; }
    setInputPrompt({
      title: skill.title || t('skills.runInputsTitle'),
      description: skill.description || undefined,
      fields: skill.inputs.map(i => ({ key: i.key, label: i.label || i.key, type: 'text' as const, defaultValue: i.default ?? '' })),
      resolve: (values) => { setInputPrompt(null); execute(skill.id, values); },
      reject: () => setInputPrompt(null),
    });
  }, [execute, t]);

  const openNote = (path: string) => {
    const clean = path.replace(/\\/g, '/');
    try { sessionStorage.setItem('mnemo:pending-open-note', clean); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('mnemo:open-note', { detail: { path: clean } }));
  };

  return (
    <WidgetShell {...props} title={t('skills.title')} icon="🧩">
      <div style={{ padding: 10, overflowY: 'auto', height: '100%', boxSizing: 'border-box' }}>
        {/* Run result banner */}
        {runResult && (
          <div style={{
            marginBottom: 10, padding: 8, borderRadius: 8, fontSize: 12,
            background: runResult.ok ? 'rgba(80,200,120,0.10)' : 'rgba(244,67,54,0.10)',
            border: `1px solid ${runResult.ok ? 'rgba(80,200,120,0.4)' : 'var(--accent-error, #f44336)'}`,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ color: 'var(--text-primary)' }}>{runResult.ok ? t('skills.runOk') : t('skills.runFailed')}</strong>
              <button style={ghostBtn} onClick={() => setRunResult(null)}>✕</button>
            </div>
            {runResult.steps.map((s, i) => (
              <div key={i} style={{ color: s.ok ? 'var(--text-secondary)' : 'var(--accent-error-text, #f88379)', marginTop: 2 }}>
                {s.ok ? '✓' : '✕'} {s.summary}{s.error ? ` — ${s.error}` : ''}
              </div>
            ))}
            {runResult.error && <div style={{ color: 'var(--accent-error-text, #f88379)', marginTop: 2 }}>{runResult.error}</div>}
            {runResult.notePath && (
              <button style={{ ...ghostBtn, marginTop: 6 }} onClick={() => runResult.notePath && openNote(runResult.notePath)}>
                <FileText size={12} /> {runResult.notePath.split(/[\\/]/).pop()}
              </button>
            )}
          </div>
        )}

        {/* Builder */}
        {draft ? (
          <>
            {actionError && (
              <div style={{ color: 'var(--accent-error-text, #f88379)', fontSize: 12, marginBottom: 8 }}>{actionError}</div>
            )}
            <SkillBuilder
              draft={draft}
              vaults={vaults}
              onChange={setDraft}
              onSave={saveDraft}
              onCancel={() => { setActionError(null); setDraft(null); }}
            />
          </>
        ) : (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
              <button style={{ ...ghostBtn, background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)', borderColor: 'var(--accent)', color: 'var(--text-primary)' }} onClick={() => setDraft({ id: uid(), title: '', description: '', inputs: [], steps: [] })}>
                <Plus size={12} /> {t('skills.new')}
              </button>
              <button style={ghostBtn} onClick={() => setDraft(templateSkill())}>{t('skills.fromTemplate')}</button>
            </div>

            {loading && <div style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 12 }}>{t('skills.loading')}</div>}
            {error && <div style={{ color: 'var(--accent-error-text, #f88379)', fontSize: 12, marginTop: 12 }}>{error}</div>}
            {/* A refused action is a LINE above the list, never instead of it. */}
            {actionError && <div style={{ color: 'var(--accent-error-text, #f88379)', fontSize: 12, marginTop: 12 }}>{actionError}</div>}

            {!loading && !error && (
              <>
                {/* Custom skills */}
                <div style={sectionLbl}>{t('skills.customSection')}</div>
                {customs.length === 0 && <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{t('skills.empty')}</div>}
                {customs.map(skill => (
                  <div key={skill.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 8, borderRadius: 8, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', marginBottom: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <strong style={{ color: 'var(--text-primary)', fontSize: 13 }}>{skill.title}</strong>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button style={ghostBtn} disabled={busy} onClick={() => runSkill(skill)} title={t('skills.run')}><Play size={12} /></button>
                        <button style={ghostBtn} onClick={() => setDraft(skill)} title={t('skills.edit')}><Pencil size={12} /></button>
                        <button style={ghostBtn} onClick={() => deleteSkill(skill.id)} title={t('skills.delete')}><Trash2 size={12} /></button>
                      </div>
                    </div>
                    {skill.description && <div style={{ color: 'var(--text-secondary)', fontSize: 11 }}>{skill.description}</div>}
                    <div style={{ color: 'var(--text-muted)', fontSize: 10 }}>{skill.steps.map(s => stepLabel(s.type)).join(' → ')}</div>
                  </div>
                ))}

                {/* Built-in (read-only) */}
                <div style={sectionLbl}>{t('skills.builtinSection')}</div>
                {builtins.map(b => (
                  <div key={b.id} style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: 8, borderRadius: 8, background: 'var(--bg-void, rgba(0,0,0,0.12))', border: '1px solid var(--border-subtle)', marginBottom: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ color: 'var(--text-primary)', fontSize: 12 }}>{builtinText(b.id, 'title', b.title)}</strong>
                      <span style={{ fontSize: 9, color: 'var(--text-muted)', border: '1px solid var(--border-subtle)', borderRadius: 4, padding: '1px 5px' }}>{t('skills.builtinReadonly')}</span>
                    </div>
                    <div style={{ color: 'var(--text-secondary)', fontSize: 11 }}>{builtinText(b.id, 'description', b.description)}</div>
                    <code style={{ color: 'var(--text-muted)', fontSize: 10 }}>{b.id}({Object.keys(b.args).join(', ')})</code>
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>

      {inputPrompt && <PromptModal modalPrompt={inputPrompt} />}
    </WidgetShell>
  );
}
