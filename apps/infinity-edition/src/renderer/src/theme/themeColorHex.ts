// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * themeColorHex — a theme colour as the `#rrggbb` a canvas or a hex-alpha
 * concatenation needs.
 *
 * The voice orb paints its light on a canvas and derives alpha variants by
 * appending two hex digits (`${color}55`), so it cannot take `var(--accent)`.
 * The themes write their roles in every form CSS allows (`#7c4dff`,
 * `rgba(140, 190, 255, 0.85)`, `color-mix(...)`), so the colour is resolved
 * by the browser first and only parsed here. Alpha is dropped: the callers add
 * their own.
 */

const clamp255 = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
const hex2 = (v: number) => clamp255(v).toString(16).padStart(2, '0');

/**
 * Parses a resolved CSS colour into `#rrggbb`, or returns null when the text is
 * not a colour this can read. Accepts `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`,
 * `rgb()` / `rgba()` (comma or space syntax) and `color(srgb r g b / a)`.
 */
export function cssColorToHex(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (!v) return null;

  const hex = /^#([0-9a-f]{3,8})$/.exec(v);
  if (hex?.[1]) {
    const h = hex[1];
    if (h.length === 3 || h.length === 4) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
    if (h.length === 6 || h.length === 8) return `#${h.slice(0, 6)}`;
    return null;
  }

  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(v);
  if (rgb) return `#${hex2(Number(rgb[1]))}${hex2(Number(rgb[2]))}${hex2(Number(rgb[3]))}`;

  const srgb = /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/.exec(v);
  if (srgb) return `#${hex2(Number(srgb[1]) * 255)}${hex2(Number(srgb[2]) * 255)}${hex2(Number(srgb[3]) * 255)}`;

  return null;
}

/**
 * The painted theme's value of a colour token, as `#rrggbb`. A value the parser
 * cannot read directly (a `color-mix`, a named colour) is resolved through a
 * probe element's computed `color`. `fallback` is returned outside a DOM or
 * when the token is not set.
 */
export function readThemeHex(token: string, fallback: string): string {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return fallback;
  const root = document.documentElement;
  const raw = getComputedStyle(root).getPropertyValue(token).trim();
  if (!raw) return fallback;
  const direct = cssColorToHex(raw);
  if (direct) return direct;
  const probe = document.createElement('span');
  probe.style.display = 'none';
  probe.style.color = `var(${token})`;
  root.appendChild(probe);
  try {
    return cssColorToHex(getComputedStyle(probe).color) ?? fallback;
  } finally {
    probe.remove();
  }
}
