// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * The origin a cartridge runs under is decided here, and getting it wrong
 * is invisible: the cartridge boots fine, on an empty localStorage, and
 * tells its user to start over. These cases are the ones that bit.
 */
import { describe, expect, it, vi, afterEach } from 'vitest';
import { cartridgeEntrypointUrl, servedEntrypointUrl } from './cartridgeUrl';
import { cartridgeOrigin } from '../../../shared/plugins/cartridgeOrigin';

const ID = '@mnemosyne-plugins/pheme';

afterEach(() => { vi.restoreAllMocks(); });

describe('cartridgeEntrypointUrl', () => {
  it('keeps a dev-server entrypoint as-is — that origin owns the cartridge storage', () => {
    const url = cartridgeEntrypointUrl(ID, { entrypoints: { renderer: 'http://localhost:5206/index.html' } }, '?widget=main');
    expect(url).toBe('http://localhost:5206/index.html?widget=main');
  });

  it('serves a relative entrypoint over the plugin protocol', () => {
    const url = cartridgeEntrypointUrl(ID, { entrypoints: { renderer: 'index.html' } }, '?theme=dark');
    expect(url).toBe(`${cartridgeOrigin(ID)}/index.html?theme=dark`);
  });

  it('strips a leading slash instead of doubling it', () => {
    expect(cartridgeEntrypointUrl(ID, { entrypoints: { renderer: '/sub/index.html' } }))
      .toBe(`${cartridgeOrigin(ID)}/sub/index.html`);
  });

  it('WARNS when the manifest carries no entrypoint — a fabricated manifest must be loud', () => {
    // The dock once launched cartridges with a manifest built from the dock
    // label. No entrypoints → the packaged copy under another origin → the
    // user's profile "disappeared". Silence is what made it expensive.
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const url = cartridgeEntrypointUrl(ID, { displayName: 'Pheme' } as never, '?widget=main');

    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain('entrypoints.renderer');
    expect(url).toBe(`${cartridgeOrigin(ID)}/index.html?widget=main`);
  });

  it('warns on a missing manifest too, rather than throwing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(cartridgeEntrypointUrl(ID, undefined)).toBe(`${cartridgeOrigin(ID)}/index.html`);
    expect(warn).toHaveBeenCalledOnce();
  });

  it('says nothing when the manifest is complete', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    cartridgeEntrypointUrl(ID, { entrypoints: { renderer: 'https://cdn.example/app.html' } });
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('servedEntrypointUrl', () => {
  it('a served store install loads from its own server, with the host query kept', () => {
    const fromStatic = `${cartridgeOrigin(ID)}/index.html?widget=main&lang=fr`;
    expect(servedEntrypointUrl(fromStatic, 'http://localhost:6100/index.html'))
      .toBe('http://localhost:6100/index.html?widget=main&lang=fr');
  });

  it('without a served URL the static one is returned as is', () => {
    const fromStatic = `${cartridgeOrigin(ID)}/index.html?widget=main`;
    expect(servedEntrypointUrl(fromStatic, null)).toBe(fromStatic);
    expect(servedEntrypointUrl(fromStatic, undefined)).toBe(fromStatic);
  });

  it('an unreadable served URL keeps the static files and says so', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fromStatic = `${cartridgeOrigin(ID)}/index.html`;
    expect(servedEntrypointUrl(fromStatic, 'not a url')).toBe(fromStatic);
    expect(warn).toHaveBeenCalledOnce();
  });
});
