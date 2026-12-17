// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The pieces of the « My apps » developer list (doc 62): its title row, what is
 * said above it, one row or card per linked cartridge and per remote app, and
 * the unlink question. Drawn by DevCartridgesSection, which owns every state
 * and handler and hands them over as one `ctx`.
 */
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { LayoutGrid, Rows3 } from 'lucide-react';
import { HubDialog } from './HubDialog';
import { boardAppTag } from './devBoardStore';
import { DEV_PUBLISH_COLOR, type DevPublishState } from './devPublishState';
import type { Submission, groupRoles } from './submissionShared';
import { sandboxImagesLine } from '../../../lib/sandboxImagesLine';
import type { useI18n } from '../../../i18n/useI18n';
import { cardStyle, pillStyle, rowStyle, viewBtn, type DevListView, type LinkedDev, type PendingUnlink, type RepoCheck } from './devCartridgesView';

type T = ReturnType<typeof useI18n>['t'];

/** One linked cartridge with its store state, as the list sorts them. */
export interface LinkedRow { c: LinkedDev; i: number; st: DevPublishState }
/** One submitted app that is not linked here. */
export interface RemoteEntry { g: Submission[]; i: number; roles: ReturnType<typeof groupRoles>; st: DevPublishState }

/** Everything the list's pieces show or do, owned by DevCartridgesSection. */
export interface DevListCtx {
  busy: boolean;
  goingLive: string | null;
  lang: string;
  linkBlocked: boolean;
  linkFolder: () => Promise<void>;
  linked: LinkedDev[] | null;
  loadError: string | null;
  loadStore: (alive?: () => boolean, fresh?: boolean) => Promise<void>;
  pickView: (v: DevListView) => void;
  quotaReached: boolean;
  refresh: (alive?: () => boolean) => Promise<void>;
  setRepoVersions: Dispatch<SetStateAction<Record<string, string | null>>>;
  storeLoading: boolean;
  storeReadAt: Date | null;
  t: T;
  view: DevListView;
  onAdd: (() => void) | undefined;
  actionError: string | null;
  blockedCount: number;
  notice: string | null;
  setLinked: Dispatch<SetStateAction<LinkedDev[] | null>>;
  setLoadError: Dispatch<SetStateAction<string | null>>;
  doUnlink: (c: LinkedDev, purgeMemory: boolean) => Promise<void>;
  pendingUnlink: PendingUnlink | null;
  setPendingUnlink: Dispatch<SetStateAction<PendingUnlink | null>>;
  catalog: Map<string, string> | null;
  commitCell: (path: string | undefined) => ReactNode;
  gapLine: (c: LinkedDev, indent: string) => ReactNode;
  renderActions: (c: LinkedDev, st: DevPublishState, tone: string) => ReactNode;
  repoChecks: Record<string, RepoCheck>;
  tasksCell: (tag: string | undefined) => ReactNode;
  renderRemoteActions: (g: Submission[], actionable: Submission) => ReactNode;
}

/** The title row: refresh the store state, when it answered, the view, and the two ways in. */
export function DevListHeader({ ctx }: { ctx: DevListCtx }) {
  const { busy, goingLive, lang, linkBlocked, linkFolder, linked, loadError, loadStore, pickView, quotaReached, refresh, setRepoVersions, storeLoading, storeReadAt, t, view, onAdd } = ctx;
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-primary)' }}>🧩 {t('hub.devlink.listTitle')}</span>
        {/* The validator and the Founders Console change these states from
            elsewhere; nothing pushes them here. One click re-reads both. */}
        <button
          onClick={() => { setRepoVersions({}); void refresh(); void loadStore(undefined, true); }}
          disabled={goingLive !== null || storeLoading}
          className="hub-action-btn"
          title={t('hub.devlink.refreshStateHint')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: storeLoading ? 'var(--active-bg)' : 'transparent', border: `1px solid ${storeLoading ? 'var(--active-border)' : 'var(--border-subtle)'}`, color: storeLoading ? 'var(--text-primary)' : 'var(--text-secondary)', borderRadius: '999px', padding: '3px 12px', fontSize: '0.72rem', fontWeight: 600, cursor: storeLoading ? 'default' : 'pointer', outline: 'none' }}
        >
          <span style={{ display: 'inline-block', animation: storeLoading ? 'mnemo-spin 0.9s linear infinite' : 'none' }}>↻</span>
          {storeLoading ? t('hub.devlink.refreshingState') : t('hub.devlink.refreshState')}
        </button>
        {!storeLoading && storeReadAt && (
          <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
            {t('hub.devlink.stateReadAt').replace('{time}', storeReadAt.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit' }))}
          </span>
        )}
        {/* The two ways in, side by side: link a working folder, or submit an
            app by its repository. What linking does is in the tooltip. */}
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span role="group" aria-label={t('hub.devlink.view.label')} style={{ display: 'inline-flex', border: '1px solid var(--border-subtle)', borderRadius: '6px', overflow: 'hidden' }}>
            <button onClick={() => pickView('rows')} aria-pressed={view === 'rows'} title={t('hub.devlink.view.rows')} aria-label={t('hub.devlink.view.rows')} style={viewBtn(view === 'rows')}>
              <Rows3 size={14} aria-hidden />
            </button>
            <button onClick={() => pickView('cards')} aria-pressed={view === 'cards'} title={t('hub.devlink.view.cards')} aria-label={t('hub.devlink.view.cards')} style={viewBtn(view === 'cards')}>
              <LayoutGrid size={14} aria-hidden />
            </button>
          </span>
          {linked !== null && !loadError && (
            <button
              onClick={() => { if (!linkBlocked) void linkFolder(); }}
              disabled={linkBlocked}
              title={quotaReached ? t('hub.devlink.errLicense') : t('hub.devlink.hint')}
              className="hub-action-btn"
              style={{
                background: quotaReached ? 'transparent' : 'var(--active-bg)',
                border: `1px solid ${quotaReached ? 'var(--border-subtle)' : 'var(--active-border)'}`,
                color: quotaReached ? 'var(--text-muted)' : 'var(--text-primary)',
                borderRadius: '8px', padding: '5px 12px', fontSize: '0.76rem', fontWeight: 500,
                cursor: linkBlocked ? 'not-allowed' : 'pointer', outline: 'none', opacity: busy ? 0.6 : 1,
              }}
            >
              {quotaReached ? '🔒' : '＋'} {t('hub.devlink.linkBtn')}
            </button>
          )}
          {onAdd && (
            <button
              onClick={onAdd}
              className="hub-action-btn"
              style={{ background: 'var(--active-bg)', border: '1px solid var(--active-border)', borderRadius: '8px', color: 'var(--text-primary)', fontSize: '0.76rem', fontWeight: 500, padding: '5px 12px', cursor: 'pointer', outline: 'none' }}
            >
              ＋ {t('hub.submit.addMyApp')}
            </button>
          )}
        </span>
      </div>
    </>
  );
}

/** What is said above the list: the quota, the missing steps, a notice, an error, the wait, a load failure. */
export function DevListNotices({ ctx }: { ctx: DevListCtx }) {
  const { actionError, blockedCount, linked, loadError, notice, quotaReached, refresh, setLinked, setLoadError, t } = ctx;
  return (
    <>
      {/* Says WHY the link button is locked, and where to resolve it: a
          disabled button with no explanation is a dead end with better manners. */}
      {quotaReached && linked !== null && !loadError && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
          <span style={{ fontSize: '0.72rem', color: 'var(--accent-warning-text)', lineHeight: 1.45 }}>
            {t('hub.devlink.quotaReached').replace('{n}', String(linked?.length ?? 0))}
          </span>
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('mnemo:open-wallet'))}
            className="hub-action-btn"
            style={{
              background: 'transparent', border: '1px solid var(--accent-warning-border)',
              color: 'var(--accent-warning-text)', borderRadius: '999px',
              padding: '4px 12px', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer', outline: 'none',
            }}
          >
            {t('hub.dev.licenseGate.cta')}
          </button>
        </div>
      )}

      {/* What is still missing, said before anyone clicks: the row alone read
          « update to publish » for days while the repo had not been pushed. */}
      {blockedCount > 0 && (
        <div data-publish-gap-summary={blockedCount} role="status" style={{ padding: '8px 14px', marginBottom: '10px', background: 'color-mix(in srgb, var(--accent-warning-text) 10%, transparent)', border: '1px solid var(--accent-warning-border)', borderRadius: '6px', color: 'var(--accent-warning-text)', fontSize: '0.76rem', lineHeight: 1.5 }}>
          ⚠️ {t('hub.devlink.gap.summary').replace('{n}', String(blockedCount))}
        </div>
      )}

      {notice && (
        <div style={{ padding: '8px 14px', marginBottom: '10px', background: 'color-mix(in srgb, var(--hub-green) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-green) 30%, transparent)', borderRadius: '6px', color: 'var(--text-primary)', fontSize: '0.76rem', lineHeight: 1.5 }}>
          {notice}
        </div>
      )}

      {actionError && (
        <div style={{ padding: '8px 14px', marginBottom: '10px', background: 'color-mix(in srgb, var(--hub-red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-red) 25%, transparent)', borderRadius: '6px', color: 'var(--hub-red)', fontSize: '0.76rem', lineHeight: 1.5 }}>
          ⚠️ {actionError}
        </div>
      )}

      {linked === null && !loadError && (
        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', padding: '8px 2px' }}>{t('hub.devlink.loading')}</div>
      )}

      {loadError && (
        <div style={{ padding: '8px 14px', marginBottom: '10px', background: 'color-mix(in srgb, var(--hub-red) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--hub-red) 25%, transparent)', borderRadius: '6px', color: 'var(--hub-red)', fontSize: '0.76rem' }}>
          ⚠️ {t('hub.devlink.loadError')} {loadError}
          <button onClick={() => { setLoadError(null); setLinked(null); void refresh(); }} className="hub-action-btn" style={{ marginLeft: '10px', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-primary)', borderRadius: '6px', padding: '2px 10px', fontSize: '0.72rem', cursor: 'pointer', outline: 'none' }}>
            {t('hub.devlink.retry')}
          </button>
        </div>
      )}
    </>
  );
}

/** Unlinking a cartridge that still holds memory: the human decides. */
export function UnlinkMemoryDialog({ ctx }: { ctx: DevListCtx }) {
  const { doUnlink, pendingUnlink, setPendingUnlink, t } = ctx;
  return (
    <>
      {/* Unlinking a cartridge that still holds memory — the human governs its
          fate. Keep is the safe default (leftmost, plain); purging is the
          deliberate act and says how much it destroys. Clicking outside
          cancels: a stray click must never be able to erase memory.
          `fixed` (not `absolute`): this section sits deep inside the panel and
          has no positioned ancestor sized to the widget. */}
      {pendingUnlink && (
        <HubDialog
          label={pendingUnlink.cart.displayName ?? pendingUnlink.cart.id ?? ''}
          onCancel={() => setPendingUnlink(null)}
          dismissOnBackdrop
          layer="fixed"
          zIndex={50}
          panelStyle={{ maxWidth: '380px', borderRadius: '12px', padding: '16px', gap: '10px' }}
        >
            <div style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {pendingUnlink.cart.displayName ?? pendingUnlink.cart.id}
            </div>
            <div style={{ fontSize: '11px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
              {/* -1 = the vault exists but its count is unknown (not mounted).
                  Say so rather than print "0", which would understate the loss. */}
              {pendingUnlink.chronicles >= 0
                ? `${pendingUnlink.chronicles} ${t('hub.devlink.unlinkMemory.count')}`
                : t('hub.devlink.unlinkMemory.countUnknown')}
            </div>
            {sandboxImagesLine(t, pendingUnlink.images) && (
              <div style={{ fontSize: '11px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
                {sandboxImagesLine(t, pendingUnlink.images)}
              </div>
            )}
            <div style={{ fontSize: '10px', lineHeight: 1.5, color: 'var(--text-muted)' }}>
              {t('hub.devlink.unlinkMemory.hint')}
            </div>
            <div style={{ display: 'flex', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
              <button
                onClick={() => void doUnlink(pendingUnlink.cart, false)}
                style={{
                  flex: 1, minWidth: '120px', padding: '7px 10px', borderRadius: '8px',
                  background: 'var(--bg-void)', border: '1px solid var(--border-subtle)',
                  color: 'var(--text-primary)', fontSize: '11px', cursor: 'pointer',
                }}
              >
                {t('hub.devlink.unlinkMemory.keep')}
              </button>
              <button
                onClick={() => void doUnlink(pendingUnlink.cart, true)}
                style={{
                  flex: 1, minWidth: '120px', padding: '7px 10px', borderRadius: '8px',
                  background: 'var(--accent-danger-bg)', border: '1px solid var(--accent-danger-text)',
                  color: 'var(--accent-danger-text)', fontSize: '11px', cursor: 'pointer',
                }}
              >
                {t('hub.devlink.unlinkMemory.purge')}
              </button>
              <button
                onClick={() => setPendingUnlink(null)}
                style={{
                  padding: '7px 10px', borderRadius: '8px', background: 'transparent',
                  border: 'none', color: 'var(--text-muted)', fontSize: '11px', cursor: 'pointer',
                }}
              >
                {t('hub.devlink.unlinkMemory.cancel')}
              </button>
            </div>
        </HubDialog>
      )}
    </>
  );
}

/** One linked cartridge on one line: every fact the card holds; the path is in the tooltip. */
export function DevRow({ entry, ctx }: { entry: LinkedRow; ctx: DevListCtx }) {
  const { c, st } = entry;
  const { catalog, commitCell, gapLine, renderActions, repoChecks, storeLoading, t, tasksCell } = ctx;
  const check = repoChecks[c.path];
  const tone = DEV_PUBLISH_COLOR[st];
  return (
    <div data-publish-state={st} style={{ ...rowStyle, borderLeft: `3px solid ${tone}`, opacity: storeLoading ? 0.55 : 1, transition: 'opacity 200ms, border-color 400ms' }}>
      <span title={c.path} style={{ flex: '1 1 180px', minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span aria-hidden style={{ fontSize: '0.9rem', flexShrink: 0 }}>{c.valid ? '🔗' : '⚠️'}</span>
        <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {c.valid ? (c.displayName ?? c.id) : t('hub.devlink.invalid')}
        </span>
      </span>
      <span title={t('hub.devlink.row.version')} style={{ flex: '0 0 64px', fontSize: '0.7rem', fontVariantNumeric: 'tabular-nums', color: 'var(--text-secondary)' }}>
        {c.valid && c.version ? `v${c.version}` : '—'}
      </span>
      <span style={{ flex: '0 1 170px', minWidth: 0 }}>
        {c.valid && st !== 'unknown' && (
          <span style={pillStyle(tone)}>{t(`hub.devlink.state.${st}`).replace('{v}', catalog?.get(c.id ?? '') ?? '')}</span>
        )}
      </span>
      {tasksCell(c.valid ? boardAppTag(c) : undefined)}
      {commitCell(c.path)}
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginLeft: 'auto' }}>
        {renderActions(c, st, tone)}
      </span>
      {gapLine(c, '24px')}
      {c.valid && check && (
        <span style={{ flexBasis: '100%', paddingLeft: '24px', fontSize: '0.7rem', color: check.state === 'error' ? 'var(--accent-danger)' : check.state === 'ok' ? 'var(--accent-success-text)' : 'var(--text-muted)' }}>
          {check.state === 'ok' ? '✓ ' : ''}{check.text}
        </span>
      )}
    </div>
  );
}

/** One submitted app that is not linked on this machine, on one line. */
export function RemoteRow({ entry, ctx }: { entry: RemoteEntry; ctx: DevListCtx }) {
  const { g, roles, st } = entry;
  const { catalog, commitCell, renderRemoteActions, t, tasksCell } = ctx;
  const primary = roles.primary as Submission;
  const actionable = roles.actionable ?? primary;
  const tone = DEV_PUBLISH_COLOR[st];
  return (
    <div data-publish-state={st} style={{ ...rowStyle, borderLeft: `3px solid ${tone}` }}>
      <span style={{ flex: '1 1 180px', minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span aria-hidden style={{ fontSize: '0.9rem', flexShrink: 0 }}>{primary.icon || '🧩'}</span>
        <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {primary.name || primary.appId}
        </span>
        <span style={{ flexShrink: 0, fontSize: '0.66rem', color: 'var(--text-muted)' }}>{t('hub.devlink.notLinked')}</span>
      </span>
      <span title={t('hub.devlink.row.version')} style={{ flex: '0 0 64px', fontSize: '0.7rem', color: 'var(--text-muted)' }}>—</span>
      <span style={{ flex: '0 1 170px', minWidth: 0 }}>
        {st !== 'unknown' && (
          <span style={pillStyle(tone)}>{t(`hub.devlink.state.${st}`).replace('{v}', catalog?.get(primary.appId) ?? '')}</span>
        )}
      </span>
      {tasksCell(primary.name || undefined)}
      {commitCell(undefined)}
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginLeft: 'auto' }}>
        {renderRemoteActions(g, actionable)}
      </span>
    </div>
  );
}

/** One linked cartridge as a card: name, state, path, every action on one row. */
export function DevCard({ entry, ctx }: { entry: LinkedRow; ctx: DevListCtx }) {
  const { c, st } = entry;
  const { catalog, gapLine, renderActions, repoChecks, storeLoading, t } = ctx;
  const check = repoChecks[c.path];
  const repoUrl = c.repository;
  const tone = DEV_PUBLISH_COLOR[st];
  return (
    <div data-publish-state={st} style={{ ...cardStyle, flexDirection: 'column', alignItems: 'stretch', gap: '8px', borderLeft: `4px solid ${tone}`, opacity: storeLoading ? 0.55 : 1, transition: 'opacity 200ms, border-color 400ms, background 400ms', background: st === 'unknown' || st === 'not_submitted' ? cardStyle.background : `color-mix(in srgb, ${tone} 7%, var(--bg-surface))` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '1rem', flexShrink: 0 }}>{c.valid ? '🔗' : '⚠️'}</span>
        <span style={{ flex: '1 1 calc(100% - 36px)', minWidth: 0 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '6px 8px', minWidth: 0, flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {c.valid ? `${c.displayName ?? c.id} · v${c.version}` : t('hub.devlink.invalid')}
            </span>
            {c.valid && st !== 'unknown' && (
              <span style={{ flexShrink: 0, fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.02em', padding: '2px 8px', borderRadius: '999px', color: tone, border: `1px solid ${tone}`, background: `color-mix(in srgb, ${tone} 14%, transparent)` }}>
                {t(`hub.devlink.state.${st}`).replace('{v}', catalog?.get(c.id ?? '') ?? '')}
              </span>
            )}
          </span>
          <span style={{ display: 'block', fontSize: '0.68rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.path}>
            {c.path}
          </span>
        </span>
      </div>

      {/* Every action on ONE row (field, 07/11): the publish action keeps
          its words and its state colour, the others are icons whose
          name is in the tooltip and the accessible label. */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', paddingLeft: '26px' }}>
        {renderActions(c, st, tone)}
      </div>

      {gapLine(c, '26px')}
      {c.valid && check && (
        <span style={{ paddingLeft: '26px', fontSize: '0.72rem', color: check.state === 'error' ? 'var(--accent-danger)' : check.state === 'ok' ? 'var(--accent-success-text)' : 'var(--text-muted)' }}>
          {check.state === 'ok' ? '✓ ' : ''}{check.text}
        </span>
      )}
      {c.valid && !repoUrl && (
        <span style={{ paddingLeft: '26px', fontSize: '0.7rem', color: 'var(--text-muted)' }}>{t('hub.devlink.repoHint')}</span>
      )}
    </div>
  );
}

/** One submitted app that is not linked on this machine, as a card. */
export function RemoteCard({ entry, ctx }: { entry: RemoteEntry; ctx: DevListCtx }) {
  const { g, roles, st } = entry;
  const { catalog, renderRemoteActions, t } = ctx;
  const primary = roles.primary as Submission;
  const actionable = roles.actionable ?? primary;
  const tone = DEV_PUBLISH_COLOR[st];
  return (
    <div data-publish-state={st} style={{ ...cardStyle, flexWrap: 'wrap', alignContent: 'flex-start', borderLeft: `4px solid ${tone}`, background: st === 'unknown' || st === 'not_submitted' ? cardStyle.background : `color-mix(in srgb, ${tone} 7%, var(--bg-surface))` }}>
      <span style={{ fontSize: '1rem', flexShrink: 0 }}>{primary.icon || '🧩'}</span>
      <span style={{ flex: '1 1 calc(100% - 36px)', minWidth: 0, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {primary.name || primary.appId}
        </span>
        {st !== 'unknown' && (
          <span style={{ flexShrink: 0, fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.02em', padding: '2px 8px', borderRadius: '999px', color: tone, border: `1px solid ${tone}`, background: `color-mix(in srgb, ${tone} 14%, transparent)` }}>
            {t(`hub.devlink.state.${st}`).replace('{v}', catalog?.get(primary.appId) ?? '')}
          </span>
        )}
        <span style={{ flexShrink: 0, fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t('hub.devlink.notLinked')}</span>
      </span>
      {renderRemoteActions(g, actionable)}
    </div>
  );
}
