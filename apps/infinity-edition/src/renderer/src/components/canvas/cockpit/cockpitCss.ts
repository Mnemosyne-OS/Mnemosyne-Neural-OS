// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * cockpitCss — the cockpit's two animations: a card asking for the eye, and a
 * card just FOUND by the finished-cards dock (a ring that plays once, so the
 * eye lands on the right box after the camera trip).
 *
 * Injected once per mounted layer (HUD, plane), never per card — a board with
 * eight cards would otherwise carry eight identical style tags (the To-do
 * layer's lesson). Motion off under prefers-reduced-motion: the border colour
 * and the state pill still say "waiting for you"; only the pulse goes.
 */
export const COCKPIT_CSS = `
@keyframes cockpitAttention {
  0%, 100% { box-shadow: var(--shadow-widget); }
  50%      { box-shadow: 0 0 0 6px var(--accent-warning-border, rgba(255, 176, 32, 0.22)), var(--shadow-widget); }
}
.cockpit-attention { animation: cockpitAttention 1.6s ease-in-out infinite; }
@keyframes cockpitFound {
  0%, 100% { box-shadow: 0 0 0 0 transparent; }
  25%, 60% { box-shadow: 0 0 0 4px var(--accent-info), 0 0 24px 6px var(--accent-info-border); }
}
.cockpit-found { animation: cockpitFound 1.6s ease-in-out 1; border-radius: 10px; }
@keyframes cockpitRetire {
  0%   { transform: none; opacity: 1; filter: none; box-shadow: var(--shadow-widget); }
  35%  { transform: scale(1.04); opacity: 1; box-shadow: 0 0 0 3px var(--accent-success-text), 0 0 28px 8px var(--accent-success-border); }
  100% { transform: translateY(-28px) scale(0.55); opacity: 0; filter: blur(3px); box-shadow: 0 0 0 0 transparent; }
}
.cockpit-retiring { animation: cockpitRetire 650ms cubic-bezier(0.4, 0, 0.2, 1) forwards; pointer-events: none; }
@media (prefers-reduced-motion: reduce) {
  .cockpit-attention { animation: none; }
  .cockpit-found { animation: none; box-shadow: 0 0 0 3px var(--accent-info); }
  .cockpit-retiring { animation: none; opacity: 0.4; }
}
`;
