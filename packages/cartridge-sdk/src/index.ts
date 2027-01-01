/**
 * @mnemosyne_os/cartridge-sdk — Mnemosyne OS Cartridge SDK
 *
 * Secure communication bridge over window.parent.postMessage for sandboxed
 * in-app cartridges (iframe widgets). THE canonical MnemoCartridgeSDK:
 * every in-repo cartridge re-exports this package (cartridgeSdkDrift.test.ts
 * fails loudly on any copy that reimplements the transport).
 *
 * The cartridge runs in a sandboxed iframe. Everything host-side goes through
 * invoke() → an action whitelisted by the host actionRegistry (see
 * docs/architecture/52 for the full action list). No window globals, no
 * Node/Electron access.
 */

import {
  DEFAULT_INVOKE_TIMEOUT_MS,
  MNEMO_HOST_ORIGIN,
  abortReason,
  newMessageId,
} from './hostBridge';
import {
  subscribeAgentActions,
  subscribeGestures,
  subscribeMouthWatch,
} from './subscriptions';
import type {
  CartridgeSkillSummary,
  CreditBalanceView,
  LinkedDevCartridge,
  MnemoAgentHandlers,
  MnemoAgentSubscription,
  MnemoGestureHandlers,
  MnemoGestureSubscription,
  MnemoMouthContact,
  MnemoMouthSubscription,
  ModelInferPayload,
  ModelInferResult,
  StreamOptions,
  StreamResult,
  VaultTileDescriptor,
} from './types';

export type {
  ModelInferPayload,
  CartridgeSkillSummary,
  LinkedDevCartridge,
  CreditBalanceView,
  ModelInferResult,
  VaultTileDescriptor,
  StreamOptions,
  StreamResult,
  MnemoHostConfig,
  MnemoUpdateState,
  MnemoOrbState,
  MnemoGestureName,
  MnemoGesture,
  MnemoGestureHandlers,
  MnemoAgentHandlers,
  MnemoAgentSubscription,
  MnemoGestureSubscription,
  MnemoMouthContact,
  MnemoMouthSubscription,
} from './types';

export { applyDesignTokens, onHostConfig, onOrbState } from './hostBridge';

/* eslint-disable @typescript-eslint/no-explicit-any --
 * The loose wrappers deliberately return `any`: this package replaces ten
 * historical per-app copies whose contract WAS `Promise<any>`, and tightening
 * to `unknown` broke their call sites. Precisely-shaped envelopes are typed;
 * the rest stays `any` until the host actions publish response schemas. */

export class MnemoCartridgeSDK {
  private pluginId: string;

  constructor(pluginId: string) {
    this.pluginId = pluginId;
  }

  /**
   * Invokes a host-level system API action safely.
   * `timeoutMs` bounds how long we wait for the host reply (0 = no timeout — reserve
   * that for user-paced actions like OS file dialogs, which stay open indefinitely).
   */
  public invoke<T = any>(action: string, payload?: unknown, timeoutMs: number = DEFAULT_INVOKE_TIMEOUT_MS): Promise<T> {
    return new Promise((resolve, reject) => {
      // Not embedded → there is no host to answer, ever. Fail NOW with the real
      // reason instead of letting the caller stare at a minutes-long timeout
      // (standalone `pnpm dev` in a plain browser tab is the common case).
      if (window.parent === window) {
        reject(new Error(`No Mnemosyne host: "${action}" was invoked outside the shell (this page is not embedded in a host iframe).`));
        return;
      }
      const messageId = Math.random().toString(36).substring(7);
      let timer: number | undefined;
      let settled = false;

      // Single exit: both outcomes remove the listener and clear the timer.
      const settle = (fn: () => void) => {
        if (settled) return;
        settled = true;
        window.removeEventListener('message', listener);
        if (timer !== undefined) window.clearTimeout(timer);
        fn();
      };

      const listener = (event: MessageEvent) => {
        // SECURITY: only the host frame (our parent) may answer.
        if (event.source !== window.parent) return;
        if (!event.data || event.data.type !== 'MNEMO_PLUGIN_REPLY') return;
        if (event.data.messageId === messageId) {
          settle(() => {
            if (event.data.success) {
              resolve(event.data.data as T);
            } else {
              reject(new Error(event.data.error || 'Unknown host error'));
            }
          });
        }
      };

      window.addEventListener('message', listener);
      if (timeoutMs > 0) {
        timer = window.setTimeout(
          () => settle(() => reject(new Error(`Host did not reply to "${action}" within ${Math.round(timeoutMs / 1000)}s`))),
          timeoutMs,
        );
      }

      window.parent.postMessage(
        { type: 'MNEMO_PLUGIN_REQUEST', pluginId: this.pluginId, messageId, action, payload },
        MNEMO_HOST_ORIGIN,
      );
    });
  }

  /**
   * The streaming sibling of {@link invoke}: the host runs the same whitelisted
   * action, under the same spoof + permission checks, but pushes its output
   * incrementally instead of one buffered reply. Reuses the existing host→iframe
   * push machinery (the MNEMO_PLUGIN_* postMessage channel), correlated by a
   * fresh `messageId` so two concurrent streams never interleave.
   *
   * Resolves with the accumulated text (and any terminal `data`) on
   * MNEMO_PLUGIN_DONE; rejects on MNEMO_PLUGIN_ERROR or abort. An action that
   * does not stream still resolves here — the caller simply receives no chunks.
   */
  public stream<T = any>(action: string, payload?: unknown, opts: StreamOptions = {}): Promise<StreamResult<T>> {
    const { onChunk, signal } = opts;
    const timeoutMs = opts.timeoutMs ?? DEFAULT_INVOKE_TIMEOUT_MS;

    return new Promise<StreamResult<T>>((resolve, reject) => {
      if (window.parent === window) {
        reject(new Error(`No Mnemosyne host: "${action}" was streamed outside the shell (this page is not embedded in a host iframe).`));
        return;
      }
      if (signal?.aborted) {
        reject(abortReason(signal));
        return;
      }

      const messageId = newMessageId();
      let full = '';
      let timer: number | undefined;
      let settled = false;

      const clearTimer = () => {
        if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; }
      };
      const armTimer = () => {
        if (timeoutMs <= 0) return;
        clearTimer();
        timer = window.setTimeout(
          () => settle(() => reject(new Error(`Host stalled on "${action}" — no chunk within ${Math.round(timeoutMs / 1000)}s`))),
          timeoutMs,
        );
      };

      const settle = (fn: () => void) => {
        if (settled) return;
        settled = true;
        window.removeEventListener('message', listener);
        if (signal) signal.removeEventListener('abort', onAbort);
        clearTimer();
        fn();
      };

      const onAbort = () => {
        try {
          window.parent.postMessage(
            { type: 'MNEMO_PLUGIN_CANCEL', pluginId: this.pluginId, messageId },
            MNEMO_HOST_ORIGIN,
          );
        } catch (err) {
          console.debug('[MNEMO-SDK] host cancel postMessage failed:', err);
        }
        settle(() => reject(abortReason(signal)));
      };

      const listener = (event: MessageEvent) => {
        if (event.source !== window.parent) return;
        const d = event.data;
        if (!d || d.messageId !== messageId) return;
        switch (d.type) {
          case 'MNEMO_PLUGIN_CHUNK': {
            if (settled) return;
            const text = typeof d.chunk === 'string' ? d.chunk : '';
            if (text) {
              full += text;
              try { onChunk?.(text); } catch (err) { console.error('[MNEMO-SDK] onChunk consumer threw:', err); }
            }
            armTimer();
            break;
          }
          case 'MNEMO_PLUGIN_DONE':
            settle(() => resolve({ text: full, data: d.data as T }));
            break;
          case 'MNEMO_PLUGIN_ERROR':
            settle(() => reject(new Error(d.error || 'Unknown host stream error')));
            break;
        }
      };

      window.addEventListener('message', listener);
      if (signal) signal.addEventListener('abort', onAbort);
      armTimer();

      window.parent.postMessage(
        { type: 'MNEMO_PLUGIN_REQUEST', pluginId: this.pluginId, messageId, action, payload, stream: true },
        MNEMO_HOST_ORIGIN,
      );
    });
  }

  // ── Model ──────────────────────────────────────────────────────────────

  /** Runs an AI completion on the host model router. */
  public inferModel(payload: ModelInferPayload): Promise<ModelInferResult> {
    return this.invoke<ModelInferResult>('model.infer', payload);
  }

  /** Lists Mnemosyne skills ("Compétences") eligible for this cartridge. */
  public listSkills(opts?: { all?: boolean }): Promise<CartridgeSkillSummary[]> {
    return this.invoke<CartridgeSkillSummary[]>('skills.list', opts ?? {});
  }

  /** Resolves one skill for this cartridge by explicit `skillId` or by `task` description. */
  public resolveSkill(opts: { skillId?: string; task?: string }): Promise<CartridgeSkillSummary | null> {
    return this.invoke<CartridgeSkillSummary | null>('skills.resolve', opts);
  }

  /** Opens the Mnemosyne Hub on this cartridge's own page, where its update is offered (doc 142 §4.2). */
  public showUpdateInHub(): Promise<{ opened: boolean }> {
    return this.invoke<{ opened: boolean }>('hub.showUpdate');
  }

  /** Fetches the current host model configuration. */
  public getModelConfig(): Promise<any> {
    return this.invoke('model.getConfig');
  }

  // ── Mnemosyne memory ───────────────────────────────────────────────────

  /** Host/vault status snapshot. */
  public status(): Promise<any> {
    return this.invoke('mnemosyne.status');
  }

  /** Semantic RAG query over the host memory. */
  public query(queryText: string): Promise<any> {
    return this.invoke('mnemosyne.query', { query: queryText });
  }

  /** Ingests one chronicle into the host memory pipeline. */
  public ingest(content: string, spineType = 'SOCIAL_NODE'): Promise<any> {
    return this.invoke('mnemosyne.ingest', { content, spineType });
  }

  /** Vectorized ingest into a NAMED vault (SHA-256 dedup host-side). */
  public socialIngest(vault: string, content: string, spineType = 'SOCIAL_NODE'): Promise<any> {
    return this.invoke('social.ingest', { vault, content, spineType });
  }

  /** Raw chronicle read from a NAMED vault (no LLM). */
  public socialQuery(vault: string, limit = 100): Promise<any> {
    return this.invoke('social.query', { vault, limit });
  }

  /** Topology map of memory resonances (Neural Map data). */
  public getTopologyMap(opts?: { limit?: number; threshold?: number; vaultIds?: string[] }): Promise<any> {
    return this.invoke('getTopologyMap', opts);
  }

  /** Standard document metadata for all scanned papers. */
  public getScannedPapers(): Promise<any> {
    return this.invoke('vault.getScannedPapers');
  }

  // ── App sandbox vault (doc 58) ─────────────────────────────────────────

  /** Idempotently creates+mounts this app's OWN walled-off sandbox vault and returns its name. */
  public ensureSandbox(): Promise<{ vault: string; created: boolean; unlocked: boolean }> {
    return this.invoke('vault.sandbox.ensure', {});
  }

  /** Declares how the host renders this app's vault tile. */
  public describeVaultTile(tile: VaultTileDescriptor): Promise<{ tile: unknown }> {
    return this.invoke('vault.sandbox.describeTile', tile);
  }

  // ── Vault / DocWatch ───────────────────────────────────────────────────

  /** Scans the subvault workspace directory hierarchy. */
  public scanTree(): Promise<{ success: boolean; nodes: any[]; error?: string }> {
    return this.invoke('vault.scanTree');
  }

  /** Adds or updates a DocWatch target for a vault. */
  public setDocWatch(vaultDir: string, target: { path: string; enabled: boolean; recursive?: boolean }): Promise<any> {
    return this.invoke('vault.setDocWatch', { path: vaultDir, config: target });
  }

  /** Removes a DocWatch target from a vault. */
  public removeDocWatch(vaultDir: string, watchPath: string): Promise<any> {
    return this.invoke('vault.removeDocWatch', { path: vaultDir, watchPath });
  }

  // ── Dialogs & host filesystem ──────────────────────────────────────────

  /** Opens the OS folder picker and resolves to the chosen path, or null if cancelled. */
  public selectFolder(opts?: { startIn?: string }): Promise<string | null> {
    return this.invoke<string | null>('dialog.selectFolder', opts, 0);
  }

  /** Opens the OS file picker (user-paced — no timeout). */
  public selectFile(filters?: any): Promise<any> {
    return this.invoke('dialog.selectFile', { filters }, 0);
  }

  /** Reads a file's content from an absolute path (home-scoped host-side). */
  public readFile(filePath: string): Promise<{ success: boolean; content?: string; isBinary?: boolean; error?: string }> {
    return this.invoke('dialog.readFile', { filePath });
  }

  /** Writes content to an absolute path (home-scoped host-side). */
  public writeFile(filePath: string, content: string): Promise<{ success: boolean; error?: string }> {
    return this.invoke('dialog.writeFile', { filePath, content });
  }

  /** Lists directory entries for a given path. */
  public readDir(dirPath: string): Promise<{ success: boolean; files?: { name: string; isDirectory: boolean; path: string }[]; error?: string }> {
    return this.invoke('dialog.readDir', { dirPath });
  }

  /** Opens a file natively in the OS default application (whitelisted extensions). */
  public openInOS(filePath: string): Promise<{ success: boolean; error?: string }> {
    return this.invoke('dialog.openInOS', { filePath });
  }

  /** Recursively deletes a PROJECT folder your cartridge scaffolded. */
  public deleteProjectDir(dirPath: string): Promise<{ success: boolean; error?: string }> {
    return this.invoke('dialog.deleteProjectDir', { dirPath });
  }

  // ── Your sandbox ───────────────────────────────────────────────────────

  /** Forgets specific chronicles YOUR app wrote in its own sandbox. */
  public forgetSandbox(ids: number[]): Promise<{ success: boolean; forgotten?: number; error?: string }> {
    return this.invoke('vault.sandbox.forget', { ids });
  }

  // ── Dev cartridges (builder apps) ──────────────────────────────────────

  /** Cartridge folders currently dev-linked (yours and the user's). */
  public getLinkedDev(): Promise<{ success: boolean; data?: LinkedDevCartridge[]; error?: string }> {
    return this.invoke('plugins.getLinkedDev');
  }

  /** Links a LOCAL folder as a dev cartridge so it can be launched in its own Mnemosyne window. */
  public linkDev(dirPath: string): Promise<{ success: boolean; id?: string; error?: string }> {
    return this.invoke('plugins.linkDev', { dirPath });
  }

  /** Unlinks a dev cartridge folder. Never touches the folder itself. */
  public unlinkDev(dirPath: string): Promise<{ success: boolean; error?: string }> {
    return this.invoke('plugins.unlinkDev', { dirPath });
  }

  /** Opens an installed/linked cartridge in its own window. */
  public launchPlugin(id: string): Promise<{ success: boolean; error?: string }> {
    return this.invoke('plugins.launch', { id });
  }

  // ── Host push subscriptions ────────────────────────────────────────────

  /** Receive the hand gestures the person makes while your cartridge is in front (doc 106 §32). */
  public onGestures(handlers: MnemoGestureHandlers, timeoutMs: number = DEFAULT_INVOKE_TIMEOUT_MS): MnemoGestureSubscription {
    return subscribeGestures(this.pluginId, handlers, timeoutMs);
  }

  /** Let an agent drive your cartridge while it is open (doc 149). */
  public onAgentActions(handlers: MnemoAgentHandlers, timeoutMs: number = DEFAULT_INVOKE_TIMEOUT_MS): MnemoAgentSubscription {
    return subscribeAgentActions(this.pluginId, handlers, timeoutMs);
  }

  /** Hand-to-mouth contacts seen by the host camera (doc 139 §5). */
  public onMouthWatch(
    handlers: { contact: (c: MnemoMouthContact) => void; onCamera?: (on: boolean) => void },
    timeoutMs: number = DEFAULT_INVOKE_TIMEOUT_MS,
  ): MnemoMouthSubscription {
    return subscribeMouthWatch(this.pluginId, handlers, timeoutMs);
  }

  // ── System ─────────────────────────────────────────────────────────────

  /** Host system metrics (CPU/RAM/GPU snapshot). */
  public getSystemMetrics(): Promise<any> {
    return this.invoke('metrics.get');
  }

  /** The user's OWN credit balance (Mnemosyne Cloud), in USD micro-units. */
  public creditsStatus(): Promise<{ success: boolean; data?: CreditBalanceView; error?: string }> {
    return this.invoke('credits.status');
  }
}
