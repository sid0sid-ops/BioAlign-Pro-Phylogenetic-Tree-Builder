import Flatbush from 'flatbush';
import type { PhyloNode, PhyloTree } from '../types.ts';
import type { TreeLayout } from './treeLayout.ts';

const TWO_PI = Math.PI * 2;

function wrapSignedAngle(angle: number): number {
  let a = angle % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  if (a <= -Math.PI) a += TWO_PI;
  return a;
}

function wrapPositiveAngle(angle: number): number {
  let a = angle % TWO_PI;
  if (a < 0) a += TWO_PI;
  return a;
}

/**
 * Pure TypeScript unrooted equal-angle + equal-daylight layout kernel (Felsenstein 2004).
 *
 * - All coordinates, angles, branch lengths, and scaling use IEEE-754 Float64Array.
 * - Preserves exact isotropic `pixelsPerUnit` so Euclidean edge length equals
 *   `Math.max(0, node.length) * pixelsPerUnit` across every branch.
 * - Builds a Flatbush 2D spatial index over visible nodes for microsecond hit-testing.
 * - Zero DOM/React imports.
 */
export function computeUnrootedEqualDaylightLayout(
  tree: PhyloTree,
  width: number,
  height: number,
  padding = 48,
): TreeLayout {
  const n = tree.nodes.length;
  const nodeById = new Map<number, PhyloNode>();
  let maxNodeId = 0;
  for (const node of tree.nodes) {
    nodeById.set(node.id, node);
    if (node.id > maxNodeId) maxNodeId = node.id;
  }

  const arrayLen = n > 0 ? maxNodeId + 1 : 0;
  const worldX = new Float64Array(arrayLen);
  const worldY = new Float64Array(arrayLen);
  const x = new Float64Array(arrayLen);
  const y = new Float64Array(arrayLen);
  const depthMap = new Float64Array(arrayLen);
  const leafCount = new Int32Array(arrayLen);

  // Iterative preorder traversal from root to compute depths and order.
  const preorder: number[] = [];
  if (nodeById.has(tree.rootId)) {
    const stack: number[] = [tree.rootId];
    while (stack.length > 0) {
      const id = stack.pop()!;
      const node = nodeById.get(id);
      if (!node) continue;
      preorder.push(id);
      for (let i = node.children.length - 1; i >= 0; i--) {
        stack.push(node.children[i]!);
      }
    }
  }

  let maxDepth = 0;
  for (const id of preorder) {
    const node = nodeById.get(id)!;
    const parentDepth =
      id !== tree.rootId && node.parent !== null && nodeById.has(node.parent)
        ? depthMap[node.parent]!
        : 0;
    const edgeLen = id !== tree.rootId ? Math.max(0, node.length) : 0;
    const curDepth = id !== tree.rootId ? parentDepth + edgeLen : 0;
    depthMap[id] = curDepth;
    if (curDepth > maxDepth) maxDepth = curDepth;
  }

  // Iterative post-order descendant leaf counts.
  for (let i = preorder.length - 1; i >= 0; i--) {
    const id = preorder[i]!;
    const node = nodeById.get(id)!;
    if (node.children.length === 0) {
      leafCount[id] = 1;
      continue;
    }
    let sum = 0;
    for (const cid of node.children) {
      sum += leafCount[cid]!;
    }
    leafCount[id] = sum;
  }

  // Step 1: Felsenstein Equal-Angle initialization (guaranteed crossing-free, O(N)).
  const startWedge = new Float64Array(arrayLen);
  const endWedge = new Float64Array(arrayLen);
  if (preorder.length > 0) {
    const rootId = tree.rootId;
    startWedge[rootId] = -Math.PI / 2;
    endWedge[rootId] = -Math.PI / 2 + TWO_PI;
    worldX[rootId] = 0;
    worldY[rootId] = 0;

    for (const id of preorder) {
      const node = nodeById.get(id)!;
      if (node.children.length === 0) continue;

      const totalLeaves = Math.max(1, leafCount[id]!);
      let cursor = startWedge[id]!;
      const totalSpan = endWedge[id]! - startWedge[id]!;
      const ux = worldX[id]!;
      const uy = worldY[id]!;

      for (const cid of node.children) {
        const child = nodeById.get(cid);
        if (!child) continue;
        const share = (Math.max(1, leafCount[cid]!) / totalLeaves) * totalSpan;
        const cStart = cursor;
        const cEnd = cursor + share;
        const midAngle = 0.5 * (cStart + cEnd);
        const edgeLen = Math.max(0, child.length);

        worldX[cid] = ux + edgeLen * Math.cos(midAngle);
        worldY[cid] = uy + edgeLen * Math.sin(midAngle);
        startWedge[cid] = cStart;
        endWedge[cid] = cEnd;
        cursor = cEnd;
      }
    }
  }

  // Step 2: Equal-Daylight refinement (rigid subtree rotations preserve exact edge lengths).
  // Adapt iteration count so huge 50k+ trees stay instant on O(N) equal-angle layout.
  const maxIter = n <= 200 ? 6 : n <= 2000 ? 3 : 0;
  if (maxIter > 0 && preorder.length >= 4) {
    const adj = new Map<number, number[]>();
    for (const id of preorder) {
      adj.set(id, []);
    }
    for (const id of preorder) {
      if (id === tree.rootId) continue;
      const node = nodeById.get(id)!;
      if (node.parent === null || !adj.has(node.parent)) continue;
      adj.get(node.parent)!.push(id);
      adj.get(id)!.push(node.parent);
    }

    const internalNodes: number[] = [];
    for (const id of preorder) {
      if ((adj.get(id)?.length ?? 0) >= 3) {
        internalNodes.push(id);
      }
    }

    for (let iter = 0; iter < maxIter; iter++) {
      let maxAbsRot = 0;

      for (const u of internalNodes) {
        const neighbors = adj.get(u)!;
        const k = neighbors.length;
        const ux = worldX[u]!;
        const uy = worldY[u]!;

        interface SubtreeInfo {
          nodes: number[];
          center: number;
          leftSpan: number;
          rightSpan: number;
          valid: boolean;
        }

        const subtrees: SubtreeInfo[] = [];

        for (let j = 0; j < k; j++) {
          const v = neighbors[j]!;
          const members: number[] = [];
          const stack: Array<{ cur: number; prev: number }> = [{ cur: v, prev: u }];
          let refAngle: number | null = null;

          while (stack.length > 0) {
            const { cur, prev } = stack.pop()!;
            members.push(cur);
            if (refAngle === null) {
              const dx = worldX[cur]! - ux;
              const dy = worldY[cur]! - uy;
              if (dx * dx + dy * dy > 1e-24) {
                refAngle = Math.atan2(dy, dx);
              }
            }
            const nexts = adj.get(cur)!;
            for (const nxt of nexts) {
              if (nxt !== prev) stack.push({ cur: nxt, prev: cur });
            }
          }

          if (refAngle === null) {
            subtrees.push({
              nodes: members,
              center: 0,
              leftSpan: 0,
              rightSpan: 0,
              valid: false,
            });
            continue;
          }

          let maxRel = 0;
          let minRel = 0;
          for (const w of members) {
            const dx = worldX[w]! - ux;
            const dy = worldY[w]! - uy;
            if (dx * dx + dy * dy <= 1e-24) continue;
            const rel = wrapSignedAngle(Math.atan2(dy, dx) - refAngle);
            if (rel > maxRel) maxRel = rel;
            if (rel < minRel) minRel = rel;
          }

          subtrees.push({
            nodes: members,
            center: wrapPositiveAngle(refAngle),
            leftSpan: maxRel,
            rightSpan: -minRel,
            valid: true,
          });
        }

        // Skip internal node if any attached subtree collapses completely onto u.
        if (subtrees.some((s) => !s.valid)) continue;

        // Sort subtrees in ascending cyclic angle order around u.
        subtrees.sort((a, b) => a.center - b.center);

        let totalOccupied = 0;
        for (const s of subtrees) {
          totalOccupied += s.leftSpan + s.rightSpan;
        }
        const totalDaylight = TWO_PI - totalOccupied;
        if (totalDaylight <= 1e-6) continue;

        const targetGap = totalDaylight / k;
        let newCenter = subtrees[0]!.center;

        for (let j = 1; j < k; j++) {
          const prevSub = subtrees[j - 1]!;
          const curSub = subtrees[j]!;
          newCenter = newCenter + prevSub.leftSpan + targetGap + curSub.rightSpan;
          const rot = wrapSignedAngle(newCenter - curSub.center);
          if (Math.abs(rot) <= 1e-6) continue;

          if (Math.abs(rot) > maxAbsRot) maxAbsRot = Math.abs(rot);
          const cosR = Math.cos(rot);
          const sinR = Math.sin(rot);
          for (const w of curSub.nodes) {
            const dx = worldX[w]! - ux;
            const dy = worldY[w]! - uy;
            worldX[w] = ux + dx * cosR - dy * sinR;
            worldY[w] = uy + dx * sinR + dy * cosR;
          }
        }
      }

      if (maxAbsRot < 1e-3) break;
    }
  }

  // Step 3: Isotropic scaling to fit [padding, width - padding] x [padding, height - padding].
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const node of tree.nodes) {
    const id = node.id;
    const wx = worldX[id]!;
    const wy = worldY[id]!;
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;
  }

  const innerW = Math.max(100, width - padding * 2);
  const innerH = Math.max(100, height - padding * 2);
  const spanX = n > 0 ? maxX - minX : 0;
  const spanY = n > 0 ? maxY - minY : 0;

  let pixelsPerUnit = 0;
  if (spanX > 0 && spanY > 0) {
    pixelsPerUnit = Math.min(innerW / spanX, innerH / spanY);
  } else if (spanX > 0) {
    pixelsPerUnit = innerW / spanX;
  } else if (spanY > 0) {
    pixelsPerUnit = innerH / spanY;
  }

  const cxWorld = n > 0 ? 0.5 * (minX + maxX) : 0;
  const cyWorld = n > 0 ? 0.5 * (minY + maxY) : 0;
  const cxScreen = width / 2;
  const cyScreen = height / 2;

  for (const node of tree.nodes) {
    const id = node.id;
    x[id] = cxScreen + (worldX[id]! - cxWorld) * pixelsPerUnit;
    y[id] = cyScreen + (worldY[id]! - cyWorld) * pixelsPerUnit;
  }

  // Build static Flatbush 2D spatial index backed by an ArrayBuffer.
  const spatialIndex = new Flatbush(Math.max(1, n));
  const indexToNodeId = new Int32Array(n);
  let idx = 0;
  for (const node of tree.nodes) {
    const nx = x[node.id]!;
    const ny = y[node.id]!;
    spatialIndex.add(nx, ny, nx, ny);
    indexToNodeId[idx++] = node.id;
  }
  if (n > 0) {
    spatialIndex.finish();
  }

  return {
    mode: 'unrooted',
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
