import { describe, expect, it } from 'vitest';
import {
  buildNJ,
  computeTreeLayout,
  findNearestNode,
} from '../../src/core/phylo/index.ts';
import {
  chooseScaleBarLength,
  exportTreeToSvg,
} from '../../src/core/renderer/svgExporter.ts';
import {
  decodeShareableHash,
  encodeShareableHash,
} from '../../src/core/storage/persistence.ts';
import { PHYLIP_7_MAMMAL } from '../../src/data/goldenDatasets.ts';

describe('Tree layout kernel (d3-hierarchy + flatbush) and SVG calibration', () => {
  it('computes rectangular, cladogram, and radial Float64 layouts', () => {
    const tree = buildNJ(PHYLIP_7_MAMMAL, 'raw');

    for (const mode of ['rectangular', 'cladogram', 'radial'] as const) {
      const layout = computeTreeLayout(tree, { mode, width: 800, height: 600 });
      expect(layout.x).toBeInstanceOf(Float64Array);
      expect(layout.y).toBeInstanceOf(Float64Array);
      expect(layout.nodeCount).toBe(tree.nodes.length);

      // Every node is finite and hit-testable via Flatbush
      const leaf = tree.nodes.find((n) => n.name === 'Human')!;
      const lx = layout.x[leaf.id]!;
      const ly = layout.y[leaf.id]!;
      expect(Number.isFinite(lx)).toBe(true);
      expect(Number.isFinite(ly)).toBe(true);
      expect(findNearestNode(layout, lx, ly, 5)).toBe(leaf.id);
    }
  });

  it('exports well-formed SVG with mathematically exact calibrated scale bar', () => {
    const tree = buildNJ(PHYLIP_7_MAMMAL, 'raw');
    const layout = computeTreeLayout(tree, {
      mode: 'rectangular',
      width: 900,
      height: 500,
    });
    const svg = exportTreeToSvg(tree, layout);

    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('Human');
    expect(svg).toContain('Bovine');

    const barUnits = chooseScaleBarLength(layout.maxDepth);
    const expectedPx = barUnits * layout.pixelsPerUnit;
    const match = svg.match(/data-px="([0-9.]+)"/);
    expect(match).not.toBeNull();
    expect(Math.abs(Number.parseFloat(match![1]!) - expectedPx)).toBeLessThan(0.01);
  });

  it('round-trips shareable URL state via lz-string', () => {
    const payload = { method: 'bionj', negMode: 'kuhner-felsenstein', dataset: 'phylip-7-mammal' };
    const encoded = encodeShareableHash(payload);
    expect(encoded.length).toBeGreaterThan(0);
    expect(decodeShareableHash<typeof payload>(encoded)).toEqual(payload);
  });
});
