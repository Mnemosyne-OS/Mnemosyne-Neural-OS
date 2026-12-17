// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * VaultSlugSection — the button on the bridge doc 65 F1 lot 4 built and left
 * unreachable.
 *
 * `vaultSlug:plan` and `vaultSlug:stage` have shipped since lot 4. The preload
 * exposes both. Nothing in the renderer ever called them, so on 2026-09-19 a
 * tester's install had three cartridges writing into one database with no way
 * for anyone to find out, let alone act.
 *
 * ## What this surface may promise
 *
 * Nothing is renamed here. Staging writes a plan; `boot/slugMigration` applies
 * it before anything mounts, because SQLite holds file locks on open databases
 * and Windows refuses to rename one.
 *
 * ## Why an unsafe plan gets no button at all
 *
 * 🚨 Two vaults sharing a file may have interleaved rows, and no rename
 * separates them. Main refuses that plan (`PLAN_NOT_SAFE`), so a button here
 * would be a control that cannot work. A DISABLED button reads as a dead
 * control (doc 96 §12), so the blockers take its place and say why. Under each
 * shared file the card says what it holds (doc 67 §6): an EMPTY one is split at
 * the next boot and is not called mixed memory; one with rows is counted by the
 * vault each entry names, and nothing is moved.
 *
 * 🎭 `legacyBytes` is `null` when the file could not be measured. That prints
 * nothing, never `0 MB`: a size nobody read is not an empty database.
 *
 * [DOC-65-F1]
 */
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { withIpcTimeout } from '../../../lib/ipcTimeout';

type PlanData = {
  plan: VaultSlugPlan; report: string; staged: boolean; labels?: Record<string, string>;
  census?: Record<string, VaultSlugCollisionCensus>;
};

const card = {
  padding: '10px 12px',
  borderRadius: '8px',
  border: '1px solid var(--border-subtle, rgba(255,255,255,0.08))',
  fontSize: '12px',
} as const;

const danger = {
  ...card,
  background: 'var(--accent-danger-bg, rgba(255,68,68,0.08))',
  border: '1px solid var(--accent-danger-border, rgba(255,68,68,0.25))',
  color: 'var(--accent-danger-text, #ff6b6b)',
  fontSize: '11px',
} as const;

/** 🎭 An unmeasured size prints nothing. Only a measured one becomes a number. */
function sizeLabel(bytes: number | null): string {
  if (bytes === null) return '';
  return ` (${(bytes / 1024 / 1024).toFixed(1)} MB)`;
}

/**
 * What one shared database holds, under its collision line (doc 67 §6). The
 * counts read the vault name each entry carries, which its writer filled in:
 * the title says so, and a name that matches no vault of the group is shown
 * apart, never given to one. 🎭 Not read = nothing printed; unreadable = said,
 * never a zero.
 */
function CensusLines({ census, vaults, nameOf, t }: {
  census: VaultSlugCollisionCensus | undefined;
  vaults: ReadonlyArray<{ id: string; displayName: string }>;
  nameOf: (v: { id: string; displayName: string }) => string;
  t: ReturnType<typeof useI18n>['t'];
}): JSX.Element | null {
  if (!census) return null;
  const line = { marginTop: '2px', paddingLeft: '10px', color: 'var(--text-muted)' } as const;
  if (census.state === 'unreadable') {
    return <div style={line}>{t('vaultSlug.censusUnreadable').replace('{error}', census.error)}</div>;
  }
  if (census.state === 'empty') return <div style={line}>{t('vaultSlug.censusEmpty')}</div>;
  if (census.state === 'emptied') return <div style={line}>{t('vaultSlug.censusEmptied')}</div>;
  return (
    <div style={line}>
      <div>{t('vaultSlug.censusTitle')}</div>
      {census.byVault.map((b) => {
        const v = vaults.find((x) => x.id === b.id);
        return (
          <div key={b.id}>
            {t('vaultSlug.censusVault').replace('{vault}', v ? nameOf(v) : b.id).replace('{n}', String(b.n))}
          </div>
        );
      })}
      {census.unattributed.map((u) => (
        <div key={`label:${u.label}`}>
          {t('vaultSlug.censusUnattributed')
            .replace('{label}', u.label || t('vaultSlug.censusNoLabel'))
            .replace('{n}', String(u.n))}
        </div>
      ))}
      {census.otherRows > 0 && (
        <div>{t('vaultSlug.censusOther').replace('{n}', String(census.otherRows))}</div>
      )}
    </div>
  );
}

export default function VaultSlugSection(): JSX.Element {
  const { t } = useI18n();
  const [data, setData] = useState<PlanData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stagedNow, setStagedNow] = useState<number | null>(null);

  const load = useCallback(async (): Promise<void> => {
    // The plan reads every shared database main-side: bounded like any IPC.
    const res = await withIpcTimeout(window.mnemo.vaultSlug.plan(), 'vaultSlug.plan');
    if (!res.success || !res.data) {
      // 🎭 A plan we could not build is NOT "your vaults are fine". Saying so
      // would clear someone whose databases were never looked at.
      setError(res.error ?? 'PLAN_FAILED');
      return;
    }
    setError(null);
    setData(res.data);
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        await load();
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      alive = false;
    };
  }, [load]);

  const stage = async (): Promise<void> => {
    setBusy(true);
    try {
      const res = await withIpcTimeout(window.mnemo.vaultSlug.stage(), 'vaultSlug.stage');
      if (!res.success || !res.data) {
        setError(res.error ?? 'STAGE_FAILED');
        return;
      }
      setError(null);
      setStagedNow(res.data.staged);
      // The plan the human is looking at is now stale: re-read it so the panel
      // shows the staged state rather than the button that produced it.
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const plan = data?.plan ?? null;
  const renames = plan ? plan.entries.filter((e) => !e.noop && e.legacyExists && !e.targetExists) : [];
  // An app's vault by the app's name; the folder name when main sent none.
  const nameOf = (v: { id: string; displayName: string }): string => data?.labels?.[v.id] ?? v.displayName;
  // A vault already on its own database is not "renamed onto" it: that file is its own.
  const occupied = plan
    ? plan.entries.filter((e) => !e.noop && !e.onSlug && e.legacyExists && e.targetExists)
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }} data-testid="vault-slug">
      {/* The title is its card's (Settings › Vaults). */}
      <p style={{ fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 }}>
        {t('vaultSlug.hint')}
      </p>

      {error && <div style={danger}>{t('vaultSlug.error')} {error}</div>}

      {data === null && !error && (
        <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{t('vaultSlug.loading')}</p>
      )}

      {/* `data` is tested first so the branch reads `data.staged` and
          `data.report` without a non-null assertion. `plan` is derived from it. */}
      {data && plan && (
        <>
          <div style={{ ...card, color: 'var(--text-muted)' }}>
            {t('vaultSlug.health')
              .replace('{total}', String(plan.health.total))
              .replace('{truncated}', String(plan.health.truncated))
              .replace('{collisions}', String(plan.health.collisions))
              .replace('{margin}', String(plan.health.marginChars))}
          </div>

          {/* The finding that matters, named vault by vault. A count alone does
              not tell anyone WHICH of their vaults is affected. */}
          {plan.collisions.length > 0 && (
            <div style={danger}>
              <div style={{ marginBottom: '4px' }}>{t('vaultSlug.collisionsTitle')}</div>
              {plan.collisions.map((c) => (
                <div key={c.dbFileName} style={{ marginTop: '2px' }}>
                  {t('vaultSlug.collisionLine')
                    .replace('{vaults}', c.vaults.map(nameOf).join(' · '))
                    .replace('{file}', c.dbFileName)}
                  <CensusLines census={data.census?.[c.dbFileName]} vaults={c.vaults} nameOf={nameOf} t={t} />
                </div>
              ))}
            </div>
          )}

          {data.staged && (
            <div style={{ ...card, color: 'var(--text-primary)' }}>
              {stagedNow === null
                ? t('vaultSlug.stagedAlready')
                : t('vaultSlug.stagedNow').replace('{n}', String(stagedNow))}
            </div>
          )}

          {/* 🚨 No button on an unsafe plan. Main refuses it, so a control here
              could only fail. The reason takes its place. */}
          {!plan.safe && (
            <div style={danger}>
              <div style={{ marginBottom: '4px' }}>{t('vaultSlug.blocked')}</div>
              {plan.collisions.map((c) => (
                <div key={c.dbFileName} style={{ marginTop: '2px' }}>
                  {/* An empty shared database is not "memory already mixed":
                      nothing was written, and the next boot splits it. */}
                  • {t(data.census?.[c.dbFileName]?.state === 'empty' ? 'vaultSlug.blockedSharedEmpty' : 'vaultSlug.blockedShared')
                    .replace('{vaults}', c.vaults.map(nameOf).join(' · '))}
                </div>
              ))}
              {occupied.map((e) => (
                <div key={e.id} style={{ marginTop: '2px' }}>
                  • {t('vaultSlug.blockedOccupied').replace('{vault}', nameOf(e)).replace('{file}', e.slugDbFileName)}
                </div>
              ))}
              {(plan.otherBlockers ?? []).map((b) => (
                <div key={b} style={{ marginTop: '2px' }}>• {b}</div>
              ))}
            </div>
          )}

          {plan.safe && !data.staged && renames.length === 0 && (
            <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{t('vaultSlug.nothingToDo')}</p>
          )}

          {plan.safe && !data.staged && renames.length > 0 && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {renames.map((e) => (
                  <div key={e.id} style={{ ...card, color: 'var(--text-muted)' }}>
                    <div style={{ color: 'var(--text-primary)' }}>
                      {nameOf(e)}{sizeLabel(e.legacyBytes)}
                    </div>
                    <div style={{ fontSize: '11px', marginTop: '2px' }}>{e.legacyDbFileName}</div>
                    <div style={{ fontSize: '11px' }}>{e.slugDbFileName}</div>
                  </div>
                ))}
              </div>
              <div>
                <button type="button" onClick={() => void stage()} disabled={busy}>
                  {busy ? t('vaultSlug.staging') : t('vaultSlug.stage')}
                </button>
              </div>
              <p style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {t('vaultSlug.stageHint')}
              </p>
            </>
          )}

          {/* The plain-text dry run, which is the artefact someone stares at
              before agreeing to touch their memory. Closed by default. */}
          <details>
            <summary style={{ fontSize: '11px', color: 'var(--text-muted)', cursor: 'pointer' }}>
              {t('vaultSlug.reportSummary')}
            </summary>
            <pre
              style={{
                ...card,
                marginTop: '6px',
                whiteSpace: 'pre-wrap',
                fontSize: '11px',
                color: 'var(--text-muted)',
                maxHeight: '320px',
                overflow: 'auto',
              }}
            >
              {data.report}
            </pre>
          </details>
        </>
      )}
    </div>
  );
}
