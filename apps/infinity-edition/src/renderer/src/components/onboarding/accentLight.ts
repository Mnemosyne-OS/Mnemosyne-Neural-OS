// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * accentLight — the light an accent sends to the assistant (Tony, 29/10): a
 * soft blur of the colour picked leaves its swatch, crosses the screen and
 * opens over the stage. A transient element on <body>, removed when its
 * animation ends; nothing under prefers-reduced-motion, nothing without a stage.
 *
 * @module components/onboarding/accentLight
 */

const FLIGHT_MS = 900;
const BLOOM_MS = 700;

/** Sends the colour's light from `from` to the onboarding stage. */
export function flyAccentLight(from: HTMLElement, color: string): void {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const stage = document.querySelector<HTMLElement>('[data-testid="onboarding-avatar"]');
  if (!stage || typeof from.getBoundingClientRect !== 'function') return;
  const a = from.getBoundingClientRect();
  const b = stage.getBoundingClientRect();
  const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2;
  const x1 = b.left + b.width / 2, y1 = b.top + b.height * 0.44;
  const size = 140;

  const light = document.createElement('div');
  light.setAttribute('aria-hidden', 'true');
  Object.assign(light.style, {
    position: 'fixed', left: `${x0 - size / 2}px`, top: `${y0 - size / 2}px`, width: `${size}px`, height: `${size}px`,
    borderRadius: '50%', pointerEvents: 'none', zIndex: '40', mixBlendMode: 'screen',
    background: `radial-gradient(circle, ${color} 0%, transparent 68%)`, filter: 'blur(14px)', opacity: '0',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(light);

  const dx = x1 - x0, dy = y1 - y0;
  const flight = light.animate([
    { transform: 'translate(0, 0) scale(0.4)', opacity: 0 },
    { transform: `translate(${dx * 0.15}px, ${dy * 0.15 - 30}px) scale(0.9)`, opacity: 0.75, offset: 0.2 },
    { transform: `translate(${dx}px, ${dy}px) scale(1.2)`, opacity: 0.6 },
  ], { duration: FLIGHT_MS, easing: 'cubic-bezier(0.45, 0, 0.2, 1)', fill: 'forwards' });

  flight.onfinish = () => {
    const bloom = light.animate([
      { transform: `translate(${dx}px, ${dy}px) scale(1.2)`, opacity: 0.6 },
      { transform: `translate(${dx}px, ${dy}px) scale(5.5)`, opacity: 0 },
    ], { duration: BLOOM_MS, easing: 'ease-out', fill: 'forwards' });
    bloom.onfinish = () => light.remove();
  };
  flight.oncancel = () => light.remove();
}
