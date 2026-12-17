// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
/**
 * hostCapabilities.ts — what THIS build of the host can actually do.
 *
 * A cartridge ships through MnemoHub and the OS ships through an installer, so
 * the two move at different speeds: a cartridge published today lands on hosts
 * that are months old, and macOS builds are unsigned, which means those users
 * cannot apply an update at all (doc 91). A cartridge therefore has to be able
 * to ASK rather than assume.
 *
 * Without this list it would have to guess from a version number, which is
 * fragile and goes stale; worse, the usual outcome of guessing wrong is an
 * empty dashboard, and an empty dashboard is indistinguishable from a broken
 * one (doc 93's lesson: a swallowed read failure looks exactly like an empty
 * folder). With it, a cartridge can say "your OS cannot talk to the local
 * network yet, update it" instead of rendering nothing.
 *
 * ## The rule for editing this file
 *
 * Declare a capability ONLY once the host can really do it. A capability that
 * is announced but absent is worse than one that is missing: the cartridge
 * stops offering its own explanation and fails somewhere further in, where
 * nothing is left to say why. `hostCapabilities.test.ts` holds the watch modes
 * to the extractor's real union so that half of the list cannot drift.
 *
 * @module hooks/pluginBridge/hostCapabilities
 */
/**
 * Capability tokens, `area.thing`. Additive forever: a token that has ever
 * shipped keeps its meaning, because cartridges in the wild test for it.
 */
export const HOST_CAPABILITIES: readonly string[] = [
  /** Background watch survives the widget's window being closed (doc 72). */
  'watch.background',
  /**
   * The watch can carry a READING, not only an arrival (doc 94 §11) — the
   * `value` extractor mode. Without it a sensor cartridge cannot see a
   * temperature move, because the entity id never changes.
   */
  'watch.value',
  /**
   * The host can READ a device on the user's own network (doc 94 §11), behind
   * the `net:lan` permission and a per-host grant the human gives at first use.
   * A cartridge that finds this absent should say so rather than render an
   * empty dashboard: on an older host the door does not exist yet.
   */
  'net.lan',
  /**
   * The host can READ a public HTTPS server the person named (doc 288 §9),
   * behind the `net:servers` permission and the same per-host grant as
   * `net.lan`. The cartridge's frame itself reaches no server.
   */
  'net.servers',
  /**
   * The host can open a series for the phone's camera (doc 176): a page on the
   * PC's own network, reached by a QR code, the photos in a working folder,
   * then placed in a vault or a folder. Behind the `phone:capture` permission.
   */
  'phone.photos',
] as const;

/** Does this build declare the capability? */
export function hostSupports(capability: string): boolean {
  return HOST_CAPABILITIES.includes(capability);
}
