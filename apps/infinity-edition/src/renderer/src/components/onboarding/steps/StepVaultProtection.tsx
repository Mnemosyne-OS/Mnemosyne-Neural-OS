// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVaultProtection — the last onboarding step: opting IN to keeping a vault local.
 *
 * PERSONAL and DREAM vaults used to be created with `protection: 'MAXIMUM'`. Every
 * consequence of that landed over a choice the user had never made and could not
 * see — reported in real use as "I have no protected vault" while two were being
 * withheld from every answer, and on a single-profile install it meant zero memory
 * in the default scope. Vaults are now born NORMAL, and this is where the choice is
 * actually offered.
 *
 * Deliberately NOT alarmist. It comes last, it is skippable in one click, and it
 * frames protection as something you may want for a couple of vaults rather than as
 * a hazard you must defend against. Nothing here says "risk", "leak" or "danger":
 * the honest statement is what protection DOES, and that it can be changed later.
 *
 * Writes straight to each manifest via vault:updateManifest — the same field the
 * Settings → Vaults control writes, so there is exactly one representation of the
 * decision and no onboarding-only state to reconcile.
 */
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import type { OnboardingProfile } from '../Onboarding';

/** The subset of a scanned manifest this step needs. */
interface VaultRow {
  absolutePath: string;
  displayName: string;
  icon: string;
  /** Already MAXIMUM on disk — shown checked and left alone unless unchecked. */
  alreadyProtected: boolean;
  permissions: Record<string, unknown>;
}

interface ScannedNode {
  manifest?: {
    absolutePath?: string;
    displayName?: string;
    icon?: string;
    permissions?: Record<string, unknown> & { protection?: string };
  };
  children?: ScannedNode[];
}

/** Depth-first flatten — sub-vaults are protectable in their own right. */
function flatten(nodes: ScannedNode[], out: VaultRow[] = []): VaultRow[] {
  for (const n of nodes) {
    const m = n.manifest;
    if (m?.absolutePath) {
      out.push({
        absolutePath: m.absolutePath,
        displayName: m.displayName ?? m.absolutePath,
        icon: m.icon ?? '🗂',
        alreadyProtected: m.permissions?.protection === 'MAXIMUM',
        permissions: m.permissions ?? {},
      });
    }
    if (n.children?.length) flatten(n.children, out);
  }
  return out;
}

interface Props { onNext: (data: Partial<OnboardingProfile>) => void; }

/**
 * The protection choice is written straight to the manifests, so nothing about it
 * goes into the onboarding profile — `onNext({})` advances without claiming to have
 * collected anything.
 */
export default function StepVaultProtection({ onNext }: Props): JSX.Element {
  const { t } = useI18n();
  const [rows, setRows] = useState<VaultRow[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await window.mnemo.vault.scanTree() as { nodes?: ScannedNode[] };
        if (cancelled) return;
        const found = flatten(res?.nodes ?? []);
        setRows(found);
        // A vault already MAXIMUM on disk starts checked: this screen must never be
        // the thing that quietly REMOVES a protection somebody already has.
        setPicked(new Set(found.filter(v => v.alreadyProtected).map(v => v.absolutePath)));
      } catch (err) {
        console.warn('[StepVaultProtection] vault scan failed:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const toggle = (path: string) => {
    setPicked(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  };

  const apply = async () => {
    setSaving(true);
    try {
      // Only the rows whose state actually CHANGED are written. Rewriting a manifest
      // that already says what we want would restamp a file for nothing.
      for (const v of rows) {
        const want = picked.has(v.absolutePath);
        if (want === v.alreadyProtected) continue;
        await window.mnemo.vault.updateManifest(v.absolutePath, {
          permissions: { ...v.permissions, protection: want ? 'MAXIMUM' : 'NORMAL' },
        } as Parameters<typeof window.mnemo.vault.updateManifest>[1]);
      }
    } catch (err) {
      // Never block the end of onboarding on this: the same choice is available in
      // Settings → Vaults, and stranding someone on the last screen is worse.
      console.warn('[StepVaultProtection] could not write protection:', err);
    } finally {
      setSaving(false);
      onNext({});
    }
  };

  // Nothing to offer (no vault scanned) → do not show an empty screen.
  //
  // 🚨 `onNext` is `next` from Onboarding.tsx, recreated on every render (it is
  // not wrapped in useCallback). Calling it here runs `setProfile`, which
  // re-renders the wizard and hands this step a NEW `onNext` — the dependency
  // array sees that and reruns the effect, calling the new `onNext` again,
  // which re-renders again... This step stays mounted through the whole loop
  // because `finalize()` (what a last-step onNext resolves to) is async and
  // never changes `currentStep`, so nothing unmounts it between iterations.
  // The guard makes the auto-skip fire at most once per mount, however many
  // times the effect itself reruns.
  const skippedEmptyRef = useRef(false);
  useEffect(() => {
    if (!loading && rows.length === 0 && !skippedEmptyRef.current) {
      skippedEmptyRef.current = true;
      onNext({});
    }
  }, [loading, rows.length, onNext]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: 'var(--text-primary)' }}>
          {t('onboarding.protection.title')}
        </h2>
        <p style={{ margin: '8px 0 0', fontSize: 12.5, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
          {t('onboarding.protection.intro')}
        </p>
        <p style={{ margin: '6px 0 0', fontSize: 11.5, lineHeight: 1.55, color: 'var(--text-muted)' }}>
          {t('onboarding.protection.effect')}
        </p>
      </div>

      {loading ? (
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('onboarding.protection.loading')}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 260, overflowY: 'auto' }}>
          {rows.map(v => {
            const on = picked.has(v.absolutePath);
            return (
              <button
                key={v.absolutePath}
                type="button"
                onClick={() => toggle(v.absolutePath)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left',
                  padding: '9px 12px', borderRadius: 8, cursor: 'pointer',
                  background: on ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 10%, transparent)' : 'transparent',
                  border: `1px solid ${on ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 35%, transparent)' : 'var(--border-subtle)'}`,
                  color: 'var(--text-primary)', transition: 'background 150ms, border-color 150ms',
                }}
              >
                <span style={{
                  width: 14, height: 14, borderRadius: 4, flexShrink: 0,
                  border: `1px solid ${on ? 'var(--accent-violet, #7c4dff)' : 'var(--border-subtle)'}`,
                  background: on ? 'var(--accent-violet, #7c4dff)' : 'transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 10, color: '#fff', lineHeight: 1,
                }}>{on ? '✓' : ''}</span>
                <span style={{ fontSize: 13 }}>{v.icon}</span>
                <span style={{ flex: 1, minWidth: 0, fontSize: 12.5 }}>{v.displayName}</span>
                {on && (
                  <span style={{ fontSize: 10, color: 'var(--text-muted)', flexShrink: 0 }}>
                    {t('onboarding.protection.staysLocal')}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 2 }}>
        <button
          type="button"
          onClick={apply}
          disabled={saving}
          style={{
            padding: '9px 18px', borderRadius: 8, cursor: saving ? 'wait' : 'pointer',
            fontSize: 12.5, fontWeight: 600,
            background: 'var(--accent-violet, #7c4dff)', border: 'none', color: '#fff',
          }}
        >
          {picked.size > 0 ? t('onboarding.protection.confirm') : t('onboarding.protection.none')}
        </button>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          {t('onboarding.protection.later')}
        </span>
      </div>
    </div>
  );
}
