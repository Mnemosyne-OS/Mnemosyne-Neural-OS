// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * externalContext.ts — everything a turn fetches from OUTSIDE the user's memory.
 *
 * Two doors, and they are not the same door:
 *  - a URL the user pasted is an explicit "read this exact page", so it bypasses every
 *    routing heuristic and works even with web search switched off (the reader needs no
 *    key);
 *  - a web search is governed by Auto-mode routing, and may legitimately decide not to
 *    run at all.
 *
 * Both end up in ONE sources panel under the answer, because from the reader's side
 * there is a single question: what did this answer look at besides my memory?
 *
 * Lifted out of ChatWidget: it was ~80 lines of async branching inside a 171-line
 * callback, which is where the "web ran but nothing was shown" class of bug hides.
 *
 * @module chat/externalContext
 */
import type { WebSource } from '../WebSourcesPanel';
import { buildUrlContext, buildWebContext } from './promptBuilders';
import { decideWebSearch } from './webRouting';

/** First absolute http(s) URL in a message — the user's explicit "consult this page". */
export const URL_RE = /https?:\/\/[^\s<>"')]+/i;

/** What the sources panel shows under an answer. */
export interface SourcesPanel {
  query: string;
  originalQuery?: string;
  results: WebSource[];
  error?: string;
  /** Why the web ran, or why it did not — routing must never be a black box. */
  decision?: string;
}

export interface ExternalContext {
  /** Prompt block for a page the user asked to read (leads the context). */
  urlBlock: string;
  /** Prompt block for web search results. */
  webBlock: string;
  /** Merged panel for the UI, or undefined when nothing external was involved. */
  panel?: SourcesPanel;
}

export interface ExternalContextOptions {
  webMode: 'off' | 'auto' | 'on';
  /** The provider has its credential AND the master switch is on. */
  webConfigured: boolean;
  /** The user's own Auto-mode trigger words. */
  triggerWords: string[];
  /** RAG scope for the memory probe, when routing needs it. */
  vaultId?: string;
  queryMode: 'HYBRID' | 'UNIFIED';
  /** Report pipeline phase so the chat shows a real state, not a spinner. */
  onStage: (stage: string) => void;
  /** Toggle the "searching" indicator. */
  onSearching: (busy: boolean) => void;
  t: (key: string) => string;
}

/** Reads the exact page the user pasted. Never throws — a failure is shown, not swallowed. */
async function consultPastedUrl(url: string, t: (k: string) => string): Promise<{ block: string; panel: SourcesPanel }> {
  try {
    const res = await window.mnemo.capability.run('fetch_url', { url });
    if (res?.success && res.data) {
      const { url: fetched, content } = res.data as { url: string; content: string };
      return {
        block: buildUrlContext(fetched, content),
        panel: {
          query: fetched,
          results: [{ title: fetched, url: fetched, snippet: content.slice(0, 180), content, engine: 'fetch_url' }],
          decision: t('chat.urlConsulted').replace('{url}', fetched),
        },
      };
    }
    return {
      block: '',
      panel: { query: url, results: [], error: res?.error ?? 'fetch_url failed', decision: t('chat.urlConsultFailed').replace('{url}', url) },
    };
  } catch (e) {
    return {
      block: '',
      panel: { query: url, results: [], error: e instanceof Error ? e.message : String(e), decision: t('chat.urlConsultFailed').replace('{url}', url) },
    };
  }
}

/** Runs the web pipeline and turns its outcome into a block plus a panel. */
async function runWebSearch(
  question: string,
  decision: string | undefined,
  preparedQuery: string | undefined,
  o: ExternalContextOptions,
): Promise<{ block: string; panel: SourcesPanel }> {
  o.onSearching(true);
  const offProgress = window.mnemo.web.onProgress(({ stage }) => o.onStage(stage));
  try {
    const res = await window.mnemo.web.search(question, preparedQuery);
    if (res?.success && res.data) {
      // Say when the relevance guard threw results away: a shorter source list with no
      // explanation reads as "the engine found little", which is not what happened.
      const note = res.data.dropped > 0 ? o.t('chat.webDropped').replace('{n}', String(res.data.dropped)) : '';
      const merged = [decision, note].filter(Boolean).join(' · ') || undefined;
      return {
        block: res.data.results.length > 0 ? buildWebContext(res.data.query, res.data.results) : '',
        panel: { query: res.data.query, originalQuery: res.data.originalQuery, results: res.data.results, decision: merged },
      };
    }
    return { block: '', panel: { query: question, results: [], error: res?.error ?? 'Web search failed', decision } };
  } catch (e) {
    return { block: '', panel: { query: question, results: [], error: e instanceof Error ? e.message : String(e), decision } };
  } finally {
    offProgress();
    o.onSearching(false);
  }
}

/** Merges the consulted page and the web search into the single panel the reader sees. */
export function mergePanels(url?: SourcesPanel, web?: SourcesPanel): SourcesPanel | undefined {
  if (!url && !web) return undefined;
  return {
    query:         web?.query ?? url?.query ?? '',
    originalQuery: web?.originalQuery,
    results:       [...(url?.results ?? []), ...(web?.results ?? [])],
    error:         web?.error ?? url?.error,
    decision:      [url?.decision, web?.decision].filter(Boolean).join(' · ') || undefined,
  };
}

/**
 * Gathers whatever this turn should look at outside the user's memory.
 *
 * @param question - The user's message (model-facing text)
 * @param o - Chat state and the callbacks that surface progress
 * @returns Prompt blocks and the merged sources panel
 */
export async function gatherExternalContext(question: string, o: ExternalContextOptions): Promise<ExternalContext> {
  let urlBlock = '';
  let urlPanel: SourcesPanel | undefined;

  const pastedUrl = question.match(URL_RE)?.[0];
  if (pastedUrl) {
    o.onStage('web_reading');
    const consulted = await consultPastedUrl(pastedUrl, o.t);
    urlBlock = consulted.block;
    urlPanel = consulted.panel;
  }

  let webBlock = '';
  let webPanel: SourcesPanel | undefined;

  if (o.webMode !== 'off' && o.webConfigured) {
    let doWeb = o.webMode === 'on';
    let decision: string | undefined;
    let preparedQuery: string | undefined;

    if (o.webMode === 'auto') {
      const routed = await decideWebSearch(question, o.triggerWords, {
        triage: async q => (await window.mnemo.web.triage(q))?.data ?? null,
        probe:  async q => (await window.mnemo.memory.probe({ query: q, vaultId: o.vaultId, queryMode: o.queryMode }))?.data ?? null,
        t: o.t,
      });
      doWeb = routed.doWeb;
      decision = routed.decision;
      preparedQuery = routed.preparedQuery;
    }

    if (doWeb) {
      const searched = await runWebSearch(question, decision, preparedQuery, o);
      webBlock = searched.block;
      webPanel = searched.panel;
    } else {
      // Auto decided memory is enough — the decision is still shown, so a skipped
      // search never looks like a broken one.
      webPanel = { query: question, results: [], decision };
    }
  }

  return { urlBlock, webBlock, panel: mergePanels(urlPanel, webPanel) };
}
