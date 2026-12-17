// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * StepVaultWorkspace — Onboarding Vault
 *
 * Combines Workspace Name selection (with filesystem invalid characters validation),
 * Folder location selection, multi-folder Obsidian notes vault linking and custom
 * vault mapping, and vital data storage warnings in a unified screen.
 */
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldAlert, FolderOpen, Check } from 'lucide-react';
import type { OnboardingProfile } from '../Onboarding';
import { useI18n } from '../../../i18n/useI18n';
import StepObsidianFolders, { type ObsidianFolderEntry } from './StepObsidianFolders';
import { defaultCheckedExtensions } from './noteExtensions';
import InfinityLogo from '../InfinityLogo';
import { readDeclaredFolders, readObsidianPicks, type NoteSource } from '../declaredNoteFolders';
import { withIpcTimeout } from '../../../lib/ipcTimeout';
import { useRepoTriage } from '../../vault/repoTriage/useRepoTriage';
import { NOTION_VAULT_COLOR, NOTION_VAULT_ICON, NOTION_VAULT_NAME, isNotionVaultName } from '../../settings/pages/notionToMemory';

interface Props {
  profile:          Partial<OnboardingProfile>;
  aiName:           string;
  identity:         string[];
  workspaceFolders: string[]; // local folders from StepGit → DocWatch targets
  workspaceRepos:   string[]; // git repos from StepGit → metadata
  onNext:           (data: Partial<OnboardingProfile>) => void;
  onCreating?:      (creating: boolean) => void;
}

type SubStep = 'setup' | 'creating';

/** The manifest fields this step actually consumes from vault:initialize / vault:create. */
interface VaultManifestLike {
  id: string;
  displayName: string;
  absolutePath: string;
  type?: string;
}

/** What a project folder lets into memory: code and its docs, never binaries (node_modules, dist, .git are DocWatch's own skips). */
const PROJECT_EXTENSIONS = ['md', 'txt', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'py', 'rs', 'go', 'java', 'kt', 'swift', 'c', 'h', 'cpp', 'cs', 'rb', 'php', 'json', 'yaml', 'yml', 'toml', 'sql', 'sh', 'css', 'html', 'vue', 'svelte'];
/** A repo URL's last segment without .git: « github.com/me/atlas.git » → « atlas ». */
const repoName = (url: string) => (url.trim().replace(/\.git$/i, '').split(/[\/:]/).filter(Boolean).pop() ?? '').toLowerCase();
const folderName = (path: string) => (path.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? path);
/**
 * The option a Notion folder defaults to: the « Notion » vault, the one
 * Settings › Connectors puts a Notion import into (notionToMemory, doc 197).
 */
const NOTION_OPTION = 'notion';
/** The usages whose template is a DEV vault (core getProfileVaultTemplates): the projects go there. */
const DEV_PROFILES = ['developer', 'maker'];

/** Whether a vault manifest is the one a usage or a custom vault option names. */
function matchesManifest(manifest: Partial<VaultManifestLike> | null | undefined, profileId: string): boolean {
  if (!manifest?.displayName) return false;
  const name = manifest.displayName.toLowerCase();
  
  if (profileId.startsWith('custom-')) {
    const targetSlug = profileId.replace('custom-', '');
    const manifestSlug = manifest.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    return manifestSlug === targetSlug || name.replace(/[^a-z0-9]+/g, '-') === targetSlug;
  }

  return usageNameMatches(name, profileId);
}

/** A template vault's name read for a usage, in the languages its templates are named in. */
function usageNameMatches(name: string, profileId: string): boolean {
  switch (profileId) {
    case 'developer':
      return name.includes('dévelop') || name.includes('develop') || name.includes('desarrol');
    case 'researcher':
      return name.includes('recher') || name.includes('resear') || name.includes('investig');
    case 'creative':
      return name.includes('créa') || name.includes('creati') || name.includes('creacio');
    case 'personal':
      return name.includes('person') || name.includes('diario') || name.includes('journal');
    case 'business':
      return name.includes('affair') || name.includes('busines') || name.includes('negocio');
    case 'student':
      return name.includes('étud') || name.includes('stud') || name.includes('estud');
    case 'educator':
      return name.includes('enseig') || name.includes('educat') || name.includes('educac');
    case 'maker':
      return name.includes('maker') || name.includes('prototyp') || name.includes('diseño');
    default:
      return false;
  }
}

/** What the creation reads from the step: its answers, its setters, its callbacks. */
interface CreateCtx {
  rootPath: string | null;
  nameError: string | null;
  scanning: boolean;
  workspaceName: string;
  aiName: string;
  identity: string[];
  lang: ReturnType<typeof useI18n>['lang'];
  profile: Partial<OnboardingProfile>;
  workspaceFolders: string[];
  workspaceRepos: string[];
  obsidianFolders: ObsidianFolderEntry[];
  triage: ReturnType<typeof useRepoTriage>;
  t: ReturnType<typeof useI18n>['t'];
  normPath: (p: string) => string;
  setSubStep: (s: SubStep) => void;
  setIsCreating: (v: boolean) => void;
  setError: (e: string | null) => void;
  onCreating?: (creating: boolean) => void;
  onNext: (data: Partial<OnboardingProfile>) => void;
}

type EnsureMainVault = () => Promise<VaultManifestLike | null>;

/** The step goes back to its setup, saying why. */
function backToSetup(c: CreateCtx, message: string): void {
  c.setError(message);
  c.setSubStep('setup');
  c.setIsCreating(false);
  c.onCreating?.(false);
}

/** 1.5 The custom vaults asked for on the way. */
async function createCustomVaults(c: CreateCtx, rootPath: string): Promise<VaultManifestLike[]> {
  const createdCustomVaults: VaultManifestLike[] = [];
  for (const customV of (c.profile.customVaults || [])) {
    console.info(`[StepVaultWorkspace] Creating custom vault: ${customV.displayName}`);
    const cRes = await window.mnemo.vault.create({
      parentDir: rootPath,
      displayName: customV.displayName,
      type: 'CUSTOM',
      color: customV.color,
      icon: customV.icon,
      parentId: null,
    });
    if (cRes.success && cRes.manifest) {
      createdCustomVaults.push(cRes.manifest as VaultManifestLike);
    }
  }
  return createdCustomVaults;
}

/** 2. Each project folder: triaged, then a DEV sub-vault, or the main vault without one. Says whether the main vault was fed. */
async function bindProjectFolders(
  c: CreateCtx,
  devVault: VaultManifestLike | null,
  ensureMainVault: EnsureMainVault,
  repos: string[],
  reposUsed: Set<string>,
  unwatched: string[],
): Promise<boolean> {
  let mainFedByProjects = false;
  for (const folderPath of (c.workspaceFolders || [])) {
    if (!folderPath) continue;
    const normWp = c.normPath(folderPath);
    const name = folderName(normWp);
    // [REPO-TRIAGE] A git repo is asked its split first, as at every other
    // folder door (doc 204 §4.1): under the DEV vault, else at the root.
    // Cancel = this folder is not watched; « all in one » = the path below.
    const triaged = await c.triage.ask(normWp, devVault ? { under: { id: devVault.id, absolutePath: devVault.absolutePath } } : {});
    if (triaged.kind === 'cancel') continue;
    if (triaged.kind === 'split') {
      const repo = repos.find(r => repoName(r) === name.toLowerCase());
      if (repo) reposUsed.add(repo);
      continue;
    }
    if (!devVault) {
      console.info(`[StepVaultWorkspace] No DEV vault: binding ${normWp} to the main vault`);
      const main = await ensureMainVault();
      if (!main) { unwatched.push(normWp); continue; }
      const w = await window.mnemo.vault.setDocWatch(main.absolutePath, {
        path: normWp, extensions: ['md', 'txt'], depth: 5, enabled: true, lastSyncAt: null,
        description: c.t('onboarding.workspace.localFolderDesc'), customSpine: 'DOCUMENT',
      });
      if (!w.success) {
        console.error(`[StepVaultWorkspace] watching ${normWp} failed:`, w.error);
        unwatched.push(normWp);
        continue;
      }
      mainFedByProjects = true;
      continue;
    }
    const repo = repos.find(r => repoName(r) === name.toLowerCase());
    if (repo) reposUsed.add(repo);
    const sub = await window.mnemo.vault.create({
      parentDir: devVault.absolutePath, parentId: devVault.id, displayName: name, type: 'DEV',
      color: '#22c55e', icon: '💻', description: repo ? c.t('onboarding.workspace.projectRepo', { repo }) : c.t('onboarding.workspace.localFolderDesc'),
    });
    if (!sub.success || !sub.manifest) { console.error(`[StepVaultWorkspace] project sub-vault for ${name} failed:`, sub.error); continue; }
    const subVault = sub.manifest as VaultManifestLike;
    const watch = await window.mnemo.vault.setDocWatch(subVault.absolutePath, {
      path: normWp, extensions: PROJECT_EXTENSIONS, depth: 8, enabled: true, lastSyncAt: null,
      description: c.t('onboarding.workspace.localFolderDesc'), customSpine: 'DOCUMENT',
    });
    if (!watch.success) { console.error(`[StepVaultWorkspace] watching ${normWp} failed:`, watch.error); unwatched.push(normWp); continue; }
    await window.mnemo.vault.rescan(subVault.id);
  }
  return mainFedByProjects;
}

/** A repo with no folder of its name: its own sub-vault, the remote noted, nothing cloned. */
async function createRepoOnlyVaults(c: CreateCtx, devVault: VaultManifestLike, repos: string[], reposUsed: Set<string>): Promise<void> {
  for (const repo of repos) {
    if (reposUsed.has(repo)) continue;
    const name = repoName(repo);
    if (!name) continue;
    const sub = await window.mnemo.vault.create({
      parentDir: devVault.absolutePath, parentId: devVault.id, displayName: name, type: 'DEV',
      color: '#22c55e', icon: '🔗', description: c.t('onboarding.workspace.projectRepoNotCloned', { repo }),
    });
    if (!sub.success) console.error(`[StepVaultWorkspace] repo sub-vault for ${name} failed:`, sub.error);
  }
}

/** 2.5 The « Notion » vault, born only when a folder is bound to it. */
async function createNotionVault(c: CreateCtx, rootPath: string): Promise<VaultManifestLike | null> {
  let notionVault: VaultManifestLike | null = null;
  if (c.obsidianFolders.some(f => f.vaultId === NOTION_OPTION)) {
    const nRes = await window.mnemo.vault.create({
      parentDir: rootPath, displayName: NOTION_VAULT_NAME, type: 'CUSTOM',
      color: NOTION_VAULT_COLOR, icon: NOTION_VAULT_ICON, parentId: null,
    });
    if (nRes.success && nRes.manifest) notionVault = nRes.manifest as VaultManifestLike;
    else console.error('[StepVaultWorkspace] the Notion vault was not created, its folder goes to the main vault:', nRes.error);
  }
  return notionVault;
}

/** 3. Each notes folder bound to the vault picked for it. */
async function bindNoteFolders(
  c: CreateCtx,
  allVaults: VaultManifestLike[],
  notionVault: VaultManifestLike | null,
  ensureMainVault: EnsureMainVault,
  unwatched: string[],
): Promise<void> {
  for (const folder of c.obsidianFolders) {
    // A Notion vault that was not created, or a vault id that matches no
    // manifest, falls back to the main vault, as it always did.
    let target: VaultManifestLike | null = null;
    if (folder.vaultId === NOTION_OPTION) target = notionVault;
    else if (folder.vaultId !== 'perso') target = allVaults.find(v => matchesManifest(v, folder.vaultId)) ?? null;
    if (!target) target = await ensureMainVault();
    if (!target) { unwatched.push(folder.path); continue; }
    const targetVaultPath = target.absolutePath;
    const targetVaultId = target.id;

    console.info(`[StepVaultWorkspace] Binding Obsidian folder: ${folder.path} to vault: ${targetVaultPath} with extensions:`, folder.extensions);
    const watchRes = await window.mnemo.vault.setDocWatch(targetVaultPath, {
      path: folder.path,
      extensions: folder.extensions,
      depth: 5,
      enabled: true,
      lastSyncAt: null,
      description: c.t('onboarding.workspace.obsidianFolderDesc'),
      customSpine: 'DOCUMENT',
    });

    if (watchRes.success) {
      // Rescan immediately to start ingestion and vectorization
      console.info(`[StepVaultWorkspace] Triggering immediate rescan for vault: ${targetVaultId}`);
      await window.mnemo.vault.rescan(targetVaultId);
    } else {
      console.error(`[StepVaultWorkspace] Failed to setDocWatch for ${folder.path}:`, watchRes.error);
      unwatched.push(folder.path);
    }
  }
}

/** Creates the workspace, its vaults and their watches, then moves on; any refusal goes back to the setup. */
async function createWorkspace(c: CreateCtx): Promise<void> {
  const { rootPath } = c;
  if (!rootPath || c.nameError || c.scanning) return;
  c.setSubStep('creating');
  c.setIsCreating(true);
  c.onCreating?.(true);
  c.setError(null);

  try {
    // 1. Initialize the workspace (creates root config, template vaults directories)
    const result = await window.mnemo.vault.initialize({
      rootPath,
      workspaceName: c.workspaceName.trim() || c.aiName,
      profiles:      c.identity,
      locale:        c.lang,
    });

    if (result?.success === false) {
      backToSetup(c, result.error ?? c.t('onboarding.workspace.createError'));
      return;
    }

    // 1.5 Create custom vaults from onboarding setup
    const createdCustomVaults = await createCustomVaults(c, rootPath);

    // 2. One sub-vault per project in the DEV vault (Tony, 29/10): a project's
    //    code is not personal memory, and a vault per project answers « what
    //    does memory say about project X » without the others. A repo is
    //    recorded on the sub-vault of the folder bearing its name, or on a
    //    sub-vault of its own (not cloned here). Without a DEV vault (no
    //    developer usage), the folders stay on the main vault as before.
    const devVault = ((result.vaults ?? []) as VaultManifestLike[]).find(v => v.type === 'DEV') ?? null;

    // [MAIN-VAULT] « The main vault » (the 'perso' choice) is NOT the
    // workspace root: the root carries no vault-meta.json, so a watch set on
    // it was refused (« No manifest found ») and the folder fed nothing — an
    // agent finished onboarding with 0 chronicles (2026-11-09). It is a real
    // root vault named after the workspace, created once, and only when a
    // folder is sent to it. vault:create reuses it on a retry.
    let mainVault: VaultManifestLike | null = null;
    const ensureMainVault = async (): Promise<VaultManifestLike | null> => {
      if (mainVault) return mainVault;
      const mRes = await window.mnemo.vault.create({
        parentDir: rootPath, displayName: c.workspaceName.trim() || c.aiName, type: 'CUSTOM',
        color: '#7c8ce0', icon: '🏠', parentId: null,
      });
      if (!mRes.success || !mRes.manifest) {
        console.error('[StepVaultWorkspace] the main vault was not created:', mRes.error);
        return null;
      }
      mainVault = mRes.manifest as VaultManifestLike;
      return mainVault;
    };
    /** Folders the person linked that ended up feeding no vault: said, never dropped. */
    const unwatched: string[] = [];
    const repos = (c.workspaceRepos || []).filter(r => r.trim());
    const reposUsed = new Set<string>();
    const mainFedByProjects = await bindProjectFolders(c, devVault, ensureMainVault, repos, reposUsed, unwatched);
    // A repo with no folder of its name: its own sub-vault, the remote noted, nothing cloned.
    if (devVault) await createRepoOnlyVaults(c, devVault, repos, reposUsed);

    // 2.5 The « Notion » vault, born only when a folder is bound to it.
    const notionVault = await createNotionVault(c, rootPath);

    // 3. Bind Obsidian notes folders to their selected target vaults
    const allVaults: VaultManifestLike[] = [...((result.vaults ?? []) as VaultManifestLike[]), ...createdCustomVaults];
    await bindNoteFolders(c, allVaults, notionVault, ensureMainVault, unwatched);

    // 4. Rescan the main vault when project folders went to it (no DEV vault)
    if (mainFedByProjects && mainVault) {
      await window.mnemo.vault.rescan((mainVault as VaultManifestLike).id);
    }

    // A linked folder that feeds nothing is said here, on the step that
    // linked it. Creating again is safe: vaults and watches are reused.
    if (unwatched.length > 0) {
      backToSetup(c, c.t('onboarding.workspace.watchFailed', { folders: unwatched.join(', ') }));
      return;
    }

    await new Promise(r => setTimeout(r, 800));
    c.onNext({ vaultName: c.workspaceName.trim() || c.aiName, vaultRootPath: rootPath });
  } catch (err) {
    backToSetup(c, String(err));
  }
}

export default function StepVaultWorkspace({
  profile,
  aiName,
  identity,
  workspaceFolders,
  workspaceRepos,
  onNext,
  onCreating,
}: Props) {
  const { t, lang } = useI18n();
  /** [REPO-TRIAGE] Doc 204: each project folder that is a git repo is offered its split. */
  const triage = useRepoTriage();
  const [subStep, setSubStep] = useState<SubStep>('setup');
  const [workspaceName, setName] = useState('');
  const [rootPath, setRootPath] = useState<string | null>(null);
  /** True while rootPath is what we proposed rather than what the user picked. */
  const [pathIsSuggested, setPathIsSuggested] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [obsidianFolders, setObsidianFolders] = useState<ObsidianFolderEntry[]>([]);
  const linkedRef = useRef(new Set<string>());
  // The folders declared on « Ton usage » (Obsidian vaults ticked, a Logseq graph,
  // an AFFiNE or Notion export) come in already linked: nothing to pick twice.
  // An Obsidian user whose choice was never recorded (the stage left before
  // Obsidian's list came back, or the enterprise stage took its place) gets
  // the stage's own default, every vault Obsidian lists. An empty choice is a
  // choice: nothing is added then.
  useEffect(() => {
    for (const f of readDeclaredFolders()) void linkFolder(f.path, f.source);
    if (profile.obsidianUser !== true || readObsidianPicks() !== null) return;
    withIpcTimeout(window.mnemo.obsidian.vaults(), 'obsidian.vaults')
      .then(res => {
        if (!res.success || !res.data) { console.warn('[StepVaultWorkspace] Obsidian vaults unreadable:', res.error); return; }
        for (const v of res.data.vaults) void linkFolder(v.path, 'obsidian');
      })
      .catch((err: unknown) => console.warn('[StepVaultWorkspace] Obsidian vaults unreadable:', err));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, at mount
  const [error, setError] = useState<string | null>(null);
  const [, setIsCreating] = useState(false);

  // ── Helpers ─────────────────────────────────────────────────────────────────

  const getProfileName = (id: string) => {
    // Localized identity label (onboarding.identity.options.<id>.label exists for
    // every known identity in EN/FR/ES); fall back to a capitalized id otherwise.
    const key = `onboarding.identity.options.${id}.label`;
    const val = t(key);
    if (val && val !== key) return val;
    return id.charAt(0).toUpperCase() + id.slice(1);
  };

  const availableVaults = [
    { id: 'perso', name: workspaceName.trim() || aiName },
    ...identity.map(id => ({
      id,
      name: getProfileName(id)
    })),
    ...(profile.customVaults || []).map(cv => ({
      id: `custom-${cv.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: cv.displayName
    })),
    // A Notion folder came in: its own vault, unless the person already made one by that name.
    ...(obsidianFolders.some(f => f.source === 'notion') && !(profile.customVaults || []).some(cv => isNotionVaultName(cv.displayName))
      ? [{ id: NOTION_OPTION, name: NOTION_VAULT_NAME }]
      : []),
  ];

  /** The « Notion » option: a custom vault of that name the person made, else the one born for Notion. */
  const notionOption = (): string => {
    const own = (profile.customVaults || []).find(cv => isNotionVaultName(cv.displayName));
    return own ? `custom-${own.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : NOTION_OPTION;
  };

  const normPath = (p: string) => p.replace(/\\/g, '/');

  // ── Handlers ────────────────────────────────────────────────────────────────

  const handleNameChange = (val: string) => {
    setName(val);
    
    // Check filesystem invalid chars: \ / : * ? " < > |
    const invalidChars = /[\\/:*?"<>|]/;
    if (invalidChars.test(val)) {
      setNameError(t('onboarding.workspace.invalidChars'));
    } else {
      setNameError(null);
    }
  };

  /**
   * [DOC-65-F6] Propose a workspace instead of leaving the field empty.
   *
   * Nothing was proposed before, so every install invented its own name —
   * `INFINITY`, `MnemoVault`, `SOUL STUDIO` — and no support answer could name a
   * path. The suggestion is resolved main-side (`paths.suggestedWorkspaceDir`);
   * the renderer never builds a path itself. Purely a default: the picker below
   * is one click away, and choosing there clears the suggested flag.
   */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const suggested = await window.mnemo.vault.suggestedWorkspace();
        if (cancelled || !suggested) return;
        // Never overwrite a real choice — the user may have come back to this step.
        setRootPath(prev => (prev ? prev : normPath(suggested)));
        setPathIsSuggested(prev => (rootPath ? prev : true));
      } catch (err) {
        // Non-fatal: the picker still works, we just cannot pre-fill.
        console.warn('[StepVaultWorkspace] suggested workspace unavailable:', err);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  // A workspace already in the chosen folder (a reinstall pointed at the old
  // one): initialize reuses its vaults as they are, so the screen says so and
  // keeps its name instead of asking for one again. A probe that fails says
  // nothing on screen: creating still works, the log names why.
  const [existing, setExisting] = useState<{ name: string; vaults: number } | null>(null);
  useEffect(() => {
    setExisting(null);
    if (!rootPath) return;
    let alive = true;
    withIpcTimeout(window.mnemo.vault.probeWorkspace(rootPath), 'vault.probeWorkspace')
      .then(res => {
        if (!alive) return;
        if (!res.success) { console.warn('[StepVaultWorkspace] workspace probe failed:', res.error); return; }
        const found = res.data;
        if (!found?.exists) return;
        const name = found.name ?? '';
        setExisting({ name, vaults: found.vaults ?? 0 });
        if (name) setName(prev => prev || name);
      })
      .catch((err: unknown) => console.warn('[StepVaultWorkspace] workspace probe failed:', err));
    return () => { alive = false; };
  }, [rootPath]);

  async function selectFolder() {
    const picked = await window.mnemo.vault.selectRootFolder({
      title: t('onboarding.workspace.pickerTitle'),
      startIn: rootPath ?? undefined,
    });
    if (picked) {
      setRootPath(normPath(picked));
      setPathIsSuggested(false);
      setError(null);
    }
  }

  /**
   * Links a notes folder, then reads which formats it holds.
   *
   * The row appears at once, saying the folder is being read: the scan walks
   * four levels and takes seconds on a big folder, and the screen used to show
   * nothing meanwhile while "awaken" stayed clickable and dropped the folder.
   * A folder main cannot list, or a scan that fails, keeps its row and says so;
   * it still watches `md`. A row removed mid-scan stays removed.
   */
  async function selectObsidianFolder() {
    const picked = await window.mnemo.vault.selectRootFolder();
    if (picked) await linkFolder(picked);
  }

  /** Lists a folder as linked and reads its formats; a folder already listed is left as it is. */
  async function linkFolder(picked: string, source?: NoteSource) {
    const normalized = normPath(picked);
    // A ref, not the state: the declared folders are linked in one go at mount,
    // each call would read the same stale list.
    if (linkedRef.current.has(normalized)) return;
    linkedRef.current.add(normalized);
    // A Notion import goes to the « Notion » vault, as in Settings › Connectors; the rest to the main one.
    const vaultId = source === 'notion' ? notionOption() : 'perso';
    setObsidianFolders(prev => [...prev, { path: normalized, vaultId, extensions: [], scan: 'pending', source }]);

    let detected: Record<string, number> | null = null;
    try {
      const res = await window.mnemo.dialog.scanFolderExtensions(normalized);
      if (res?.success && res.data) detected = res.data;
      else console.warn('[StepVaultWorkspace] Folder could not be read:', normalized, res?.error);
    } catch (err) {
      console.error('[StepVaultWorkspace] Extensions scan failed:', err);
    }

    // The scan answers only what DocWatch reads; the notes among it are checked.
    const settled: Pick<ObsidianFolderEntry, 'scan' | 'extensions' | 'detectedExtensions'> = detected
      ? { scan: 'read', detectedExtensions: detected, extensions: defaultCheckedExtensions(detected) }
      : { scan: 'unreadable', extensions: defaultCheckedExtensions({}) };
    setObsidianFolders(prev => prev.map(f => (normPath(f.path) === normalized ? { ...f, ...settled } : f)));
  }

  const toggleExtension = (path: string, ext: string) => {
    const target = normPath(path);
    setObsidianFolders(prev => prev.map(f => {
      if (normPath(f.path) !== target) return f;
      const exists = f.extensions.includes(ext);
      const updated = exists ? f.extensions.filter(e => e !== ext) : [...f.extensions, ext];
      return { ...f, extensions: updated };
    }));
  };

  const updateFolderVault = (path: string, vaultId: string) => {
    const target = normPath(path);
    setObsidianFolders(prev => prev.map(f => normPath(f.path) === target ? { ...f, vaultId } : f));
  };

  const removeObsidianFolder = (pathToRemove: string) => {
    const target = normPath(pathToRemove);
    linkedRef.current.delete(target);
    setObsidianFolders(prev => prev.filter(f => normPath(f.path) !== target));
  };

  /** A linked folder still being read: creating now would bind it with no formats. */
  const scanning = obsidianFolders.some(f => f.scan === 'pending');
  const createBlocked = !rootPath || !!nameError || scanning;

  async function handleCreate() {
    await createWorkspace({
      rootPath, nameError, scanning, workspaceName, aiName, identity, lang, profile, workspaceFolders, workspaceRepos,
      obsidianFolders, triage, t, normPath, setSubStep, setIsCreating, setError, onCreating, onNext,
    });
  }

  const displayName = workspaceName.trim() || aiName;
  // What handleCreate will do with the git step's picks, said before it does it.
  const hasDevVault = identity.some(id => DEV_PROFILES.includes(id));
  const projectFolders = (workspaceFolders || []).filter(Boolean).map(normPath);
  const reposAlone = hasDevVault
    ? (workspaceRepos || []).filter(r => r.trim() && !projectFolders.some(p => folderName(p).toLowerCase() === repoName(r)))
    : [];

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {triage.modal}
      <AnimatePresence mode="wait">

        {/* ── Sub-step: setup ────────────────────────────────────────────── */}
        {subStep === 'setup' && (
          <motion.div
            key="setup"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.3 }}
            style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}
          >
            {/* Logo */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '3px', marginBottom: '-4px' }}>
              <InfinityLogo size={40} />
              <span style={{
                fontSize: '9px', fontWeight: 700, letterSpacing: '0.15em',
                color: 'var(--accent)', textTransform: 'uppercase', marginTop: '2px'
              }}>
                Infinity Edition
              </span>
            </div>

            {/* Header */}
            <div>
              <p style={{
                color: 'var(--text-muted)', fontSize: '10px', fontWeight: 700,
                letterSpacing: '0.14em', textTransform: 'uppercase', marginBottom: '4px',
              }}>
                {t('onboarding.workspace.eyebrow')}
              </p>
              <h2 style={{ fontSize: '20px', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '4px', letterSpacing: '-0.02em' }}>
                {t('onboarding.workspace.nameTitle')}
              </h2>
              <p style={{ fontSize: '11.5px', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                {t('onboarding.workspace.nameSubtitle').replace('{aiName}', aiName)}
              </p>
            </div>

            {/* Name Input */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <input
                autoFocus
                value={workspaceName}
                onChange={e => handleNameChange(e.target.value)}
                placeholder={aiName}
                style={{
                  width: '100%', background: 'var(--bg-void, rgba(0,0,0,0.25))',
                  border: `1px solid ${nameError ? 'rgba(255,90,90,0.5)' : 'var(--border-subtle)'}`,
                  borderRadius: '8px',
                  padding: '11px 14px', color: 'var(--text-primary)',
                  fontSize: '14px', outline: 'none',
                  letterSpacing: '0.01em', transition: 'border-color 200ms',
                  boxSizing: 'border-box',
                }}
                onFocus={e => {
                  if (!nameError) e.currentTarget.style.borderColor = 'var(--border-focus)';
                }}
                onBlur={e => {
                  if (!nameError) e.currentTarget.style.borderColor = 'var(--border-subtle)';
                }}
              />
              {nameError ? (
                <span style={{ fontSize: '10.5px', color: 'rgba(255,90,90,1)' }}>
                  ⚠ {nameError}
                </span>
              ) : (
                <span style={{ fontSize: '10.5px', color: 'var(--text-muted)' }}>
                  {t('onboarding.workspace.nameHint').replace('{aiName}', aiName)}
                </span>
              )}
            </div>

            {/* Folder picker */}
            <div>
              <button
                type="button"
                onClick={selectFolder}
                style={{
                  width: '100%', padding: '12px 14px',
                  background: rootPath ? 'color-mix(in srgb, var(--accent-violet, #7c4dff) 4%, transparent)' : 'var(--bg-surface)',
                  border: `1.5px solid ${rootPath ? 'var(--accent)' : 'var(--border-subtle)'}`,
                  borderRadius: '10px', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: '10px',
                  transition: 'all 200ms ease-out',
                  textAlign: 'left',
                  boxSizing: 'border-box',
                }}
              >
                <div style={{
                  color: rootPath ? 'var(--accent)' : 'var(--text-muted)',
                  display: 'flex', alignItems: 'center'
                }}>
                  <FolderOpen size={16} />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, overflow: 'hidden' }}>
                  <span style={{ fontSize: '12px', color: 'var(--text-primary)', fontWeight: 500 }}>
                    {rootPath ? rootPath.split(/[\\/]/).pop() : t('onboarding.workspace.selectFolder')}
                  </span>
                  {rootPath && (
                    <span style={{ fontSize: '10px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {rootPath}
                    </span>
                  )}
                </div>
                {rootPath ? (
                  <span style={{ fontSize: '12px', color: 'hsla(160,60%,55%,1)', display: 'flex', alignItems: 'center' }}>
                    <Check size={14} />
                  </span>
                ) : (
                  <span style={{ fontSize: '14px', color: 'var(--text-muted)' }}>›</span>
                )}
              </button>
              {/* [DOC-65-F6] Say that this is a proposal, not a decision already
                  made for them — otherwise a pre-filled field reads as locked. */}
              {existing && (
                <div data-testid="vault-existing" role="status" style={{ fontSize: '11px', color: 'var(--accent-success-text)', marginTop: '6px', lineHeight: 1.5 }}>
                  ✓ {t('onboarding.workspace.existingFound', { name: existing.name || displayName, n: existing.vaults })}
                </div>
              )}
              {pathIsSuggested && (
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px', lineHeight: 1.5 }}>
                  {t('onboarding.workspace.suggestedHint')}
                </div>
              )}
            </div>

            {/* The projects of the git step: already linked, said where they go. */}
            {(projectFolders.length > 0 || reposAlone.length > 0) && (
              <div data-testid="vault-projects" style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '16px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px' }}>
                <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{t('onboarding.workspace.projectsTitle')}</span>
                <span style={{ fontSize: '10.5px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                  {t(hasDevVault ? 'onboarding.workspace.projectsToDev' : 'onboarding.workspace.projectsToMain')}
                </span>
                {projectFolders.map(p => (
                  <div key={p} style={{ display: 'flex', flexDirection: 'column', gap: '2px', padding: '8px 12px', background: 'var(--bg-void, rgba(0,0,0,0.15))', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                    <span style={{ fontSize: '11.5px', color: 'var(--text-primary)', fontWeight: 500 }}>{folderName(p)}</span>
                    <span style={{ fontSize: '9.5px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p}</span>
                  </div>
                ))}
                {reposAlone.map(r => (
                  <div key={r} style={{ display: 'flex', flexDirection: 'column', gap: '2px', padding: '8px 12px', background: 'var(--bg-void, rgba(0,0,0,0.15))', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
                    <span style={{ fontSize: '11.5px', color: 'var(--text-primary)', fontWeight: 500 }}>{repoName(r)}</span>
                    <span style={{ fontSize: '9.5px', color: 'var(--text-muted)' }}>{t('onboarding.workspace.repoNotCloned')}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Notes folders: those declared earlier come in already linked. */}
            <StepObsidianFolders
              obsidian={profile.obsidianUser === true}
              obsidianFolders={obsidianFolders}
              selectObsidianFolder={selectObsidianFolder}
              removeObsidianFolder={removeObsidianFolder}
              updateFolderVault={updateFolderVault}
              toggleExtension={toggleExtension}
              availableVaults={availableVaults}
              t={t}
            />

            {/* Importance callout card */}
            <div style={{
              display: 'flex', gap: '10px', padding: '12px 14px',
              background: 'color-mix(in srgb, var(--accent-violet, #7c4dff) 4%, transparent)', border: '1px solid color-mix(in srgb, var(--accent-violet, #7c4dff) 12%, transparent)',
              borderRadius: '10px', alignItems: 'flex-start',
            }}>
              <div style={{ color: 'var(--accent)', marginTop: '2px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ShieldAlert size={14} />
              </div>
              <p style={{
                fontSize: '10.5px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.45,
              }}>
                {t('onboarding.workspace.importanceNote')}
              </p>
            </div>

            {/* Error display */}
            {error && (
              <div style={{
                padding: '10px 14px', borderRadius: '8px',
                background: 'rgba(220,80,80,0.1)', border: '1px solid rgba(220,80,80,0.3)',
                fontSize: '11px', color: 'rgba(220,120,120,1)',
              }}>
                ⚠ {error}
              </div>
            )}

            {/* Primary Action Button */}
            <button
              onClick={handleCreate}
              disabled={createBlocked}
              style={{
                width: '100%', padding: '13px',
                background: createBlocked ? 'transparent' : 'var(--bg-surface)',
                border: '1px solid var(--border-subtle)', borderRadius: '10px',
                color: createBlocked ? 'var(--text-muted)' : 'var(--text-primary)',
                fontSize: '14px', fontWeight: 500,
                cursor: createBlocked ? 'not-allowed' : 'pointer',
                opacity: createBlocked ? 0.4 : 1, transition: 'all 200ms ease-out',
                boxShadow: 'none',
              }}
              onMouseEnter={e => {
                if (!createBlocked) {
                  e.currentTarget.style.borderColor = 'var(--accent)';
                  e.currentTarget.style.boxShadow = '0 0 10px color-mix(in srgb, var(--accent-violet, #7c4dff) 15%, transparent)';
                }
              }}
              onMouseLeave={e => {
                if (!createBlocked) {
                  e.currentTarget.style.borderColor = 'var(--border-subtle)';
                  e.currentTarget.style.boxShadow = 'none';
                }
              }}
            >
              {rootPath ? t('onboarding.continue') : t('onboarding.workspace.selectFolderBtn')}
            </button>
          </motion.div>
        )}

        {/* ── Sub-step: creating ──────────────────────────────────────────── */}
        {subStep === 'creating' && (
          <motion.div key="creating"
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4 }}
            style={{ textAlign: 'center', padding: '40px 0' }}
          >
            <div style={{ display: 'inline-flex', marginBottom: '20px' }}>
              <InfinityLogo size={110} />
            </div>
            <h2 style={{ fontSize: '20px', fontWeight: 300, color: 'var(--text-primary)', marginBottom: '8px' }}>
              {t('onboarding.workspace.creatingTitle').replace('{name}', displayName)}
            </h2>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
              {t('onboarding.workspace.creatingSubtitle')}
            </p>

            {identity.length > 0 && (
              <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', marginTop: '20px', flexWrap: 'wrap' }}>
                {identity.map(p => (
                  <motion.span key={p}
                    initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                    style={{
                      padding: '3px 12px', borderRadius: '20px', fontSize: '12px',
                      background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {p}
                  </motion.span>
                ))}
              </div>
            )}
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
}
