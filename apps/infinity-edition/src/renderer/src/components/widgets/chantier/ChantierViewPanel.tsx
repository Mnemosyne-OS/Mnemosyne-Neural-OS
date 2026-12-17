// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * ChantierViewPanel — « the agents' settings » in the IDE Timeline's right
 * panel (doc 158 §21): what file was read, when it changed, who says they
 * wrote it, what was ignored and why; the human's switch back to the raw
 * view; and the button that copies the instructions for the person's agent.
 *
 * ⚖️ The human keeps the last word WITHOUT writing anything: « ignore these
 * settings » is a per-viewer switch, and the file's history is git's.
 *
 * @module widgets/chantier/ChantierViewPanel
 */
import { useEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { copyToClipboard } from '../../../utils/clipboard';
import { glassBtn } from '../../ui/planDialogStyles';
import { agentInstructions, planProgress, safePointOf, VIEW_FILE_NAME, type CustomView, type PlanState, type ViewRead } from './devTimelineCustom';
import type { Lane } from './devTimelineModel';

type T = (key: string, vars?: Record<string, string | number>) => string;

export default function ChantierViewPanel({ view, raw, onRaw, zones, commits, ago, t }: {
  view: ViewRead;
  /** The commits main read, to say where each safe point is (§21.3). */
  commits: ReadonlyArray<{ sha: string; at: number; subject: string }>;
  /** The person asked to see the frise without the agents' settings. */
  raw: boolean;
  onRaw: (raw: boolean) => void;
  /** The zones on the frise right now, for the copied instructions. */
  zones: ReadonlyArray<{ key: string; title: string }>;
  ago: (at: number | null) => string;
  t: T;
}) {
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true; // re-armed on every mount, never only cleared (aliveRefDrift)
    return () => { alive.current = false; };
  }, []);

  const copy = async () => {
    const ok = await copyToClipboard(agentInstructions(zones));
    if (alive.current) setCopied(ok ? 'ok' : 'failed'); // never claim a copy that did not land
  };
  const line = { fontSize: 11.5, color: 'var(--text-secondary)' } as const;

  return (
    <div data-testid="chantier-view-panel" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{t('chantier.view.title')}</span>
      {view.k === 'none' && <span style={line}>{t('chantier.view.none', { file: VIEW_FILE_NAME })}</span>}
      {view.k === 'error' && (
        <span role="alert" data-testid="chantier-view-error" style={{ ...line, color: 'var(--accent-danger)' }}>
          {t('chantier.view.unreadable', { file: view.file, error: view.error })}
        </span>
      )}
      {view.k === 'ok' && (
        <>
          <span style={line}>{t('chantier.view.readFrom', { file: view.view.file, delay: ago(view.view.mtimeMs || null) })}</span>
          {view.view.by && <span style={line}>{t('chantier.view.by', { by: view.view.by })}</span>}
          {view.view.ignored.length > 0 && (
            <span data-testid="chantier-view-ignored" style={{ ...line, color: 'var(--accent-warning-text)' }}>
              {t('chantier.view.ignored', { fields: view.view.ignored.slice(0, 12).join(', ') })}
            </span>
          )}
          {view.view.safePoints.length > 0 && (
            <div data-testid="chantier-safe-points" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ ...line, color: 'var(--text-primary)' }}>{t('chantier.view.safePoints')}</span>
              {view.view.safePoints.map(sp => {
                // Found among the commits read, or said out of the window: never dropped.
                const c = commits.find(x => safePointOf(x.sha, [sp]) !== null) ?? null;
                return (
                  <span key={sp.commit} data-testid="chantier-safe-point-row" style={line}>
                    <span style={{ color: 'var(--accent-success-text)' }}>⚑ {sp.label}</span>
                    {' · '}<code style={{ fontSize: 10.5 }}>{(c?.sha ?? sp.commit).slice(0, 12)}</code>
                    {' · '}{c ? `${c.subject} · ${ago(c.at)}` : t('chantier.view.safePointOut')}
                    <button type="button" aria-label={t('chantier.view.copySha')} title={t('chantier.view.copySha')}
                      onClick={() => { void copyToClipboard(c?.sha ?? sp.commit); }}
                      style={{ ...glassBtn, fontSize: 10, padding: '0 6px', marginLeft: 6 }}><Copy size={10} /></button>
                  </span>
                );
              })}
            </div>
          )}
          <button type="button" data-testid="chantier-view-raw" aria-pressed={raw} onClick={() => onRaw(!raw)}
            style={{ ...glassBtn, fontSize: 11, padding: '3px 10px', alignSelf: 'flex-start' }}>
            {t(raw ? 'chantier.view.useSettings' : 'chantier.view.ignore')}
          </button>
        </>
      )}
      <button type="button" data-testid="chantier-view-copy" onClick={() => { void copy(); }}
        style={{ ...glassBtn, fontSize: 11, padding: '3px 10px', alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <Copy size={12} /> {t('chantier.view.copy')}
      </button>
      {copied !== null && (
        <span role="status" style={{ ...line, color: copied === 'ok' ? 'var(--accent-success-text)' : 'var(--accent-danger)' }}>
          {t(copied === 'ok' ? 'chantier.view.copied' : 'chantier.view.copyFailed')}
        </span>
      )}
    </div>
  );
}

const PLAN_MARK: Record<PlanState, string> = { todo: '○', doing: '◐', done: '●' };

/**
 * One zone as the agents describe it (§21.3), opened by pressing its name on
 * the frise: its keys, the note an agent wrote, and the plan with its state.
 * 🎭 Both are DECLARED: the note always carries who said it and when the file
 * changed, or a sentence under a lane reads as a measure.
 */
export function ZonePanel({ lane, title, custom, ago, t }: {
  lane: Lane;
  title: string;
  custom: CustomView | null;
  ago: (at: number | null) => string;
  t: T;
}) {
  const line = { fontSize: 11.5, color: 'var(--text-secondary)' } as const;
  const zone = lane.custom;
  const progress = planProgress(zone?.plan ?? []);
  return (
    <div data-testid="chantier-zone-panel" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 13, color: 'var(--text-primary)' }}>{title}</span>
      <span style={{ ...line, fontFamily: 'var(--font-mono, monospace)', fontSize: 10.5 }}>{t('chantier.view.zoneKey', { key: lane.keys.join(', ') })}</span>
      {zone?.note && (
        <span data-testid="chantier-zone-note" style={{ ...line, color: 'var(--text-primary)' }}>
          « {zone.note} »
          <span style={{ display: 'block', ...line, fontSize: 10.5 }}>
            {t('chantier.view.noteBy', { by: custom?.by ?? t('chantier.view.anAgent'), delay: ago(custom?.mtimeMs || null) })}
          </span>
        </span>
      )}
      {progress && zone && (
        <div data-testid="chantier-zone-plan" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ ...line, color: 'var(--accent-success-text)' }}>{t('chantier.view.planProgress', { done: progress.done, total: progress.total })}</span>
          {zone.plan.map((item, i) => (
            <span key={`${i}-${item.label}`} data-plan-state={item.state}
              style={{ ...line, color: item.state === 'done' ? 'var(--accent-success-text)' : item.state === 'doing' ? 'var(--accent-warning-text)' : 'var(--text-secondary)' }}>
              {PLAN_MARK[item.state]} {item.label}
            </span>
          ))}
        </div>
      )}
      {!zone?.note && !progress && <span style={line}>{t('chantier.view.zoneEmpty')}</span>}
    </div>
  );
}
