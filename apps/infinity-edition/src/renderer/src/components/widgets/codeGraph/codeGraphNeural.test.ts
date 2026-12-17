// SPDX-License-Identifier: LicenseRef-Mnemosyne-AGPL-3.0-with-engine-permission
// Copyright (c) 2024-2026 Tony Trochet
// GNU AGPL v3 with an additional permission: see LICENSE and LICENSE-EXCEPTION.
// @vitest-environment node
/**
 * codeGraphNeural — the Code graph painted by the neural map's engine
 * (doc 208 §5.12): a colour per group, guessed links dashed, a label on every
 * node shown.
 */
import { describe, expect, it } from 'vitest';
import { drawSynapses, type ProjectedNode } from '../../neural/canvasGraphRenderer';
import { NEURAL_PALETTE_DARK } from '../../neural/neuralGraphPalette';
import { startFromGods } from './codeGraphView';
import {
  LABEL_CHARS,
  drawNodeLabels,
  fitCamera,
  groupColor,
  groupKey,
  hitTest,
  labelText,
  projectNodes,
  toNeural,
} from './codeGraphNeural';

const n = (id: string, community: number | null = 0): CodeGraphNode => ({
  id, label: `${id}()`, file: `src/${id}.ts`, line: 1, community, communityName: null,
  fileType: 'code', isFile: false, external: false, degree: 4,
});

describe('toNeural', () => {
  const state = startFromGods([n('a'), n('b'), n('c', 3)], [
    { source: 'a', target: 'b', relations: ['calls'], confidence: 'EXTRACTED' },
    { source: 'a', target: 'c', relations: ['calls'], confidence: 'INFERRED' },
  ]);

  it('🚨 a link graphify guessed is dashed, a found one is not', () => {
    const { links, nodes } = toNeural(state);
    const num = (id: string) => nodes.find((x) => x.label === `${id}()`)?.id;
    const ab = links.find((x) => x.target === num('b'));
    const ac = links.find((x) => x.target === num('c'));
    expect(ab?.dashed).toBe(false);
    expect(ac?.dashed).toBe(true);
  });

  it('🚨 the engine really draws the guessed one dashed', () => {
    const { nodes, links } = toNeural(state);
    const projected = projectNodes(nodes, { x: 0, y: 0, zoom: 1 }, 400, 300);
    const dashes: number[][] = [];
    const ctx = {
      beginPath() {}, moveTo() {}, lineTo() {}, quadraticCurveTo() {}, stroke() {}, save() {}, restore() {},
      setLineDash(d: number[]) { dashes.push(d); }, lineWidth: 0, strokeStyle: '',
    } as unknown as CanvasRenderingContext2D;
    const map = new Map<number, ProjectedNode>(projected.map((p) => [p.n.id, p]));
    drawSynapses(ctx, links, map, 1, NEURAL_PALETTE_DARK, null, groupColor);
    expect(dashes.filter((d) => d.length > 0).length).toBe(1);
  });

  it('each node keeps its group as the engine\'s spine, and its file', () => {
    const { nodes } = toNeural(state);
    expect(nodes.map((x) => x.spineType)).toEqual(['g:0', 'g:0', 'g:3']);
    expect(nodes[0]?.vaultName).toBe('src/a.ts');
  });
});

describe('groupColor', () => {
  it('two groups, two colours; a group keeps its colour; no group is grey', () => {
    expect(groupColor(groupKey(1))).not.toBe(groupColor(groupKey(2)));
    expect(groupColor(groupKey(7))).toBe(groupColor('g:7'));
    expect(groupColor(groupKey(null))).toBe('#90a4ae');
    expect(groupColor(groupKey(4))).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('labels', () => {
  it('🚨 every shown node gets its label, with « +N » when N neighbours are hidden', () => {
    const texts: string[] = [];
    const ctx = { save() {}, restore() {}, fillText(t: string) { texts.push(t); }, textAlign: '', textBaseline: '', font: '', fillStyle: '' } as unknown as CanvasRenderingContext2D;
    const { nodes } = toNeural(startFromGods([n('a'), n('b'), n('c')], []));
    const projected = projectNodes(nodes, { x: 0, y: 0, zoom: 1 }, 400, 300);
    drawNodeLabels(ctx, projected, new Map([[1, 12]]), '#fff', null);
    expect(texts).toHaveLength(3);
    expect(texts).toContain('a()  +12');
  });

  it('a long name is cut with « … », a zero or unknown count adds nothing', () => {
    expect(labelText('x'.repeat(60), null)).toHaveLength(LABEL_CHARS);
    expect(labelText('f()', 0)).toBe('f()');
  });
});

describe('camera', () => {
  it('fits the shown nodes and finds the one under the pointer', () => {
    const cam = fitCamera({ minX: -100, minY: -50, maxX: 300, maxY: 50 }, 800, 600);
    expect(cam.x).toBe(100);
    expect(cam.y).toBe(0);
    const { nodes } = toNeural(startFromGods([n('a')], []));
    const projected = projectNodes(nodes, { x: 0, y: 0, zoom: 1 }, 400, 300);
    expect(hitTest(projected, 201, 151)?.n.label).toBe('a()');
    expect(hitTest(projected, 10, 10)).toBeNull();
  });
});
