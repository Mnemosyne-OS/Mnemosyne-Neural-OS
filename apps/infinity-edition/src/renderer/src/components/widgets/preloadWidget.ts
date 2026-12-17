// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * preloadWidget — warms a widget's lazily-split chunk on dock-icon hover so the
 * click that follows opens instantly.
 *
 * `import()` is cached by the bundler/runtime, so repeat calls are free and the
 * matching `React.lazy(() => import(...))` in SpatialCanvas resolves immediately
 * once the chunk has been fetched. These specifiers resolve to the same chunks
 * SpatialCanvas lazy-loads (Vite dedupes by module id), so hovering pre-fetches
 * exactly what the click will mount.
 */
const loaders: Record<string, () => Promise<unknown>> = {
  chat: () => import('./ChatWidget'),
  vault: () => import('./VaultWidget'),
  neural: () => import('./NeuralMapWidget'),
  mnemohub: () => import('./MnemohubWidget'),
  wallet: () => import('./WalletWidget'),
  notes: () => import('./NotesWidget'),
  skills: () => import('./SkillsWidget'),
  governance: () => import('./GovernanceWidget'),
  'founder-messages': () => import('./FounderMessagesWidget'),
  settings: () => import('./SettingsWidget'),
  'epiphany-viewer': () => import('./EpiphanyWidget'),
  'dream-state': () => import('./DreamWidget'),
  'dev-diagnostics': () => import('./dev/DevDiagnosticsWidget'),
  'dev-logs': () => import('./dev/DevLogsWidget'),
};

/** Pre-fetches the chunk for the given widget id (no-op for unknown / eager ids). */
export function preloadWidget(id: string): void {
  const key = id.startsWith('chat-') ? 'chat' : id;
  // Best-effort: a rejected fetch is harmless — the lazy boundary still loads on click.
  loaders[key]?.().catch(() => { /* ignore — click will retry via the lazy boundary */ });
}
