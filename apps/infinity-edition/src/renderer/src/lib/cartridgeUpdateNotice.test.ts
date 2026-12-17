// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetNoticeForTests, getCartridgeNotice, isFresh, NOTICE_MAX_AGE_MS, noticeFrom, type CatalogFacts, type RepoFacts } from './cartridgeUpdateNotice';

const AT = Date.parse('2026-10-08T10:00:00.000Z');
const iso = new Date(AT).toISOString();
const catalog = (apps: CatalogFacts['apps'], ok = true): CatalogFacts => ({ at: AT, ok, apps });
const repo = (rows: RepoFacts['rows'], ok = true): RepoFacts => ({ at: AT, ok, rows });

describe('noticeFrom (doc 142 §4.1)', () => {
  it('a store cartridge: newer, current, and critical from criticalSince', () => {
    const me = { id: 'x', version: '1.0.0' };
    expect(noticeFrom(me, catalog({ x: { version: '1.1.0' } }), null)).toEqual({ version: '1.0.0', update: { state: 'newer', latestVersion: '1.1.0', checkedAt: iso } });
    expect(noticeFrom(me, catalog({ x: { version: '1.0.0' } }), null)).toEqual({ version: '1.0.0', update: { state: 'current', checkedAt: iso } });
    expect(noticeFrom(me, catalog({ x: { version: '1.2.0', criticalSince: '1.1.0' } }), null).update).toMatchObject({ state: 'newer', critical: true });
    expect(noticeFrom({ id: 'x', version: '1.1.5' }, catalog({ x: { version: '1.2.0', criticalSince: '1.1.0' } }), null).update).not.toHaveProperty('critical');
  });

  it('a cartridge installed from a repository answers from the repository check', () => {
    const me = { id: 'y', version: '0.2.3' };
    expect(noticeFrom(me, catalog({}), repo({ y: { status: 'update', latestVersion: '0.2.4', installedVersion: '0.2.3' } })).update)
      .toEqual({ state: 'newer', latestVersion: '0.2.4', checkedAt: iso });
    expect(noticeFrom(me, catalog({}), repo({ y: { status: 'current', installedVersion: '0.2.3' } })).update).toEqual({ state: 'current', checkedAt: iso });
  });

  it('unknown is never « up to date »: a failed check, no row, a row about another version', () => {
    const me = { id: 'y', version: '0.2.3' };
    expect(noticeFrom(me, catalog({}, false), repo({}, false)).update).toEqual({ state: 'unknown', reason: 'CHECK_FAILED' });
    expect(noticeFrom(me, catalog({}), repo({})).update).toEqual({ state: 'unknown', reason: 'NOT_CHECKED' });
    expect(noticeFrom(me, catalog({}), repo({ y: { status: 'unknown', reason: 'HTTP_404', installedVersion: '0.2.3' } })).update).toEqual({ state: 'unknown', reason: 'HTTP_404' });
    expect(noticeFrom({ id: 'y', version: '0.2.4' }, catalog({}), repo({ y: { status: 'update', latestVersion: '0.2.4', installedVersion: '0.2.3' } })).update)
      .toEqual({ state: 'unknown', reason: 'STALE_CHECK' });
  });

  it('a dev or linked copy gets its version and no update: nothing updates it', () => {
    expect(noticeFrom({ id: 'z', version: '1.0.0', dev: true }, catalog({ z: { version: '9.0.0' } }), null)).toEqual({ version: '1.0.0' });
    expect(noticeFrom({ id: 'z', version: '1.0.0', linked: true }, null, null)).toEqual({ version: '1.0.0' });
  });

  it('an unverified catalog is no answer about a store cartridge', () => {
    expect(noticeFrom({ id: 'x', version: '1.0.0' }, catalog({ x: { version: '2.0.0' } }, false), null).update?.state).toBe('unknown');
  });
});

describe('isFresh', () => {
  it('one day, and a stamp from the future is not fresh', () => {
    expect(NOTICE_MAX_AGE_MS).toBe(24 * 60 * 60 * 1000);
    expect(isFresh(AT, AT + NOTICE_MAX_AGE_MS - 1)).toBe(true);
    expect(isFresh(AT, AT + NOTICE_MAX_AGE_MS)).toBe(false);
    expect(isFresh(AT + 1000, AT)).toBe(false);
    expect(isFresh(undefined, AT)).toBe(false);
  });
});

describe('getCartridgeNotice: at most once a day from this path', () => {
  let saved: unknown;
  const catalogGet = vi.fn();
  const checkUpdates = vi.fn();
  const getInstalled = vi.fn();

  beforeEach(() => {
    saved = (window as unknown as { mnemo?: unknown }).mnemo;
    localStorage.clear();
    __resetNoticeForTests();
    catalogGet.mockReset().mockResolvedValue({ success: true, data: { apps: [{ id: 'x', version: '2.0.0' }], verified: true, source: 'network', version: '1' } });
    checkUpdates.mockReset().mockResolvedValue({ success: true, data: { checkedAt: iso, results: [{ id: 'y', installedVersion: '0.1.0', gitUrl: 'g', status: 'update', latestVersion: '0.2.0' }] } });
    getInstalled.mockReset().mockResolvedValue({ success: true, plugins: [{ id: 'x', version: '1.0.0' }, { id: 'y', version: '0.1.0' }, { id: 'd', version: '3.0.0', dev: true }] });
    (window as unknown as { mnemo: unknown }).mnemo = { ...(saved as object), catalog: { get: catalogGet }, plugins: { ...((saved as { plugins?: object })?.plugins ?? {}), checkUpdates, getInstalled } };
  });
  afterEach(() => { (window as unknown as { mnemo: unknown }).mnemo = saved; });

  it('a store cartridge asks the catalog once, then the day is remembered across opens', async () => {
    expect((await getCartridgeNotice('x', AT)).update).toMatchObject({ state: 'newer', latestVersion: '2.0.0' });
    expect((await getCartridgeNotice('x', AT + 60_000)).update).toMatchObject({ state: 'newer' });
    expect(catalogGet).toHaveBeenCalledTimes(1);
    expect(checkUpdates).not.toHaveBeenCalled();
  });

  it('a repository cartridge asks the repository check once a day', async () => {
    expect((await getCartridgeNotice('y', AT)).update).toMatchObject({ state: 'newer', latestVersion: '0.2.0' });
    await getCartridgeNotice('y', AT + 60_000);
    expect(checkUpdates).toHaveBeenCalledTimes(1);
  });

  it('a failed attempt counts: unknown, and no second call within the day', async () => {
    catalogGet.mockRejectedValue(new Error('offline'));
    checkUpdates.mockRejectedValue(new Error('offline'));
    expect((await getCartridgeNotice('y', AT)).update?.state).toBe('unknown');
    await getCartridgeNotice('y', AT + 60_000);
    expect(catalogGet).toHaveBeenCalledTimes(1);
    expect(checkUpdates).toHaveBeenCalledTimes(1);
  });

  it('a dev copy asks nothing at all', async () => {
    expect(await getCartridgeNotice('d', AT)).toEqual({ version: '3.0.0' });
    expect(catalogGet).not.toHaveBeenCalled();
    expect(checkUpdates).not.toHaveBeenCalled();
  });

  it('two cartridges opening together share one call', async () => {
    await Promise.all([getCartridgeNotice('y', AT), getCartridgeNotice('y', AT)]);
    expect(catalogGet).toHaveBeenCalledTimes(1);
    expect(checkUpdates).toHaveBeenCalledTimes(1);
  });
});
