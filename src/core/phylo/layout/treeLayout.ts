import { hierarchy, cluster } from 'd3-hierarchy';
import { scaleLinear } from 'd3-scale';
import Flatbush from 'flatbush';
import type { PhyloNode, PhyloTree } from '../types.ts';

export type TreeLayoutMode = 'rectangular' | 'cladogram' | 'radial';

export interface TreeLayoutOptions {
  mode: TreeLayoutMode;
  width: number;
  height: number;
  padding?: number;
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
}

interface HierarchyDatum {
  node: PhyloNode;
  children: HierarchyDatum[];
}

function buildHierarchyDatum(tree: PhyloTree, nodeId: number): HierarchyDatum {
  const node = tree.nodes[nodeId]!;
  return {
    node,
    children: node.children.map((cid) => buildHierarchyDatum(tree, cid)),
  };
}

/**
 * Pure TypeScript layout kernel using `d3-hierarchy` + `d3-scale` for geometry
 * and `flatbush` for ultra-fast 2D spatial hit-testing.
 * Outputs flat Float64Array coordinates consumed by BOTH PixiJS v8 and SVG export
 * so scale bars and node positions match identically.
 */
export function computeTreeLayout(tree: PhyloTree, options: TreeLayoutOptions): TreeLayout {
  const { mode, width, height, padding = 48 } = options;
  const n = tree.nodes.length;
  const x = new Float64Array(n);
  const y = new Float64Array(n);

  const root = hierarchy<HierarchyDatum>(buildHierarchyDatum(tree, tree.rootId));

  // Compute cumulative branch-length depth from root in Float64
  const depthMap = new Float64Array(n);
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

  return {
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
