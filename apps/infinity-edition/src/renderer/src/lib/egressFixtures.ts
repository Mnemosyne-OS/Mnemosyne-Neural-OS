// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * egressFixtures — journal lines and one screen read, for the tests of the
 * network journal's screen (doc 284 §12.4). Shapes as main writes them.
 *
 * @module lib/egressFixtures
 */
import type { EgressHost, EgressLine, EgressScreenData } from './egressView';

/** One journal line: a declared cloud request that got its answer. */
export function egressLine(over: Partial<EgressLine> = {}): EgressLine {
  return {
    at: '2026-12-07T10:00:00.000Z', via: 'fetch', thread: 'main', method: 'POST', scheme: 'https',
    host: 'api.openai.com', port: 443, path: '/v1/chat/completions', queryNames: [], reason: 'llm.cloud',
    caller: null, sentBytes: 1200, receivedBytes: 5400, status: 200, error: null, bodySha256: null, bodyKind: 'text',
    redirected: false, finalHost: null, ms: 320, partial: false,
    ...over,
  };
}

/** One host row, as `egressReport` summarizes the lines of a host. */
export function egressHost(over: Partial<EgressHost> = {}): EgressHost {
  return {
    host: 'unknown.example.net', count: 3, firstAt: '2026-12-07T09:00:00.000Z', lastAt: '2026-12-07T10:00:00.000Z',
    methods: ['GET'], sentBytes: 0, receivedBytes: 900, callers: [], paths: ['/a'], via: ['fetch'], origins: [],
    ...over,
  };
}

/** One read of the screen. With no argument: an empty journal, no port, no read by an agent. */
export function egressScreen(over: {
  entries?: EgressLine[];
  overview?: Partial<EgressScreenData['overview']>;
  listening?: EgressScreenData['listening'];
  agentReads?: EgressScreenData['agentReads'];
  keptBodies?: string[];
} = {}): EgressScreenData {
  const entries = over.entries ?? [];
  return {
    overview: {
      ok: true, since: '2026-12-07T09:00:00.000Z', until: '2026-12-07T10:00:00.000Z', total: entries.length,
      undeclared: [], founderOnly: [], personChosen: [], blocked: [], byReason: {}, truncated: false, entries, skipped: 0,
      ...over.overview,
    },
    listening: over.listening ?? { known: true, ports: [] },
    agentReads: over.agentReads ?? { known: true, reads: [], skipped: 0, total: 0 },
    keptBodies: over.keptBodies ?? [],
  };
}
