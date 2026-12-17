// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * useThemeHex — theme colour tokens as `#rrggbb`, kept current.
 *
 * Re-read whenever <html> changes theme (`data-theme`) or Settings ›
 * Appearance writes an override (inline `style`), the same two signals the
 * cartridge token broadcast watches (PluginWidget). One observer per caller,
 * disconnected on unmount (rule 10).
 */
import { useEffect, useState } from 'react';
import { readThemeHex } from './themeColorHex';

/** `tokens` maps a CSS custom property to the hex used when it cannot be read. */
export function useThemeHex<K extends string>(tokens: Record<K, string>): Record<K, string> {
  // The key is the token list itself, so an inline object literal does not
  // re-subscribe on every render.
  const key = JSON.stringify(tokens);
  const read = (): Record<K, string> => {
    const parsed = JSON.parse(key) as Record<K, string>;
    const out = {} as Record<K, string>;
    for (const name of Object.keys(parsed) as K[]) out[name] = readThemeHex(name, parsed[name]);
    return out;
  };
  const [colors, setColors] = useState<Record<K, string>>(read);

  useEffect(() => {
    const update = () => {
      const next = read();
      setColors(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    update();
    if (typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return colors;
}
