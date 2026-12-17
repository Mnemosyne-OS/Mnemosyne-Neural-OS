// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
import * as THREE from 'three';

/**
 * Represents a single node in the neural cognitive graph.
 */
export interface GraphNode {
  /** The node's id on the map, unique across vaults (main's `graphIdOf`). */
  id: number;
  /**
   * The chronicle's own id in its vault. Absent only in hand-built test nodes;
   * anything that reads the chronicle goes through `chronicleRef`.
   */
  chronicleId?: number;
  /** The human-readable label associated with this node */
  label: string;
  /** The type/category of spine class for classification styling */
  spineType: string;
  /** The vector dimensions indicating local, cloud, dual or no vector space */
  vectorDim: 'local' | 'cloud' | 'dual' | 'none';
  /** The unique identifier of the source vault this node resides in */
  vaultId: string;
  /** The user-friendly name of the source vault */
  vaultName: string;
  /** The number of active connections (degree) this node has */
  degree: number;
  /**
   * How long this memory's text is, in characters — 🎭 ABSENT when main could
   * not read it, which is not the same as a memory of length zero. The atlas's
   * size filter keeps what it could not measure.
   */
  chars?: number;
  /** Current X coordinate in the force simulation coordinate space */
  x: number;
  /** Current Y coordinate in the force simulation coordinate space */
  y: number;
  /** Current Z coordinate in the force simulation coordinate space */
  z: number;
  /** Canonical initial X position (Enneper / topology seed — reset target) */
  initX?: number;
  /** Canonical initial Y position */
  initY?: number;
  /** Canonical initial Z position */
  initZ?: number;
  /** Velocity along the X axis */
  vx: number;
  /** Velocity along the Y axis */
  vy: number;
  /** Velocity along the Z axis */
  vz: number;
}

/**
 * Represents a synaptic connection between two nodes in the neural graph.
 */
export interface GraphLink {
  /** The ID of the source node */
  source: number;
  /** The ID of the target node */
  target: number;
  /** The strength or relevance weight of the connection [0.0 - 1.0] */
  weight: number;
  /** The offset parameter used to animate data comet flows along the link path */
  flowOffset: number;
  /** Flag indicating if this synapse connects nodes from different vaults */
  interVault: boolean;
  /**
   * Drawn dashed in its own colour, like a link between two vaults. The Code
   * graph window (doc 208 §5.12) sets it on a link graphify GUESSED (INFERRED,
   * AMBIGUOUS): found and guessed must not look the same. Absent = solid.
   */
  dashed?: boolean;
}

/**
 * Represents a particle spawned during node click interactions in the 2D Canvas graph.
 */
export interface SparkParticle {
  /** Current X coordinate on the canvas */
  x: number;
  /** Current Y coordinate on the canvas */
  y: number;
  /** Velocity vector along the X axis */
  vx: number;
  /** Velocity vector along the Y axis */
  vy: number;
  /** CSS or hex color representation of the particle */
  color: string;
  /** Current opacity decay value [0.0 - 1.0] */
  alpha: number;
  /** Particle size in pixels */
  size: number;
}

/**
 * Extends the Three.js Mesh class to attach custom velocity and decay metadata for 3D sparks.
 */
export interface SparkMesh extends THREE.Mesh {
  /** Spark velocity and transparency decay parameters */
  userData: {
    /** Velocity vector along the X axis */
    vx: number;
    /** Velocity vector along the Y axis */
    vy: number;
    /** Velocity vector along the Z axis */
    vz: number;
    /** Current opacity value of the spark */
    alpha: number;
  };
}

// ── The HUD's vault readout, bounded ────────────────────────────────────────
//
// `meta.vaults` is every vault the topology came back with, and the HUD stacked
// all of them as one name per line down the left edge. At 43 vaults that is a
// column running most of the height of the map; there is no number at which it
// stops. It is a READOUT, not a filter (the HUD has `pointerEvents: none`, and
// hiding a vault happens in the legend's VAULTS lens), so capping it cannot put
// a filter out of sight — it can only drop names, which is why the remainder is
// counted rather than trimmed away.

/** How many vault names the HUD lists before it starts counting instead. */
export const HUD_VAULT_NAMES_MAX = 6;

export interface HudVaultReadout {
  /** The names to print, in the order the topology gave them. */
  names: string[];
  /** How many more there are. 0 when everything is printed. */
  more: number;
}

/**
 * Splits the vault names into the ones the HUD prints and a count of the rest.
 *
 * ⚠️ No reordering: the readout says which vaults are in the figure, and
 * ranking them would need a size the topology does not hand over. Cutting from
 * the end of the given order is at least a stable answer.
 *
 * @param vaults - Vault display names from the topology
 * @param max - How many to print
 * @returns The printed names and the remainder
 */
export function hudVaultReadout(
  vaults: ReadonlyArray<string> | undefined,
  max: number = HUD_VAULT_NAMES_MAX,
): HudVaultReadout {
  const room = Math.max(0, Math.floor(max));
  if (!vaults || vaults.length === 0) return { names: [], more: 0 };
  return { names: vaults.slice(0, room), more: Math.max(0, vaults.length - room) };
}
