import { describe, expect, it } from 'vitest';
import {
  applyCollapsedClades,
  buildNJ,
  buildUPGMA,
  compareTrees,
  computeTreeLayout,
  computeUnrootedEqualDaylightLayout,
  findMidpointRoot,
  findNearestNode,
  ladderizeTree,
  parseNewick,
  rerootAtMidpoint,
  rerootAtOutgroup,
  type PhyloNode,
  type PhyloTree,
} from '../../src/core/phylo/index.ts';
import {
  chooseScaleBarLength,
  exportTreeToSvg,
} from '../../src/core/renderer/svgExporter.ts';
import {
  FOUR_TAXON_RATE_HET,
  GREAT_APE_5_PRIMATE,
  PHYLIP_7_MAMMAL,
  STUDIER_KEPPLER_5_TAXON,
} from '../../src/data/goldenDatasets.ts';

/**
 * Computes all pairwise leaf-to-leaf path distances in Float64 directly from the tree graph.
 */
function computePairwiseTipDistances(tree: PhyloTree): Map<string, number> {
  const nodeMap = new Map<number, PhyloNode>();
  const adj = new Map<number, Array<{ to: number; w: number }>>();
  for (const node of tree.nodes) {
    nodeMap.set(node.id, node);
    adj.set(node.id, []);
  }
  for (const node of tree.nodes) {
    if (node.parent !== null && nodeMap.has(node.parent)) {
      adj.get(node.id)!.push({ to: node.parent, w: node.length });
      adj.get(node.parent)!.push({ to: node.id, w: node.length });
    }
  }

  const leaves = tree.nodes.filter((n) => n.children.length === 0 && n.name);
  const result = new Map<string, number>();

  for (let i = 0; i < leaves.length; i++) {
    const start = leaves[i]!;
    const dist = new Map<number, number>([[start.id, 0]]);
    const stack: Array<{ id: number; parent: number }> = [{ id: start.id, parent: -1 }];
    while (stack.length > 0) {
      const { id, parent } = stack.pop()!;
      const curD = dist.get(id)!;
      for (const edge of adj.get(id) ?? []) {
        if (edge.to === parent) continue;
        dist.set(edge.to, curD + edge.w);
        stack.push({ id: edge.to, parent: id });
      }
    }
    for (let j = i + 1; j < leaves.length; j++) {
      const other = leaves[j]!;
      const key =
        start.name! < other.name!
          ? `${start.name!}|${other.name!}`
          : `${other.name!}|${start.name!}`;
      result.set(key, dist.get(other.id)!);
    }
  }

  return result;
}

/**
 * Extracts canonical undirected bipartition -> support value map using BigInt taxon bitsets.
 */
function extractSupportByCanonicalSplit(
  tree: PhyloTree,
  taxaOrder: readonly string[],
): Map<bigint, number> {
  const taxonIndex = new Map<string, number>();
  for (let i = 0; i < taxaOrder.length; i++) {
    taxonIndex.set(taxaOrder[i]!, i);
  }
  const fullMask = (1n << BigInt(taxaOrder.length)) - 1n;
  const nodeMap = new Map<number, PhyloNode>();
  for (const node of tree.nodes) {
    nodeMap.set(node.id, node);
  }

  const supports = new Map<bigint, number>();
  const dfs = (id: number): bigint => {
    const node = nodeMap.get(id)!;
    if (node.children.length === 0) {
      const idx = node.name !== undefined ? taxonIndex.get(node.name) : undefined;
      return idx !== undefined ? 1n << BigInt(idx) : 0n;
    }
    let mask = 0n;
    for (const cid of node.children) {
      mask |= dfs(cid);
    }
    if (id !== tree.rootId && node.support !== undefined) {
      const compMask = fullMask ^ mask;
      const isTrivial =
        mask === 0n ||
        compMask === 0n ||
        (mask & (mask - 1n)) === 0n ||
        (compMask & (compMask - 1n)) === 0n;
      if (!isTrivial) {
        const canonical = (mask & 1n) !== 0n ? mask : compMask;
        if (supports.has(canonical)) {
          throw new Error(`Duplicate support emitted for canonical split ${canonical.toString(2)}`);
        }
        supports.set(canonical, node.support);
      }
    }
    return mask;
  };

  dfs(tree.rootId);
  return supports;
}

function maxDownwardLeafDistance(tree: PhyloTree, startId: number): number {
  const nodeMap = new Map<number, PhyloNode>();
  for (const node of tree.nodes) nodeMap.set(node.id, node);
  const dfs = (id: number): number => {
    const node = nodeMap.get(id)!;
    if (node.children.length === 0) return 0;
    let best = -Infinity;
    for (const cid of node.children) {
      const child = nodeMap.get(cid)!;
      const d = child.length + dfs(cid);
      if (d > best) best = d;
    }
    return best;
  };
  return dfs(startId);
}

function assertDistancesPreserved(treeA: PhyloTree, treeB: PhyloTree, eps = 1e-10): void {
  const dA = computePairwiseTipDistances(treeA);
  const dB = computePairwiseTipDistances(treeB);
  expect(dB.size).toBe(dA.size);
  for (const [pair, valA] of dA.entries()) {
    const valB = dB.get(pair);
    expect(valB).toBeDefined();
    expect(Math.abs(valB! - valA)).toBeLessThanOrEqual(eps);
  }
}

describe('Tree operations (rerooting, midpoint, ladderize, collapse)', () => {
  it('preserves all pairwise tip-to-tip distances within 1e-10 on outgroup reroot', () => {
    // 1. Unrooted trifurcating NJ tree rerooted on leaf and internal outgroup
    const nj = buildNJ(PHYLIP_7_MAMMAL, 'raw');
    const snapshot = JSON.stringify(nj);
    const bovine = nj.nodes.find((n) => n.name === 'Bovine')!;
    const internal = nj.nodes.find((n) => n.children.length > 0 && n.parent !== null)!;

    const rLeaf = rerootAtOutgroup(nj, bovine.id);
    expect(rLeaf.rooted).toBe(true);
    expect(rLeaf.nodes.find((n) => n.id === rLeaf.rootId)!.children).toHaveLength(2);
    expect(rLeaf.method).toBe('nj');
    expect(rLeaf.negativeBranchMode).toBe('raw');
    expect(rLeaf.taxa).toEqual(nj.taxa);
    expect(rLeaf.steps).toEqual(nj.steps);
    assertDistancesPreserved(nj, rLeaf, 1e-10);
    expect(compareTrees(nj, rLeaf).rfDistance).toBe(0);

    const rInternal = rerootAtOutgroup(nj, internal.id, 0.25);
    expect(rInternal.rooted).toBe(true);
    expect(rInternal.nodes.find((n) => n.id === rInternal.rootId)!.children).toHaveLength(2);
    assertDistancesPreserved(nj, rInternal, 1e-10);
    expect(compareTrees(nj, rInternal).rfDistance).toBe(0);

    // Non-mutating guarantee
    expect(JSON.stringify(nj)).toBe(snapshot);

    // 2. Rooted bifurcating UPGMA tree (must suppress old degree-2 root!)
    const upgma = buildUPGMA(PHYLIP_7_MAMMAL);
    const uHuman = upgma.nodes.find((n) => n.name === 'Human')!;
    const uRerooted = rerootAtOutgroup(upgma, uHuman.id, 0.3);
    expect(uRerooted.rooted).toBe(true);
    expect(uRerooted.nodes).toHaveLength(upgma.nodes.length);
    // No non-root node should have degree 2 (parent + 1 child)
    const degreeTwoNonRoot = uRerooted.nodes.filter(
      (n) => n.id !== uRerooted.rootId && n.children.length === 1,
    );
    expect(degreeTwoNonRoot).toHaveLength(0);
    assertDistancesPreserved(upgma, uRerooted, 1e-10);

    // 3. Reroot directly on a child of a degree-2 old root
    const oldRoot = upgma.nodes.find((n) => n.id === upgma.rootId)!;
    const directChildId = oldRoot.children[0]!;
    const rDirectChild = rerootAtOutgroup(upgma, directChildId, 0.4);
    expect(rDirectChild.nodes).toHaveLength(upgma.nodes.length);
    expect(
      rDirectChild.nodes.filter(
        (n) => n.id !== rDirectChild.rootId && n.children.length === 1,
      ),
    ).toHaveLength(0);
    assertDistancesPreserved(upgma, rDirectChild, 1e-10);
  });

  it('preserves all pairwise distances and equalizes root depth on midpoint reroot', () => {
    const datasets = [
      buildNJ(STUDIER_KEPPLER_5_TAXON, 'raw'),
      buildNJ(PHYLIP_7_MAMMAL, 'raw'),
      buildNJ(FOUR_TAXON_RATE_HET, 'raw'),
      buildNJ(GREAT_APE_5_PRIMATE, 'raw'),
      buildUPGMA(PHYLIP_7_MAMMAL),
    ];

    for (const tree of datasets) {
      const mp = findMidpointRoot(tree);
      expect(Number.isFinite(mp.diameter)).toBe(true);
      expect(mp.splitFraction).toBeGreaterThanOrEqual(0);
      expect(mp.splitFraction).toBeLessThanOrEqual(1);

      const rerooted = rerootAtMidpoint(tree);
      expect(rerooted.rooted).toBe(true);
      const rootNode = rerooted.nodes.find((n) => n.id === rerooted.rootId)!;
      expect(rootNode.children).toHaveLength(2);

      assertDistancesPreserved(tree, rerooted, 1e-10);

      // Recomputed negativeBranchCount matches actual negative edges
      expect(rerooted.negativeBranchCount).toBe(
        rerooted.nodes.filter((n) => n.length < 0).length,
      );

      // Left and right deepest tips are equidistant from the new midpoint root
      const c0 = rerooted.nodes.find((n) => n.id === rootNode.children[0]!)!;
      const c1 = rerooted.nodes.find((n) => n.id === rootNode.children[1]!)!;
      const d0 = c0.length + maxDownwardLeafDistance(rerooted, c0.id);
      const d1 = c1.length + maxDownwardLeafDistance(rerooted, c1.id);
      expect(Math.abs(d0 - d1)).toBeLessThanOrEqual(1e-10);
      expect(Math.abs(d0 + d1 - mp.diameter)).toBeLessThanOrEqual(1e-10);
    }
  });

  it('keeps bootstrap/TBE support on the EXACT same undirected bipartition (phylotree.js v2.6.0 regression)', () => {
    // Unrooted trifurcating tree with unique supports on every internal split
    const unrooted = parseNewick(
      '((A:0.12,B:0.08)95:0.14,(C:0.09,D:0.11)82:0.22,(E:0.15,(F:0.06,G:0.19)73:0.31)64:0.18);',
    );
    const taxaOrder = [...unrooted.taxa].sort();
    const expectedUnrootedSupports = extractSupportByCanonicalSplit(unrooted, taxaOrder);
    expect(expectedUnrootedSupports.size).toBe(4);

    // Reroot at EVERY leaf (reverses multiple internal edge orientations!)
    for (const leaf of unrooted.nodes.filter((n) => n.children.length === 0)) {
      const rerooted = rerootAtOutgroup(unrooted, leaf.id, 0.5);
      const actualSupports = extractSupportByCanonicalSplit(rerooted, taxaOrder);
      expect(actualSupports).toEqual(expectedUnrootedSupports);
    }

    // Reroot at EVERY internal non-root node with non-trivial splitFraction
    for (const internal of unrooted.nodes.filter(
      (n) => n.children.length > 0 && n.parent !== null,
    )) {
      const rerooted = rerootAtOutgroup(unrooted, internal.id, 0.3);
      const actualSupports = extractSupportByCanonicalSplit(rerooted, taxaOrder);
      expect(actualSupports).toEqual(expectedUnrootedSupports);
    }

    // Midpoint reroot on unrooted supported tree
    const mpUnrooted = rerootAtMidpoint(unrooted);
    expect(extractSupportByCanonicalSplit(mpUnrooted, taxaOrder)).toEqual(
      expectedUnrootedSupports,
    );

    // Rooted bifurcating tree where old root has support on one root-child edge
    // and suppressing the old degree-2 root must move support to the reversed edge!
    const rooted = parseNewick(
      '(((A:0.05,B:0.07)98:0.11,(C:0.08,D:0.06)87:0.13)91:0.20,(E:0.10,(F:0.09,G:0.42)76:0.14):0.25);',
    );
    const rootedTaxaOrder = [...rooted.taxa].sort();
    const expectedRootedSupports = extractSupportByCanonicalSplit(rooted, rootedTaxaOrder);
    expect(expectedRootedSupports.size).toBe(4);

    for (const leaf of rooted.nodes.filter((n) => n.children.length === 0)) {
      const rerooted = rerootAtOutgroup(rooted, leaf.id, 0.5);
      expect(extractSupportByCanonicalSplit(rerooted, rootedTaxaOrder)).toEqual(
        expectedRootedSupports,
      );
      assertDistancesPreserved(rooted, rerooted, 1e-10);
    }

    const mpRooted = rerootAtMidpoint(rooted);
    expect(extractSupportByCanonicalSplit(mpRooted, rootedTaxaOrder)).toEqual(
      expectedRootedSupports,
    );
    assertDistancesPreserved(rooted, mpRooted, 1e-10);
  });

  it('keeps root-side support visible on an internal node after degree-2 suppression', () => {
    const tree = parseNewick(
      '(Out:0.2,((A:0.1,B:0.1)88:0.15,(C:0.1,D:0.1)77:0.12)95:0.1);',
    );
    const out = tree.nodes.find((n) => n.name === 'Out')!;
    const a = tree.nodes.find((n) => n.name === 'A')!;

    for (const target of [out, a]) {
      const rerooted = rerootAtOutgroup(tree, target.id, 0.5);
      const internalSupports = rerooted.nodes
        .filter((n) => n.children.length > 0 && n.support !== undefined)
        .map((n) => n.support!)
        .sort((x, y) => x - y);
      const leafSupports = rerooted.nodes.filter(
        (n) => n.children.length === 0 && n.support !== undefined,
      );
      expect(internalSupports).toEqual([77, 88, 95]);
      expect(leafSupports).toHaveLength(0);
      assertDistancesPreserved(tree, rerooted, 1e-10);
    }
  });

  it('preserves rawLength values accurately across rerooting on clamped/KF trees', () => {
    const kf = buildNJ(GREAT_APE_5_PRIMATE, 'kuhner-felsenstein');
    const gibbon = kf.nodes.find((n) => n.name === 'Gibbon')!;
    const chimpOrig = kf.nodes.find((n) => n.name === 'Chimp')!;
    expect(chimpOrig.length).toBe(0);
    expect(chimpOrig.rawLength).toBeLessThan(0);

    const rerooted = rerootAtOutgroup(kf, gibbon.id);
    const chimpAfter = rerooted.nodes.find((n) => n.name === 'Chimp')!;
    expect(chimpAfter.length).toBe(0);
    expect(chimpAfter.rawLength).toBeCloseTo(chimpOrig.rawLength, 12);
    expect(rerooted.negativeBranchCount).toBe(0);
    assertDistancesPreserved(kf, rerooted, 1e-10);
  });

  it('ladderizes ascending and descending without mutating input tree', () => {
    const tree = buildNJ(PHYLIP_7_MAMMAL, 'raw');
    const originalChildren = tree.nodes.map((n) => [...n.children]);

    const countLeaves = (t: PhyloTree, id: number): number => {
      const node = t.nodes.find((n) => n.id === id)!;
      if (node.children.length === 0) return 1;
      return node.children.reduce((acc, cid) => acc + countLeaves(t, cid), 0);
    };

    const asc = ladderizeTree(tree, 'asc');
    const desc = ladderizeTree(tree, 'desc');

    // Input tree untouched
    expect(tree.nodes.map((n) => n.children)).toEqual(originalChildren);

    for (const node of asc.nodes) {
      for (let i = 1; i < node.children.length; i++) {
        expect(countLeaves(asc, node.children[i - 1]!)).toBeLessThanOrEqual(
          countLeaves(asc, node.children[i]!),
        );
      }
    }

    for (const node of desc.nodes) {
      for (let i = 1; i < node.children.length; i++) {
        expect(countLeaves(desc, node.children[i - 1]!)).toBeGreaterThanOrEqual(
          countLeaves(desc, node.children[i]!),
        );
      }
    }
  });

  it('collapses clades into tip wedges without mutating input tree', () => {
    const tree = buildNJ(PHYLIP_7_MAMMAL, 'raw');
    const snapshot = JSON.stringify(tree);
    const rootNode = tree.nodes.find((n) => n.id === tree.rootId)!;
    const leafId = tree.nodes.find((n) => n.children.length === 0)!.id;

    // Pick an internal non-root node with descendants
    const internalNodes = tree.nodes.filter(
      (n) => n.id !== tree.rootId && n.children.length > 0,
    );
    const target = internalNodes[0]!;
    const countSubtreeLeaves = (id: number): number => {
      const nd = tree.nodes.find((n) => n.id === id)!;
      if (nd.children.length === 0) return 1;
      return nd.children.reduce((acc, cid) => acc + countSubtreeLeaves(cid), 0);
    };
    const expectedCount = countSubtreeLeaves(target.id);

    // Include rootId (ignored), leafId (ignored), duplicate target.id, and nested descendant
    const nestedChild = target.children.find(
      (cid) => tree.nodes.find((n) => n.id === cid)!.children.length > 0,
    );
    const idsToCollapse = [
      rootNode.id,
      leafId,
      target.id,
      target.id,
      ...(nestedChild !== undefined ? [nestedChild] : []),
    ];

    const collapsed = applyCollapsedClades(tree, idsToCollapse);
    expect(JSON.stringify(tree)).toBe(snapshot);

    // Exact original node id retained as leaf-like tip
    const collapsedNode = collapsed.tree.nodes.find((n) => n.id === target.id)!;
    expect(collapsedNode.children).toEqual([]);
    expect(collapsed.collapsedCounts[target.id]).toBe(expectedCount);
    expect(collapsed.collapsedNames[target.id]).toContain(`${expectedCount} taxa`);
    expect(collapsed.collapsedCounts[rootNode.id]).toBeUndefined();
    expect(collapsed.collapsedCounts[leafId]).toBeUndefined();

    // Visible tips shrink by expectedCount - 1
    const origTips = tree.nodes.filter((n) => n.children.length === 0).length;
    const visTips = collapsed.tree.nodes.filter((n) => n.children.length === 0).length;
    expect(visTips).toBe(origTips - expectedCount + 1);

    // Layout & Flatbush hit-testing work cleanly on sparse-ID collapsed display tree
    for (const mode of ['rectangular', 'unrooted'] as const) {
      const layout = computeTreeLayout(collapsed.tree, {
        mode,
        width: 800,
        height: 600,
        collapsedCounts: collapsed.collapsedCounts,
      });
      expect(layout.nodeCount).toBe(collapsed.tree.nodes.length);
      expect(layout.collapsedCounts).toEqual(collapsed.collapsedCounts);
      const cx = layout.x[target.id]!;
      const cy = layout.y[target.id]!;
      expect(Number.isFinite(cx)).toBe(true);
      expect(Number.isFinite(cy)).toBe(true);
      expect(findNearestNode(layout, cx, cy, 4)).toBe(target.id);
    }
  });
});

describe('Unrooted equal-daylight layout and dark/light SVG exporter', () => {
  it('computes isotropic Float64Array unrooted layout with exact branch-length scaling and Flatbush hit-testing', () => {
    const padding = 48;
    const width = 900;
    const height = 650;
    const tree = buildNJ(PHYLIP_7_MAMMAL, 'raw');

    const viaDispatcher = computeTreeLayout(tree, {
      mode: 'unrooted',
      width,
      height,
      padding,
    });
    const direct = computeUnrootedEqualDaylightLayout(tree, width, height, padding);

    expect(viaDispatcher.mode).toBe('unrooted');
    expect(viaDispatcher.x).toBeInstanceOf(Float64Array);
    expect(viaDispatcher.y).toBeInstanceOf(Float64Array);
    expect(viaDispatcher.pixelsPerUnit).toBeGreaterThan(0);
    expect(viaDispatcher.pixelsPerUnit).toBeCloseTo(direct.pixelsPerUnit, 12);

    for (const node of tree.nodes) {
      const nx = viaDispatcher.x[node.id]!;
      const ny = viaDispatcher.y[node.id]!;
      expect(Number.isFinite(nx)).toBe(true);
      expect(Number.isFinite(ny)).toBe(true);
      expect(nx).toBeGreaterThanOrEqual(padding - 1e-9);
      expect(nx).toBeLessThanOrEqual(width - padding + 1e-9);
      expect(ny).toBeGreaterThanOrEqual(padding - 1e-9);
      expect(ny).toBeLessThanOrEqual(height - padding + 1e-9);
      expect(findNearestNode(viaDispatcher, nx, ny, 4)).toBe(node.id);

      // Verify isotropic pixelsPerUnit preserves every edge's exact Euclidean length!
      if (node.parent !== null) {
        const px = viaDispatcher.x[node.parent]!;
        const py = viaDispatcher.y[node.parent]!;
        const edgePx = Math.hypot(nx - px, ny - py);
        const expectedPx = Math.max(0, node.length) * viaDispatcher.pixelsPerUnit;
        expect(Math.abs(edgePx - expectedPx)).toBeLessThanOrEqual(1e-9);
      }
    }
  });

  it('exports valid dark/light SVG with straight unrooted lines, collapsed wedges, dashed negative edges, and exact scale bar', () => {
    const rawApes = buildNJ(GREAT_APE_5_PRIMATE, 'raw');
    const unrootedLayout = computeTreeLayout(rawApes, {
      mode: 'unrooted',
      width: 800,
      height: 600,
    });

    // Backward-compatible 2-arg call defaults to dark theme
    const svgDefault = exportTreeToSvg(rawApes, unrootedLayout);
    expect(svgDefault).toContain('data-theme="dark"');
    expect(svgDefault).toContain('<line ');
    expect(svgDefault).toContain('stroke-dasharray="4 3"');
    expect(svgDefault).toContain('data-negative="true"');

    // Light theme
    const svgLight = exportTreeToSvg(rawApes, unrootedLayout, { theme: 'light' });
    expect(svgLight.startsWith('<svg')).toBe(true);
    expect(svgLight.endsWith('</svg>')).toBe(true);
    expect(svgLight).toContain('data-theme="light"');
    expect(svgLight).toContain('fill="#ffffff"');
    expect(svgLight).toContain('stroke-dasharray="4 3"');

    // Exact scale bar calibration
    const barUnits = chooseScaleBarLength(unrootedLayout.maxDepth);
    const expectedPx = barUnits * unrootedLayout.pixelsPerUnit;
    const match = svgLight.match(/data-px="([0-9.]+)"/);
    expect(match).not.toBeNull();
    expect(Math.abs(Number.parseFloat(match![1]!) - expectedPx)).toBeLessThan(0.01);

    // Collapsed clade wedge rendering
    const mammal = buildNJ(PHYLIP_7_MAMMAL, 'raw');
    const internal = mammal.nodes.find((n) => n.id !== mammal.rootId && n.children.length > 0)!;
    const collapsed = applyCollapsedClades(mammal, [internal.id]);
    const rectLayout = computeTreeLayout(collapsed.tree, {
      mode: 'rectangular',
      width: 800,
      height: 500,
      collapsedCounts: collapsed.collapsedCounts,
    });
    const svgCollapsed = exportTreeToSvg(collapsed.tree, rectLayout, {
      theme: 'dark',
      collapsedCounts: collapsed.collapsedCounts,
    });
    expect(svgCollapsed).toContain('<polygon ');
    expect(svgCollapsed).toContain(`data-collapsed-node="${internal.id}"`);
    expect(svgCollapsed).toContain(
      `data-taxon-count="${collapsed.collapsedCounts[internal.id]}"`,
    );
  });
});
