// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useCartridgeActions — what a press on a store card does, and what the store
 * knows about the machine while it does it.
 *
 * Owns the install / update / uninstall / launch actions, the manual update
 * check, the 4 s sync with what is installed and running, and the two banners
 * (error and notice) those actions speak through. One hook rather than two:
 * the poll reads `installingIds`, `installedNonce` and the repository checks,
 * and a launch writes the running set — split, it is plumbing.
 *
 * The actions are plain functions recreated every render on purpose: the
 * update check and the batch update read `apps` and `checking` from the
 * render they run in, and memoising them would freeze a stale list.
 * Extracted from MnemohubWidget.
 *
 * @module mnemohub/useCartridgeActions
 */
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useI18n } from '../../../i18n/useI18n';
import { isNewerVersion, type AppItem } from './appCatalog';
import { applyRepoCheck } from './repoUpdates';
import { explainPluginError, INSTALL_ACTION_KEYS, LAUNCH_ACTION_KEYS } from './pluginErrors';
import { installedMap, reconcileInstalled, type InstalledPluginLite } from './installedSync';
import { recordLaunch } from '../launchApp';
import { purgeRefusalText } from '../../../lib/sandboxImagesLine';
import { internetLooksOff } from '../../../lib/internetCut';

/** Installed cartridges compared per batch in a manual update check. */
const CHECK_BATCH = 8;

/** What a manual check stamps on one installed card. */
function checkedCard(app: AppItem, inst: { version: string; dev: boolean }, latest: Map<string, string>) {
  const iv = inst.version;
  const lv = latest.get(app.id) ?? app.version; // catalog latest, else keep known
  // Dev/workspace installs are never store-updatable.
  return { id: app.id, version: lv, installedVersion: iv, isDev: inst.dev, updateAvailable: !inst.dev && !!iv && isNewerVersion(lv, iv) };
}

/** The notice a finished check leaves: what it found, else what it could not check, else up to date. */
function checkNotice(found: number, unchecked: number, t: ReturnType<typeof useI18n>['t']): string {
  return found > 0
    ? `${found} ${t('hub.update.pendingLabel')}`
    : unchecked > 0 ? t('hub.update.unchecked', { n: unchecked }) : t('hub.update.upToDate');
}

export function useCartridgeActions(
  apps: AppItem[],
  setApps: Dispatch<SetStateAction<AppItem[]>>,
  /** False while the catalog loads: its arrival re-runs the installed sync NOW,
   *  so fresh catalog cards never show « Get » for something installed. */
  catalogLoaded: boolean,
) {
  const { t } = useI18n();
  const [installingIds, setInstallingIds] = useState<Set<string>>(new Set());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Manual update-check job state (batched — see handleCheckUpdates).
  const [checking, setChecking] = useState<boolean>(false);
  const [checkProgress, setCheckProgress] = useState<{ done: number; total: number } | null>(null);
  /**
   * Main's answer for cartridges installed from a repository (the catalog has
   * nothing to say about them). A ref, not state: nothing renders it directly.
   * The 4 s installed sync stamps each rebuilt local card from it, and a fresh
   * answer stamps the cards already on screen.
   */
  const repoChecksRef = useRef<Map<string, CartridgeUpdateCheck>>(new Map());
  /**
   * Bumped when something has just landed on disk, to make the 4 s installed
   * poll run NOW. Without it the store spends up to four seconds still
   * offering to install a cartridge it already has — which is exactly the
   * window a second press lands in.
   */
  const [installedNonce, setInstalledNonce] = useState<number>(0);
  // An app being uninstalled that still owns memory — the human decides its fate
  // before anything is removed (null = no pending question).
  const [pendingUninstall, setPendingUninstall] = useState<
    { app: AppItem; chronicles: number; images?: number } | null
  >(null);

  /**
   * Every cartridge id on this machine, whatever brought it here — including
   * the dev-workspace scan that the grid leaves out on purpose.
   *
   * 🚨 The announcements cannot be derived from `apps` alone. In dev, a
   * cartridge that also lives in `apps/` is listed under its workspace copy
   * (dev && !linked), which the grid drops, so its announced tile kept
   * offering to spend the slot again on a cartridge already installed (field,
   * 2026-10-02: Cosmos 0.2.0 installed, tile still showing « Add… »).
   */
  const [machineIds, setMachineIds] = useState<ReadonlySet<string>>(() => new Set());

  /**
   * Cartridges that are already RUNNING — in their own window (main owns that
   * registry) or as a widget on the canvas (SpatialCanvas broadcasts it).
   *
   * This is only how the UI *learns*: the guard that actually prevents a second
   * copy lives in main's window registry, because a click can also come from
   * the dock or a deep link, where this component has no say.
   */
  const [windowRunning, setWindowRunning] = useState<Set<string>>(new Set());
  const [canvasRunning, setCanvasRunning] = useState<Set<string>>(new Set());
  const runningIds = useMemo(
    () => new Set([...windowRunning, ...canvasRunning]),
    [windowRunning, canvasRunning],
  );

  /**
   * A launch in flight. Held in a ref, not state: two clicks in the same tick
   * would both read the same stale state and both go through — the whole point
   * is to reject the second one before React re-renders.
   */
  const launchingRef = useRef<Set<string>>(new Set());

  // Auto-dismiss transient banners after 5s (no manual close needed; the × still works).
  useEffect(() => {
    if (!errorMessage) return;
    const timer = setTimeout(() => setErrorMessage(null), 5000);
    return () => clearTimeout(timer);
  }, [errorMessage]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const onCanvas = (e: Event) => {
      const ids = (e as CustomEvent<{ ids?: string[] }>).detail?.ids;
      if (Array.isArray(ids)) setCanvasRunning(new Set(ids));
    };
    window.addEventListener('mnemo:canvas-cartridges', onCanvas);
    return () => window.removeEventListener('mnemo:canvas-cartridges', onCanvas);
  }, []);

  // Sync installed statuses from main process PluginManager
  useEffect(() => {
    let active = true;

    const syncInstalledPlugins = async () => {
      try {
        // Same 4 s tick as the installed sync — a cartridge window can be
        // closed from the OS, and no event reaches us when it is.
        window.mnemo.plugins.running()
          .then(r => { if (r?.success && r.data && active) setWindowRunning(new Set(r.data.windows)); })
          .catch(err => console.warn('[MnemoHub] running windows read failed:', err));

        const res = await window.mnemo.plugins.getInstalled();
        if (res.success && res.plugins && active) {
          const plugins = res.plugins as InstalledPluginLite[];
          const installed = installedMap(plugins);
          // Same set as last tick = same object, so the 4 s poll does not
          // re-derive the announcements for nothing.
          setMachineIds(prev => (prev.size === installed.size && [...installed.keys()].every(id => prev.has(id))
            ? prev
            : new Set(installed.keys())));
          setApps(prev => reconcileInstalled(prev, plugins, {
            installingIds,
            localDeveloper: t('hub.localDev'),
            repoCheck: (id) => repoChecksRef.current.get(id),
          }));
        }
      } catch (err) {
        console.error('[MnemoHub] Error checking installed plugins:', err);
      }
    };

    syncInstalledPlugins();
    const interval = setInterval(syncInstalledPlugins, 4000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [installingIds, t, installedNonce, setApps, catalogLoaded]);

  /**
   * Ask main whether cartridges installed from a repository published a newer
   * version, and stamp the local cards. Main caches the answer (1 h; `force`
   * keeps a 1 min floor), so opening the Hub is one IPC and usually no network.
   * Returns how many updates were found and how many cartridges could not be
   * checked, or null when the whole check failed — 🎭 a failed check draws
   * NOTHING on the cards, and the « Check » notice never calls it up to date.
   */
  const refreshRepoChecks = useCallback(async (force: boolean): Promise<{ found: number; unchecked: number } | null> => {
    try {
      const res = await window.mnemo.plugins.checkUpdates({ force });
      if (!res.success || !res.data) {
        console.warn('[MnemoHub] repository update check failed:', res.error);
        return null;
      }
      const map = new Map(res.data.results.map(r => [r.id, r]));
      repoChecksRef.current = map;
      setApps(prev => prev.map(a => (a.local ? applyRepoCheck(a, map.get(a.id)) : a)));
      return {
        found: res.data.results.filter(r => r.status === 'update').length,
        unchecked: res.data.results.filter(r => r.status === 'unknown').length,
      };
    } catch (err) {
      console.warn('[MnemoHub] repository update check threw:', err);
      return null;
    }
  }, [setApps]);

  // Opening the Hub asks once (main answers from its cache when fresh).
  useEffect(() => {
    void refreshRepoChecks(false);
  }, [refreshRepoChecks]);

  // Handle actual git cloning install
  const handleInstall = async (app: AppItem) => {
    // Fast path: the browser reports no connection. Skip the doomed download and
    // show the explicit offline message immediately (main-side detection below is
    // the reliable backstop for captive portals where navigator.onLine lies).
    // The title-bar internet cut counts as offline too (doc 284 §13).
    if (await internetLooksOff()) {
      setErrorMessage(t('hub.err.offline'));
      return;
    }
    setInstallingIds(prev => {
      const copy = new Set(prev);
      copy.add(app.id);
      return copy;
    });
    setApps(prev => prev.map(a => a.id === app.id ? { ...a, status: 'installing' } : a));
    setErrorMessage(null);

    try {
      const res = await window.mnemo.plugins.install(app.id, app.gitUrl);
      if (res.success) {
        setApps(prev => prev.map(a => a.id === app.id ? { ...a, status: 'installed' } : a));
      } else if (res.error === 'ALREADY_INSTALLED') {
        // 🚨 Not a failure: the state the press asked for already holds. The
        // external door learned this; this door is the other half, and here it
        // would have been the red ⚠️ bar — about nothing — plus a card flipped
        // back to "Get" for a cartridge that is on disk.
        setApps(prev => prev.map(a => a.id === app.id ? { ...a, status: 'installed' } : a));
        setInstalledNonce(n => n + 1);
      } else {
        // The table is shared with the two side-load doors (pluginErrors). This
        // chain used to word four codes inline and print the rest, so a catalog
        // miss came back as a literal DEV_LINK_LICENSE_REQUIRED and a corrupted
        // download as SHA256_MISMATCH.
        setErrorMessage(explainPluginError(
          res.error, t,
          code => `${t('hub.err.installFailed')} ${app.displayName}: ${code}`,
          INSTALL_ACTION_KEYS));
        setApps(prev => prev.map(a => a.id === app.id ? { ...a, status: 'available' } : a));
      }
    } catch (err) {
      setErrorMessage(`${t('hub.err.installError')}: ${err instanceof Error ? err.message : String(err)}`);
      setApps(prev => prev.map(a => a.id === app.id ? { ...a, status: 'available' } : a));
    } finally {
      setInstallingIds(prev => {
        const copy = new Set(prev);
        copy.delete(app.id);
        return copy;
      });
    }
  };

  // Update one installed cartridge to the catalog's latest version (main re-installs:
  // fresh tarball download for free, fresh gated download for premium). Returns success.
  const handleUpdate = async (app: AppItem): Promise<boolean> => {
    if (await internetLooksOff()) {
      setErrorMessage(t('hub.err.offline'));
      return false;
    }
    setInstallingIds(prev => new Set(prev).add(app.id));
    setApps(prev => prev.map(a => a.id === app.id ? { ...a, status: 'installing' } : a));
    setErrorMessage(null);
    try {
      const res = await window.mnemo.plugins.update(app.id, app.gitUrl);
      if (res.success) {
        setApps(prev => prev.map(a => a.id === app.id
          ? { ...a, status: 'installed', updateAvailable: false, installedVersion: a.version }
          : a));
        return true;
      }
      // plugins:update runs through the same installCartridge routing, so it
      // inherits every gate the install path has.
      setErrorMessage(explainPluginError(
        res.error, t,
        code => `${t('hub.err.updateFailed')} ${app.displayName}: ${code}`,
        INSTALL_ACTION_KEYS));
      setApps(prev => prev.map(a => a.id === app.id ? { ...a, status: 'installed' } : a));
      return false;
    } catch (err) {
      setErrorMessage(`${t('hub.err.updateFailed')} ${app.displayName}: ${err instanceof Error ? err.message : String(err)}`);
      setApps(prev => prev.map(a => a.id === app.id ? { ...a, status: 'installed' } : a));
      return false;
    } finally {
      setInstallingIds(prev => { const c = new Set(prev); c.delete(app.id); return c; });
    }
  };

  // Manual "Check for updates" job: re-fetch the signed catalog (fresh latest
  // versions) + the installed set, then compare installed cartridges in BATCHES so
  // the pass stays responsive and scales to many apps (progress is shown live).
  const handleCheckUpdates = async () => {
    if (checking) return;
    setChecking(true);
    setErrorMessage(null);
    setNotice(null);
    try {
      const [catRes, instRes, repo] = await Promise.all([
        window.mnemo.catalog.get(),
        window.mnemo.plugins.getInstalled(),
        refreshRepoChecks(true),
      ]);
      // 🎭 Either side unread = nothing was checked. Comparing against an empty
      // list concluded "up to date" for every cartridge on the machine.
      if (!catRes.success || !catRes.data || !instRes.success || !instRes.plugins) {
        const reason = (!catRes.success || !catRes.data ? catRes.error : instRes.error) ?? 'UNKNOWN';
        setErrorMessage(`${t('hub.update.checkFailed')}: ${reason}`);
        return;
      }
      const latest = new Map<string, string>();
      for (const a of catRes.data.apps) latest.set(a.id, a.version);
      const installed = installedMap(instRes.plugins as InstalledPluginLite[]);

      // Local cards are answered by the repository check above, not the catalog.
      const installedList = apps.filter(a => installed.has(a.id) && !a.local);
      setCheckProgress({ done: 0, total: installedList.length });
      let found = repo?.found ?? 0;
      // An install whose version could not be read was not checked either.
      let unreadVersions = 0;

      for (let i = 0; i < installedList.length; i += CHECK_BATCH) {
        const batch = installedList.slice(i, i + CHECK_BATCH);
        const results = batch.flatMap(app => {
          const inst = installed.get(app.id);
          if (!inst) return [];
          if (!inst.dev && !inst.version) unreadVersions++;
          return [checkedCard(app, inst, latest)];
        });
        found += results.filter(r => r.updateAvailable).length;
        const byId = new Map(results.map(r => [r.id, r]));
        setApps(prev => prev.map(a => {
          const patch = byId.get(a.id);
          return patch ? { ...a, ...patch } : a;
        }));
        setCheckProgress({ done: Math.min(i + CHECK_BATCH, installedList.length), total: installedList.length });
        // Yield between batches so progress renders and the UI never freezes.
        await new Promise(r => setTimeout(r, 150));
      }

      // "Up to date" only when every cartridge was actually checked.
      const unchecked = (repo ? repo.unchecked : apps.filter(a => a.local && !a.isDev).length) + unreadVersions;
      setNotice(checkNotice(found, unchecked, t));
    } catch (err) {
      setErrorMessage(`${t('hub.update.checkFailed')}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setChecking(false);
      setCheckProgress(null);
    }
  };

  // Batch update: update the given cartridges (one shelf's batch), sequentially.
  const handleUpdateAll = async (pending: AppItem[]) => {
    for (const app of pending) {
      await handleUpdate(app);
    }
  };

  /**
   * Uninstalling removes the app; its MEMORY is a separate thing the human owns.
   * So ask first — but only when there is something to lose. An app that never
   * wrote anything is uninstalled straight away rather than being made to answer
   * a question about nothing.
   */
  const handleUninstall = async (app: AppItem) => {
    setErrorMessage(null);
    try {
      const info = await window.mnemo.vault.appSandboxInfo(app.id);
      if (info?.success && info.exists) {
        setPendingUninstall({ app, chronicles: info.chronicles ?? -1, images: info.images });
        return;
      }
    } catch (err) {
      // Never block an uninstall on the memory question: fall through and
      // uninstall, leaving the vault behind (purgeable later from its panel).
      console.warn('[MnemoHub] appSandboxInfo failed, uninstalling without asking:', err);
    }
    await doUninstall(app, false);
  };

  /**
   * Uninstall, then purge only if the human asked AND the uninstall succeeded.
   * That order is deliberate: erasing the memory of an app that is still
   * installed (because the uninstall failed) would be the one unrecoverable
   * mistake here. The reverse leaves an orphan vault, which its panel can purge.
   */
  const doUninstall = async (app: AppItem, purgeMemory: boolean) => {
    setPendingUninstall(null);
    setErrorMessage(null);
    try {
      const res = await window.mnemo.plugins.uninstall(app.id);
      if (!res.success) {
        setErrorMessage(explainPluginError(
          res.error, t, code => `${t('hub.err.uninstallFailed')}: ${code}`));
        return;
      }
      setApps(prev => prev.map(a => a.id === app.id ? { ...a, status: 'available' } : a));

      if (purgeMemory) {
        const purged = await window.mnemo.vault.purgeAppSandbox(app.id);
        if (!purged?.success) {
          setErrorMessage(purgeRefusalText(t, purged?.error) ?? `${t('hub.err.purgeFailed')}: ${purged?.error}`);
        }
      }
    } catch (err) {
      setErrorMessage(`${t('hub.err.uninstallError')}: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Launch standalone app
  const handleLaunchWindow = async (app: AppItem) => {
    // Re-entry guard for the impatient double-click. Main refuses to build a
    // second window anyway (it focuses the first), so this only spares a
    // pointless round-trip — the correctness lives there, not here.
    if (launchingRef.current.has(app.id)) return;
    launchingRef.current.add(app.id);
    setErrorMessage(null);
    try {
      const res = await window.mnemo.plugins.launchWindow(app.id);
      // Optimistic: the 4 s sync would otherwise leave the card looking idle
      // for up to four seconds after the window is already on screen.
      if (res.success) {
        setWindowRunning(prev => new Set(prev).add(app.id));
        recordLaunch(app.id);
      }
      if (!res.success) {
        setErrorMessage(explainPluginError(
          res.error, t,
          code => `${t('hub.err.launchFailed')}: ${code}`,
          LAUNCH_ACTION_KEYS));
      }
    } catch (err) {
      setErrorMessage(`${t('hub.err.launchError')}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      launchingRef.current.delete(app.id);
    }
  };

  // Run pluggable widget on Spatial Canvas
  const handleRunWidget = async (app: AppItem) => {
    // Same re-entry guard: this path awaits getInstalled() before dispatching,
    // so two fast clicks would otherwise fire two launch events. The canvas
    // dedupes by widget id, but the second event still re-raises and re-runs
    // the whole mount path for nothing.
    if (launchingRef.current.has(app.id)) return;
    launchingRef.current.add(app.id);
    try {
      // Counted on the press: the canvas mounts from the event, it does not answer.
      recordLaunch(app.id);
      // Find actual manifest from loaded plugins
      const res = await window.mnemo.plugins.getInstalled();
      if (res.success && res.plugins) {
        const found = res.plugins.find((p: { id: string }) => p.id === app.id) as { id: string; manifest?: Record<string, unknown> } | undefined;
        if (found) {
          window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', {
            detail: { id: found.id, manifest: found.manifest },
          }));
          return;
        }
      }

      // Not in the installed set (yet): launch from what the card knows.
      window.dispatchEvent(new CustomEvent('mnemo:launch-cartridge', {
        detail: {
          id: app.id,
          manifest: {
            name: app.name,
            displayName: app.displayName,
            widgets: app.widgets || [{ id: 'main', name: app.displayName }],
            entrypoints: { renderer: 'index.html' },
          },
        },
      }));
    } catch (err) {
      console.error('[MnemoHub] Error running widget:', err);
    } finally {
      launchingRef.current.delete(app.id);
    }
  };

  return {
    installingIds, errorMessage, setErrorMessage, notice, setNotice,
    checking, checkProgress, repoChecksRef, setInstalledNonce,
    pendingUninstall, setPendingUninstall, machineIds, runningIds,
    handleInstall, handleUpdate, handleCheckUpdates, handleUpdateAll,
    handleUninstall, doUninstall, handleLaunchWindow, handleRunWidget,
  };
}
