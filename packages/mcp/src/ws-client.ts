/**
 * MnemoWsClient — standalone WebSocket client for the Mnemosyne OS SDK.
 *
 * Talks the same JSON-RPC protocol as @mnemosyne_os/sdk's MnemoClient but
 * with ZERO dependency on the published SDK package. Reason: the published
 * SDK 1.1.0 ships a tsup-bundled ESM artefact that calls `__require2("events")`
 * (a dynamic require shim) which throws under pure Node ESM:
 *
 *   Error: Dynamic require of "events" is not supported
 *     at @mnemosyne_os/sdk/dist/index.js:11
 *
 * The crash happens at module-load time, so any import of the SDK makes the
 * MCP server fail to start under `node dist/index.js` — i.e. when launched
 * by Claude Desktop or Claude Code. Until SDK 1.2 fixes the bundle, the MCP
 * implements the wire contract directly. Only `ws` is required (CJS-friendly).
 *
 * Wire contract (cf. apps/infinity-edition/src/main/network/sdk-ws-server.ts):
 *   sdk.register            — manifest → { token, expiresAt, appId }
 *   sdk.query (semantic)    — { appId, text, vault, limit, semantic } → { chronicles, _semantic }
 *   sdk.ingest              — { appId, content, spineType, vault } → { chronicleId }
 *   sdk.forget              — { appId, chronicleId, vault } → { success, deletedId }
 *   sdk.git.log             — { appId, limit, since? } → { commits }
 *   sdk.dream.bridges       — { appId, limit?, minDbs?, sessionId?, chronicleId? } → { bridges }
 *   sdk.spine.assignments   — { appId, vault?, spineType?, limit?, offset?, includeTaxonomy? }
 *                             → { vault, assignments, counts, total, taxonomy? }
 *   sdk.voice.engines       — { appId } → { engines, clones, outputDir, maxScriptChars }
 *   sdk.voice.speak         — { appId, text, engine?, language?, clone?, … } → { job }
 *   sdk.voice.status        — { appId, jobId? } → { job } | { jobs }
 *   sdk.voice.cancel        — { appId, jobId } → { stopped, job }
 *   sdk.voice.scene.start   — { appId, script, cast, engine?, language?, title? } → { scene }
 *   sdk.voice.scene.status  — { appId, sceneId? } → { scene } | { scenes }
 *   sdk.voice.scene.retake  — { appId, sceneId, line, text? } → { scene }
 *   sdk.voice.scene.cancel  — { appId, sceneId } → { stopped, scene }
 */

import { WebSocket } from 'ws';
import {
  ASK_TIMEOUT_MS,
  BackendRefusedError,
  askParams,
  queryParams,
  type AppManifest,
  type AskResult,
  type DreamBridgesResult,
  type ForgetResult,
  type GitLogResult,
  type IngestPayload,
  type IngestResult,
  type QueryOptions,
  type QueryResult,
  type SpineAssignmentsResult,
  type VaultsListResult,
  type VoiceEnginesResult,
  type VoiceJobResult,
  type VoiceSceneResult,
} from './ws-client-types.js';

export * from './ws-client-types.js';

interface PendingRpc {
  resolve: (v: any) => void;
  reject:  (e: Error) => void;
  timer?:  ReturnType<typeof setTimeout>;
}

/** Per-request RPC deadline. A backend that accepts the socket but never replies
 *  (or dies mid-call) must not hang the tool forever. */
const RPC_TIMEOUT_MS = 30_000;

export class MnemoWsClient {
  private ws:        WebSocket | null = null;
  private token:     string | null    = null;
  private seq                          = 0;
  private pending:   Map<string, PendingRpc> = new Map();
  private listeners: Map<string, Array<() => void>> = new Map();
  private connected                    = false;

  constructor(
    private readonly manifest: AppManifest,
    private readonly wsPort:   number = 7799,
    private readonly timeoutMs: number = 10_000,
    /**
     * How long `sdk.register` may take. Longer than an ordinary RPC for a
     * server whose registration opens a consent dialog the human has to read
     * (os-actions and its sensitive scope): the memory server keeps the
     * default, its scopes are auto-granted and never wait on anyone.
     */
    private readonly registerTimeoutMs: number = RPC_TIMEOUT_MS,
  ) {}

  get isConnected(): boolean { return this.connected; }

  /**
   * Open the WebSocket, send sdk.register with the manifest, store the JWT.
   * Throws on connection error, register failure, or timeout.
   */
  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const url = `ws://127.0.0.1:${this.wsPort}`;
      const ws  = new WebSocket(url);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`Connection to ${url} timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);

      ws.on('open', async () => {
        clearTimeout(timer);
        this.ws = ws;
        ws.on('message', (raw) => this._onMessage(String(raw)));
        ws.on('close', () => {
          this.connected = false;
          this.ws        = null;
          this.token     = null;
          this._rejectAllPending('WS_CLOSED: Mnemosyne OS connection closed');
          this._emit('disconnected');
        });
        ws.on('error', (err) => {
          // Surface as disconnect; rpc callers will see "WS_NOT_OPEN" on retry.
          console.error('[mnemo-ws-client] ws error:', (err as Error).message);
        });
        try {
          const reg = await this._rpc('sdk.register', { manifest: this.manifest }, this.registerTimeoutMs) as
            { token: string; expiresAt: number; appId: string };
          if (!reg?.token) throw new Error('sdk.register returned no token');
          this.token     = reg.token;
          this.connected = true;
          resolve();
        } catch (e) {
          ws.close();
          // We got as far as an OPEN socket, so something IS serving this port.
          // Whatever went wrong past that point is the backend's answer, not its
          // absence — see BackendRefusedError for what the caller must not do.
          reject(new BackendRefusedError(e instanceof Error ? e.message : String(e)));
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(new Error(`WebSocket error connecting to ${url}: ${(err as Error).message}`));
      });
    });
  }

  /** Subscribe to client events. Returns an unsubscribe fn. */
  on(event: 'disconnected', cb: () => void): () => void {
    const arr = this.listeners.get(event) ?? [];
    arr.push(cb);
    this.listeners.set(event, arr);
    return () => {
      const cur = this.listeners.get(event) ?? [];
      this.listeners.set(event, cur.filter(f => f !== cb));
    };
  }

  private _emit(event: string): void {
    for (const cb of this.listeners.get(event) ?? []) cb();
  }

  /**
   * Generic RPC. Automatically injects the JWT (after register). Use this for
   * any method not exposed via a typed wrapper below.
   */
  async _rpc<T = unknown>(method: string, params: Record<string, unknown> = {}, timeoutMs: number = RPC_TIMEOUT_MS): Promise<T> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('WS_NOT_OPEN');
    }
    const id = String(++this.seq);
    return new Promise<T>((resolve, reject) => {
      // Reject (and release the pending entry) if the backend never replies.
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new Error(`RPC "${method}" timed out after ${timeoutMs}ms. Is Mnemosyne OS running?`));
        }
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      const payload: Record<string, unknown> = { id, method, params };
      // sdk.register is the only method allowed without token.
      if (this.token && method !== 'sdk.register') payload['token'] = this.token;
      this.ws!.send(JSON.stringify(payload));
    });
  }

  /** Reject every in-flight RPC — used when the socket closes mid-call. */
  private _rejectAllPending(reason: string): void {
    for (const [id, p] of this.pending) {
      if (p.timer) clearTimeout(p.timer);
      this.pending.delete(id);
      p.reject(new Error(reason));
    }
  }

  private _onMessage(raw: string): void {
    let msg: { id?: string; result?: unknown; error?: string };
    try { msg = JSON.parse(raw); }
    catch { console.error('[mnemo-ws-client] non-JSON message:', raw.slice(0, 200)); return; }
    if (!msg.id) return;
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    if (p.timer) clearTimeout(p.timer);
    if (msg.error) p.reject(new Error(msg.error));
    else           p.resolve(msg.result);
  }

  // ── Typed wrappers ──────────────────────────────────────────────────────────

  async query(text: string, opts: QueryOptions): Promise<QueryResult> {
    return await this._rpc<QueryResult>('sdk.query', queryParams(this.manifest.id, text, opts));
  }

  /**
   * "Ask Mnemosyne" — get a synthesized prose answer (RAG+LLM) plus its source
   * chronicles, instead of raw hits. Slower than query() (runs the LLM), so it
   * uses a longer timeout.
   */
  async ask(question: string, opts: { vault?: string } = {}): Promise<AskResult> {
    return await this._rpc<AskResult>('sdk.ask', askParams(this.manifest.id, question, opts), ASK_TIMEOUT_MS);
  }

  /** Enumerate the vaults the OS exposes (id, display name, chronicle count). */
  async vaultsList(): Promise<VaultsListResult> {
    return await this._rpc<VaultsListResult>('sdk.vaults.list', { appId: this.manifest.id });
  }

  async ingest(p: IngestPayload): Promise<IngestResult> {
    return await this._rpc<IngestResult>('sdk.ingest', {
      appId:     this.manifest.id,
      content:   p.content,
      spineType: p.spineType,
      vault:     p.vault,
    });
  }

  /**
   * Erase one chronicle by id. The host requires the `FORGET` intent on top of
   * the vault write scope, so a server that did not declare it is refused here
   * rather than silently doing nothing.
   */
  async forget(p: { chronicleId: string; vault: string }): Promise<ForgetResult> {
    return await this._rpc<ForgetResult>('sdk.forget', {
      appId:       this.manifest.id,
      chronicleId: p.chronicleId,
      vault:       p.vault,
    });
  }

  async gitLog(p: { limit?: number; since?: string }): Promise<GitLogResult> {
    return await this._rpc<GitLogResult>('sdk.git.log', {
      appId: this.manifest.id,
      limit: p.limit ?? 20,
      since: p.since ?? '30 days ago',
    });
  }

  /**
   * Dream State introspection — the connections the nocturnal engine discovered
   * between chronicles ("what did you dream about?"). Read-only.
   */
  async dreamBridges(opts: {
    limit?:       number;
    minDbs?:      number;
    sessionId?:   string;
    chronicleId?: number;
    includeUnresolved?: boolean;
  } = {}): Promise<DreamBridgesResult> {
    const params: Record<string, unknown> = { appId: this.manifest.id };
    if (opts.limit       !== undefined) params['limit']       = opts.limit;
    if (opts.minDbs      !== undefined) params['minDbs']      = opts.minDbs;
    if (opts.sessionId   !== undefined) params['sessionId']   = opts.sessionId;
    if (opts.chronicleId !== undefined) params['chronicleId'] = opts.chronicleId;
    if (opts.includeUnresolved) params['includeUnresolved'] = true;
    return await this._rpc<DreamBridgesResult>('sdk.dream.bridges', params);
  }

  /**
   * Spine introspection — chronicle → spine assignments for a vault, whole-vault
   * per-spine counts, and (optionally) the global taxonomy tree. Read-only.
   */
  async spineAssignments(opts: {
    vault?:           string;
    spineType?:       string;
    limit?:           number;
    offset?:          number;
    includeTaxonomy?: boolean;
  } = {}): Promise<SpineAssignmentsResult> {
    const params: Record<string, unknown> = { appId: this.manifest.id };
    if (opts.vault           !== undefined) params['vault']           = opts.vault;
    if (opts.spineType       !== undefined) params['spineType']       = opts.spineType;
    if (opts.limit           !== undefined) params['limit']           = opts.limit;
    if (opts.offset          !== undefined) params['offset']          = opts.offset;
    if (opts.includeTaxonomy !== undefined) params['includeTaxonomy'] = opts.includeTaxonomy;
    return await this._rpc<SpineAssignmentsResult>('sdk.spine.assignments', params);
  }

  // ── The review door (doc 196) ──────────────────────────────────────────────

  /** Opens a review on a video; the host fences the path. */
  async reviewOpen(p: Record<string, unknown>): Promise<{ id: string; version: number; createdAt: number }> {
    return await this._rpc('sdk.review.open', { ...p, appId: this.manifest.id });
  }

  /** Waits for the next answer to one review. A long call: the caller sizes its timeout. */
  async reviewWait(p: Record<string, unknown>, timeoutMs: number): Promise<{ state: string; answer: import('./review-tool.js').Answer; answers?: import('./review-tool.js').Answer[] }> {
    return await this._rpc('sdk.review.wait', { ...p, appId: this.manifest.id }, timeoutMs);
  }

  async reviewGet(id: unknown): Promise<{ id: string; title: string; state: string; version: number; answers: import('./review-tool.js').Answer[] }> {
    return await this._rpc('sdk.review.get', { appId: this.manifest.id, id });
  }

  // ── Voice rendering (SDK v1.6) ──────────────────────────────────────────────

  /** What can speak on this machine, and which reference voices exist. */
  async voiceEngines(): Promise<VoiceEnginesResult> {
    return await this._rpc<VoiceEnginesResult>('sdk.voice.engines', { appId: this.manifest.id });
  }

  /**
   * Start rendering a script to a WAV file. Returns a JOB, never audio — a
   * five-minute script is minutes of synthesis, well past any RPC timeout.
   * Poll with {@link voiceStatus}.
   */
  async voiceSpeak(p: {
    text:          string;
    engine?:       string;
    language?:     string;
    clone?:        string;
    speed?:        number;
    exaggeration?: number;
    title?:        string;
  }): Promise<VoiceJobResult> {
    const params: Record<string, unknown> = { appId: this.manifest.id, text: p.text };
    // Only send what the caller chose: absence means "the host decides", and a
    // value invented here would be indistinguishable from a deliberate one.
    if (p.engine       !== undefined) params['engine']       = p.engine;
    if (p.language     !== undefined) params['language']     = p.language;
    if (p.clone        !== undefined) params['clone']        = p.clone;
    if (p.speed        !== undefined) params['speed']        = p.speed;
    if (p.exaggeration !== undefined) params['exaggeration'] = p.exaggeration;
    if (p.title        !== undefined) params['title']        = p.title;
    return await this._rpc<VoiceJobResult>('sdk.voice.speak', params);
  }

  /** State of one render, or every render this session when no id is given. */
  async voiceStatus(jobId?: string): Promise<VoiceJobResult> {
    const params: Record<string, unknown> = { appId: this.manifest.id };
    if (jobId) params['jobId'] = jobId;
    return await this._rpc<VoiceJobResult>('sdk.voice.status', params);
  }

  /** Ask a render to stop at its next segment boundary. */
  async voiceCancel(jobId: string): Promise<VoiceJobResult> {
    return await this._rpc<VoiceJobResult>('sdk.voice.cancel', { appId: this.manifest.id, jobId });
  }

  /** Start a scene (doc 262): `<|speaker:N|>` lines, each speaker cast to a clone. Returns a scene job. */
  async voiceSceneStart(p: {
    script:    string;
    cast:      Record<string, string>;
    engine?:   string;
    language?: string;
    title?:    string;
  }): Promise<VoiceSceneResult> {
    const params: Record<string, unknown> = { appId: this.manifest.id, script: p.script, cast: p.cast };
    if (p.engine   !== undefined) params['engine']   = p.engine;
    if (p.language !== undefined) params['language'] = p.language;
    if (p.title    !== undefined) params['title']    = p.title;
    return await this._rpc<VoiceSceneResult>('sdk.voice.scene.start', params);
  }

  /** State of one scene, or every scene of the session when no id is given. */
  async voiceSceneStatus(sceneId?: string): Promise<VoiceSceneResult> {
    const params: Record<string, unknown> = { appId: this.manifest.id };
    if (sceneId) params['sceneId'] = sceneId;
    return await this._rpc<VoiceSceneResult>('sdk.voice.scene.status', params);
  }

  /** Say one line of a finished scene again; `text` replaces its words. */
  async voiceSceneRetake(sceneId: string, line: number, text?: string): Promise<VoiceSceneResult> {
    const params: Record<string, unknown> = { appId: this.manifest.id, sceneId, line };
    if (text !== undefined) params['text'] = text;
    return await this._rpc<VoiceSceneResult>('sdk.voice.scene.retake', params);
  }

  /** Ask a scene to stop at its next line boundary. */
  async voiceSceneCancel(sceneId: string): Promise<VoiceSceneResult> {
    return await this._rpc<VoiceSceneResult>('sdk.voice.scene.cancel', { appId: this.manifest.id, sceneId });
  }

  /**
   * Push one absolute local file to the Hermes Telegram home channel.
   * Throws on named refusals (`NO_TELEGRAM`, `TOO_LARGE`, …) — same convention
   * as the other write doors.
   */
  async telegramSendHomeFile(p: { path: string; caption?: string }): Promise<{
    method: string; bytes: number; filename: string;
  }> {
    const params: Record<string, unknown> = { appId: this.manifest.id, path: p.path };
    if (p.caption !== undefined) params['caption'] = p.caption;
    return await this._rpc('sdk.telegram.send', params);
  }

  close(): void {
    this.ws?.close();
    this.ws        = null;
    this.connected = false;
    this.token     = null;
  }
}
