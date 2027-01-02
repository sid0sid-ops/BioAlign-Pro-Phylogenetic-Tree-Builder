import { hierarchy, cluster } from 'd3-hierarchy';
import { scaleLinear } from 'd3-scale';
import Flatbush from 'flatbush';
import type { PhyloNode, PhyloTree } from '../types.ts';
import { computeUnrootedEqualDaylightLayout } from './unrootedLayout.ts';

export type TreeLayoutMode = 'rectangular' | 'cladogram' | 'radial' | 'unrooted';

export interface TreeLayoutOptions {
  mode: TreeLayoutMode;
  width: number;
  height: number;
  padding?: number;
  collapsedCounts?: Record<number, number>;
}

export interface TreeLayout {
  mode: TreeLayoutMode;
  width: number;
  height: number;
  nodeCount: number;
  /** X coordinate indexed by node.id (Float64Array). */
  x: Float64Array;
  /** Y coordinate indexed by node.id (Float64Array). */
  y: Float64Array;
  /** Pixels per substitution unit (exact scale-bar calibration). */
  pixelsPerUnit: number;
  /** Maximum root-to-tip evolutionary distance. */
  maxDepth: number;
  /** Spatial index for microsecond hover hit-testing on PixiJS canvas. */
  spatialIndex: Flatbush;
  /** Maps Flatbush item index -> PhyloNode.id. */
  indexToNodeId: Int32Array;
  /** Optional descendant leaf counts for collapsed clade tips (keyed by node.id). */
  collapsedCounts?: Record<number, number>;
}

interface HierarchyDatum {
  node: PhyloNode;
  children: HierarchyDatum[];
}

function buildHierarchyDatum(
  nodeById: Map<number, PhyloNode>,
  nodeId: number,
): HierarchyDatum {
  const node = nodeById.get(nodeId)!;
  return {
    node,
    children: node.children.map((cid) => buildHierarchyDatum(nodeById, cid)),
  };
}

/**
 * Pure TypeScript layout kernel using `d3-hierarchy` + `d3-scale` for geometry
 * and `flatbush` for ultra-fast 2D spatial hit-testing.
 * Outputs flat Float64Array coordinates consumed by BOTH PixiJS v8 and SVG export
 * so scale bars and node positions match identically.
 */
export function computeTreeLayout(tree: PhyloTree, options: TreeLayoutOptions): TreeLayout {
  const { mode, width, height, padding = 48, collapsedCounts } = options;

  if (mode === 'unrooted') {
    const unrooted = computeUnrootedEqualDaylightLayout(tree, width, height, padding);
    return collapsedCounts !== undefined ? { ...unrooted, collapsedCounts } : unrooted;
  }

  const n = tree.nodes.length;
  const nodeById = new Map<number, PhyloNode>();
  let maxNodeId = 0;
  for (const node of tree.nodes) {
    nodeById.set(node.id, node);
    if (node.id > maxNodeId) maxNodeId = node.id;
  }

  const arrayLen = n > 0 ? maxNodeId + 1 : 0;
  const x = new Float64Array(arrayLen);
  const y = new Float64Array(arrayLen);

  const root = hierarchy<HierarchyDatum>(buildHierarchyDatum(nodeById, tree.rootId));

  // Compute cumulative branch-length depth from root in Float64
  const depthMap = new Float64Array(arrayLen);
  let maxDepth = 0;
  root.eachBefore((d) => {
    const node = d.data.node;
    const parentDepth = d.parent ? depthMap[d.parent.data.node.id]! : 0;
    const edgeLen = Math.max(0, node.length);
    const curDepth = d.parent ? parentDepth + edgeLen : 0;
    depthMap[node.id] = curDepth;
    if (curDepth > maxDepth) maxDepth = curDepth;
  });

  const innerW = Math.max(100, width - padding * 2);
  const innerH = Math.max(100, height - padding * 2);

  let pixelsPerUnit = 0;

  if (mode === 'radial') {
    const radius = Math.min(innerW, innerH) / 2;
    const cx = width / 2;
    const cy = height / 2;
    const layout = cluster<HierarchyDatum>().size([2 * Math.PI, radius]);
    layout(root);

    const rScale = scaleLinear()
      .domain([0, maxDepth || 1])
      .range([0, radius]);
    pixelsPerUnit = maxDepth > 0 ? radius / maxDepth : 0;

    root.each((d) => {
      const id = d.data.node.id;
      const angle = (d.x ?? 0) - Math.PI / 2;
      const r = rScale(depthMap[id]!);
      x[id] = cx + Math.cos(angle) * r;
      y[id] = cy + Math.sin(angle) * r;
    });
  } else {
    const layout = cluster<HierarchyDatum>().size([innerH, innerW]);
    layout(root);

    const xScale = scaleLinear()
      .domain([0, maxDepth || 1])
      .range([padding, padding + innerW]);
    pixelsPerUnit = maxDepth > 0 ? innerW / maxDepth : 0;

    root.each((d) => {
      const id = d.data.node.id;
      y[id] = padding + (d.x ?? 0);
      if (mode === 'cladogram') {
        x[id] = padding + (d.y ?? 0);
      } else {
        x[id] = xScale(depthMap[id]!);
      }
    });
  }

  // Build static Flatbush 2D spatial index backed by an ArrayBuffer
  const spatialIndex = new Flatbush(n);
  const indexToNodeId = new Int32Array(n);
  let idx = 0;
  for (const node of tree.nodes) {
    const nx = x[node.id]!;
    const ny = y[node.id]!;
    spatialIndex.add(nx, ny, nx, ny);
    indexToNodeId[idx++] = node.id;
  }
  spatialIndex.finish();

  const result: TreeLayout = {
    mode,
    width,
    height,
    nodeCount: n,
    x,
    y,
    pixelsPerUnit,
    maxDepth,
    spatialIndex,
    indexToNodeId,
  };
  if (collapsedCounts !== undefined) {
    result.collapsedCounts = collapsedCounts;
  }
  return result;
}

/**
 * Finds the nearest node id within `maxRadiusPx` of pointer `(px, py)` in microseconds.
 */
export function findNearestNode(
  layout: TreeLayout,
  px: number,
  py: number,
  maxRadiusPx = 12,
): number | null {
  const hits = layout.spatialIndex.neighbors(px, py, 1, maxRadiusPx);
  if (hits.length === 0) return null;
  const nodeId = layout.indexToNodeId[hits[0]!];
  return nodeId !== undefined ? nodeId : null;
}
