// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * The mock of window.mnemo: the whole preload surface, with harmless answers.
 *
 * Built from a function factory so two worlds share one table: the tests pass
 * `vi.fn` (src/test/setup.ts), and the browser preview of the public interface
 * passes a plain shim (renderer/src/preview/previewBridge.ts) when no app is
 * there to give the real bridge.
 */

/** What the table needs from a mock function: a callable whose answer can be set. */
export interface MockFn {
  (...args: any[]): any;
  mockResolvedValue(value: unknown): MockFn;
  mockReturnValue(value: unknown): MockFn;
  mockImplementation(impl: (...args: any[]) => any): MockFn;
}

export type MockFnFactory = (impl?: (...args: any[]) => any) => MockFn;

/** A fresh window.mnemo, every function made by `fn`. */
export function buildMockMnemo(fn: MockFnFactory): Record<string, any> {
  const noop = fn();
  const noopAsync = fn().mockResolvedValue(undefined);
  const noopSub = fn().mockReturnValue(() => {});

  return {
    // ── To-do bridge (main/ipc/todoBridgeHandlers) ──────────────────────────
    todo: {
      onExternalAdd: fn().mockReturnValue(() => {}),
      externalAddDone: fn(),
      onExternalOp: fn().mockReturnValue(() => {}),
      externalOpDone: fn(),
      onExternalReload: fn().mockReturnValue(() => {}),
    },
    // ── Agenda bridge (main/ipc/agendaBridgeHandlers) ───────────────────────
    agenda: {
      onExternalAdd: fn().mockReturnValue(() => {}),
      externalAddDone: fn(),
      onExternalOp: fn().mockReturnValue(() => {}),
      externalOpDone: fn(),
      onExternalReload: fn().mockReturnValue(() => {}),
    },
    // ── Cartridge agent door (main/ipc/cartridgeAgentBridgeHandlers, doc 149) ──
    cartridgeAgent: {
      serve: fn(),
      onCall: fn().mockReturnValue(() => {}),
      callDone: fn(),
      onOpen: fn().mockReturnValue(() => {}),
      openDone: fn(),
    },
    // ── The orb drives the apps (main/ipc/orbDriveHandlers, doc 149 §19) ──
    orb: {
      drive: fn().mockResolvedValue({ success: true, data: { ok: false, error: 'NOT_DRIVABLE', apps: [], steps: [], planMs: 0, runMs: 0 } }),
      warm: fn().mockResolvedValue({ success: true, data: { warming: false } }),
      presence: fn().mockResolvedValue({ success: true }),
    },
    // ── Cockpit agent door (main/ipc/cockpitBridgeHandlers) ─────────────────
    cockpit: {
      onExternalUpdate: fn().mockReturnValue(() => {}),
      externalUpdateDone: fn(),
      reply: fn().mockResolvedValue({ success: true, data: { file: 'C:/tree/.claude/agent-inbox/x.json' } }),
      cardAction: fn().mockResolvedValue({ success: false, error: 'NO_HANDLER' }),
      exportMarkdown: fn().mockResolvedValue({ success: true, data: { file: 'C:/t/s/conversation.md', turns: 12, skipped: 40 } }),
      keepConversations: fn().mockResolvedValue({ success: true, data: { dir: 'C:/v/agent-sessions/claude-code', results: [] } }),
      keepRules: fn().mockResolvedValue({ success: true, data: { rules: [] } }),
      keepRuleSet: fn().mockResolvedValue({ success: false, error: 'DECLINED' }),
      keepRuleRevoke: fn().mockResolvedValue({ success: true }),
      keepRuleRun: fn().mockResolvedValue({ success: true }),
      agentMemoryScan: fn().mockResolvedValue({ success: true, data: { sessions: 0, busy: 0, hosts: 0, bytes: 0 } }),
      agentMemoryFree: fn().mockResolvedValue({ success: true, data: { sessions: 0, busy: 0, hosts: 0, bytes: 0 } }),
    },
    chantier: {
      read: fn().mockResolvedValue({ success: true, data: { commits: [], docTitles: {}, sessions: {}, gitErrors: {}, trees: [], windowHours: 24, commitsCapped: false, discovered: [], discoveredCapped: false, lineage: null, lineageCapped: false, mail: [], mailUnlistable: [], mailCapped: false, views: [] } }),
    },
    // ── Window controls ─────────────────────────────────────────────────────
    window: {
      platform: 'win32',
      minimize: noop,
      maximize: noop,
      close: noop,
      attention: noop,
    },

    // ── Version info (dynamic) ──────────────────────────────────────────────
    version: {
      get: fn().mockResolvedValue({
        app: '1.0.1', core: '0.65.1', electron: '33.0.0',
        node: '20.0.0', chrome: '130.0.0', platform: 'win32', arch: 'x64',
      }),
    },

    // ── Hub security advisories — a VERIFIED catalog with nothing to warn about.
    //    Never `verified: false`: that is the "we could not ask" case, and a test
    //    suite that defaults to it would never exercise the card at all.
    hubSecurity: {
      status: fn().mockResolvedValue({ success: true, data: { advisories: [], source: 'network', verified: true } }),
      dismiss: fn().mockResolvedValue({ success: true, data: { dismissed: [] } }),
    },

    // ── Local engine updates — nothing to update by default.
    engineUpdates: {
      status: fn().mockResolvedValue({ success: true, data: { items: [] } }),
      dismiss: fn().mockResolvedValue({ success: true, data: { dismissed: [] } }),
    },

    // ── Scenario file moves (doc 164 §5.1) — no root, no receipt by default; tests seed the rest.
    scenario: {
      filing: fn().mockResolvedValue({ success: true, data: { readable: true, courseRoot: null, courseRootGone: false } }),
    },

    // ── External programs — an empty shelf by default; tests seed entries themselves.
    externalApps: {
      list: fn().mockResolvedValue({ success: true, data: [] }),
      launch: fn().mockResolvedValue({ success: true, data: { launched: true } }),
    },

    // ── "What's new" — nothing to show by default; tests seed a page themselves.
    whatsNew: {
      status: fn().mockResolvedValue({
        success: true,
        data: { version: '1.0.1', seenVersion: '1.0.1', show: false, page: null, pageVersion: null, pageLocale: null, folder: 'C:/test/release-notes' },
      }),
      update: fn().mockResolvedValue({ success: true, data: { seenVersion: '1.0.1' } }),
      openFolder: fn().mockResolvedValue({ success: true, data: { folder: 'C:/test/release-notes' } }),
    },

    // ── Logs (in-app Log viewer) ────────────────────────────────────────────
    logs: {
      getRecent: fn().mockResolvedValue({ success: true, data: [] }),
      getFilePath: fn().mockResolvedValue({ success: true, data: '' }),
      onEntry: fn().mockReturnValue(() => {}),
      note: fn(),
      error: fn(),
    },

    // ── Locale (cross-window language sync) ────────────────────────────────
    locale: {
      setLanguage: noop,
      onLanguageChanged: noopSub,
    },

    // ── Profile ─────────────────────────────────────────────────────────────
    profile: {
      has: fn().mockResolvedValue(false),
      get: fn().mockResolvedValue(null),
      save: fn().mockResolvedValue(true),
      reset: fn().mockResolvedValue(true),
      clearSetupTodoStep: fn().mockResolvedValue(true),
    },

    // ── Dialog ──────────────────────────────────────────────────────────────
    dialog: {
      // Mirrors webUtils.getPathForFile: '' when the File has no path.
      pathForFile: fn((file: File & { path?: unknown }) => (typeof file?.path === 'string' ? file.path : '')),
      selectFolder: fn().mockResolvedValue(null),
      // Main answers only the extensions DocWatch reads, with their counts.
      scanFolderExtensions: fn().mockResolvedValue({ success: true, data: {} }),
      selectFile: fn().mockResolvedValue(null),
      showSaveDialog: fn().mockResolvedValue(null),
      readFile: fn().mockResolvedValue({ success: true, content: '' }),
      mediaUrl: fn().mockResolvedValue({ success: true, data: { url: 'mnemo-media://f/x?k=grant', kind: 'video' } }),
      writeFile: fn().mockResolvedValue({ success: true }),
      readDir: fn().mockResolvedValue({ success: true, files: [] }),
      mkdir: fn().mockResolvedValue({ success: true }),
      writeAppBytes: fn().mockResolvedValue({ success: true, data: { path: 'C:/Users/me/Mnemosyne Apps/App/file.pdf', bytes: 10 } }),
      cloneRepo: fn().mockResolvedValue({ success: true }),
      rename: fn().mockResolvedValue({ success: true }),
      deleteFile: fn().mockResolvedValue({ success: true }),
      deleteDirectory: fn().mockResolvedValue({ success: true }),
      deleteProjectDir: fn().mockResolvedValue({ success: true }),
      copyText: fn().mockResolvedValue({ success: true }),
      openInOS: noopAsync,
      openFileExternal: fn().mockResolvedValue({ success: true }),
      exportPdf: fn().mockResolvedValue({ success: true }),
      exportImage: fn().mockResolvedValue({ success: true, data: { path: 'C:/out.png', bytes: 10 } }),
      exportBoardPdf: fn().mockResolvedValue({ success: true, data: { path: 'C:/out.pdf', bytes: 10, pictures: 1 } }),
    },

    // ── Display (multi-window) ──────────────────────────────────────────────
    display: {
      getAll: fn().mockResolvedValue([]),
      openOnDisplay: noopAsync,
      closeOnDisplay: noopAsync,
      getOpenWindows: fn().mockResolvedValue([]),
    },

    // ── Layout ──────────────────────────────────────────────────────────────
    layout: {
      save: noopAsync,
      saveSync: fn(),
      get: fn().mockResolvedValue(null),
      savePreset: noopAsync,
      loadPreset: fn().mockResolvedValue(null),
      listPresets: fn().mockResolvedValue([]),
      deletePreset: noopAsync,
    },

    // ── Knowledge root (doc 135 §6.6) — a fresh machine has not chosen one ────
    knowledge: {
      getRoot: fn().mockResolvedValue({
        success: true,
        data: { reading: { state: 'unset' }, suggested: '/home/test/Mnemosyne Knowledge' },
      }),
      setRoot: fn().mockImplementation(async (path: string) => ({ success: true, data: { path } })),
      ensurePack: fn().mockResolvedValue({ success: true, vault: 'KP-TEST-PACK', created: true }),
    },

    // ── The orb taken out of Mnemosyne (doc 156) ─────────────────────────────
    // Default: not out, which is what a fresh machine answers.
    orbFloat: {
      state: fn().mockResolvedValue({ success: true, data: { open: false } }),
      set: fn().mockImplementation((open: boolean) => Promise.resolve({ success: true, data: { open } })),
      expand: fn().mockResolvedValue({ success: true }),
      passThrough: fn().mockResolvedValue({ success: true, data: { supported: true, ignoring: false } }),
      drag: fn().mockResolvedValue({ success: true }),
      relay: fn().mockResolvedValue({ success: true }),
      focusMain: fn().mockResolvedValue({ success: true }),
      onChanged: fn().mockReturnValue(() => {}),
      onRelay: fn().mockReturnValue(() => {}),
    },

    // ── Gesture channel — the switch that governs the camera permission ──────
    // Default: off, which is what a fresh machine answers.
    gesture: {
      get: fn().mockResolvedValue({
        success: true,
        data: {
          enabled: false, cameraId: null, sensitivity: 1,
          assignments: { recenter: 'twoHand', desktopSwitch: 'twoHand', select: 'pinch' },
          calibration: null, quickButton: false, hud: true, padHoldMs: 1400, padHidden: [], handOverlay: false, handOverlayOpacity: 0.35, handOverlayScale: 1, learned: {},
        },
      }),
      set: fn().mockImplementation(async (s: unknown) => ({ success: true, data: s })),
      // No other window is focused in a test: nothing scrolls.
      scrollFocused: fn().mockResolvedValue({ success: true, data: { scrolled: false } }),
      scrollFrame: fn().mockResolvedValue({ success: true, data: { scrolled: false } }),
      onSettingsChanged: fn().mockReturnValue(() => {}),
    },

    // ── Wake word (doc 165): a fresh machine, off, engine not installed ──
    wake: {
      get: fn().mockResolvedValue({
        success: true,
        data: {
          settings: { enabled: false, spokenAs: '' }, installed: false, installing: false, running: false,
          configured: null, name: 'Mnemosyne', locked: false, held: null, lastError: null,
          today: { day: '2026-10-22', wakes: 0, confirmed: 0, falseWakes: 0 },
        },
      }),
      set: fn().mockResolvedValue({ success: true }),
      install: fn().mockResolvedValue({ success: true }),
      cancelInstall: fn().mockResolvedValue({ success: true }),
      start: fn().mockResolvedValue({ success: false, error: 'WAKE_OFF' }),
      stop: fn().mockResolvedValue({ success: true }),
      report: fn().mockResolvedValue({ success: true }),
      pushAudio: fn(),
      onEvent: fn().mockReturnValue(() => {}),
      onSettingsChanged: fn().mockReturnValue(() => {}),
      onSystem: fn().mockReturnValue(() => {}),
      onInstallProgress: fn().mockReturnValue(() => {}),
    },

    // ── Guard mode (doc 152) — a fresh machine: disarmed, never calibrated ──
    guard: {
      getState: fn().mockResolvedValue({
        success: true,
        data: {
          phase: 'disarmed', rehearsal: false, since: null, exitEndsAt: null,
          telegram: 'no-assistant', cameraAllowed: false, lastSend: null, incidents: 0, appAudible: false,
          locked: false, earless: false, unlockBlockedUntil: null,
        },
      }),
      arm: fn().mockResolvedValue({ success: false, error: 'NOT_CALIBRATED' }),
      disarm: fn().mockResolvedValue({ success: true }),
      setCode: fn().mockResolvedValue({ success: true, data: { codeSet: true, biometric: null } }),
      lockInfo: fn().mockResolvedValue({ success: true, data: { codeSet: false, biometric: null } }),
      unlock: fn().mockResolvedValue({ success: false, error: 'NOT_LOCKED' }),
      onEscape: fn().mockReturnValue(() => {}),
      getSettings: fn().mockResolvedValue({
        success: true,
        data: {
          calibration: null, marginDb: 15, minAboveMs: 200, exitDelayS: 60,
          announce: true, announcePreset: 'serious', announceText: '',
          alertModal: true, alertPreset: 'serious', alertTitle: '', alertText: '',
          retentionDays: 7,
          avatarId: null, screen: true, effect: 'pulse', expression: 'anger', siren: false,
          lock: false, entryDelayS: 30, video: false, motionSensitivity: 'medium', videoClipS: 10,
          allScreens: true,
        },
      }),
      setSettings: fn().mockImplementation(async (s: unknown) => ({ success: true, data: s })),
      incident: fn().mockResolvedValue({ success: false, error: 'NOT_ARMED' }),
      listIncidents: fn().mockResolvedValue({ success: true, data: [] }),
      incidentAction: fn().mockResolvedValue({ success: true }),
      readMedia: fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }),
      onStateChanged: fn().mockReturnValue(() => {}),
    },

    // ── Cross-encoder re-ranking ─────────────────────────────────────
    // A fresh machine: not asked for, not installed, not in force. `installedBytes`
    // is null rather than 0 — nothing is installed, so nothing has a size, and a
    // mock that answers 0 would let a component ship a fabricated "0 B" row.
    crossRerank: {
      status: fn().mockResolvedValue({
        success: true,
        data: {
          enabled: false, installed: false, active: false, installing: false,
          modelId: 'Xenova/ms-marco-MiniLM-L-6-v2', licence: 'Apache-2.0',
          downloadBytes: 23_712_400, installedBytes: null,
        },
      }),
      set: fn().mockResolvedValue({ success: true }),
      install: fn().mockResolvedValue({ success: true }),
      cancelInstall: fn().mockResolvedValue({ success: true }),
      onProgress: fn().mockReturnValue(() => {}),
      onChanged: fn().mockReturnValue(() => {}),
    },

    // ── The orb on the Intel NPU (doc 294): off, nothing installed ──────────
    npu: {
      status: fn().mockResolvedValue({
        success: true,
        data: {
          platformOk: true, enabled: false, pin: '2026.5.1', installed: false, pkgVersion: null, versionOk: null, devices: null,
          model: { repo: 'OpenVINO/LFM3-1.7B-int8-ov', present: false, bytes: 1_762_524_985, dir: '' },
          prepared: null, inUse: null, last: null, activeModel: 'lfm3-1.7b-q4', activeHasTwin: true, job: null, devOverride: false,
        },
      }),
      setEnabled: fn().mockResolvedValue({ success: true }),
      start: fn().mockResolvedValue({ success: true }),
      cancel: fn().mockResolvedValue({ success: true }),
      onProgress: fn().mockReturnValue(() => {}),
    },
    // ── Graphics-card encoder + embedding-space migration (doc 160) ──────────
    // A machine with no NVIDIA card: nothing installed, nothing pending, the
    // space of old rows int8. `counts` is null (not asked), never a fake 0.
    embedSpace: {
      status: fn().mockResolvedValue({
        success: true,
        data: {
          gpu: null, install: null, files: { card: false, cpuFp32: false, q8: true },
          downloadBytes: 1_665_293_108,
          state: { target: 'q8', phase: 'idle', legacySpace: 'multilingual-e5-base:q8' },
          refusal: { fp32: 'NO_GPU', q8: null }, counts: null,
          progress: { running: false, target: 'q8', total: 0, done: 0, failed: 0, vaultsDone: 0, vaultsTotal: 0, current: null, startedAt: null, rate: null, outcome: null },
          installing: false, card: { warm: false, lastError: null },
        },
      }),
      install: fn().mockResolvedValue({ success: true }),
      cancelInstall: fn().mockResolvedValue({ success: true }),
      bench: fn().mockResolvedValue({ success: true, data: { msPerPassage: 12.5, device: 'cuda' } }),
      migrate: fn().mockResolvedValue({ success: true }),
      stop: fn().mockResolvedValue({ success: true }),
      onInstallProgress: fn().mockReturnValue(() => {}),
      onProgress: fn().mockReturnValue(() => {}),
      declineOffer: fn().mockResolvedValue({ success: true }),
      onOffer: fn().mockReturnValue(() => {}),
    },

    // ── Community engine bench (doc 291) ─────────────────────────────────────
    // Nothing has run: the panel shows its button. A test sets `run` to a result.
    engineBench: {
      run: fn().mockResolvedValue({ success: false, error: 'EMBED_NOT_LOCAL' }),
      cancel: fn().mockResolvedValue({ success: true }),
      send: fn().mockResolvedValue({ success: false, error: 'NO_RESULT' }),
      onProgress: fn().mockReturnValue(() => {}),
    },

    // ── Local model bench (doc 291 §Local model) ─────────────────────────────
    // A machine with no local model set: the card says so. A test sets `status`.
    localModelBench: {
      status: fn().mockResolvedValue({ success: true, data: { models: [], modelId: null, model: null, loaded: false, busy: false, nativeTools: false } }),
      run: fn().mockResolvedValue({ success: false, error: 'NO_LOCAL_MODEL' }),
      cancel: fn().mockResolvedValue({ success: true }),
      send: fn().mockResolvedValue({ success: false, error: 'NO_RESULT' }),
      history: fn().mockResolvedValue({ success: true, data: [] }),
      onProgress: fn().mockReturnValue(() => {}),
    },

    // ── Phrase matte (doc 189) ───────────────────────────────────────────────
    // A machine with no NVIDIA card and nothing installed: the switch is off.
    phraseMatte: {
      status: fn().mockResolvedValue({
        success: true,
        data: {
          gpu: null, hardware: { ok: false, reason: 'NO_GPU', haveMb: null, needMb: 5_900 },
          install: null, filesReady: false, downloadBytes: 4_933_347_610, partBytes: 0, enabled: false,
          installing: false, server: { warm: false, busy: false, lastError: null }, update: null,
        },
      }),
      install: fn().mockResolvedValue({ success: false, error: 'NO_GPU' }),
      cancelInstall: fn().mockResolvedValue({ success: true }),
      setEnabled: fn().mockResolvedValue({ success: false, error: 'PHRASE_MATTE_NOT_INSTALLED' }),
      remove: fn().mockResolvedValue({ success: true }),
      onInstallProgress: fn().mockReturnValue(() => {}),
      onAskRoom: fn().mockReturnValue(() => {}),
      answerRoom: fn(),
    },

    // ── AFFiNE reader ────────────────────────────────────────────────────────
    // Default: AFFiNE not installed — dataDir null AND no workspaces, which is
    // what most machines answer. A test that wants the other cases says so.
    // ── Settings › Connectors ──────────────────────────────────────────────────
    // Default: DocWatch live, no folder watched. A test that wants folders says so.
    connectors: {
      notesSources: fn().mockResolvedValue({ success: true, data: { engineLive: true, folders: [] } }),
      // Default: no graphify project anywhere.
      graphifyProjects: fn().mockResolvedValue({ success: true, data: { engineLive: true, refused: [], projects: [], truncated: false } }),
    },

    // ── The Code graph window (doc 208 §5.12) ──────────────────────────────────
    // Default: no project known, as main answers before any graphify search.
    codeGraph: {
      read: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_PROJECT' }),
      impact: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_PROJECT' }),
    },

    // ── Notion import (doc 197) ─────────────────────────────────────────────
    // Default: no token saved, so no account checked and nothing to import.
    notion: {
      status: fn().mockResolvedValue({
        success: true,
        data: { token: { present: false, savedAt: null, seal: 'sealed' }, account: null, lastImport: null, running: null },
      }),
      setToken: fn().mockResolvedValue({ success: true, data: { present: true, savedAt: 1, seal: 'sealed' } }),
      removeToken: fn().mockResolvedValue({ success: true, data: { present: false, savedAt: null, seal: 'sealed' } }),
      import: fn().mockResolvedValue({ success: false, error: 'NO_TOKEN' }),
      onProgress: fn().mockReturnValue(() => {}),
    },

    affine: {
      status: fn().mockResolvedValue({ success: true, data: { dataDir: null, workspaces: [] } }),
      import: fn().mockResolvedValue({
        success: true,
        data: { targetDir: '', workspaces: [], missing: [], failed: [] },
      }),
    },

    // Chat import (main/ipc/chatImportHandlers) — nothing picked, so nothing read.
    // A test that wants a file says what is in it.
    chatImport: {
      inspect: fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }),
      bursts: fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }),
      ingest: fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }),
    },

    // ── Synaptic P2P (main/ipc/p2pHandlers) — OFFLINE, nobody trusted, no wallet:
    // the shape of a fresh install. A test that wants a tunnel says so.
    p2p: {
      status: fn().mockResolvedValue({
        success: true,
        data: {
          status: 'OFFLINE', peerId: '12D3KooWtestpeeridtestpeeridtestpeer', walletAddress: '0x' + 'ab'.repeat(20),
          identitySeal: 'sealed', listenAddresses: [], connectedPeers: [], authenticatedPeers: [],
          trustedPeers: 0, peersDropped: 0, peersQuarantined: null, publicSpineReady: true,
          sharedVaults: 0, sharesDropped: 0, sharesQuarantined: null, blocklistWords: 0, heldOutbound: 0,
          unreadInbox: 0, pendingOutbox: 0, messagesDropped: 0, messagesQuarantined: null, messagesTrimmed: 0,
          sharedReplicas: 0, sharedInvites: 0, sharedDropped: 0, sharedQuarantined: null, sharedQuotaRefusals: 0,
        },
      }),
      card: fn().mockResolvedValue({
        success: true,
        data: { peerId: '12D3KooWtestpeeridtestpeeridtestpeer', walletAddress: null, addresses: [] },
      }),
      start: fn().mockResolvedValue({ success: false, error: 'NO_WALLET' }),
      stop: fn().mockResolvedValue({ success: true, data: { status: 'OFFLINE' } }),
      peers: fn().mockResolvedValue({ success: true, data: [] }),
      addPeer: fn().mockResolvedValue({ success: false, error: 'INVALID_INPUT: test' }),
      removePeer: fn().mockResolvedValue({ success: true, data: { removed: false } }),
      dial: fn().mockResolvedValue({ success: false, error: 'NODE_OFFLINE' }),
      query: fn().mockResolvedValue({ success: false, error: 'NODE_OFFLINE' }),
      publish: fn().mockResolvedValue({ success: true, data: { entryId: 1 } }),
      published: fn().mockResolvedValue({ success: true, data: [] }),
      // Lot 1: a fresh install has vaults but has shared none of them.
      vaults: fn().mockResolvedValue({ success: true, data: [] }),
      grants: fn().mockResolvedValue({ success: true, data: [] }),
      grantVault: fn().mockResolvedValue({ success: false, error: 'PEER_NOT_TRUSTED' }),
      revokeVault: fn().mockResolvedValue({ success: true, data: { revoked: false } }),
      blocklist: fn().mockResolvedValue({ success: true, data: [] }),
      setBlocklist: fn().mockResolvedValue({ success: true, data: [] }),
      scanVault: fn().mockResolvedValue({ success: false, error: 'VAULT_NOT_FOUND' }),
      // Lot 3: an empty inbox and outbox, a registry that answers "no name claimed".
      inbox: fn().mockResolvedValue({ success: true, data: [] }),
      outbox: fn().mockResolvedValue({ success: true, data: [] }),
      sendMessage: fn().mockResolvedValue({ success: false, error: 'PEER_NOT_TRUSTED' }),
      markRead: fn().mockResolvedValue({ success: true, data: { read: false } }),
      deleteMessage: fn().mockResolvedValue({ success: true, data: { deleted: false } }),
      peerAlias: fn().mockResolvedValue({ success: true, data: { alias: null, source: 'registry' } }),
      onInboxChanged: fn(() => () => {}),
      archiveConversation: fn().mockResolvedValue({ success: false, error: 'NO_MESSAGES' }),
      // Lot 7: no replicated vault, no invite waiting.
      sharedVaults: fn().mockResolvedValue({ success: true, data: [] }),
      sharedInvites: fn().mockResolvedValue({ success: true, data: [] }),
      createSharedVault: fn().mockResolvedValue({ success: false, error: 'NO_WALLET' }),
      inviteToSharedVault: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_VAULT' }),
      revokeFromSharedVault: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_VAULT' }),
      acceptSharedInvite: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_INVITE' }),
      declineSharedInvite: fn().mockResolvedValue({ success: true, data: { declined: false } }),
      leaveSharedVault: fn().mockResolvedValue({ success: true, data: { left: false } }),
      syncSharedNow: fn().mockResolvedValue({ success: true, data: { vaults: 0, exchanged: 0, unreachable: [], filesSent: 0, held: 0 } }),
      answerSharedProposal: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_PROPOSAL' }),
      tailscaleStatus: fn().mockResolvedValue({ success: true, data: { state: 'not-installed', ipv4: null, hostName: null, oneClickInstall: true, error: null } }),
      tailscaleInstall: fn().mockResolvedValue({ success: true, data: { mode: 'installer-launched', file: 'tailscale-setup.exe' } }),
      tailscaleConnect: fn().mockResolvedValue({ success: true, data: { mode: 'connected' } }),
      onSharedChanged: fn(() => () => {}),
      machines: fn().mockResolvedValue({ success: true, data: { wallet: null, roles: [], machines: [], incoming: [], outgoing: [], tasks: [] } }),
      setMachineRoles: fn().mockResolvedValue({ success: true, data: { roles: [] } }),
      addMachineTask: fn().mockResolvedValue({ success: false, error: 'NO_PAIR' }),
      removeMachineTask: fn().mockResolvedValue({ success: true, data: { removed: true } }),
      pairMachine: fn().mockResolvedValue({ success: false, error: 'NODE_OFFLINE' }),
      acceptMachine: fn().mockResolvedValue({ success: false, error: 'NO_PROPOSAL' }),
      declineMachine: fn().mockResolvedValue({ success: true, data: { declined: true } }),
      unpairMachine: fn().mockResolvedValue({ success: false, error: 'NO_PAIR' }),
      setMachineAgentsControl: fn().mockResolvedValue({ success: false, error: 'NO_PAIR' }),
      onMachinesChanged: fn(() => () => {}),
    },

    // ── Canvas weather ornament ─────────────────────────────────────────────
    weather: {
      get: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_WEATHER' }),
      getForecast: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_WEATHER' }),
      hourly: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_WEATHER' }),
    },

    // ── PhoneBox on this computer (doc 263) ─────────────────────────────────
    phonebox: {
      overview: fn().mockResolvedValue({ success: true, data: { reachable: false, port: 8765 } }),
    },

    // ── Création (doc 270 §5) ───────────────────────────────────────────────
    creation: {
      advice: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_CREATION' }),
      start: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_CREATION' }),
      build: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_CREATION' }),
      change: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_CREATION' }),
      brief: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_CLOUD' }),
      stop: fn().mockResolvedValue({ success: true, data: { stopped: false } }),
      live: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_CREATION' }),
      list: fn().mockResolvedValue({ success: true, data: { creations: [], running: null } }),
      remove: fn().mockResolvedValue({ success: true, data: { removed: true } }),
      pin: fn().mockImplementation(async (req: { pinned: boolean }) => ({ success: true, data: { pinned: req.pinned } })),
      preview: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_CREATION' }),
      memoryDeck: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_CREATION' }),
      memoryDeckVaults: fn().mockResolvedValue({ success: true, data: { vaults: [] } }),
      onEvent: fn().mockReturnValue(() => {}),
    },

    // ── Check a suspicious message (doc 243) ────────────────────────────────
    scamCheck: {
      analyze: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_SCAM_CHECK' }),
    },

    // ── Canvas sticker library ──────────────────────────────────────────────
    stickers: {
      catalog: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_CATALOG' }),
      thumb: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_THUMB' }),
      download: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_DOWNLOAD' }),
      scanFolder: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_FOLDER' }),
      fileThumb: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_THUMB' }),
      imageData: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_IMAGE' }),
    },

    // ── Spatial canvas (push-only: the window-level ctrl+wheel gesture) ─────
    canvas: {
      onZoomGesture: fn().mockReturnValue(() => {}),
      onFramePress: fn().mockReturnValue(() => {}),
    },

    // ── Web capture into memory (doc 87) ────────────────────────────────────
    capture: {
      destinations: fn().mockResolvedValue({ success: true, data: { vaults: [] } }),
      toVault: fn().mockResolvedValue({ success: true, data: { saved: 0, failed: [] } }),
      toStickers: fn().mockResolvedValue({ success: true, data: { saved: [], failed: [] } }),
      browserOpen: fn().mockResolvedValue({ success: true }),
      preview: fn().mockResolvedValue({ success: true, data: { previews: [] } }),
      inspectPdf: fn().mockResolvedValue({ success: true, data: { pages: 0, text: '', truncated: false, notes: [], notesScannedPages: 0 } }),
      onFromBrowser: fn().mockReturnValue(() => {}),
    },

    // ── Theia image memory (doc 86) ─────────────────────────────────────────
    forge: {
      catalogue: fn().mockResolvedValue({
        success: true,
        data: {
          machine: { totalRamGb: 16, vramGb: null, gpuUsable: null }, models: [], recommended: null,
          custom: [], excluded: [], engineInstalled: false, depsReady: false,
          hf: { present: false, savedAt: null, seal: 'sealed', tokenUrl: 'https://huggingface.co/settings/tokens' },
          warm: false, device: '', activeJob: null, lastFailure: null, cancelledModel: null,
        },
      }),
      status: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_FORGE' }),
      install: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_FORGE' }),
      download: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_FORGE' }),
      addModel: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_FORGE' }),
      removeModel: fn().mockResolvedValue({ success: true, data: { custom: [] } }),
      unload: fn().mockResolvedValue({ success: true }),
      memory: fn().mockResolvedValue({ success: true, data: { running: false, loaded: false, residentMb: null } }),
      cancel: fn().mockResolvedValue({ success: true, data: { cancelled: false, modelId: null } }),
      deleteModel: fn().mockResolvedValue({ success: true, data: { freedBytes: 0 } }),
      onProgress: fn().mockReturnValue(() => {}),
    },

    // ── API keys export / import under a passphrase (doc 155 §4) ─────────────
    keys: {
      transferStatus: fn().mockResolvedValue({
        success: true,
        data: { store: 'none', providers: [], hf: false, secure: true, file: null, minPassphrase: 12 },
      }),
      transferExport: fn().mockResolvedValue({ success: true, data: { path: '/mock/keys-transfer.json', seal: 'machine', providers: [], hf: false } }),
      transferImport: fn().mockResolvedValue({ success: true, data: { written: [], kept: [], hf: 'absent', fileDeleted: true } }),
      transferDelete: fn().mockResolvedValue({ success: true }),
    },
    // ── Automatic encrypted backup to the person's own folder (doc 216) ──────
    backup: {
      status: fn().mockResolvedValue({
        success: true,
        data: {
          configured: false, passwordProtected: false, settings: { destination: null, frequency: 'daily', keep: 7 }, destinationPresent: false,
          lastRun: null, lastSuccessAt: null, running: null, suggestions: [], minPassphrase: 12,
        },
      }),
      setup: fn().mockResolvedValue({ success: true }),
      update: fn().mockResolvedValue({ success: true, data: { destination: null, frequency: 'daily', keep: 7 } }),
      runNow: fn().mockResolvedValue({ success: true, data: { started: true } }),
      checkPassphrase: fn().mockResolvedValue({ success: true, data: { matches: true } }),
      listSets: fn().mockResolvedValue({ success: false, error: 'NOT_A_BACKUP_FOLDER' }),
      restore: fn().mockResolvedValue({ success: false, error: 'NOT_A_BACKUP' }),
      pickFolder: fn().mockResolvedValue({ success: true, data: { path: null } }),
      openFolder: fn().mockResolvedValue({ success: true }),
    },
    // ── Connect a coding agent to the app's MCP servers (doc 155 lot 3) ──────
    agentConnect: {
      status: fn().mockResolvedValue({
        success: true,
        data: { ides: [], bundled: true, stable: true, packaged: true, claudeCommands: [], npxFallback: 'npx -y @mnemosyne_os/mcp' },
      }),
      connect: fn().mockResolvedValue({ success: true, data: { path: '/mock/mcp.json', changed: true } }),
    },
    // ── The agent's setup door (doc 155) ─────────────────────────────────────
    setup: {
      onOpenSettings: fn().mockReturnValue(() => {}),
      openSettingsDone: fn(),
      onProposal: fn().mockReturnValue(() => {}),
      proposalShown: fn(),
      proposalOutcome: fn(),
    },
    // ── The user's own Hugging Face account (doc 90) ─────────────────────────
    // Default: nobody connected. A test that wants the connected shape overrides
    // it, so the common case never accidentally asserts against a token.
    hf: {
      status: fn().mockResolvedValue({
        success: true,
        data: {
          present: false, savedAt: null, seal: 'sealed',
          tokenUrl: 'https://huggingface.co/settings/tokens',
        },
      }),
      setToken: fn().mockResolvedValue({
        success: true,
        data: {
          present: true, savedAt: 0, seal: 'sealed',
          warning: null, verdict: 'valid', account: 'mock-user', detail: null,
        },
      }),
      verify: fn().mockResolvedValue({
        success: true, data: { verdict: 'valid', account: 'mock-user', detail: null },
      }),
      clearToken: fn().mockResolvedValue({
        success: true, data: { present: false, savedAt: null, seal: 'sealed' },
      }),
    },
    forge3d: {
      status: fn().mockResolvedValue({ success: true, data: { supported: true, ready: false, busy: false, downloadBytes: 3100360837, reason: 'FORGE_NOT_INSTALLED' } }),
      setup: fn().mockResolvedValue({ success: false, error: 'FORGE_UNSUPPORTED' }),
      remove: fn().mockResolvedValue({ success: true, data: { supported: true, ready: false, busy: false, downloadBytes: 2708804128, reason: 'FORGE_NOT_INSTALLED' } }),
      generate: fn().mockResolvedValue({ success: false, error: 'FORGE_NOT_INSTALLED' }),
      cancel: fn().mockResolvedValue({ success: false, error: 'NOT_RUNNING' }),
      onDelta: fn(() => fn()),
      onSetupProgress: fn(() => fn()),
    },
    splat: {
      status: fn().mockResolvedValue({ success: true, data: { supported: true, unsupportedReason: null, installed: false, version: 'COLMAP 4.2.1 · Brush 0.3.0', flavor: null, wantFlavor: 'cuda', downloadBytes: 573457974, downloading: false, ffmpegInstalled: false, objectOnly: 'noEngine', job: null } }),
      download: fn().mockResolvedValue({ success: true, data: { flavor: 'cuda' } }),
      start: fn().mockResolvedValue({ success: false, error: 'SPLAT_NOT_INSTALLED' }),
      redo: fn().mockResolvedValue({ success: false, error: 'NO_SUCH_OBJECT' }),
      resume: fn().mockResolvedValue({ success: false, error: 'NO_SUCH_OBJECT' }),
      complete: fn().mockResolvedValue({ success: false, error: 'NO_SUCH_OBJECT' }),
      startPhotos: fn().mockResolvedValue({ success: false, error: 'SPLAT_NOT_INSTALLED' }),
      continueJob: fn().mockResolvedValue({ success: true }),
      cancel: fn().mockResolvedValue({ success: true }),
      keepNow: fn().mockResolvedValue({ success: true }),
      list: fn().mockResolvedValue({ success: true, data: { objects: [] } }),
      read: fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }),
      free: fn().mockResolvedValue({ success: false, error: 'NO_SUCH_OBJECT' }),
      remove: fn().mockResolvedValue({ success: false, error: 'NO_SUCH_OBJECT' }),
      setMain: fn().mockResolvedValue({ success: false, error: 'NO_SUCH_OBJECT' }),
      frames: fn().mockResolvedValue({ success: true, data: { names: [] } }),
      align: fn().mockResolvedValue({ success: false, error: 'SPLAT_NOT_INSTALLED' }),
      alignStatus: fn().mockResolvedValue({ success: true, data: null }),
      alignCancel: fn().mockResolvedValue({ success: false, error: 'NOT_RUNNING' }),
      placePhotos: fn().mockResolvedValue({ success: false, error: 'SPLAT_NOT_INSTALLED' }),
      placeStatus: fn().mockResolvedValue({ success: true, data: null }),
      placeCancel: fn().mockResolvedValue({ success: false, error: 'NOT_RUNNING' }),
      onToolsProgress: fn(() => fn()),
      onJob: fn(() => fn()),
    },
    videoTools: {
      status: fn().mockResolvedValue({ success: true, data: { supported: true, installed: false, version: '8.1.3 (LGPL)', downloadBytes: 170611883, downloading: false } }),
      encoder: fn().mockResolvedValue({ success: false, error: 'FFMPEG_NOT_INSTALLED' }),
      download: fn().mockResolvedValue({ success: true }),
      onProgress: fn(() => fn()),
    },
    faces: {
      list: fn().mockResolvedValue({ success: true, data: [] }),
      save: fn().mockResolvedValue({ success: false, error: 'BAD_SPEC' }),
      delete: fn().mockResolvedValue({ success: true }),
    },
    explorer: {
      mediaKey: fn().mockResolvedValue({ success: true, data: { key: 'test-key' } }),
      places: fn().mockResolvedValue({
        success: true,
        data: { watched: [], declared: [], excluded: [], vaults: [], placesReadable: true, imageIngest: false, defaultExtensions: [] },
      }),
      addPlace: fn().mockResolvedValue({ success: true, data: { path: null } }),
      removePlace: fn().mockResolvedValue({ success: true, data: { removed: true } }),
      list: fn().mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' }),
      setNever: fn().mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' }),
      forgetExcluded: fn().mockResolvedValue({ success: false, error: 'NOT_EXCLUDED' }),
      reveal: fn().mockResolvedValue({ success: true }),
      openFile: fn().mockResolvedValue({ success: true }),
      readText: fn().mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' }),
      writeText: fn().mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' }),
      noteApps: fn().mockResolvedValue({ success: true, data: { apps: [] } }),
      openInApp: fn().mockResolvedValue({ success: true }),
      pdfInfo: fn().mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' }),
      pdfPage: fn().mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' }),
      grantAppPdf: fn().mockResolvedValue({ success: false, error: 'NOT_AN_APP_FOLDER' }),
      pdfSaveAnnotated: fn().mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' }),
      dragOut: fn().mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' }),
      dragOutAppFile: fn().mockResolvedValue({ success: false, error: 'NOT_AN_APP_FOLDER' }),
      copyFile: fn().mockResolvedValue({ success: false, error: 'OUTSIDE_PLACES' }),
    },
    openWith: {
      pending: fn().mockResolvedValue({ success: true, data: { files: [], modelLinks: [] } }),
      status: fn().mockResolvedValue({ success: true, data: { opened: false, inMemory: false, vaultName: null } }),
      memorize: fn().mockResolvedValue({ success: false, error: 'NOT_HANDED_OVER' }),
      onFile: fn(() => () => {}),
      onModelLink: fn(() => () => {}),
    },
    music: {
      listen: fn().mockResolvedValue({ success: false, error: 'NO_VAULT_ROOT' }),
      track: fn().mockResolvedValue({ success: false, error: 'NO_VAULT_ROOT' }),
      listenStats: fn().mockResolvedValue({ success: false, error: 'NO_VAULT_ROOT' }),
    },
    obsidian: {
      vaults: fn().mockResolvedValue({ success: true, data: { vaults: [] } }),
      exportNote: fn().mockResolvedValue({ success: false, error: 'NOT_AN_OBSIDIAN_VAULT' }),
      openNote: fn().mockResolvedValue({ success: false, error: 'NOT_AN_EXPORTED_NOTE' }),
      noteTopic: fn().mockResolvedValue({ success: false, error: 'NOT_IN_AN_OBSIDIAN_VAULT' }),
      exportConversation: fn().mockResolvedValue({ success: false, error: 'NOT_AN_OBSIDIAN_VAULT' }),
    },
    theia: {
      status: fn().mockResolvedValue({
        success: true,
        data: {
          config: { enabled: false, ocrImages: false, rmbgModel: 'lite', extractDocImages: false },
          engineReady: false, modelReady: false, warm: false,
          device: '', modelId: 'mock-theia', indexRunning: false, activeJob: null,
          gpu: { gpuDetected: false, gpuName: null, vramMb: null, venvOnGpu: false, wheelsPresent: false },
          rmbgReady: { lite: false, hq: false },
          upscalerReady: false,
          depthReady: false,
        },
      }),
      setEnabled: fn().mockResolvedValue({ success: true, data: { config: { enabled: false } } }),
      setOcrImages: fn().mockResolvedValue({ success: true, data: { config: { ocrImages: false } } }),
      setDocImages: fn().mockResolvedValue({ success: true, data: { config: { extractDocImages: false } } }),
      onDocImageProgress: fn(() => fn()),
      cancelDocImages: fn().mockResolvedValue({ success: true, data: { running: true } }),
      install: fn().mockResolvedValue({ success: true }),
      downloadModel: fn().mockResolvedValue({ success: true }),
      downloadUpscaler: fn().mockResolvedValue({ success: true }),
      downloadDepth: fn().mockResolvedValue({ success: true }),
      upgradeGpu: fn().mockResolvedValue({ success: true, data: { device: 'cuda' } }),
      dismissGpuHint: fn().mockResolvedValue({ success: true }),
      removeBackground: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_RMBG' }),
      cropSubject: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_RMBG' }),
      imageRoutes: fn().mockResolvedValue({ success: true, data: { routes: [] } }),
      pushedKits: fn().mockResolvedValue({ success: true, data: [] }),
      onKitsPushed: fn(() => () => {}),
      generateImage: fn().mockResolvedValue({ success: false, error: 'NO_API_KEY' }),
      decomposeLayers: fn().mockResolvedValue({ success: false, error: 'NO_API_KEY' }),
      textLines: fn().mockResolvedValue({ success: false, error: 'OCR_NOT_INSTALLED' }),
      textErase: fn().mockResolvedValue({ success: false, error: 'OCR_NOT_INSTALLED' }),
      systemFonts: fn().mockResolvedValue({ success: true, data: { families: ['Arial', 'Georgia'] } }),
      generationList: fn().mockResolvedValue({ success: true, data: { items: [] } }),
      generationWrite: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_WRITE' }),
      generationSave: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_VAULT' }),
      generationDiscard: fn().mockResolvedValue({ success: true }),
      blurBackground: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_RMBG' }),
      outlineSticker: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_RMBG' }),
      setRmbgModel: fn().mockResolvedValue({ success: true, data: { config: { enabled: false, rmbgModel: 'lite' } } }),
      onGpuHint: fn().mockReturnValue(() => {}),
      runIndex: fn().mockResolvedValue({
        success: true,
        data: { outcome: 'disabled', vaults: 0, derived: 0, failed: 0, skippedMissingFile: 0 },
      }),
      onProgress: fn().mockReturnValue(() => {}),
      onIndexProgress: fn().mockReturnValue(() => {}),
      onIndexed: fn().mockReturnValue(() => {}),
      galleryVaults: fn().mockResolvedValue({ success: true, data: { vaults: [] } }),
      galleryImages: fn().mockResolvedValue({ success: true, data: { images: [], total: 0, categories: null } }),
      thumbs: fn().mockResolvedValue({ success: true, data: { thumbs: {} } }),
      explorerSearch: fn().mockResolvedValue({ success: true, data: { state: 'absent', reason: 'disabled', vaults: 0, ms: 0 } }),
      imageMeta: fn().mockResolvedValue({
        success: true,
        data: {
          chronicleId: 1, spine: 'MEDIA', spineAsserted: false,
          description: null, rating: null, pinned: false,
          createdAt: null, filePath: 'C:/p/a.jpg', width: 10, height: 10, sizeBytes: 1024,
        },
      }),
      imageMetaSet: fn().mockResolvedValue({ success: true, data: { updated: 1, spineMoves: 0, spineId: null } }),
      spineRename: fn().mockResolvedValue({ success: true, data: { moved: 1, spineId: 'DYNAMIC_IMG_X' } }),
      galleryDelete: fn().mockResolvedValue({ success: true, data: { deleted: 0, failed: [] } }),
      galleryImport: fn().mockResolvedValue({ success: true, data: { imported: 0, failed: [] } }),
      galleryMove: fn().mockResolvedValue({ success: true, data: { moved: 0, failed: [] } }),
    },

    // ── System metrics ──────────────────────────────────────────────────────
    metrics: {
      get: fn().mockResolvedValue({
        cpuLoad: 0,
        memUsed: 50,
        memTotal: 16,
        memUsedBytes: 8 * 1024 ** 3,
        memFreeBytes: 8 * 1024 ** 3,
        tempCpu: null,
      }),
    },

    // ── Model Manager ──────────────────────────────────────────────────────
    model: {
      getConfig: fn().mockResolvedValue({}),
      reloadConfig: noopAsync,
      saveConfig: fn().mockResolvedValue({ success: true }),
      // Returns an unsubscriber, like the real bridge: a hook whose cleanup calls
      // an undefined one throws at unmount, which fails the NEXT test.
      onConfigChanged: fn().mockReturnValue(() => {}),
      getCloudKeyStatus: fn().mockResolvedValue({ providers: [], serviceAccountJsonPath: null, secure: true, seal: 'sealed' }),
      listCloudModels: fn().mockResolvedValue({ success: true, models: [], cached: false }),
      getCallLog: fn().mockResolvedValue({
        success: true,
        data: { entries: [], summary: { calls: 0, tokensIn: 0, tokensOut: 0, knownCostUsd: 0, unpricedCalls: 0 }, rates: {} },
      }),
      clearCallLog: fn().mockResolvedValue({ success: true, data: 0 }),
      setCallRates: fn().mockResolvedValue({ success: true, data: {} }),
      getStatus: fn().mockResolvedValue({ state: 'idle', localLoad: null }),
      getGpu: fn().mockResolvedValue(null),
      getRegistry: fn().mockResolvedValue([]),
      getInstalled: fn().mockResolvedValue([]),
      isReady: fn().mockResolvedValue(false),
      getSystemRam: fn().mockResolvedValue({ totalGb: 16, freeGb: 8 }),
      warmLocal: fn().mockResolvedValue({ success: true, loaded: true, modelId: 'llama3-8b-q4' }),
      listCustom: fn().mockResolvedValue([]),
      addCustom: fn().mockResolvedValue({ success: true }),
      // What main answers since doc 169 §11.7: the file's fate and whether the chat's model was unloaded.
      removeCustom: fn().mockResolvedValue({ success: true, data: { unloaded: false, file: 'none', freedBytes: 0 } }),
      delete: fn().mockResolvedValue({ success: true, data: { freedBytes: 0 } }),
      download: noopAsync,
      cancelDownload: noop,
      onDownloadProgress: noopSub,
      infer: noopAsync,
      verifyAnswer: fn().mockResolvedValue({ success: false, error: 'VERIFY_TURN_UNKNOWN' }),
      // model:abort exists in the preload and is called on every timeout path
      // (task plan, auto scope) — without the mock those tests hit `undefined`
      // and report the wrong failure.
      abort: fn().mockResolvedValue(undefined),
      onChunk: noopSub,
      // The turn-stage rail the orb's pipeline readout subscribes to. Present here
      // so a component that mounts in a test gets an unsubscriber, not undefined.
      onStage: noopSub,
      embed: fn().mockResolvedValue([]),
      embedState: fn().mockResolvedValue({ success: true, data: { busy: false, paused: false, holders: [] } }),
      setEmbedPause: fn().mockResolvedValue({ success: true, data: { busy: false, paused: false, holders: [] } }),
      setEmbedHold: fn().mockResolvedValue({ success: true, data: { busy: false, paused: false, hold: null, carried: false } }),
      embedDebt: fn().mockResolvedValue({ success: true, data: { owed: 0 } }),
      onEmbedState: fn(() => () => {}),
    },

    // ── Activity bus ────────────────────────────────────────────────────────
    activity: {
      on: noopSub,
    },

    // ── Vault v2 ────────────────────────────────────────────────────────────
    vault: {
      hasWorkspace: fn().mockResolvedValue(false),
      getConfig: fn().mockResolvedValue(null),
      selectRootFolder: fn().mockResolvedValue(null),
      suggestedWorkspace: fn().mockResolvedValue('/home/test/Mnemosyne OS'),
      probeWorkspace: fn().mockResolvedValue({ success: true, data: { exists: false } }),
      initialize: fn().mockResolvedValue({ success: true, config: {}, vaults: [] }),
      scanTree: fn().mockResolvedValue({ success: true, nodes: [] }),
      create: fn().mockResolvedValue({ success: true }),
      getManifest: fn().mockResolvedValue({ success: true, manifest: null }),
      updateManifest: fn().mockResolvedValue({ success: true }),
      delete: fn().mockResolvedValue({ success: true, removed: 1 }),
      setDocWatch: fn().mockResolvedValue({ success: true }),
      // Doc 204: a plain folder by default, so every door keeps its ordinary path in tests.
      analyzeRepoFolder: fn().mockResolvedValue({ success: true, data: { isRepo: false } }),
      // Doc 204 §11: no mixed vault by default, so no startup notice in tests.
      mixedRepoVaults: fn().mockResolvedValue({ success: true, vaults: [], partial: false }),
      reclassifyRepo: fn().mockResolvedValue({ success: true, data: { codeSources: 0, gitCommits: 0 } }),
      // Doc 204 §12: no background sort by default.
      reclassifyJob: fn().mockResolvedValue({ success: true, data: [] }),
      onReclassifyProgress: fn().mockReturnValue(() => {}),
      removeDocWatch: fn().mockResolvedValue({ success: true }),
      unlockSandbox: fn().mockResolvedValue({ success: true }),
      promoteProvisional: fn().mockResolvedValue({ success: true }),
      purgeMemory: fn().mockResolvedValue({ success: true, purged: 0, purgedSources: 0 }),
      ensureAppSandbox: fn().mockResolvedValue({ success: true, vault: 'APP-TEST', created: true, unlocked: false }),
      // Refuses by default: a suite must ASK to save a picture, so none inherits
      // a cartridge quietly writing into a vault.
      saveSandboxImage: fn().mockResolvedValue({ success: false, error: 'NOT_MOCKED' }),
      forgetAppSandbox: fn().mockResolvedValue({ success: true, forgotten: 0 }),
      describeSandboxTile: fn().mockResolvedValue({ success: true, tile: {} }),
      appSandboxInfo: fn().mockResolvedValue({ success: true, exists: false }),
      purgeAppSandbox: fn().mockResolvedValue({ success: true, removed: 1 }),
      purgeFolderMemory: fn().mockResolvedValue({ success: true, data: { count: 0, purged: 0 } }),
      setWeights: fn().mockResolvedValue({ success: true }),
      // Returns an unsubscriber, like the real bridge: a test that mounts the app
      // must get something callable back, or the boot effect's cleanup throws.
      onWeightsChanged: fn().mockReturnValue(() => {}),
      getWeights: fn().mockResolvedValue({ success: true, weights: {} }),
      memoryStats: fn().mockResolvedValue({ success: true, stats: [] }),
      sourceStats: fn().mockResolvedValue({ success: true, stats: null }),
      orphanedSources: fn().mockResolvedValue({ success: true, sources: [] }),
      listSources: fn().mockResolvedValue({ success: true, sources: [], total: 0 }),
      rescan: fn().mockResolvedValue({ success: true }),
      spineStats: fn().mockResolvedValue({ success: true, stats: [] }),
      reclassify: fn().mockResolvedValue({ success: true }),
      setDirRules: fn().mockResolvedValue({ success: true, data: {} }),
      spineCatalog: fn().mockResolvedValue({ success: true, spines: [] }),
      spineDescribe: fn().mockResolvedValue({ success: true }),
      spineExample: fn().mockResolvedValue({ success: true }),
      spineAssign: fn().mockResolvedValue({
        success: true, moved: 0, uncertain: 0, otherSpace: 0, examined: 0, byTarget: {}, sample: [],
      }),
      spineAssignUndo: fn().mockResolvedValue({ success: true, restored: 0 }),
      spineAssignRuns: fn().mockResolvedValue({ success: true, runs: [] }),
      onAllMounted: fn().mockReturnValue(() => {}),
    },

    // ── Spine Studio (governed taxonomy + acronym lens) ─────────────────────
    spineStudio: {
      tree: fn().mockResolvedValue({ success: true, data: [] }),
      addSubspine: fn().mockResolvedValue({ success: true, data: [] }),
      setColor: fn().mockResolvedValue({ success: true }),
      // Refusals carry `detail` (NAME_TAKEN: the label that holds the name).
      setLabel: fn().mockResolvedValue({ success: true }),
      removeSubspine: fn().mockResolvedValue({ success: true, data: [] }),
      acronyms: fn().mockResolvedValue({ success: true, data: { entries: [], rejected: [], progress: { vaults: 0, complete: 0 } } }),
      setAcronymRejected: fn().mockResolvedValue({ success: true }),
      proposals: fn().mockResolvedValue({ success: true, data: [] }),
      approveProposal: fn().mockResolvedValue({ success: true, data: { tree: [], pending: [] } }),
      dismissProposal: fn().mockResolvedValue({ success: true, data: { pending: [] } }),
      llmScanStart: fn().mockResolvedValue({ success: true }),
      llmScanStatus: fn().mockResolvedValue({ success: true, data: null }),
      llmScanStop: fn().mockResolvedValue({ success: true }),
    },

    // ── Topic studio (doc 161) ──────────────────────────────────────────────
    spineTopics: {
      preview: fn().mockResolvedValue({ success: true, data: { cards: [], totalFiles: 0, matchingFiles: 0, examplesByTopic: {}, dim: null, topics: [] } }),
      create: fn().mockResolvedValue({ success: true, data: { id: 'TOPIC', label: 'Topic', color: '#3fa34d', origin: 'user' } }),
      apply: fn().mockResolvedValue({ success: true, data: { runId: 'run', moved: 0, files: 0 } }),
      undo: fn().mockResolvedValue({ success: true, data: { restored: 0, rules: 0, pins: 0, reapplied: 0, reread: 0, pendingReread: 0 } }),
      rules: fn().mockResolvedValue({ success: true, data: { rules: [] } }),
      askModel: fn().mockResolvedValue({ success: true, data: { calls: 0, notes: 0, topics: 0 } }),
      proposals: fn().mockResolvedValue({ success: true, data: { proposals: [], pruned: { missingFile: 0, unknownTopic: 0, settled: 0 } } }),
      onProposalsChanged: fn(() => () => {}),
      census: fn().mockResolvedValue({ success: true, data: { vaults: [], unread: [], candidates: [], archived: [], at: '' } }),
      archive: fn().mockResolvedValue({ success: true, data: { batch: 'batch', archived: 0, skipped: 0, unread: 0 } }),
    },

    // ── Night translation (doc 195) ─────────────────────────────────────────
    i18nNight: {
      getState: fn().mockResolvedValue({ success: true, data: { config: { enabled: false, localesDir: '', langs: ['fr', 'es', 'de', 'pt', 'ru', 'zh'], localModelId: '', startHour: 1, endHour: 6, minIdleMinutes: 20, trialSize: 20, selfCheck: true }, running: false, progress: null, report: null, tally: [], interrupted: false, model: null, savedTokens: null } }),
      setConfig: fn().mockResolvedValue({ success: true, data: { enabled: false, localesDir: '', langs: [], localModelId: '', startHour: 1, endHour: 6, minIdleMinutes: 20, trialSize: 20, selfCheck: true } }),
      run: fn().mockResolvedValue({ success: true, data: { started: true } }),
      stop: fn().mockResolvedValue({ success: true, data: { stopping: false } }),
      proposals: fn().mockResolvedValue({ success: true, data: { total: 0, items: [] } }),
      spotCheck: fn().mockResolvedValue({ success: true, data: { seed: 1, items: [] } }),
      decide: fn().mockResolvedValue({ success: true, data: { done: [], refused: [] } }),
      apply: fn().mockResolvedValue({ success: true, data: { files: [], applied: 0, kept: 0, refused: [] } }),
    },

    // ── Nocturnal spine sorter ──────────────────────────────────────────────
    nocturnal: {
      getConfig: fn().mockResolvedValue({ success: true, data: { enabled: false, model: '', startHour: 1, endHour: 6, minIdleMinutes: 10, maxMemUsedRatio: 0.85, maxProposalsPerRun: 5, outlierThreshold: 0.55, minClusterSize: 4 } }),
      setConfig: fn().mockResolvedValue({ success: true, data: { enabled: false, model: '', startHour: 1, endHour: 6, minIdleMinutes: 10, maxMemUsedRatio: 0.85, maxProposalsPerRun: 5, outlierThreshold: 0.55, minClusterSize: 4 } }),
      status: fn().mockResolvedValue({ success: true, data: { enabled: false, lastRunAt: null, busy: false, pending: 0, progress: null, stopping: false, chatRoute: { kind: 'local' } } }),
      runNow: fn().mockResolvedValue({ success: true, data: { added: 0, reason: 'ok', pending: 0 } }),
      stop: fn().mockResolvedValue({ success: true, data: { stopped: false } }),
    },

    // ── Neural graph ────────────────────────────────────────────────────────
    neural: {
      getTopologyMap: fn().mockResolvedValue({
        success: true,
        nodes: [],
        links: [],
        meta: { vaults: [] },
      }),
      getNodeContent: fn().mockResolvedValue({
        success: true,
        data: { id: 0, spineType: '', vaultId: '', vaultName: '', content: '' },
      }),
      onLinksProgress: fn().mockReturnValue(() => {}),
    },

    // ── DocWatch observability ──────────────────────────────────────────────
    docwatch: {
      onEvent: fn().mockReturnValue(() => {}),
      getStats: fn().mockResolvedValue({ success: true, stats: null }),
      isActive: fn().mockResolvedValue({ active: false }),
      getRecentEvents: fn().mockResolvedValue({ events: [] }),
      getWatchState: fn().mockResolvedValue({ success: true, data: { engineLive: false, engineError: null, vaults: [] } }),
      onWave: fn().mockReturnValue(() => {}),
      getWaves: fn().mockResolvedValue({ success: true, data: { waves: [] } }),
      onQueue: fn().mockReturnValue(() => {}),
      getQueue: fn().mockResolvedValue({ success: true, data: { entries: [] } }),
      resolveWave: fn().mockResolvedValue({ success: true, resolved: true }),
      accelerateWave: fn().mockResolvedValue({ success: true, accelerated: true }),
      revokeAutoApprove: fn().mockResolvedValue({ success: true, watched: true }),
      // [GAPS] The default mock is a scope NOBODY watched: `observed:false`.
      // A default of `observed:true` with zeros would let a component that
      // mishandles the unknown state pass its tests anyway.
      getIngestGaps: fn().mockResolvedValue({
        success: true,
        data: {
          observed: false, uncoveredImages: 0, uncoveredImageExts: {},
          ocrReadFiles: 0, pendingEmbeds: 0, pendingOcr: 0,
        },
      }),
      retryPending: fn().mockResolvedValue({
        success: true, data: { queued: 0, vanished: 0, embeds: 0, ocr: 0 },
      }),
    },

    // ── Notes — spine manager actions ─────────────────────────────────────────
    notesSpines: {
      reclassify: fn().mockResolvedValue({ success: true, data: { scanned: 0, changed: 0 } }),
      stripDefaults: fn().mockResolvedValue({ success: true, data: { scanned: 0, stripped: 0 } }),
      findConnections: fn().mockResolvedValue({ success: true, data: { indexed: true, neighbors: [] } }),
    },

    // ── Retrieval journal (RAG observability) ─────────────────────────────────
    voicePrefs: {
      // Write-only by design: a test that cares about the mirror asserts on this spy.
      set: fn().mockResolvedValue({ success: true, data: {} }),
    },
    // The consent journal (doc 184 §8): a test of the orb's consent asserts on `record`.
    consent: {
      record: fn().mockResolvedValue({ success: true, data: { count: 1 } }),
      list: fn().mockResolvedValue({ success: true, data: { entries: [] } }),
    },
    retrieval: {
      getLog: fn().mockResolvedValue({ success: true, data: { entries: [] } }),
      clearLog: fn().mockResolvedValue({ success: true, data: { removed: 0 } }),
      query: fn().mockResolvedValue({ success: true, data: { sources: [], count: 0, topScore: undefined, embedMs: 0, queryMs: 0 } }),
      // Write-only by design (no getter): localStorage stays the source. A test
      // that cares about what was mirrored asserts on this spy's arguments.
      setPrefs: fn().mockResolvedValue({ success: true, data: {} }),
    },

    // ── Social Engine data plane ──────────────────────────────────────────────
    social: {
      ingest: fn().mockResolvedValue({ success: true, data: { chronicleId: 'mock' } }),
      query: fn().mockResolvedValue({ success: true, data: { chronicles: [] } }),
      fetch: fn().mockResolvedValue({ success: true, data: { status: 200, body: '', contentType: 'text/plain' } }),
    },

    // ── Governance Layer — duplicate detection + arbitration ──────────────────
    governance: {
      getDuplicateClusters: fn().mockResolvedValue({ success: true, data: { clusters: [] } }),
      onEvent: fn().mockReturnValue(() => {}),
      setRelation: fn().mockResolvedValue({ success: true }),
      getRelations: fn().mockResolvedValue({ success: true, data: [] }),
      clearRelation: fn().mockResolvedValue({ success: true }),
      getVersionFamilies: fn().mockResolvedValue({ success: true, data: { families: [] } }),
      setVersionLink: fn().mockResolvedValue({ success: true, data: { changed: true } }),
      analyzeCluster: fn().mockResolvedValue({ success: true, data: { notDuplicate: false, canonicalPath: null, summary: '', members: [] } }),
      getConfig: fn().mockResolvedValue({ success: true, data: { config: { ignoredBasenames: [], structuralExtensions: [] }, defaults: { ignoredBasenames: [], structuralExtensions: [] } } }),
      setConfig: fn().mockResolvedValue({ success: true, data: { config: { ignoredBasenames: [], structuralExtensions: [] } } }),
    },

    overlap: {
      scan: fn().mockResolvedValue({ success: true, data: { plan: { actions: [], totalDuplicates: 0 } } }),
      // Called with { mode, pairs } or { all: true } (doc 169 §11.7); refusals: NOTHING_CHOSEN, PLAN_CHANGED, COUNT_UNKNOWN, BAD_REQUEST.
      resolve: fn().mockResolvedValue({ success: true, data: { report: { actions: [], totalPurged: 0, totalRuled: 0 } } }),
    },

    // ── Memory health scan (main/ipc/healthHandlers) ──────────────────────────
    // 🎭 The default is the REFUSAL the real handler returns when there is no vault
    // root — which is exactly what a test environment is. A clean report here would
    // be a fabricated all-clear: a test that presses Check without saying what the
    // scan found would render "Everything checked out", the one sentence this whole
    // panel exists to keep honest. A test that wants a report states it.
    health: {
      scan: fn().mockResolvedValue({ success: false, error: 'NO_VAULT_ROOT' }),
    },

    vaultEncryption: {
      // Default mirrors a fresh install on a build that CAN seal portably but has
      // no carrier passphrase yet: the arming flow is withheld, and the component
      // shows the "set a passphrase first" branch.
      status: fn().mockResolvedValue({ success: true, data: { armed: false, envelope: null, createdAt: null, osKeystoreAvailable: true, activationPending: false, portableEnvelopeAvailable: true, portableArmingPossible: false } }),
      begin: fn().mockResolvedValue({ success: true, data: { phrase: 'abandon '.repeat(23) + 'art', words: [...Array(23).fill('abandon'), 'art'], confirmPositions: [3, 9, 14, 21] } }),
      confirm: fn().mockResolvedValue({ success: true, data: { armed: true, migrated: 0, failures: [], restartRecommended: false } }),
      verifyPhrase: fn().mockResolvedValue({ success: true, data: { matches: true } }),
      restore: fn().mockResolvedValue({ success: true, data: { restored: true, migrated: 0 } }),
      cancel: fn().mockResolvedValue({ success: true }),
    },

    // [DOC-65-F1] Dry run only. Default is a healthy, already-consistent install
    // so components render their "nothing to do" branch unless a test says
    // otherwise.
    sdkApps: {
      // A fresh install with the shipped MCP connected: the row a human would
      // actually see, so the section is exercised with content rather than empty.
      list: fn().mockResolvedValue({ success: true, data: [] }),
      revoke: fn().mockResolvedValue({
        success: true,
        data: { revoked: true, connections: 1, closed: 1, consentWithdrawn: true },
      }),
      cartridgeCall: fn().mockResolvedValue({ success: false, error: 'SDK_NOT_INITIALIZED' }),
    },

    vaultSlug: {
      plan: fn().mockResolvedValue({ success: true, data: { plan: { vaultsDir: '/tmp/vaults', health: { total: 0, truncated: 0, collisions: 0, marginChars: 64 }, collisions: [], entries: [], orphans: [], renameCount: 0, safe: true, blockers: [], otherBlockers: [] }, report: 'Vault database naming — dry run', staged: false, labels: {}, census: {} } }),
      stage: fn().mockResolvedValue({ success: true, data: { staged: 0, restartRequired: false } }),
    },

    // Default: no passphrase set — the state every install is in today, so
    // components render their "os-keystore" branch unless a test says otherwise.
    cartridge: {
      plan: fn().mockResolvedValue({ success: true, data: { vaults: [], skipped: [], configFiles: 0, totalBytes: 0, encrypted: false, plaintextVaults: [] } }),
      export: fn().mockResolvedValue({ success: true, data: { manifestPath: '', vaults: 0 } }),
      inspect: fn().mockResolvedValue({ success: true, data: { root: '', verdict: { ok: true, signer: null }, unclean: null, signature: null, signatureChecked: false, createdAt: null, appVersion: null, hostId: null, secrets: null, vaults: [] } }),
      // 🎭 An empty refusal list, never absent: "nothing was refused" is a fact
      // the panel states, and a mock that omits it would let a component that
      // never reads it stay green.
      import: fn().mockResolvedValue({ success: true, data: { stagedVaults: 0, configFiles: 0, refusedConfig: [] } }),
    },

    carrier: {
      status: fn().mockResolvedValue({ success: true, data: { passphraseSet: false, unlocked: true, machineTrusted: false, osKeystoreAvailable: true } }),
      setPassphrase: fn().mockResolvedValue({ success: true, data: { passphraseSet: true, unlocked: true, machineTrusted: true, osKeystoreAvailable: true } }),
      unlock: fn().mockResolvedValue({ success: true, data: { passphraseSet: true, unlocked: true, machineTrusted: true, osKeystoreAvailable: true } }),
      changePassphrase: fn().mockResolvedValue({ success: true, data: { resealed: ['keys.enc'], machineRetrusted: true, passphraseSet: true, unlocked: true, machineTrusted: true, osKeystoreAvailable: true } }),
      lock: fn().mockResolvedValue({ success: true, data: { passphraseSet: true, unlocked: false, machineTrusted: true, osKeystoreAvailable: true } }),
      forgetThisMachine: fn().mockResolvedValue({ success: true, data: { removed: true, passphraseSet: true, unlocked: true, machineTrusted: false, osKeystoreAvailable: true } }),
    },

    dream: {
      getConfig: fn().mockResolvedValue({ success: true, data: { config: { enabled: true, dreamLayer: 3, autoSeal: true, maxTopicsPerRun: 16, autoDream: { enabled: true, everyHours: 24, idleMinutes: 10 }, categories: {}, interpret: { enabled: false, model: 'local', kinds: {}, offer: 'surprising', dailyCap: 20 } }, categories: {} } }),
      setConfig: fn().mockResolvedValue({ success: true, data: { config: { categories: {} }, requiresRestart: false } }),
      forceScan: fn().mockResolvedValue({ success: true, data: { ran: true, newBridges: 0 } }),
      interpretLead: fn().mockResolvedValue({ success: true, data: { skipped: 'disabled' } }),
      getDashboard: fn().mockResolvedValue({
        success: true,
        data: {
          enabled: true,
          deepDream: null,
          lastRun: null,
          consolidations: [],
          counts: { draft: 0, sealed: 0, revoked: 0 },
          scanner: { cycle: null, latestPrimeIndex: null, sessions: [], totalBridges: 0 },
          dreamChronicles: { consolidations: 0, drafts: 0, leads: 0 },
          routing: [
            { id: 'spine.sort', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'cloud:gemini-2.5-flash', mode: 'cloud' },
            { id: 'dream.consolidate', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'cloud:gemini-2.5-pro', mode: 'cloud' },
            { id: 'dream.interpret', pref: 'auto', localModelId: '', cloudModelId: '', resolved: 'local:qwen', mode: 'local' },
          ],
          localModels: [],
          dreamLayer: 2,
        },
      }),
      runDeepDream: fn().mockResolvedValue({ success: true, data: { started: true } }),
      stopDeepDream: fn().mockResolvedValue({ success: true, data: { stopped: true } }),
      reviewConsolidation: fn().mockResolvedValue({ success: true, data: { done: true } }),
      getConsolidation: fn().mockResolvedValue({ success: true, data: { id: 1, spine: 'NOTE', status: 'sealed', gate: 'pass', model: '', route: 'cloud', durationMs: 0, updatedAt: '', ledger: '', sources: [] } }),
      listBridges: fn().mockResolvedValue({ success: true, data: {
        bridges: [], ledgers: [], unreadable: [],
        counts: { total: 0, rows: 0, nearCopies: 0, byStatus: { new: 0, seen: 0, kept: 0, pinned: 0, dismissed: 0 }, byResolution: { resolved: 0, inferred: 0, unresolved: 0 } },
        explain: { enabled: true, used: 0, cap: 20, model: 'local', mode: 'local', label: 'local' },
      } }),
      getBridge: fn().mockResolvedValue({ success: false, error: 'unknown bridge' }),
      setBridgeStatus: fn().mockResolvedValue({ success: true, data: { changed: 0, counts: { total: 0, rows: 0, nearCopies: 0, byStatus: { new: 0, seen: 0, kept: 0, pinned: 0, dismissed: 0 }, byResolution: { resolved: 0, inferred: 0, unresolved: 0 } } } }),
      explainBridge: fn().mockResolvedValue({ success: true, data: { skipped: 'disabled', cap: 0 } }),
    },

    tasks: {
      getRouting: fn().mockResolvedValue({ success: true, data: { tasks: { 'spine.sort': { route: 'auto' }, 'dream.consolidate': { route: 'auto' }, 'dream.interpret': { route: 'auto' } }, resolved: [], localModels: [] } }),
      setRouting: fn().mockResolvedValue({ success: true, data: { tasks: { 'spine.sort': { route: 'auto' }, 'dream.consolidate': { route: 'auto' }, 'dream.interpret': { route: 'auto' } }, resolved: [], localModels: [] } }),
    },

    web: {
      search: fn().mockResolvedValue({ success: true, data: { query: '', originalQuery: '', provider: 'jina', results: [], dropped: 0 } }),
      triage: fn().mockResolvedValue({ success: true, data: null }),
      readPage: fn().mockResolvedValue({ success: true, data: { url: 'https://example.org/', title: 'Example', published: null, text: 'Example text.', truncated: false } }),
      test: fn().mockResolvedValue({ success: true, data: { ok: true, ms: 120, count: 5, relevant: true, sample: 'Electron' } }),
      searxngStatus: fn().mockResolvedValue({ success: true, data: { docker: 'no-cli', container: 'absent', url: 'http://127.0.0.1:8888' } }),
      searxngStart: fn().mockResolvedValue({ success: true, data: { ok: false, url: 'http://127.0.0.1:8888', docker: 'no-cli', error: 'DOCKER_NOT_INSTALLED' } }),
      searxngStop: fn().mockResolvedValue({ success: true, data: { ok: true } }),
      onSearxngProgress: fn().mockReturnValue(() => {}),
      onProgress: fn().mockReturnValue(() => {}),
      onConfigChanged: fn().mockReturnValue(() => {}),
      getConfig: fn().mockResolvedValue({ success: true, data: { enabled: false, provider: 'jina', searxngUrl: '', maxResults: 5, reformulate: true, depth: 'fast', strictRelevance: true, triggerWords: [] } }),
      setConfig: fn().mockResolvedValue({ success: true, data: { enabled: false, provider: 'jina', searxngUrl: '', maxResults: 5, reformulate: true, depth: 'fast', strictRelevance: true, triggerWords: [] } }),
    },

    soul: {
      get: fn().mockResolvedValue({ success: true, data: { enabled: false, source: 'none', name: '', personaPrompt: '' } }),
      import: fn().mockResolvedValue({ success: false, error: 'NOT_A_SOUL' }),
      setEnabled: fn().mockResolvedValue({ success: true, data: { enabled: false, source: 'none', name: '', personaPrompt: '' } }),
      clear: fn().mockResolvedValue({ success: true, data: { enabled: false, source: 'none', name: '', personaPrompt: '' } }),
      onChanged: fn().mockReturnValue(() => {}),
    },

    catalog: {
      get: fn().mockResolvedValue({ success: true, data: { apps: [], version: '0', verified: true, source: 'empty' } }),
      sitePages: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_SITE' }),
      siteShot: fn().mockResolvedValue({ success: false, error: 'MOCK_NO_SITE' }),
    },

    // ── Plugins (cartridges) ────────────────────────────────────────────────
    plugins: {
      launchWindow: fn().mockResolvedValue({ success: true }),
      running: fn().mockResolvedValue({ success: true, data: { windows: [] } }),
      discover: fn().mockResolvedValue({ success: true, plugins: [] }),
      getInstalled: fn().mockResolvedValue({ success: true, plugins: [] }),
      grantAccess: fn().mockResolvedValue({ success: true }),
      revokeAccess: fn().mockResolvedValue({ success: true }),
      serverGrant: fn().mockResolvedValue({ success: true, data: { declared: false, granted: false } }),
      getAuthorizedVaults: fn().mockResolvedValue({ success: true, vaults: [] }),
      verifyAccess: fn().mockResolvedValue({ success: true, isAuthorized: false }),
      verifyPermission: fn().mockResolvedValue({ success: true, isAuthorized: false }),
      startDevServer: fn().mockResolvedValue({ success: true, portReady: true }),
      stopDevServer: fn().mockResolvedValue({ success: true }),
      install: fn().mockResolvedValue({ success: true }),
      update: fn().mockResolvedValue({ success: true }),
      uninstall: fn().mockResolvedValue({ success: true }),
      linkDev: fn().mockResolvedValue({ success: true, id: '@test/dev' }),
      unlinkDev: fn().mockResolvedValue({ success: true }),
      getLinkedDev: fn().mockResolvedValue({ success: true, data: [] }),
      devGitActivity: fn().mockResolvedValue({ success: true, data: {} }),
      listOrphans: fn().mockResolvedValue({ success: true, data: [] }),
      purgeOrphans: fn().mockResolvedValue({ success: true, data: { success: true, purged: [], errors: [] } }),
      // Free slot available by default — the state most installs are in.
      externalStatus: fn().mockResolvedValue({ success: true, data: { count: 0, allowed: true } }),
      checkRepo: fn().mockResolvedValue({ success: true, data: { id: '@test/dev', version: '1.0.0' } }),
      // Nothing installed from a repository → nothing to report.
      checkUpdates: fn().mockResolvedValue({ success: true, data: { checkedAt: '2026-09-25T00:00:00.000Z', results: [] } }),
      stageUpdate: fn().mockResolvedValue({ success: false, error: 'NO_SOURCE' }),
      commitUpdate: fn().mockResolvedValue({ success: true }),
      discardUpdate: fn().mockResolvedValue({ success: true }),
      onChanged: fn(() => () => {}),
    },

    capability: {
      list: fn().mockResolvedValue({ success: true, data: [] }),
      run: fn().mockResolvedValue({ success: true, data: {} }),
      listDeclarative: fn().mockResolvedValue({ success: true, data: [] }),
      saveDeclarative: fn().mockResolvedValue({ success: true, data: [] }),
      deleteDeclarative: fn().mockResolvedValue({ success: true, data: [] }),
      runDeclarative: fn().mockResolvedValue({ success: true, data: { ok: true, steps: [], outputs: {} } }),
    },

    memory: {
      probe: fn().mockResolvedValue({ success: true, data: { topScore: 0, count: 0, weakBelow: 0.6 } }),
      // Doc 154: the memory knows nothing by default — the « nothing » state is a real answer.
      recallLocal: fn().mockResolvedValue({ success: true, data: { lines: [], withheld: 0 } }),
      // Open interface lot 2: no vault is named unless a test says so.
      vaultsNamedIn: fn().mockResolvedValue({ success: true, data: [] }),
    },

    // Doc 154 lots 3-4: nothing is ever sent from a test.
    daily: {
      briefingTelegram: fn().mockResolvedValue({ success: false, error: 'GATEWAY_NOT_RUNNING' }),
      setQuiet: fn().mockResolvedValue({ success: true }),
      getQuiet: fn().mockResolvedValue({ success: true, data: { until: null } }),
      onQuietChanged: fn(() => () => {}),
      // Doc 154 lot 5: nothing ever plays from a test.
      playPlaylist: fn().mockResolvedValue({ success: false, error: 'NO_CARTRIDGE' }),
      // Doc 154 §5.2: nothing ever runs from a test, and the folder is empty.
      runAction: fn().mockResolvedValue({ success: false, error: 'NO_CARTRIDGE' }),
      routineFiles: fn().mockResolvedValue({ success: true, data: { files: [], skipped: 0, dir: '/home/test/.mnemosyne/routines', max: 50 } }),
    },

    // Home-channel file push: a test never hits Telegram.
    telegram: {
      sendHomeFile: fn().mockResolvedValue({ success: false, error: 'NO_TELEGRAM' }),
    },

    // Doc 182: a test never opens an app on a path's behalf.
    // My Day (doc 282): the briefing alone, no feed, nothing written.
    myDay: {
      get: fn().mockResolvedValue({ success: true, data: {
        modules: [{ id: 'briefing', type: 'briefing', width: 'one', hidden: false, important: true, config: {} }],
        settings: { favVaultId: null, favVaultName: null, subjects: [], lastVisitAt: null }, likes: [], favorites: [],
      } }),
      setModules: fn(async (modules: unknown) => ({ success: true, data: modules })),
      setSettings: fn().mockResolvedValue({ success: true }),
      like: fn().mockResolvedValue({ success: true, data: 0 }),
      favorite: fn().mockResolvedValue({ success: false, error: 'BAD_ITEM' }),
      writeDay: fn().mockResolvedValue({ success: true, data: { cut: [] } }),
      readDay: fn().mockResolvedValue({ success: true, data: null }),
      listDays: fn().mockResolvedValue({ success: true, data: [] }),
      feeds: fn().mockResolvedValue({ success: true, data: { sources: [], items: {}, status: {}, intervalMin: 60 } }),
      feedAdd: fn().mockResolvedValue({ success: false, error: 'BAD_URL' }),
      feedRemove: fn().mockResolvedValue({ success: true }),
      feedImportOpml: fn().mockResolvedValue({ success: false, error: 'NO_FEED_IN_FILE' }),
      feedRefresh: fn().mockResolvedValue({ success: true, data: { sources: [], items: {}, status: {}, intervalMin: 60 } }),
      feedInterval: fn().mockResolvedValue({ success: true, data: 60 }),
      feedPreview: fn().mockResolvedValue({ success: false, error: 'BAD_URL' }),
      feedImages: fn().mockResolvedValue({ success: true, data: { images: {}, failed: 0 } }),
      onFeedsChanged: fn(() => () => {}),
    },

    // Films window (doc 200): no film registered, and the picker is never opened.
    filmProject: {
      list: fn().mockResolvedValue({ success: true, data: [] }),
      get: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_PROJECT' }),
      add: fn().mockResolvedValue({ success: false, error: 'CANCELLED' }),
      setSource: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_PROJECT' }),
      setPublishAt: fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }),
      linkReview: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_PROJECT' }),
      checkVoice: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_PROJECT' }),
    },
    // Video dubbing (doc 215): nothing installed, no dub, no dialog unless a test says so.
    dub: {
      status: fn().mockResolvedValue({ success: true, data: { supported: true, ffmpeg: false, qwen3: false, whisper: false, ownVoice: false, clones: [], targets: ['zh', 'en', 'de', 'it', 'pt', 'es', 'ja', 'ko', 'fr', 'ru'], localModel: null, running: null } }),
      pickVideo: fn().mockResolvedValue({ success: true, data: null }),
      list: fn().mockResolvedValue({ success: true, data: [] }),
      get: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_DUB' }),
      start: fn().mockResolvedValue({ success: false, error: 'VIDEO_NOT_PICKED' }),
      render: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_DUB' }),
      editLine: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_DUB' }),
      respeak: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_DUB' }),
      cancel: fn().mockResolvedValue({ success: true, data: false }),
      reveal: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_DUB' }),
      onJob: fn(() => () => {}),
    },
    // Slide series (doc 211): no series in a test unless it says so; the PDF dialog never opens.
    series: {
      list: fn().mockResolvedValue({ success: true, data: [] }),
      get: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_SERIES' }),
      setCurrent: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_SERIES' }),
      exportPdf: fn().mockResolvedValue({ success: true, data: { canceled: true } }),
      onChanged: fn(() => () => {}),
    },
    // Screen captures (doc 220): no capture and no agent in a test unless it says so.
    captures: {
      begin: fn().mockResolvedValue({ success: true, data: true }),
      snapshot: fn().mockResolvedValue({ success: false, error: 'NO_CAPTURE' }),
      finish: fn().mockResolvedValue({ success: false, error: 'NO_CAPTURE' }),
      cancel: fn().mockResolvedValue({ success: true, data: true }),
      newFolder: fn().mockResolvedValue({ success: true, data: 'inbox' }),
      folders: fn().mockResolvedValue({ success: true, data: [] }),
      list: fn().mockResolvedValue({ success: true, data: [] }),
      agents: fn().mockResolvedValue({ success: true, data: [] }),
      update: fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }),
      move: fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }),
      trash: fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }),
      shortcut: fn().mockResolvedValue({ success: true, data: { accelerator: 'CommandOrControl+Shift+Alt+S', registered: true } }),
      copy: fn().mockResolvedValue({ success: true, data: true }),
      frame: fn().mockResolvedValue({ success: false, error: 'NO_FRAME' }),
      rewind: fn().mockResolvedValue({ success: true, data: { on: false, display: null, stats: null, stopped: null } }),
      rewindState: fn().mockResolvedValue({ success: true, data: { on: false, display: null, stats: null, stopped: null } }),
      onRewindChanged: fn(() => () => {}),
      rewindRecorder: { onAsk: fn(() => () => {}), reply: fn(), stats: fn() },
      onChanged: fn(() => () => {}),
    },
    // Review door (doc 196): no review in a test unless it says so.
    review: {
      list: fn().mockResolvedValue({ success: true, data: [] }),
      get: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      answer: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      wakeAgent: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      answerVoice: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      wake: fn().mockResolvedValue({ success: false, error: 'NO_PACKET' }),
      flags: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      thumb: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      thumbForget: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      thumbStats: fn().mockResolvedValue({ success: true, data: [] }),
      transcript: fn().mockResolvedValue({ success: true, data: { state: 'none', assist: null } }),
      writingRules: fn().mockResolvedValue({ success: true, data: { rules: null } }),
      showFile: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      categories: fn().mockResolvedValue({ success: true, data: [] }),
      copyFile: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      dragOut: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      delete: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      botState: fn().mockResolvedValue({ success: true, data: { present: false, botName: null, paired: false, chatName: null, pairCode: null, seal: 'sealed' } }),
      botSave: fn().mockResolvedValue({ success: false, error: 'BAD_TOKEN' }),
      botForget: fn().mockResolvedValue({ success: true, data: { present: false, botName: null, paired: false, chatName: null, pairCode: null, seal: 'sealed' } }),
      host: fn().mockResolvedValue({ success: false, error: 'NO_CLOUDINARY' }),
      queue: fn().mockResolvedValue({ success: false, error: 'NO_BUFFER' }),
      bufferChannels: fn().mockResolvedValue({ success: false, error: 'NO_BUFFER' }),
      publishKeys: fn().mockResolvedValue({ success: true, data: { cloudinary: { present: false, cloudName: null }, buffer: { present: false }, seal: 'sealed' } }),
      cloudinarySave: fn().mockResolvedValue({ success: false, error: 'BAD_KEYS' }),
      cloudinaryForget: fn().mockResolvedValue({ success: true, data: { cloudinary: { present: false, cloudName: null }, buffer: { present: false }, seal: 'sealed' } }),
      bufferSave: fn().mockResolvedValue({ success: false, error: 'BAD_KEYS' }),
      bufferForget: fn().mockResolvedValue({ success: true, data: { cloudinary: { present: false, cloudName: null }, buffer: { present: false }, seal: 'sealed' } }),
      onChanged: fn(() => () => {}),
    },
    // Encoding queue (doc 196 §20): empty, ffmpeg installed, unless a test says otherwise.
    encodeQueue: {
      list: fn().mockResolvedValue({ success: true, data: { jobs: [], ffmpeg: 'ready' } }),
      plan: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      add: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REVIEW' }),
      cancel: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_JOB' }),
      clear: fn().mockResolvedValue({ success: true, data: { removed: 0 } }),
      onChanged: fn(() => () => {}),
    },
    // VideoNote (doc 245): film tools ready, no model ready, nothing read, unless a test says otherwise.
    videoNote: {
      env: fn().mockResolvedValue({ success: true, data: { platform: 'win32', ffmpeg: true, local: { model: null, ready: false, contextTokens: null }, cloud: { provider: null, model: null } } }),
      read: fn().mockResolvedValue({ success: false, error: 'NOT_FOUND' }),
      write: fn().mockResolvedValue({ success: false, error: 'NO_LOCAL_MODEL' }),
      render: fn().mockResolvedValue({ success: false, error: 'FFMPEG_MISSING' }),
      status: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_JOB' }),
    },
    doors: {
      run: fn().mockResolvedValue({ success: true }),
    },
    // Doc 207: no turn sent yet in a test.
    harness: {
      lastTurn: fn().mockResolvedValue({ success: true, data: {} }),
      userPaths: fn().mockResolvedValue({ success: true, data: { dir: '/home/test/.mnemosyne/harness', trees: {}, paths: [], refused: [] } }),
      approvePath: fn().mockResolvedValue({ success: true, data: { approved: false } }),
      revokePath: fn().mockResolvedValue({ success: true, data: { revoked: true } }),
      mirrorPrefs: fn().mockResolvedValue({ success: true }),
      onApplyPrefs: fn(() => () => {}),
      report: fn().mockResolvedValue({ success: true, data: { file: '/home/test/.mnemosyne/harness-reports/harness-x.html', opened: true } }),
    },

    // Doc 154 lot 7: a test never captures a real screen.
    screenLook: {
      sources: fn().mockResolvedValue({ success: true, data: { sources: [{ id: 'screen:0:0', name: 'Screen 1', width: 1920, height: 1080, primary: true }] } }),
      capture: fn().mockResolvedValue({ success: true, data: { jpegBase64: '/9j/AA==', width: 1920, height: 1080, sourceName: 'Screen 1', selfExcluded: true } }),
    },

    // Doc 154 lot 8: no account, and a test never sends or reads mail.
    mail: {
      status: fn().mockResolvedValue({ success: true, data: { state: 'none', hasPassword: false } }),
      save: fn().mockResolvedValue({ success: true }),
      verify: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      send: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      saveDraft: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      inboxPeek: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      newsletterPeek: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      // Doc 157: the Mail window's reads, all refused the same way.
      folders: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      list: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      search: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      get: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      setSeen: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      move: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      saveAttachment: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
      images: fn().mockResolvedValue({ success: false, error: 'NOT_CONFIGURED' }),
    },

    // ── Conversations ───────────────────────────────────────────────────────
    conversation: {
      list: fn().mockResolvedValue([]),
      get: fn().mockResolvedValue(null),
      save: fn().mockResolvedValue(true),
      delete: fn().mockResolvedValue(true),
      listVaults: fn().mockResolvedValue({ success: true, vaults: [] }),
      vectorize: fn().mockResolvedValue({ success: true }),
      backfill: fn().mockResolvedValue({ scanned: 0, updated: 0, unchanged: 0, failed: 0, flipped: 0, facts: 0 }),
      extractFacts: fn().mockResolvedValue({ success: true, factCount: 0 }),
      extractDocument: fn().mockResolvedValue({ success: true, data: { name: '', ext: '', text: '', truncated: false } }),
      downloadDocument: fn().mockResolvedValue({ success: true, data: { path: '', name: '', bytes: 0 } }),
      renderPdfPage: fn().mockResolvedValue({ success: true, data: { image: '', pages: 0, w: 0, h: 0 } }),
    },

    // ── App update download (main/autoUpdate.ts) ────────────────────────────
    update: {
      // null = nothing downloading, which is the normal answer in a test run.
      state: fn().mockResolvedValue({ success: true, data: null }),
      onProgress: fn().mockReturnValue(() => {}),
      // A fresh install: stable, and a test build that does not update itself.
      getChannel: fn().mockResolvedValue({ success: true, data: { channel: 'stable', active: false } }),
      setChannel: fn().mockResolvedValue({ success: true, data: { channel: 'stable', active: false } }),
      checkNow: fn().mockResolvedValue({ success: true, data: { status: 'inactive' } }),
    },

    // ── [QUIT-CONSOLIDATION] "Consolidate before closing?" prompt ───────────────
    quit: {
      getState: fn().mockResolvedValue({ success: true, owner: true, pending: 0, config: { promptEnabled: true, auto: false, options: { facts: true, dream: false } }, estimate: { conversations: 0, factsSeconds: 0, dreamSeconds: null } }),
      getConfig: fn().mockResolvedValue({ success: true, config: { promptEnabled: true, auto: false, options: { facts: true, dream: false } } }),
      setConfig: fn().mockResolvedValue({ success: true, config: { promptEnabled: true, auto: false, options: { facts: true, dream: false } } }),
      runConsolidation: fn().mockResolvedValue({ success: true, result: {} }),
      abort: fn().mockResolvedValue({ success: true }),
      onProgress: fn().mockReturnValue(() => {}),
    },

    // ── Conversation recorder ───────────────────────────────────────────────
    // 🎭 The default machine here has NO system audio and says why, so a widget
    // test that never overrides this exercises the degraded path rather than a
    // fabricated best case.
    /**
     * 🎭 The default machine has NOBODY enrolled and no fingerprint model — the
     * state of every install until somebody chooses otherwise. A test that never
     * overrides this sees the screen a fresh install sees.
     */
    voiceprint: {
      status: fn().mockResolvedValue({
        success: true,
        data: {
          samples: [], nearMisses: [],
          calibration: {
            measured: false, gap: 'too-few-samples', floor: null,
            worstAgreement: null, samples: 0, days: 0,
          },
          guardActive: false, recoveryLeft: 0, modelReady: false,
          modelBytes: 26_535_549, download: null,
        },
      }),
      downloadModel: fn().mockResolvedValue({ success: true, data: { ready: true } }),
      pauseDownload: fn().mockResolvedValue({ success: true, data: { stopped: true } }),
      deleteModel: fn().mockResolvedValue({ success: true, data: { ready: false } }),
      onDownload: fn(() => () => undefined),
      enrolFromSession: fn().mockResolvedValue({
        success: true,
        data: {
          sample: {
            id: 'v1', addedAt: '2026-09-17T09:00:00.000Z', label: '',
            durationMs: 30_000, source: 'enrolled',
          },
        },
      }),
      checkClip: fn().mockResolvedValue({ success: true, data: { verdict: null, score: null, skipped: 'SIDECAR_COLD' } }),
      enrolFromWav: fn().mockResolvedValue({
        success: true,
        data: {
          sample: {
            id: 'v2', addedAt: '2026-09-17T09:05:00.000Z', label: '',
            durationMs: 30_000, source: 'enrolled',
          },
        },
      }),
      removeSample: fn().mockResolvedValue({ success: true, data: { removed: true } }),
      forget: fn().mockResolvedValue({ success: true }),
      promote: fn().mockResolvedValue({
        success: true,
        data: {
          sample: {
            id: 'v2', addedAt: '2026-09-17T09:00:00.000Z', label: '',
            durationMs: 4_000, source: 'promoted',
          },
        },
      }),
      dismissNearMiss: fn().mockResolvedValue({ success: true }),
      guardSetup: fn().mockResolvedValue({
        success: true,
        data: { secret: 'AAAA', uri: 'otpauth://totp/x', recoveryCodes: ['ABCD-1234'] },
      }),
      guardConfirm: fn().mockResolvedValue({ success: true, data: { active: true } }),
      guardDisable: fn().mockResolvedValue({ success: true, data: { active: false } }),
      guardPass: fn().mockResolvedValue({ success: true, data: { pass: 'pass:test' } }),
    },

    recorder: {
      capabilities: fn().mockResolvedValue({
        success: true,
        data: { systemAudio: false, systemAudioReason: 'unsupported-platform', platform: 'linux', dir: '/tmp/recordings' },
      }),
      start: fn().mockResolvedValue({ success: true, data: { id: 'aaaaaa', dir: '/tmp/recordings/x', startedAt: '2026-09-06T12:00:00.000Z' } }),
      chunk: fn().mockResolvedValue({ success: true }),
      stop: fn().mockResolvedValue({
        success: true,
        data: {
          id: 'aaaaaa', startedAt: '2026-09-06T12:00:00.000Z', endedAt: '2026-09-06T12:01:00.000Z',
          systemAudio: false, tracks: { me: { file: 'me.wav', bytes: 1_920_044, durationMs: 60_000 } },
          dir: '/tmp/recordings/x',
        },
      }),
      // 🎭 Same posture as the capabilities above: the default machine has no
      // transcription engine installed, so a test that never overrides this sees
      // the sentence a fresh install sees, not a button that cannot exist there.
      list: fn().mockResolvedValue({
        success: true,
        data: {
          sessions: [], active: null, transcribing: null, readiness: { engineReady: false, models: [] }, live: null,
          batches: [], batchesUnreadable: false, queue: null,
        },
      }),
      delete: fn().mockResolvedValue({ success: true }),
      deleteAudio: fn().mockResolvedValue({ success: true, data: { results: [], freedBytes: 0 } }),
      // 🎭 Answers with a session, like main: the caller reads the name back
      // off the file rather than trusting the one it sent.
      rename: fn().mockResolvedValue({ success: true, data: { session: {
        id: 'aaaaaa', startedAt: '2026-09-06T12:00:00.000Z', endedAt: '2026-09-06T12:01:00.000Z',
        systemAudio: false, tracks: {}, dir: '/tmp/recordings/x', label: 'Renamed',
      } } }),
      reveal: fn().mockResolvedValue({ success: true }),
      transcribe: fn().mockResolvedValue({ success: true, data: { lines: 0 } }),
      cancelTranscribe: fn().mockResolvedValue({ success: true, data: { stopped: false } }),
      transcript: fn().mockResolvedValue({ success: true, data: { state: 'none' } }),
      excerpt: fn().mockResolvedValue({ success: true, data: { wav: new ArrayBuffer(44) } }),
      import: fn().mockResolvedValue({ success: true, data: { imported: [], failed: [], truncated: [], batchError: null } }),
      // 🎭 An empty list is "the human cancelled", which is the commonest answer
      // a picker gives and must not read as a failure.
      pickAudio: fn().mockResolvedValue({ success: true, data: { paths: [] } }),
      onImport: fn().mockReturnValue(() => undefined),
      // The transcription line (doc 112 §13). Nothing runs on the default machine.
      queueStart: fn().mockResolvedValue({ success: false, error: 'NOTHING_TO_TRANSCRIBE' }),
      queueStop: fn().mockResolvedValue({ success: true, data: { stopped: false } }),
      onQueue: fn().mockReturnValue(() => undefined),
      batchUpdate: fn().mockResolvedValue({
        success: true,
        data: { batch: { id: 'b1b1b1b1', createdAt: '2026-10-21T12:00:00.000Z' }, filed: 0, fileFailed: [] },
      }),
      // Folders (doc 112 §18): a move that lands, a folder that is created.
      folders: fn().mockResolvedValue({
        success: true,
        data: { batch: { id: 'f0f0f0f0', createdAt: '2026-10-23T12:00:00.000Z' }, results: [], filed: 0, fileFailed: [], released: 0, failed: [] },
      }),
      onTranscribe: fn().mockReturnValue(() => undefined),
      // The live view (doc 154 lot 9). Same posture as `list`: no engine on the
      // default machine, so the view SAYS it is unavailable.
      liveStart: fn().mockResolvedValue({
        success: true,
        data: {
          sessionId: 'aaaaaa', phase: 'unavailable', pause: null, reason: 'NO_ENGINE', error: null,
          modelId: null, device: '', startedAt: '2026-09-06T12:00:00.000Z',
          lines: [], pending: [], lagMs: null, behind: false, skippedMs: 0, topics: [],
        },
      }),
      liveStop: fn().mockResolvedValue({ success: true, data: { stopped: true } }),
      onLive: fn().mockReturnValue(() => undefined),
    },

    // ── Speech-to-text ──────────────────────────────────────────────────────
    stt: {
      status: fn().mockResolvedValue({ success: true, data: { cloudReady: false, cloudProvider: '', localReady: false, gpuEngineReady: false, gpuDevice: '', gpuHasNvidia: false, gpuCudaLibs: false, npu: { hint: false, seen: null, prepared: false } } }),
      transcribeCloud: fn().mockResolvedValue({ success: true, text: '' }),
      transcribeLocal: fn().mockResolvedValue({ success: true, text: '' }),
      downloadLocal: fn().mockResolvedValue({ success: true }),
      deleteLocal: fn().mockResolvedValue({ success: true }),
      onDownloadProgress: fn().mockReturnValue(() => {}),
      setupGpu: fn().mockResolvedValue({ success: true, device: 'cpu' }),
      warmGpu: fn().mockResolvedValue({ success: true, device: 'cpu' }),
      enableGpu: fn().mockResolvedValue({ success: true, device: 'cuda' }),
      onSetupGpuProgress: fn().mockReturnValue(() => {}),
      streamStart: fn().mockResolvedValue({ success: true }),
      streamChunk: fn().mockResolvedValue({ success: true }),
      // Nothing held by default: a test that wants the pass run during the silence says so.
      streamPeek: fn().mockResolvedValue({ success: true, held: false, skipped: 'cpu' }),
      streamStop: fn().mockResolvedValue({ success: true, text: '' }),
      onStreamPartial: fn().mockReturnValue(() => {}),
      onStreamStage: fn().mockReturnValue(() => {}),
    },

    // ── Premium TTS (ElevenLabs) ────────────────────────────────────────────
    tts: {
      elevenVoices: fn().mockResolvedValue({ success: true, data: [] }),
      elevenSpeak: fn().mockResolvedValue({ success: true, pcmBase64: '', sampleRate: 24000 }),
      elevenSetKey: fn().mockResolvedValue({ success: true, data: { persisted: true, configured: true } }),
      elevenKeyState: fn().mockResolvedValue({ success: true, data: { configured: false, secure: true } }),
      localStatus: fn().mockResolvedValue({ success: true, data: { ready: false, hasSpeaker: false, speaker: null } }),
      localDownload: fn().mockResolvedValue({ success: true }),
      localCancel: fn().mockResolvedValue({ success: true, stopped: true }),
      localJobs: fn().mockResolvedValue({ success: true, data: { jobs: [] } }),
      localSpeak: fn().mockResolvedValue({ success: true, pcmBase64: '', sampleRate: 24000 }),
      localWarm: fn().mockResolvedValue({ success: true }),
      designStatus: fn().mockResolvedValue({ success: true, data: { engine: true, model: true, resident: null } }),
      designTake: fn().mockResolvedValue({ success: true, data: { id: 't1', wavBase64: '', seconds: 7.5, ms: 1200, seed: 42, cold: false, instruct: 'female' } }),
      designKeep: fn().mockResolvedValue({ success: true, data: { name: 'Iris', label: 'Iris', lang: 'fr', instruct: 'female', traits: ['gender.female'], free: '', seed: 42, seconds: 7.5, at: '2026-10-27T00:00:00.000Z', favorite: false } }),
      designList: fn().mockResolvedValue({ success: true, data: [] }),
      designSample: fn().mockResolvedValue({ success: true, data: '' }),
      designRemove: fn().mockResolvedValue({ success: true }),
      designFavorite: fn().mockResolvedValue({ success: true }),
      designRename: fn().mockResolvedValue({ success: true }),
      designRelease: fn().mockResolvedValue({ success: true }),
      piperCatalog: fn().mockResolvedValue({ success: true, data: [] }),
      piperInstalled: fn().mockResolvedValue({ success: true, data: { voices: [] } }),
      clones: fn().mockResolvedValue({ success: true, data: { clones: [] } }),
      piperDownloadVoice: fn().mockResolvedValue({ success: true }),
      onLocalProgress: fn().mockReturnValue(() => {}),
      recordSpeaker: fn().mockResolvedValue({ success: true }),
      xttsLeftover: fn().mockResolvedValue({ success: true, data: { bytes: null } }),
      xttsFree: fn().mockResolvedValue({ success: true, data: { freedBytes: null } }),
    },

    // ── Local OCR engines (RapidOCR / MinerU) ───────────────────────────────
    ocr: {
      engines: fn().mockResolvedValue({ success: true, data: { engines: [], active: 'rapidocr', pendingPdfs: 0 } }),
      status: fn().mockResolvedValue({ success: true, data: { ready: false } }),
      download: fn().mockResolvedValue({ success: true }),
      installState: fn().mockResolvedValue({ success: true, data: null }),
      setActive: fn().mockResolvedValue({ success: true }),
      extract: fn().mockResolvedValue({ success: true, data: { text: '' } }),
      deleteEngine: fn().mockResolvedValue({ success: true }),
      trial: fn().mockResolvedValue({ success: true, data: { pages: [], total: null, cancelled: false } }),
      previewPage: fn().mockResolvedValue({ success: true, data: { image: '', pages: null } }),
      cancelTrial: fn().mockResolvedValue({ success: true, data: { stopped: false } }),
      onDownloadProgress: fn().mockReturnValue(() => {}),
      onProgress: fn().mockReturnValue(() => {}),
    },

    // ── The orb's notebook (doc 207) ────────────────────────────────────────
    orbNotebook: {
      status: fn().mockResolvedValue({ success: true, data: { supported: true, ready: false, enabled: false, bytes: 444_767_952, installing: null, threshold: 0.9, stats: { read: 0, flags: 0, labelled: 0, commands: 0, precision: null, kindAgreement: null, shared: 0, days: 0, flagsPerDayMedian: null }, hasToken: false, dataset: 'Mnemosyne-OS/orb-intents' } }),
      install: fn().mockResolvedValue({ success: true }),
      remove: fn().mockResolvedValue({ success: true }),
      setEnabled: fn().mockResolvedValue({ success: true }),
      observe: fn().mockResolvedValue({ success: true, data: { skipped: 'off' } }),
      list: fn().mockResolvedValue({ success: true, data: { entries: [], stats: { read: 0, flags: 0, labelled: 0, commands: 0, precision: null, kindAgreement: null, shared: 0, days: 0, flagsPerDayMedian: null }, learned: [] } }),
      learned: fn().mockResolvedValue({ success: true, data: { words: [] } }),
      learn: fn().mockResolvedValue({ success: true }),
      unlearn: fn().mockResolvedValue({ success: true }),
      label: fn().mockResolvedValue({ success: true }),
      rewrite: fn().mockResolvedValue({ success: true }),
      never: fn().mockResolvedValue({ success: true }),
      preview: fn().mockResolvedValue({ success: true, data: { content: '', ids: [], account: null, tokenVerdict: 'none', dataset: 'Mnemosyne-OS/orb-intents' } }),
      share: fn().mockResolvedValue({ success: false, error: 'DATASET_MISSING' }),
      onInstallProgress: fn().mockReturnValue(() => {}),
      onChanged: fn().mockReturnValue(() => {}),
    },

    // ── Local image reader (LFM3-VL) ────────────────────────────────────────
    vision: {
      status: fn().mockResolvedValue({ success: true, data: { supported: true, ready: false, bytes: 1_340_220_048, installing: null } }),
      download: fn().mockResolvedValue({ success: true }),
      remove: fn().mockResolvedValue({ success: true }),
      onDownloadProgress: fn().mockReturnValue(() => {}),
    },

    // ── Loaded local runtimes (RAM/VRAM) + on-demand unload ─────────────────
    runtime: {
      list: fn().mockResolvedValue({ success: true, data: { runtimes: [], cloudCalls: [] } }),
      unload: fn().mockResolvedValue({ success: true, data: { dropped: true, runtimes: [] } }),
      unloadIdle: fn().mockResolvedValue({ success: true, data: { unloaded: [], skipped: [], runtimes: [] } }),
      otherApps: fn().mockResolvedValue({ success: true, data: { apps: [] } }),
    },

    // ── Reclaimable disk (caches, weights, sidecar venvs) ───────────────────
    storage: {
      usage: fn().mockResolvedValue({ success: true, data: { targets: [], measuredAt: 0, adjustedAt: null } }),
      purge: fn().mockResolvedValue({ success: true, data: { freedBytes: 0, targets: [], measuredAt: 0, adjustedAt: null } }),
      purgeSafe: fn().mockResolvedValue({ success: true, data: { purged: [], freedBytes: 0, targets: [], measuredAt: 0, adjustedAt: null } }),
      modelsDir: fn().mockResolvedValue({ success: true, data: { path: '/home/test/.mnemosyne/models' } }),
      openModelsDir: fn().mockResolvedValue({ success: true }),
    },

    // ── Engramm license ─────────────────────────────────────────────────────
    license: {
      getStatus: fn().mockResolvedValue({ success: true, data: { licensed: false, source: 'NONE' } }),
    },
    licenseRequest: {
      request: fn().mockResolvedValue({ success: true, data: { status: 'sent', created: true } }),
      requestStatus: fn().mockResolvedValue({ success: true, data: { status: 'idle' } }),
      offerDeclined: fn().mockResolvedValue({ success: true }),
    },
    submissions: {
      submit: fn().mockResolvedValue({ success: true, data: { id: 'deadbeefdeadbeef', status: 'pending' } }),
      myList: fn().mockResolvedValue({ success: true, data: { submissions: [] } }),
      resubmit: fn().mockResolvedValue({ success: true, data: { id: 'deadbeefdeadbeef', status: 'pending' } }),
      reviewList: fn().mockResolvedValue({ success: true, data: { submissions: [] } }),
      publish: fn().mockResolvedValue({ success: true, data: { version: '2026-07-20' } }),
      syncCatalogVersions: fn().mockResolvedValue({ success: true, data: { changed: [] } }),
    },
    hubProfile: {
      check: fn().mockResolvedValue({ success: true, data: { alias: 'tester', valid: true, available: true } }),
      claim: fn().mockResolvedValue({ success: true, data: { profile: { alias: 'tester', wallet: '0x' + '1'.repeat(40), claimedAt: '2026-01-01T00:00:00.000Z' } } }),
      me: fn().mockResolvedValue({ success: true, data: { profile: null } }),
    },
    // Feedback + bug reports (doc 101). The diagnostics mock is deliberately a
    // SMALL object: a suite that asserts on the preview must build its own, so a
    // real field added to the collector cannot quietly change what a test claims
    // the user was shown.
    feedback: {
      diagnostics: fn().mockResolvedValue({
        success: true,
        data: { context: { app: '1.0.0-test', os: 'linux' }, errors: [], wallet: '0x' + '1'.repeat(40) },
      }),
      submit: fn().mockResolvedValue({ success: true, data: { status: 'sent' } }),
      pending: fn().mockResolvedValue({ success: true, data: { waiting: 0 } }),
      appRatings: fn().mockResolvedValue({ success: true, data: { ratings: {} } }),
      appReviews: fn().mockResolvedValue({ success: true, data: { reviews: [] } }),
      rateApp: fn().mockResolvedValue({
        success: true,
        data: { created: true, vote: { stars: 5, updatedAt: '2026-10-03T10:00:00.000Z' }, rating: { avg: 5, count: 1 }, reviewBlocked: false },
      }),
      messagesOpen: fn().mockResolvedValue({ success: true }),
      founderMute: fn().mockResolvedValue({
        success: true, data: { listening: false, founderMuted: true, canHear: false, threads: [], unread: 0, checkedAt: null, error: null },
      }),
      // doc 101 §14: an install that never consented, and has not registered its
      // mailbox yet (§18), listens to nothing.
      threads: fn().mockResolvedValue({
        success: true, data: { listening: false, founderMuted: false, canHear: false, threads: [], unread: 0, checkedAt: null, error: null },
      }),
      threadsRefresh: fn().mockResolvedValue({
        success: true, data: { listening: false, founderMuted: false, canHear: false, threads: [], unread: 0, checkedAt: null, error: null },
      }),
      threadReply: fn().mockResolvedValue({
        success: true, data: { listening: true, founderMuted: false, canHear: true, threads: [], unread: 0, checkedAt: null, error: null },
      }),
      threadDelete: fn().mockResolvedValue({
        success: true, data: { listening: true, founderMuted: false, canHear: true, threads: [], unread: 0, checkedAt: null, error: null },
      }),
      threadSeen: fn().mockResolvedValue({
        success: true, data: { listening: true, founderMuted: false, canHear: true, threads: [], unread: 0, checkedAt: null, error: null },
      }),
      onThreadsChanged: fn(() => () => {}),
      // doc 101 §15: no announcement by default.
      broadcasts: fn().mockResolvedValue({ success: true, data: { items: [], unread: 0, muted: false, checkedAt: null, error: null } }),
      broadcastsRefresh: fn().mockResolvedValue({ success: true, data: { items: [], unread: 0, muted: false, checkedAt: null, error: null } }),
      broadcastsSeen: fn().mockResolvedValue({ success: true, data: { items: [], unread: 0, muted: false, checkedAt: null, error: null } }),
      onBroadcastsChanged: fn(() => () => {}),
      broadcastsPrefs: fn().mockResolvedValue({ success: true, data: { items: [], unread: 0, muted: false, checkedAt: null, error: null } }),
    },
    // One origin per cartridge (doc 287): no copy to run by default.
    cartridgeOrigin: {
      prepareCopy: fn().mockResolvedValue({ success: true, data: { needed: false } }),
      finishCopy: fn().mockResolvedValue({ success: true }),
    },
    // Durable cartridge settings (doc 73): empty by default, so no suite
    // inherits a mirrored profile it did not ask for.
    cartridgeState: {
      get: fn().mockResolvedValue({ success: true, data: { state: null, updatedAt: null } }),
      set: fn().mockResolvedValue({ success: true, data: { bytes: 0, updatedAt: '2026-01-01T00:00:00.000Z' } }),
      clear: fn().mockResolvedValue({ success: true, data: { cleared: true } }),
      onChanged: fn().mockReturnValue(() => {}),
    },
    // The organisation server (doc 271): none connected by default, and every
    // call that would reach a server refuses, so no suite inherits a company's data.
    orgServer: {
      status: fn().mockResolvedValue({ success: true, data: { state: 'not-configured', origin: null, tokenSet: false, account: null, spaces: [], checkedAt: null, error: null } }),
      connect: fn().mockResolvedValue({ success: false, error: 'UNREACHABLE', message: 'no server in tests', retryAfterSec: null }),
      disconnect: fn().mockResolvedValue({ success: true, data: { state: 'not-configured', origin: null, tokenSet: false, account: null, spaces: [], checkedAt: null, error: null } }),
      query: fn().mockResolvedValue({ success: false, error: 'NOT_CONNECTED', message: 'no server in tests', retryAfterSec: null }),
      ask: fn().mockResolvedValue({ success: false, error: 'NOT_CONNECTED', message: 'no server in tests', retryAfterSec: null }),
    },
    // LAN reads (doc 94): nothing granted by default, and fetch refuses — a
    // suite must ASK for local-network access, so none inherits an open door.
    lan: {
      fetch: fn().mockResolvedValue({ success: false, error: 'HOST_NOT_GRANTED' }),
      grants: fn().mockResolvedValue({ success: true, data: {} }),
      revoke: fn().mockResolvedValue({ success: true, data: {} }),
    },
    // The person's own interface (lot 6): off, never set, in a dev build, as on a fresh checkout.
    customInterface: {
      get: fn().mockResolvedValue({ success: true, data: { enabled: false, url: '', changedAt: null, honoured: false, active: false } }),
      set: fn().mockImplementation(async ({ enabled, url }: { enabled: boolean; url?: string }) => ({
        success: true,
        data: { enabled, url: url ?? '', changedAt: new Date(0).toISOString(), honoured: false, active: false },
      })),
    },
    // The diagnostic port (doc 284 lot 5): closed by default, as on a fresh install.
    egress: {
      portStatus: fn().mockResolvedValue({ success: true, data: { enabled: false, changedAt: null } }),
      portSet: fn().mockImplementation(async ({ enabled }: { enabled: boolean }) => ({ success: true, data: { enabled, changedAt: new Date(0).toISOString() } })),
      onPortChanged: fn(() => () => {}),
      // The journal on the person's screen: empty, both modes off, as on a fresh install.
      read: fn().mockResolvedValue({
        success: true,
        data: {
          overview: {
            ok: true, since: new Date(0).toISOString(), until: new Date(0).toISOString(), total: 0,
            undeclared: [], founderOnly: [], personChosen: [], blocked: [], byReason: {}, truncated: false, entries: [], skipped: 0,
          },
          listening: { known: true, ports: [] },
          agentReads: { known: true, reads: [], skipped: 0, total: 0 },
          keptBodies: [],
        },
      }),
      modes: fn().mockResolvedValue({
        success: true,
        data: {
          strict: { enabled: false, changedAt: null, unreadable: false },
          cut: { enabled: false, changedAt: null, unreadable: false },
          inspection: { active: false, until: null, kept: 0, keptBytes: 0, withheld: 0, tooLarge: 0 },
        },
      }),
      setModes: fn().mockResolvedValue({ success: false, error: 'BAD_REQUEST' }),
      body: fn().mockResolvedValue({ success: false, error: 'NOT_KEPT' }),
      onModesChanged: fn(() => () => {}),
    },
    // The server door (doc 288 §9): no server approved by default.
    server: {
      fetch: fn().mockResolvedValue({ success: false, error: 'HOST_NOT_GRANTED' }),
    },
    // EcoFlow (doc 219): no keys by default, and every call that would reach the
    // cloud refuses, so no suite inherits a battery it can switch.
    ecoflow: {
      state: fn().mockResolvedValue({ success: true, data: { present: false, region: null, savedAt: null, seal: 'sealed' } }),
      setKeys: fn().mockResolvedValue({ success: false, error: 'SEAL_REFUSED' }),
      removeKeys: fn().mockResolvedValue({ success: true, data: { present: false, region: null, savedAt: null, seal: 'sealed' } }),
      devices: fn().mockResolvedValue({ success: false, error: 'NO_KEYS' }),
      read: fn().mockResolvedValue({ success: false, error: 'NO_KEYS' }),
      command: fn().mockResolvedValue({ success: false, error: 'NO_KEYS' }),
    },
    // Doc 176: no series open and no phone network by default; a suite that
    // starts one says which address it has.
    phoneCapture: {
      status: fn().mockResolvedValue({ success: true, data: { active: false, url: null, address: null, seriesId: null, count: 0, phoneSeen: false, phoneTrusted: null, caUrl: null, caFingerprint: null, startedAt: null, lastPhotoAt: null, addresses: [], series: [] } }),
      start: fn().mockResolvedValue({ success: false, error: 'NOT_A_LAN_ADDRESS' }),
      stop: fn().mockResolvedValue({ success: true, data: null }),
      deliver: fn().mockResolvedValue({ success: false, error: 'NO_SUCH_SERIES' }),
      discard: fn().mockResolvedValue({ success: false, error: 'NO_SUCH_SERIES' }),
      removePhotos: fn().mockResolvedValue({ success: false, error: 'NO_SUCH_SERIES' }),
      firewall: fn().mockResolvedValue({ success: true, data: { state: 'unknown', network: null, vpn: [] } }),
      allowFirewall: fn().mockResolvedValue({ success: false, error: 'NOT_WINDOWS' }),
    },
    // Doc 145: no credits spent and no site declared by default.
    cartridgeStudio: {
      imageGenerate: fn().mockResolvedValue({ success: false, error: 'CREDITS_EXHAUSTED' }),
      videoGenerate: fn().mockResolvedValue({ success: false, error: 'CREDITS_EXHAUSTED' }),
      videoStatus: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_JOB:x' }),
      upscaleStatus: fn().mockResolvedValue({ success: true, data: { engine: false, weights: false, downloadBytes: 67040989 } }),
      upscale: fn().mockResolvedValue({ success: false, error: 'UPSCALER_NOT_INSTALLED' }),
      depthStatus: fn().mockResolvedValue({ success: true, data: { engine: false, weights: false, downloadBytes: 99175385 } }),
      depth: fn().mockResolvedValue({ success: false, error: 'DEPTH_NOT_INSTALLED' }),
      removeBackground: fn().mockResolvedValue({ success: false, error: 'THEIA_ENGINE_REQUIRED' }),
      videoToolsStatus: fn().mockResolvedValue({ success: true, data: { supported: true, installed: false, downloadBytes: 170611883 } }),
      filmJoin: fn().mockResolvedValue({ success: false, error: 'FFMPEG_NOT_INSTALLED' }),
    },
    site: {
      declareFolder: fn().mockResolvedValue({ success: false, error: 'CANCELED' }),
      folders: fn().mockResolvedValue({ success: true, data: [] }),
      forgetFolder: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_SITE' }),
      saveAsset: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_SITE' }),
      tokenState: fn().mockResolvedValue({ success: true, data: { present: false, savedAt: null, seal: 'sealed' } }),
      setToken: fn().mockResolvedValue({ success: false, error: 'SEAL_REFUSED' }),
      removeToken: fn().mockResolvedValue({ success: true, data: { present: false, savedAt: null, seal: 'sealed' } }),
      deploy: fn().mockResolvedValue({ success: false, error: 'NO_TOKEN' }),
      hosting: fn().mockResolvedValue({ success: false, error: 'NO_TOKEN' }),
      addDomain: fn().mockResolvedValue({ success: false, error: 'NO_TOKEN' }),
      removeDomain: fn().mockResolvedValue({ success: false, error: 'NO_TOKEN' }),
      traffic: fn().mockResolvedValue({ success: false, error: 'NO_TOKEN' }),
    },
    // Doc 145 §10.13: no folder picked in a test, so every door answers as the person cancelled.
    // A6 reopened (doc 151): nothing connected by default.
    google: {
      setClient: fn().mockResolvedValue({ success: false, error: 'ENCRYPTION_UNAVAILABLE' }),
      connect: fn().mockResolvedValue({ success: false, error: 'GOOGLE_NO_CLIENT' }),
      status: fn().mockResolvedValue({ success: true, data: { connected: false, hasClient: false } }),
      disconnect: fn().mockResolvedValue({ success: true, data: { connected: false, hasClient: false } }),
      reset: fn().mockResolvedValue({ success: true, data: { connected: false, hasClient: false } }),
    },
    // Doc 153: nothing connected by default, so a sync answers NO_CLIENT.
    calendar: {
      accountState: fn().mockResolvedValue({ success: true, data: { hasClient: false, connected: false, canRead: false, canWrite: false } }),
      connect: fn().mockResolvedValue({ success: false, error: 'GOOGLE_NO_CLIENT' }),
      disconnect: fn().mockResolvedValue({ success: true, data: { hasClient: false, connected: false, canRead: false, canWrite: false } }),
      listEvents: fn().mockResolvedValue({ success: false, error: 'NO_CLIENT' }),
      createEvent: fn().mockResolvedValue({ success: false, error: 'NO_CLIENT' }),
      listCalendars: fn().mockResolvedValue({ success: false, error: 'NO_CLIENT' }),
      updateEvent: fn().mockResolvedValue({ success: false, error: 'NO_CLIENT' }),
      deleteEvent: fn().mockResolvedValue({ success: false, error: 'NO_CLIENT' }),
    },
    // Doc 168 lot 4: no other calendar by default.
    calendarSources: {
      list: fn().mockResolvedValue({ success: true, data: [] }),
      add: fn().mockResolvedValue({ success: false, error: 'NETWORK' }),
      update: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_SOURCE' }),
      remove: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_SOURCE' }),
      fetch: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_SOURCE' }),
      updateEvent: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_SOURCE' }),
      deleteEvent: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_SOURCE' }),
    },
    youtube: {
      keyState: fn().mockResolvedValue({ success: true, data: { present: false, savedAt: null, seal: 'sealed' } }),
      setKey: fn().mockResolvedValue({ success: false, error: 'SEAL_REFUSED' }),
      removeKey: fn().mockResolvedValue({ success: true, data: { present: false, savedAt: null, seal: 'sealed' } }),
      search: fn().mockResolvedValue({ success: false, error: 'KEY_MISSING' }),
      accountState: fn().mockResolvedValue({ success: true, data: { hasClient: false, connected: false, canRead: false, canReply: false, canUpload: false } }),
      channel: fn().mockResolvedValue({ success: false, error: 'NO_CLIENT' }),
      videos: fn().mockResolvedValue({ success: false, error: 'NO_CLIENT' }),
      playlists: fn().mockResolvedValue({ success: false, error: 'NO_CLIENT' }),
      comments: fn().mockResolvedValue({ success: false, error: 'NO_CLIENT' }),
      reply: fn().mockResolvedValue({ success: false, error: 'NO_CLIENT' }),
      pickVideo: fn().mockResolvedValue({ success: false, error: 'CANCELED' }),
      upload: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_FILE' }),
      uploadStatus: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_JOB' }),
      uploadCancel: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_JOB' }),
    },
    takeaway: {
      pickFolder: fn().mockResolvedValue({ success: false, error: 'CANCELED' }),
      write: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_FOLDER' }),
      copyFrom: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_FOLDER' }),
      list: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_FOLDER' }),
      read: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_FOLDER' }),
      copyTo: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_FOLDER' }),
    },
    // MnemoBreach (doc 141): no key by default, so a lookup refuses before the network.
    breach: {
      keyState: fn().mockResolvedValue({ success: true, data: { present: false, savedAt: null, seal: 'sealed' } }),
      setKey: fn().mockResolvedValue({ success: false, error: 'SEAL_REFUSED' }),
      removeKey: fn().mockResolvedValue({ success: true, data: { present: false, savedAt: null, seal: 'sealed' } }),
      lookup: fn().mockResolvedValue({ success: false, error: 'NO_KEY' }),
    },
    // ProspectionCRM places door (doc 198 §16): no key by default, so a lookup refuses before the network.
    places: {
      keyState: fn().mockResolvedValue({ success: true, data: { present: false, savedAt: null, seal: 'sealed' } }),
      setKey: fn().mockResolvedValue({ success: false, error: 'SEAL_REFUSED' }),
      removeKey: fn().mockResolvedValue({ success: true, data: { present: false, savedAt: null, seal: 'sealed' } }),
      lookup: fn().mockResolvedValue({ success: false, error: 'NO_KEY' }),
    },
    // Public Tenders' TED door (doc 254 lot 1): nothing open by default.
    tenders: {
      tedCounts: fn().mockResolvedValue({ success: true, data: { counts: {}, checkedAt: '2026-11-25T00:00:00.000Z' } }),
      tedSearch: fn().mockResolvedValue({ success: true, data: { total: 0, notices: [] } }),
    },
    // Doc 198 §18.2: nothing was ever sent for an app, so nothing is known to have come back.
    mailOutbox: {
      record: fn().mockResolvedValue({ success: true }),
      inbound: fn().mockResolvedValue({ success: true, data: { checked: 0, unknown: 0, received: [] } }),
    },
    // kicad:run (doc 218): no KiCad found and nothing declared by default.
    kicad: {
      status: fn().mockResolvedValue({ success: true, data: { found: false, version: null, supported: false, minMajor: 9 } }),
      declareProject: fn().mockResolvedValue({ success: false, error: 'CANCELED' }),
      projects: fn().mockResolvedValue({ success: true, data: { projects: [] } }),
      forgetProject: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_PROJECT' }),
      readSources: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_PROJECT' }),
      run: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_PROJECT' }),
      reveal: fn().mockResolvedValue({ success: false, error: 'NOTHING_TO_SHOW' }),
    },
    // git:read (doc 140): nothing declared by default, so a suite must declare.
    git: {
      declareRepo: fn().mockResolvedValue({ success: false, error: 'CANCELED' }),
      repos: fn().mockResolvedValue({ success: true, data: { repos: [] } }),
      forgetRepo: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REPO' }),
      log: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_REPO' }),
    },
    // Dev desktop preview door (doc 131): nothing asks by default.
    devPreview: {
      onRequest: fn().mockReturnValue(() => {}),
      done: fn(),
    },
    // Data widgets (doc 130): the default is the boot-window UNKNOWN, never a made-up table.
    dataWidget: {
      read: fn().mockResolvedValue({ success: false, error: 'WATCH_NOT_READY: mock' }),
      inspect: fn().mockResolvedValue({ success: false, error: 'WATCH_NOT_READY: mock' }),
      placeSpecs: fn().mockResolvedValue({ success: false, error: 'WATCH_NOT_READY: mock' }),
      onPlace: fn().mockReturnValue(() => {}),
    },
    // GitHub Watch (doc 193): not the founder by default, so no suite inherits GitHub rows.
    githubWatch: {
      snapshot: fn().mockResolvedValue({ success: false, error: 'FOUNDERS_REQUIRED' }),
      checkNow: fn().mockResolvedValue({ success: false, error: 'FOUNDERS_REQUIRED' }),
      setFollows: fn().mockResolvedValue({ success: false, error: 'FOUNDERS_REQUIRED' }),
      detail: fn().mockResolvedValue({ success: false, error: 'FOUNDERS_REQUIRED' }),
    },
    // Background watch (doc 72): nothing registered by default — a test that
    // wants arrivals has to say so, so no suite inherits phantom news.
    watch: {
      register: fn().mockResolvedValue({ success: true, data: { targets: 0, intervalMin: 30 } }),
      unregister: fn().mockResolvedValue({ success: true, data: { registered: false } }),
      status: fn().mockResolvedValue({
        success: true,
        data: { registered: false, targets: 0, intervalMin: 0, lastRunAt: null, lastError: null, unread: 0, retryAt: null },
      }),
      inbox: fn().mockResolvedValue({ success: true, data: { items: [] } }),
      clearInbox: fn().mockResolvedValue({ success: true, data: { remaining: 0 } }),
      checkNow: fn().mockResolvedValue({ success: true, data: { found: 0, error: null } }),
      onActivate: fn().mockReturnValue(() => {}),
    },
    // herdr (doc 133): not installed by default, nothing running.
    vulns: {
      mirrorStatus: fn().mockResolvedValue({ success: true, data: { ecosystem: 'npm', phase: 'idle', startedAt: null, done: null, total: null, error: null, last: null, installed: null, unreadable: null } }),
      mirrorDumpSize: fn().mockResolvedValue({ success: true, data: { bytes: null, lastModified: null } }),
      mirrorDownload: fn().mockResolvedValue({ success: false, error: 'ALREADY_RUNNING' }),
      mirrorUpdate: fn().mockResolvedValue({ success: false, error: 'NO_MIRROR' }),
      mirrorCancel: fn().mockResolvedValue({ success: true, data: { cancelled: false } }),
      mirrorQuery: fn().mockResolvedValue({ success: false, error: 'NO_MIRROR' }),
    },
    marks: {
      keyState: fn().mockResolvedValue({ success: true, data: { registry: 'uspto', present: false, savedAt: null, seal: 'sealed', unreadable: false } }),
      keySet: fn().mockResolvedValue({ success: false, error: 'EMPTY' }),
      keyClear: fn().mockResolvedValue({ success: true, data: { registry: 'uspto', present: false, savedAt: null, seal: 'sealed', unreadable: false } }),
      verify: fn().mockResolvedValue({ success: false, error: 'NO_KEY' }),
      mirrorStatus: fn().mockResolvedValue({ success: true, data: { registry: 'ipau', phase: 'idle', startedAt: null, done: null, total: null, error: null, installed: null, unreadable: null } }),
      mirrorPlan: fn().mockResolvedValue({ success: false, error: 'HEAD_503' }),
      mirrorDownload: fn().mockResolvedValue({ success: false, error: 'ALREADY_RUNNING' }),
      mirrorCancel: fn().mockResolvedValue({ success: true, data: { cancelled: false } }),
      mirrorRemove: fn().mockResolvedValue({ success: false, error: 'NO_REGISTER' }),
      search: fn().mockResolvedValue({ success: true, data: { registers: [], missing: ['uspto', 'ipau', 'cipo', 'inpi'], failed: [] } }),
    },
    // The person's corrections to the local brain (ipc/correctionHandlers): an empty journal.
    corrections: {
      list: fn().mockResolvedValue({ success: true, data: { entries: [], maxInjected: 8, maxRuleChars: 200, brainIsLocal: true } }),
      add: fn().mockResolvedValue({ success: true, data: { entries: [], maxInjected: 8, maxRuleChars: 200, brainIsLocal: true } }),
      setActive: fn().mockResolvedValue({ success: true, data: { entries: [], maxInjected: 8, maxRuleChars: 200, brainIsLocal: true } }),
      remove: fn().mockResolvedValue({ success: true, data: { entries: [], maxInjected: 8, maxRuleChars: 200, brainIsLocal: true } }),
    },
    // The local model for external agents (doc 266): off, the 8B installed and able to act.
    localAgents: {
      status: fn().mockResolvedValue({ success: true, data: {
        enabled: false, running: false, model: null, baseUrl: 'http://127.0.0.1:7439/v1', modelId: 'mnemosyne-local',
        models: [{ id: 'lfm25-8b-a1b-q4', name: 'LFM2.5 8B-A1B (Q4)', cannotAct: null }],
        localCallsToday: 0, dailyLocalCallCap: 2000,
      } }),
      revealKey: fn().mockResolvedValue({ success: false, error: 'DISABLED' }),
      setConfig: fn().mockResolvedValue({ success: true, data: {
        enabled: false, running: false, model: null, baseUrl: 'http://127.0.0.1:7439/v1', modelId: 'mnemosyne-local',
        models: [], localCallsToday: 0, dailyLocalCallCap: 2000,
      } }),
    },
    // The remote agents door (doc 167): closed by default, Tailscale not checked yet.
    remoteAgents: {
      status: fn().mockResolvedValue({ success: true, data: {
        door: 'off', error: null, tunnel: { phase: 'off', reach: null, url: null, enableUrl: null, error: null }, mcpUrl: null,
        writeVault: 'GROKBOT', writeVaultExists: true, readVaults: ['GROKBOT'], groups: ['read', 'write'], agents: {}, openAtStart: false, openedAtStart: false, reach: 'public', consentMode: 'global', clients: [], lastCall: null, journal: [], pendingConsents: 0,
      } }),
      enable: fn().mockResolvedValue({ success: false, error: 'TUNNEL_NOT_INSTALLED' }),
      disable: fn().mockResolvedValue({ success: true }),
      revokeClient: fn().mockResolvedValue({ success: false, error: 'DOOR_CLOSED' }),
      vaults: fn().mockResolvedValue({ success: true, data: { vaults: [{ token: 'GROKBOT', name: 'Grokbot' }, { token: 'NOTES', name: 'Notes' }] } }),
      setConfig: fn().mockResolvedValue({ success: false, error: 'VAULT_NOT_OFFERED:X' }),
      onChanged: fn().mockReturnValue(() => {}),
    },
    herdr: {
      managedInstall: fn().mockResolvedValue({ success: false, error: 'ALREADY_RUNNING' }),
      managedInstallStatus: fn().mockResolvedValue({
        success: true,
        data: {
          running: false, stage: null, pct: null, startedAt: null, finishedAt: null, error: null, cancelled: false,
          installed: null, exe: null, asset: { name: 'herdr-windows-x86_64.zip', bytes: 9_846_312 }, pin: { tag: 'v0.9.3', version: '0.9.3' },
        },
      }),
      managedInstallCancel: fn().mockResolvedValue({ success: true, data: { cancelled: false } }),
      watchStatus: fn().mockResolvedValue({
        success: true,
        data: { phase: 'no-herdr', endpoint: null, agents: 0, cards: 0, lastError: null, since: null },
      }),
      openTerminal: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      launch: fn().mockResolvedValue({ success: false, error: 'HERDR_NOT_RUNNING' }),
    },
    // Hermes cockpit (doc 80): no local agent by default — a test that wants an
    // install has to say so, so no suite inherits a phantom Hermes.
    hermes: {
      autoStartGet: fn().mockResolvedValue({ success: true, data: { enabled: false } }),
      autoStartSet: fn().mockImplementation(async (req: { enabled: boolean }) => ({ success: true, data: { enabled: req.enabled } })),
      status: fn().mockResolvedValue({
        success: true,
        data: {
          installed: false,
          home: null,
          apiServer: { enabled: false, keyPresent: false },
          gatewayRunning: null,
          gatewayProcess: { managed: false, pid: null, startedAt: null, lastLine: null },
        },
      }),
      chat: fn().mockResolvedValue({ success: false, error: 'GATEWAY_NOT_RUNNING' }),
      chatStream: fn().mockResolvedValue({ success: false, error: 'GATEWAY_NOT_RUNNING' }),
      chatStreamCancel: fn().mockResolvedValue({ success: true, data: { cancelled: false } }),
      // No deltas by default; a streaming test overrides this to emit chunks.
      onChatChunk: fn().mockReturnValue(() => {}),
      skillInstall: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      skillUninstall: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      skillsSetDisabled: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      skillsOpenFolder: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      skillImport: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      skillInstallStatus: fn().mockResolvedValue({
        success: true,
        data: { running: false, job: null, startedAt: null, finishedAt: null, lines: [], error: null, ok: null },
      }),
      skills: fn().mockResolvedValue({
        success: true,
        data: { skills: [], taps: [], mnemosyneMemoryInstalled: false, disabled: [] },
      }),
      inbox: fn().mockResolvedValue({ success: true, data: { items: [], targets: [] } }),
      inboxReject: fn().mockResolvedValue({ success: true, data: { forgotten: true } }),
      inboxKeep: fn().mockResolvedValue({ success: true, data: { kept: true } }),
      inboxMove: fn().mockResolvedValue({ success: true, data: { moved: true } }),
      // Brain proxy off by default — a test that wants it on has to say so.
      proxyStatus: fn().mockResolvedValue({
        success: true,
        data: { enabled: false, port: 7439, dailyCallCap: 200, dailyTokenCap: 2_000_000, dailyLocalCallCap: 2000, running: false, callsToday: 0, tokensToday: 0, unmeteredCallsToday: 0, localCallsToday: 0, nativeTools: false, spentTodayUsdMicro: 0, pricedCalls: 0, sponsoredCalls: 0, key: null },
      }),
      proxySetConfig: fn().mockResolvedValue({
        success: true,
        data: { enabled: false, port: 7439, dailyCallCap: 200, dailyTokenCap: 2_000_000, dailyLocalCallCap: 2000, running: false, callsToday: 0, tokensToday: 0, unmeteredCallsToday: 0, localCallsToday: 0, nativeTools: false, spentTodayUsdMicro: 0, pricedCalls: 0, sponsoredCalls: 0, key: null },
      }),
      proxyApplyConfig: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      proxyApplyAux: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      searchStatus: fn().mockResolvedValue({ success: true, data: { answering: false, routed: false } }),
      searchApply: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      securityPosture: fn().mockResolvedValue({
        success: true,
        data: { preset: 'custom', approvalsMode: 'smart', tirithFailOpen: true, terminalOnMessaging: false, dailyCallCap: 200 },
      }),
      applyPreset: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      update: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      updateStatus: fn().mockResolvedValue({
        success: true,
        data: { running: false, startedAt: null, exitCode: null, output: [] },
      }),
      managedInstall: fn().mockResolvedValue({ success: false, error: 'GATEWAY_RUNNING' }),
      voiceRoute: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      voiceRouteSet: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      managedInstallStatus: fn().mockResolvedValue({
        success: true,
        data: {
          running: false, stage: null, pct: null, startedAt: null, finishedAt: null, error: null,
          cancelled: false, output: [], installed: null, memory: null, home: '', pin: { tag: 'v0', version: '0', bytes: 0 },
        },
      }),
      managedInstallCancel: fn().mockResolvedValue({ success: true, data: { cancelled: false } }),
      runStart: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      runList: fn().mockResolvedValue({ success: true, data: { runs: [] } }),
      watchesList: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      watchesAct: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      watchReport: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      searchFreeInstall: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      searchSetBrave: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      runApprove: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_RUN' }),
      runStop: fn().mockResolvedValue({ success: false, error: 'UNKNOWN_RUN' }),
      profileGet: fn().mockResolvedValue({ success: true, data: { content: null, charLimit: 1375 } }),
      profileSet: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      gatewayStart: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      gatewayStop: fn().mockResolvedValue({ success: true, data: { stopped: true } }),
      gatewayLogs: fn().mockResolvedValue({ success: true, data: { lines: [] } }),
      agentProfiles: fn().mockResolvedValue({ success: true, data: { profiles: [] } }),
      agentProfileCreate: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      agentProfileTelegram: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      channels: fn().mockResolvedValue({ success: true, data: { channels: [] } }),
      channelSetTelegram: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      connectors: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      connectorSetApify: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      connectorMoliProbe: fn().mockResolvedValue({ success: false, error: 'MOLI_ADDRESS_INVALID' }),
      connectorSetMoli: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
      toolsets: fn().mockResolvedValue({ success: true, data: { platforms: {}, available: [] } }),
      toolsetsSet: fn().mockResolvedValue({ success: false, error: 'NOT_INSTALLED' }),
    },
    credits: {
      status: fn().mockResolvedValue({
        success: true,
        data: { wallet: '0x' + '1'.repeat(40), status: 'active', grantedUsdMicro: 5_000_000, usedUsdMicro: 0 },
      }),
      onBalanceChanged: fn().mockReturnValue(() => {}),
      usage: fn().mockResolvedValue({ success: true, data: { entries: [], usedUsdMicro: 0, capped: true } }),
      // Rail off by default — the dormant state is what most installs actually see,
      // so a test that wants the buy tile has to ask for it explicitly.
      purchaseOptions: fn().mockResolvedValue({ success: true, data: { enabled: false, packs: [], license: null } }),
      prices: fn().mockResolvedValue({
        success: true,
        data: {
          asOf: '2026-11-26T00:00:00.000Z',
          currency: 'USD',
          markup: 1.35,
          providers: [
            { door: 'deepseek', company: 'DeepSeek', country: 'China', open: true, usedByDefault: true, textOnly: true,
              models: [{ model: 'deepseek-flash', inputPerMTokUsd: 0.405, outputPerMTokUsd: 1.62 }] },
            { door: 'google', company: 'Google', country: 'United States', open: false, usedByDefault: true, textOnly: false,
              models: [{ model: 'gemini-3.1-flash-lite', inputPerMTokUsd: 0.3375, outputPerMTokUsd: 2.025 }] },
          ],
          images: [{ model: 'gemini-3.1-flash-lite-image', perImageUsd: 0.04536 }],
          imagesAvailable: false,
        },
      }),
      doorsGet: fn().mockResolvedValue({ success: true, data: { accepted: null } }),
      doorsSet: fn().mockImplementation(async (accepted: string[] | null) => ({ success: true, data: { accepted } })),
      request: fn().mockResolvedValue({ success: true, data: { status: 'sent', created: true } }),
      requestStatus: fn().mockResolvedValue({ success: true, data: { status: 'idle' } }),
    },

    // ── Config persistence ──────────────────────────────────────────────────
    config: {
      save: noopAsync,
      load: fn().mockResolvedValue(null),
    },

    // ── Top-level helpers (preload exposes these outside any namespace) ──────
    openExternal: fn().mockResolvedValue(undefined),
    getGlobalConfig: fn().mockResolvedValue({}),

    // ── Sovereign wallet (license) ──────────────────────────────────────────
    wallet: {
      get: fn().mockResolvedValue({ address: null }),
      getBalance: fn().mockResolvedValue({ ethBalance: '0.0000', usdcBalance: '0.00', offline: false }),
      verifyLicense: fn().mockResolvedValue({ success: true, verified: false }),
      exportPrivateKey: fn().mockResolvedValue({ privateKey: '0x0' }),
      generate: fn().mockResolvedValue({ address: '0x0' }),
      licenseSupply: fn().mockResolvedValue({ success: true, data: { total: 0, maxSupply: null } }),
      recoverWithHostname: fn().mockResolvedValue({ success: false, error: 'NO_MATCH' }),
      signAppDocument: fn().mockResolvedValue({ success: false, error: 'NO_WALLET' }),
      verifyAppDocument: fn().mockResolvedValue({ success: true, data: { valid: false, mine: false } }),
    },

    // ── System info ─────────────────────────────────────────────────────────
    system: {
      platform: 'win32',
      arch: 'x64',
      version: '0.0.0-test',
      factoryWipe: fn().mockResolvedValue({ success: true }),
      exportBackup: fn().mockResolvedValue({ success: true }),
      restoreBackup: fn().mockResolvedValue({ success: true, walletRestored: false }),
      restart: fn().mockResolvedValue({ success: true }),
      uiReady: fn().mockResolvedValue({ success: true }),
      idleSeconds: fn().mockResolvedValue({ success: true, seconds: 0 }),
      // Serving, nobody connected: the shape a healthy app has at rest. Never a
      // fabricated client count.
      agentPort: fn().mockResolvedValue({
        success: true,
        status: { serving: true, port: 7799, since: 0, reason: null, clients: 0, apps: 0 },
      }),
    },
  };
}
