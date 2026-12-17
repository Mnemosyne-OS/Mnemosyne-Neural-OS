// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * neuralPhysics — the force-directed step, pinned to the exact numbers it
 * produced before the attraction pass was reorganised.
 *
 * `calculateAttractionForces` used to scan the WHOLE link array once per node,
 * so the step cost O(nodes x links) every frame — the same shape as the
 * `nodes.indexOf(n)` scan already removed from the drift section, one level
 * further out. An adjacency index built once per step gives each node only its
 * own links, for O(links).
 *
 * A performance change to a simulation is only safe if the simulation does not
 * move, and for accumulated floating point that means bit-identical, not close:
 * the ORDER the additions happen in is part of the answer. So these values are
 * not hand-derived. They were captured from the implementation as it stood
 * before the change and checked against it directly, at full IEEE-754
 * precision, across the three grouping modes — each takes a different branch
 * through the force multipliers.
 *
 * 🪤 The first version of this file compared at ten decimals and was NOT
 * sensitive enough: reversing the order of every adjacency bucket, which is
 * exactly the mistake the index makes possible, still passed. Reordering moves
 * about one unit in the last place, roughly 1e-14 on values of this size, and
 * a rounded rendering hides it. `toExponential(20)` does not.
 */
import { describe, it, expect } from 'vitest';
import { computePhysicsStep } from './neuralPhysics';
import type { GraphNode, GraphLink } from './neuralTypes';

function node(
  id: number, x: number, y: number, z: number,
  spineType: string, vaultId: string, degree: number,
): GraphNode {
  return {
    id, label: `n${id}`, spineType, vectorDim: 'local',
    vaultId, vaultName: vaultId, degree, x, y, z, vx: 0, vy: 0, vz: 0,
  };
}

/**
 * Seven nodes over twelve links, three spine types, three vaults.
 *
 * Node 1 carries five links so its bucket is long enough for summation order to
 * show. The self-link (5 -> 5) is deliberate: the old loop matched it on its
 * `source` branch and resolved `other` to the node itself. Measured, filing it
 * under both endpoints changes nothing at all — its displacement term is
 * exactly zero — so the guard in `buildAdjacency` saves an iteration and says
 * what it means, it does not protect the result.
 */
function graph(): { nodes: GraphNode[]; links: GraphLink[]; nodeMap: Map<number, GraphNode> } {
  const nodes = [
    node(1, 10, -20, 5, 'NOTE', 'A', 3),
    node(2, -30, 40, -10, 'CODE', 'A', 2),
    node(3, 55, 12, 0, 'NOTE', 'B', 4),
    node(4, -12, -48, 20, 'IDEA', 'B', 1),
    node(5, 3, 3, -3, 'CODE', 'C', 2),
    node(6, 77, -3, 9, 'NOTE', 'C', 5),
    node(7, -66, 21, -17, 'IDEA', 'A', 6),
  ];
  const links: GraphLink[] = [
    { source: 1, target: 2, weight: 0.8, flowOffset: 0, interVault: false },
    { source: 2, target: 3, weight: 0.5, flowOffset: 0, interVault: true },
    { source: 3, target: 4, weight: 1.0, flowOffset: 0, interVault: false },
    { source: 1, target: 3, weight: 0.3, flowOffset: 0, interVault: true },
    { source: 4, target: 5, weight: 0.6, flowOffset: 0, interVault: true },
    { source: 5, target: 5, weight: 0.9, flowOffset: 0, interVault: false },
    { source: 6, target: 1, weight: 0.17, flowOffset: 0, interVault: true },
    { source: 7, target: 1, weight: 0.93, flowOffset: 0, interVault: false },
    { source: 1, target: 4, weight: 0.41, flowOffset: 0, interVault: true },
    { source: 1, target: 5, weight: 0.07, flowOffset: 0, interVault: false },
    { source: 6, target: 7, weight: 0.55, flowOffset: 0, interVault: true },
    { source: 7, target: 3, weight: 0.29, flowOffset: 0, interVault: false },
  ];
  return { nodes, links, nodeMap: new Map(nodes.map(n => [n.id, n])) };
}

/** Five steps, then every node's full state at full precision. */
function runFiveSteps(groupByType: boolean, groupByVault: boolean): string {
  const { nodes, links, nodeMap } = graph();
  for (let frame = 0; frame < 5; frame++) {
    computePhysicsStep({
      nodes, links, nodeMap, groupByType, groupByVault,
      width: 800, height: 600, alpha: 0.9, frame,
    });
  }
  return nodes
    .map(n => [n.x, n.y, n.z, n.vx, n.vy, n.vz].map(v => v.toExponential(20)).join(','))
    .join(' | ');
}

const GOLD_UNGROUPED = [
  '1.77254156711105999022e+1,-2.00534692730707284625e+1,9.47489015747882774576e+1,3.63698931007007209004e+0,1.29818418482361996880e+0,1.29118801968209258035e+1',
  '1.48779828568281757839e+0,4.11665563914546908109e+1,1.11556878667197825195e+1,5.51262148587720002268e+0,2.22251648879265850667e+0,2.85791720362398615762e+0',
  '1.75486619957120986157e+1,1.73727435292839658132e+1,5.65923571833324743352e+1,-3.75528792450687642912e+0,9.13919468241229826511e-1,7.12429282773777039495e+0',
  '-9.46546015066114954095e+0,-3.44992074424532830790e+1,-5.46430100404422560700e+1,-1.03955768568889639347e+0,1.61282416241427739578e+0,-9.56335255763653968586e+0',
  '-1.89797212410216040723e+1,-2.48996478343701177494e+0,-2.71527041321528486151e+2,-6.30759528383386669503e+0,-3.02913896087247414002e+0,-2.97900513396780830533e+1',
  '6.81431262627739045001e+1,-5.06257290093350320603e+0,-4.48456696822265641345e+1,-2.33200680491357470459e+0,-2.06529367108814337906e-1,-6.30136081929230496002e+0',
  '-4.65990363903017694724e+1,1.06613571623014955492e+1,-3.49767611278826251464e+1,3.36883266076701337610e+0,-1.67085799786570965431e+0,-1.83341742892728731817e+0',
].join(' | ');

const GOLD_BY_TYPE = [
  '1.00000000000000000000e+2,2.55644568358155410692e-1,8.71362621335946840873e+1,1.80000000000000000000e+1,2.90659935996969132077e+0,1.10150953677931759955e+1',
  '-7.69698612745504391341e+1,1.27365863859084029741e+2,-1.02547522623013620091e+2,-5.44665820981610515616e+0,1.53658638590840332938e+1,-1.60671366004488156420e+1',
  '1.41997937254958969788e+2,-1.29266086585408546128e+0,4.58596837514360657906e+1,1.49979372549589644592e+1,-1.79319694303008603242e+0,4.16070782688013096617e+0',
  '-7.68385307308358704859e+1,-1.30627963366462438444e+2,-1.98352316912026651607e+1,-7.11101983849280827599e+0,-1.22839021829148542508e+1,-4.64792063281625900117e+0',
  '-7.77715702973976021894e+1,9.30000000000000000000e+1,-1.29306695538130478340e+0,-1.16154290691710926353e+1,1.80000000000000000000e+1,4.27541648143166086449e-1',
  '1.63322917049651493926e+2,-1.10213811534922125901e+1,-9.30934677955902003532e+1,1.45041561400190417430e+1,-8.80587521818815943675e-1,-1.17964706990245957741e+1',
  '-8.30167700859591661811e+1,-6.90000000000000000000e+1,-3.98976025217965002412e+1,-1.01519500629192949148e+0,-1.80000000000000000000e+1,-2.39991185901624248800e+0',
].join(' | ');

const GOLD_BY_VAULT = [
  '1.00000000000000000000e+2,4.08543433920027077022e+0,8.02634372451101540946e+1,1.80000000000000000000e+1,2.71042174396114043944e+0,9.03816744660448101456e+0',
  '6.00000000000000000000e+1,2.09791525819233370953e+0,-1.10643631729866640967e+2,1.80000000000000000000e+1,-4.46885974559031406983e+0,-3.00818383520833236844e+1',
  '-3.50000000000000000000e+1,1.02000000000000000000e+2,5.90671631885161758646e+1,-1.80000000000000000000e+1,1.80000000000000000000e+1,7.14545109606779238476e+0',
  '-8.72557403443525174680e+1,4.20000000000000000000e+1,-1.35977043909985617631e+1,-9.86087389722219853638e+0,1.80000000000000000000e+1,-3.09200861938851634392e+0',
  '-8.19535659443094175458e+1,-8.70000000000000000000e+1,1.20271269851994162536e+2,-1.36817399849552057134e+1,-1.80000000000000000000e+1,1.33641180727566464270e+1',
  '-1.30000000000000000000e+1,-9.30000000000000000000e+1,-5.61875700926293859538e+1,-1.80000000000000000000e+1,-1.80000000000000000000e+1,-8.77744308839025855207e+0',
  '2.40000000000000000000e+1,2.99315813574522504581e+0,-3.82586565901208572882e+1,1.80000000000000000000e+1,-3.07818619202015852920e+0,-2.96442483684455915238e+0',
].join(' | ');


describe('computePhysicsStep is unchanged by how attraction is gathered', () => {
  it('matches the captured layout with no grouping', () => {
    expect(runFiveSteps(false, false)).toBe(GOLD_UNGROUPED);
  });

  it('matches the captured layout when grouping by spine type', () => {
    expect(runFiveSteps(true, false)).toBe(GOLD_BY_TYPE);
  });

  it('matches the captured layout when grouping by vault', () => {
    expect(runFiveSteps(false, true)).toBe(GOLD_BY_VAULT);
  });

  it('gives the same answer twice — the step keeps no state of its own', () => {
    expect(runFiveSteps(false, false)).toBe(runFiveSteps(false, false));
  });

  it('leaves a node with no links to repulsion and gravity alone', () => {
    // An isolated node must be reached by no link's attraction. Under an
    // adjacency index that is the empty-bucket case, and it is the one a
    // careless fallback would silently turn back into "every link".
    const lonely = node(9, 120, 0, 0, 'NOTE', 'Z', 0);
    const { nodes, links, nodeMap } = graph();
    nodes.push(lonely);
    nodeMap.set(9, lonely);

    computePhysicsStep({
      nodes, links, nodeMap, groupByType: false, groupByVault: false,
      width: 800, height: 600, alpha: 0.9, frame: 0,
    });

    // Far out on +x with the cluster near the origin: repulsion pushes it
    // further out, and nothing pulls it toward a link partner.
    expect(lonely.x).toBeGreaterThan(120);
  });
});
