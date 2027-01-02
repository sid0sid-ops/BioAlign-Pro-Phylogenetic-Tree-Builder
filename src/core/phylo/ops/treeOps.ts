import type { PhyloNode, PhyloTree } from '../types.ts';

export interface MidpointRootResult {
  edgeNodeId: number;
  splitFraction: number;
  diameter: number;
}

export interface CollapsedCladesResult {
  tree: PhyloTree;
  collapsedCounts: Record<number, number>;
  collapsedNames: Record<number, string>;
}

interface UndirectedEdge {
  to: number;
  length: number;
  rawLength: number;
  support: number | undefined;
  split: bigint | undefined;
}

function buildNodeMap(tree: PhyloTree): Map<number, PhyloNode> {
  const map = new Map<number, PhyloNode>();
  for (const node of tree.nodes) {
    map.set(node.id, node);
  }
  return map;
}

function cloneMetadata(tree: PhyloTree) {
  return {
    taxa: [...tree.taxa],
    tieWarnings: tree.tieWarnings.map((w) => ({
      ...w,
      pairA: [w.pairA[0], w.pairA[1]] as [number, number],
      pairB: [w.pairB[0], w.pairB[1]] as [number, number],
    })),
    steps: tree.steps.map((s) => ({ ...s })),
  };
}

/**
 * Iterative traversal returning reachable node IDs in preorder from `rootId`.
 */
function getPreorder(nodeMap: Map<number, PhyloNode>, rootId: number): number[] {
  const order: number[] = [];
  const stack: number[] = [rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const node = nodeMap.get(id);
    if (!node) continue;
    order.push(id);
    for (let i = node.children.length - 1; i >= 0; i--) {
      stack.push(node.children[i]!);
    }
  }
  return order;
}

/**
 * Computes canonical BigInt bipartition bitsets for every node reachable from `rootId`.
 * Leaves map to `1n << taxonIdx` using sorted `tree.taxa` (matching `audit.ts`).
 * Non-trivial splits (at least 2 taxa on each side) are canonicalized to contain bit 0.
 */
function computeNodeCanonicalSplits(
  tree: PhyloTree,
  nodeMap: Map<number, PhyloNode>,
  preorder: readonly number[],
): Map<number, bigint> {
  const sortedTaxa = [...tree.taxa].sort();
  const taxonIndex = new Map<string, number>();
  for (let i = 0; i < sortedTaxa.length; i++) {
    taxonIndex.set(sortedTaxa[i]!, i);
  }

  // Fallback registration for any leaf whose label was absent from tree.taxa
  let nextIdx = sortedTaxa.length;
  for (const id of preorder) {
    const node = nodeMap.get(id)!;
    if (node.children.length === 0 && node.name !== undefined && !taxonIndex.has(node.name)) {
      taxonIndex.set(node.name, nextIdx++);
    }
  }

  const fullMask = nextIdx > 0 ? (1n << BigInt(nextIdx)) - 1n : 0n;
  const subtreeMask = new Map<number, bigint>();
  const canonicalSplits = new Map<number, bigint>();

  for (let i = preorder.length - 1; i >= 0; i--) {
    const id = preorder[i]!;
    const node = nodeMap.get(id)!;
    if (node.children.length === 0) {
      const idx = node.name !== undefined ? taxonIndex.get(node.name) : undefined;
      subtreeMask.set(id, idx !== undefined ? 1n << BigInt(idx) : 0n);
      continue;
    }

    let mask = 0n;
    for (const cid of node.children) {
      mask |= subtreeMask.get(cid) ?? 0n;
    }
    subtreeMask.set(id, mask);

    if (id !== tree.rootId && fullMask > 0n) {
      const compMask = fullMask ^ mask;
      const isTrivial =
        mask === 0n ||
        compMask === 0n ||
        (mask & (mask - 1n)) === 0n ||
        (compMask & (compMask - 1n)) === 0n;
      if (!isTrivial) {
        const canonical = (mask & 1n) !== 0n ? mask : compMask;
        canonicalSplits.set(id, canonical);
      }
    }
  }

  return canonicalSplits;
}

function addUndirectedEdge(
  adj: Map<number, UndirectedEdge[]>,
  a: number,
  b: number,
  edge: Omit<UndirectedEdge, 'to'>,
): void {
  let listA = adj.get(a);
  if (!listA) {
    listA = [];
    adj.set(a, listA);
  }
  listA.push({ to: b, ...edge });

  let listB = adj.get(b);
  if (!listB) {
    listB = [];
    adj.set(b, listB);
  }
  listB.push({ to: a, ...edge });
}

function removeUndirectedEdge(adj: Map<number, UndirectedEdge[]>, a: number, b: number): void {
  const listA = adj.get(a);
  if (listA) {
    const idx = listA.findIndex((e) => e.to === b);
    if (idx !== -1) listA.splice(idx, 1);
  }
  const listB = adj.get(b);
  if (listB) {
    const idx = listB.findIndex((e) => e.to === a);
    if (idx !== -1) listB.splice(idx, 1);
  }
}

/**
 * Reroots a phylogenetic tree by placing a new bifurcating root on the edge
 * directly above `outgroupNodeId`.
 *
 * - `splitFraction` (default `0.5`) is the fraction of the target edge length
 *   assigned to the outgroup branch (`outgroup.length = L * splitFraction`,
 *   sister side gets `L * (1 - splitFraction)`).
 * - Cleanly handles unrooted trifurcating/multifurcating roots (keeping them
 *   as internal nodes) and suppresses degree-2 old root nodes (merging their
 *   two incident edges' `length`, `rawLength`, and `support`).
 * - Preserves `node.support` on the EXACT same canonical undirected bipartition
 *   via taxon bitsets (preventing the phylotree.js v2.6.0 shifted-support bug).
 * - Never mutates the input tree.
 */
export function rerootAtOutgroup(
  tree: PhyloTree,
  outgroupNodeId: number,
  splitFraction = 0.5,
): PhyloTree {
  if (!Number.isFinite(splitFraction)) {
    throw new Error(`splitFraction must be finite, received ${splitFraction}.`);
  }
  const f = Math.min(1, Math.max(0, splitFraction));

  const nodeMap = buildNodeMap(tree);
  const preorder = getPreorder(nodeMap, tree.rootId);
  const reachable = new Set(preorder);

  if (outgroupNodeId === tree.rootId) {
    throw new Error(`Cannot reroot on the existing root node (${outgroupNodeId}).`);
  }
  const outgroupNode = nodeMap.get(outgroupNodeId);
  if (!outgroupNode || !reachable.has(outgroupNodeId)) {
    throw new Error(`Outgroup node ${outgroupNodeId} is not present in the tree.`);
  }
  const targetParentId = outgroupNode.parent;
  if (targetParentId === null || !reachable.has(targetParentId)) {
    throw new Error(`Outgroup node ${outgroupNodeId} has no valid parent edge.`);
  }

  // Record exact canonical undirected bipartitions before re-orienting edges.
  const canonicalSplits = computeNodeCanonicalSplits(tree, nodeMap, preorder);
  const adj = new Map<number, UndirectedEdge[]>();
  for (const id of preorder) {
    adj.set(id, []);
  }
  for (const id of preorder) {
    if (id === tree.rootId) continue;
    const node = nodeMap.get(id)!;
    if (node.parent === null) continue;
    addUndirectedEdge(adj, node.parent, id, {
      length: node.length,
      rawLength: node.rawLength,
      support: node.support,
      split: canonicalSplits.get(id),
    });
  }

  const oldRootId = tree.rootId;
  const oldRootEdges = adj.get(oldRootId) ?? [];
  const suppressOldRoot = oldRootEdges.length === 2;

  let lenToOutgroup: number;
  let rawLenToOutgroup: number;
  let lenToOther: number;
  let rawLenToOther: number;
  let splitSupport: number | undefined;
  let otherSideId: number;

  if (suppressOldRoot) {
    const edgeA = oldRootEdges[0]!;
    const edgeB = oldRootEdges[1]!;
    const mergedSupport = edgeA.support !== undefined ? edgeA.support : edgeB.support;
    const mergedSplit = edgeA.split !== undefined ? edgeA.split : edgeB.split;

    // Remove the old degree-2 root and collapse its two edges into one.
    removeUndirectedEdge(adj, oldRootId, edgeA.to);
    removeUndirectedEdge(adj, oldRootId, edgeB.to);
    adj.delete(oldRootId);

    if (targetParentId === oldRootId) {
      const outEdge = edgeA.to === outgroupNodeId ? edgeA : edgeB;
      const sibEdge = edgeA.to === outgroupNodeId ? edgeB : edgeA;
      otherSideId = sibEdge.to;
      lenToOutgroup = outEdge.length * f;
      rawLenToOutgroup = outEdge.rawLength * f;
      lenToOther = sibEdge.length + outEdge.length * (1 - f);
      rawLenToOther = sibEdge.rawLength + outEdge.rawLength * (1 - f);
      splitSupport = mergedSupport;
    } else {
      addUndirectedEdge(adj, edgeA.to, edgeB.to, {
        length: edgeA.length + edgeB.length,
        rawLength: edgeA.rawLength + edgeB.rawLength,
        support: mergedSupport,
        split: mergedSplit,
      });

      const targetEdge = (adj.get(targetParentId) ?? []).find((e) => e.to === outgroupNodeId)!;
      otherSideId = targetParentId;
      lenToOutgroup = targetEdge.length * f;
      rawLenToOutgroup = targetEdge.rawLength * f;
      lenToOther = targetEdge.length * (1 - f);
      rawLenToOther = targetEdge.rawLength * (1 - f);
      splitSupport = targetEdge.support;
      removeUndirectedEdge(adj, targetParentId, outgroupNodeId);
    }
  } else {
    const targetEdge = (adj.get(targetParentId) ?? []).find((e) => e.to === outgroupNodeId)!;
    otherSideId = targetParentId;
    lenToOutgroup = targetEdge.length * f;
    rawLenToOutgroup = targetEdge.rawLength * f;
    lenToOther = targetEdge.length * (1 - f);
    rawLenToOther = targetEdge.rawLength * (1 - f);
    splitSupport = targetEdge.support;
    removeUndirectedEdge(adj, targetParentId, outgroupNodeId);
  }

  // Decide ID for the new bifurcating root while keeping IDs contiguous when input is contiguous.
  const inputContiguous = tree.nodes.every((nd, idx) => nd.id === idx);
  let newRootId: number;
  if (suppressOldRoot) {
    newRootId = oldRootId;
  } else if (inputContiguous) {
    newRootId = tree.nodes.length;
  } else {
    let maxId = -1;
    for (const nd of tree.nodes) {
      if (nd.id > maxId) maxId = nd.id;
    }
    newRootId = maxId + 1;
  }

  adj.set(newRootId, []);
  // Attach split support once at the new root, preferring an internal endpoint
  // when one child is a leaf so degree-2 root suppression never hides support on a tip.
  const outIsLeaf = (nodeMap.get(outgroupNodeId)?.children.length ?? 0) === 0;
  const otherIsLeaf = (nodeMap.get(otherSideId)?.children.length ?? 0) === 0;
  const supportOnOther = outIsLeaf && !otherIsLeaf;
  addUndirectedEdge(adj, newRootId, outgroupNodeId, {
    length: lenToOutgroup,
    rawLength: rawLenToOutgroup,
    support: supportOnOther ? undefined : splitSupport,
    split: canonicalSplits.get(outgroupNodeId),
  });
  addUndirectedEdge(adj, newRootId, otherSideId, {
    length: lenToOther,
    rawLength: rawLenToOther,
    support: supportOnOther ? splitSupport : undefined,
    split: canonicalSplits.get(outgroupNodeId),
  });

  // Orient the undirected graph outward from newRootId using iterative DFS.
  const newNodeMap = new Map<number, PhyloNode>();
  for (const id of preorder) {
    if (suppressOldRoot && id === oldRootId) continue;
    const orig = nodeMap.get(id)!;
    const cloned: PhyloNode = {
      id: orig.id,
      parent: null,
      children: [],
      length: 0,
      rawLength: 0,
    };
    if (orig.name !== undefined) cloned.name = orig.name;
    newNodeMap.set(id, cloned);
  }
  newNodeMap.set(newRootId, {
    id: newRootId,
    parent: null,
    children: [],
    length: 0,
    rawLength: 0,
  });

  const strandedLeafSupports: Array<{ parentId: number; support: number }> = [];
  const stack: Array<{ id: number; parent: number | null }> = [{ id: newRootId, parent: null }];
  while (stack.length > 0) {
    const { id, parent } = stack.pop()!;
    const current = newNodeMap.get(id)!;
    const edges = adj.get(id) ?? [];
    for (const edge of edges) {
      if (edge.to === parent) continue;
      const child = newNodeMap.get(edge.to)!;
      current.children.push(edge.to);
      child.parent = id;
      child.length = edge.length;
      child.rawLength = edge.rawLength;
      if (edge.support !== undefined) {
        const origIsLeaf = (nodeMap.get(edge.to)?.children.length ?? 0) === 0;
        if (suppressOldRoot && origIsLeaf && id !== newRootId) {
          strandedLeafSupports.push({ parentId: id, support: edge.support });
        } else {
          child.support = edge.support;
        }
      }
      stack.push({ id: edge.to, parent: id });
    }
  }

  // Re-attach any degree-2 merged support that oriented onto a leaf to the nearest
  // free non-root internal ancestor so Newick/Pixi/SVG never drop it silently.
  for (const { parentId, support } of strandedLeafSupports) {
    let cursor: number | null = parentId;
    while (cursor !== null && cursor !== newRootId) {
      const candidate = newNodeMap.get(cursor);
      if (!candidate) break;
      if (candidate.support === undefined) {
        candidate.support = support;
        break;
      }
      cursor = candidate.parent;
    }
  }

  // Keep output nodes sorted by id so contiguous trees remain array-index aligned.
  const newNodes = [...newNodeMap.values()].sort((a, b) => a.id - b.id);
  let negativeBranchCount = 0;
  for (const nd of newNodes) {
    if (nd.length < 0) negativeBranchCount++;
  }

  return {
    nodes: newNodes,
    rootId: newRootId,
    rooted: true,
    method: tree.method,
    negativeBranchMode: tree.negativeBranchMode,
    negativeBranchCount,
    ...cloneMetadata(tree),
  };
}

/**
 * Finds the exact midpoint root on the longest tip-to-tip path in Float64 precision.
 * Uses iterative post-order subtree DP (exact even in the presence of negative edge weights
 * and stack-safe on 50k+ taxa).
 */
export function findMidpointRoot(tree: PhyloTree): MidpointRootResult {
  const nodeMap = buildNodeMap(tree);
  const preorder = getPreorder(nodeMap, tree.rootId);
  if (preorder.length < 2) {
    throw new Error('Cannot find midpoint root on a tree with fewer than 2 nodes.');
  }

  const bestDist = new Map<number, number>();
  const bestTip = new Map<number, number>();
  const bestChild = new Map<number, number>();

  let diameter = -Infinity;
  let tipA = -1;
  let tipB = -1;
  let lcaId = -1;
  let lcaChildA = -1;
  let lcaChildB = -1;

  for (let i = preorder.length - 1; i >= 0; i--) {
    const id = preorder[i]!;
    const node = nodeMap.get(id)!;
    if (node.children.length === 0) {
      bestDist.set(id, 0);
      bestTip.set(id, id);
      continue;
    }

    let max1 = -Infinity;
    let tip1 = -1;
    let child1 = -1;
    let max2 = -Infinity;
    let tip2 = -1;
    let child2 = -1;

    for (const cid of node.children) {
      const child = nodeMap.get(cid)!;
      const cand = child.length + (bestDist.get(cid) ?? 0);
      const cTip = bestTip.get(cid) ?? cid;
      if (cand > max1) {
        max2 = max1;
        tip2 = tip1;
        child2 = child1;
        max1 = cand;
        tip1 = cTip;
        child1 = cid;
      } else if (cand > max2) {
        max2 = cand;
        tip2 = cTip;
        child2 = cid;
      }
    }

    bestDist.set(id, max1);
    bestTip.set(id, tip1);
    bestChild.set(id, child1);

    if (node.children.length >= 2) {
      const span = max1 + max2;
      if (span > diameter) {
        diameter = span;
        tipA = tip1;
        tipB = tip2;
        lcaId = id;
        lcaChildA = child1;
        lcaChildB = child2;
      }
    } else if (id === tree.rootId && max1 > diameter) {
      // Degenerate root with a single child acts as the other tip.
      diameter = max1;
      tipA = id;
      tipB = tip1;
      lcaId = id;
      lcaChildA = -1;
      lcaChildB = child1;
    }
  }

  if (lcaId === -1 || tipA === -1 || tipB === -1) {
    throw new Error('Could not locate a valid tip-to-tip diameter path.');
  }

  // Reconstruct directed edge list along path tipA -> lcaId -> tipB.
  interface PathEdge {
    from: number;
    to: number;
    edgeNodeId: number;
    length: number;
  }

  const upEdges: PathEdge[] = [];
  if (lcaChildA !== -1) {
    let cur = tipA;
    while (cur !== lcaId) {
      const node = nodeMap.get(cur)!;
      const parent = node.parent!;
      upEdges.push({ from: cur, to: parent, edgeNodeId: cur, length: node.length });
      cur = parent;
    }
  }

  const downEdges: PathEdge[] = [];
  if (lcaChildB !== -1) {
    let cur = tipB;
    while (cur !== lcaId) {
      const node = nodeMap.get(cur)!;
      const parent = node.parent!;
      downEdges.push({ from: parent, to: cur, edgeNodeId: cur, length: node.length });
      cur = parent;
    }
    downEdges.reverse();
  }

  const pathEdges = [...upEdges, ...downEdges];
  if (pathEdges.length === 0) {
    const fallback = preorder.find((id) => id !== tree.rootId)!;
    return { edgeNodeId: fallback, splitFraction: 0.5, diameter: 0 };
  }

  if (diameter <= 0) {
    return {
      edgeNodeId: pathEdges[0]!.edgeNodeId,
      splitFraction: 0.5,
      diameter,
    };
  }

  const target = diameter * 0.5;
  let acc = 0;

  for (const edge of pathEdges) {
    const nextAcc = acc + edge.length;
    if (edge.length > 0 && acc <= target && nextAcc >= target) {
      const offsetFromFrom = target - acc;
      const edgeNode = nodeMap.get(edge.edgeNodeId)!;
      // splitFraction is measured from `edgeNodeId` (child) toward its parent.
      const distFromChild =
        edge.to === edge.edgeNodeId ? edge.length - offsetFromFrom : offsetFromFrom;
      const rawFraction = edgeNode.length !== 0 ? distFromChild / edgeNode.length : 0.5;
      return {
        edgeNodeId: edge.edgeNodeId,
        splitFraction: Math.min(1, Math.max(0, rawFraction)),
        diameter,
      };
    }
    acc = nextAcc;
  }

  // Fallback for extreme floating-point boundary rounding
  const lastEdge = pathEdges[pathEdges.length - 1]!;
  return {
    edgeNodeId: lastEdge.edgeNodeId,
    splitFraction: 0.5,
    diameter,
  };
}

/**
 * Reroots a tree at its exact longest tip-to-tip path midpoint.
 * Never mutates the input tree.
 */
export function rerootAtMidpoint(tree: PhyloTree): PhyloTree {
  const { edgeNodeId, splitFraction } = findMidpointRoot(tree);
  return rerootAtOutgroup(tree, edgeNodeId, splitFraction);
}

/**
 * Returns a copy of `tree` with each internal node's `children` sorted by
 * ascending (`'asc'`) or descending (`'desc'`) descendant leaf count.
 * Tie-breaks deterministically by smallest subtree label, then node ID.
 * Never mutates the input tree.
 */
export function ladderizeTree(tree: PhyloTree, direction: 'asc' | 'desc'): PhyloTree {
  const nodeMap = buildNodeMap(tree);
  const preorder = getPreorder(nodeMap, tree.rootId);

  const leafCount = new Map<number, number>();
  const minLabel = new Map<number, string>();

  for (let i = preorder.length - 1; i >= 0; i--) {
    const id = preorder[i]!;
    const node = nodeMap.get(id)!;
    if (node.children.length === 0) {
      leafCount.set(id, 1);
      minLabel.set(id, node.name ?? `~${id}`);
      continue;
    }

    let count = 0;
    let smallest = '';
    for (const cid of node.children) {
      count += leafCount.get(cid) ?? 0;
      const lbl = minLabel.get(cid) ?? '';
      if (smallest === '' || lbl < smallest) {
        smallest = lbl;
      }
    }
    leafCount.set(id, count);
    minLabel.set(id, smallest);
  }

  const sign = direction === 'asc' ? 1 : -1;
  const newNodes: PhyloNode[] = tree.nodes.map((node) => {
    const children = [...node.children];
    if (children.length > 1) {
      children.sort((a, b) => {
        const countDiff = (leafCount.get(a) ?? 0) - (leafCount.get(b) ?? 0);
        if (countDiff !== 0) return sign * countDiff;
        const la = minLabel.get(a) ?? '';
        const lb = minLabel.get(b) ?? '';
        if (la < lb) return -1;
        if (la > lb) return 1;
        return a - b;
      });
    }
    const copy: PhyloNode = {
      id: node.id,
      parent: node.parent,
      children,
      length: node.length,
      rawLength: node.rawLength,
    };
    if (node.name !== undefined) copy.name = node.name;
    if (node.support !== undefined) copy.support = node.support;
    if (node.height !== undefined) copy.height = node.height;
    return copy;
  });

  return {
    nodes: newNodes,
    rootId: tree.rootId,
    rooted: tree.rooted,
    method: tree.method,
    negativeBranchMode: tree.negativeBranchMode,
    negativeBranchCount: tree.negativeBranchCount,
    ...cloneMetadata(tree),
  };
}

/**
 * Produces a display copy of `tree` where each requested internal node is collapsed
 * into a leaf-like tip (`children: []`) keeping its exact original node `id`.
 * Hidden descendant nodes are omitted from the display copy so layouts, Flatbush
 * hit-testing, and SVG export only process visible nodes.
 * Never mutates the input tree.
 */
export function applyCollapsedClades(
  tree: PhyloTree,
  collapsedNodeIds: readonly number[],
): CollapsedCladesResult {
  const nodeMap = buildNodeMap(tree);
  const preorder = getPreorder(nodeMap, tree.rootId);
  const requested = new Set(collapsedNodeIds);

  // Compute descendant leaf counts and first/last leaf names via iterative post-order.
  const leafCount = new Map<number, number>();
  const firstLeaf = new Map<number, string>();
  const lastLeaf = new Map<number, string>();

  for (let i = preorder.length - 1; i >= 0; i--) {
    const id = preorder[i]!;
    const node = nodeMap.get(id)!;
    if (node.children.length === 0) {
      leafCount.set(id, 1);
      if (node.name) {
        firstLeaf.set(id, node.name);
        lastLeaf.set(id, node.name);
      }
      continue;
    }

    let count = 0;
    let first: string | undefined;
    let last: string | undefined;
    for (const cid of node.children) {
      count += leafCount.get(cid) ?? 0;
      const cf = firstLeaf.get(cid);
      const cl = lastLeaf.get(cid);
      if (first === undefined && cf !== undefined) first = cf;
      if (cl !== undefined) last = cl;
    }
    leafCount.set(id, count);
    if (first !== undefined) firstLeaf.set(id, first);
    if (last !== undefined) lastLeaf.set(id, last);
  }

  const collapsedCounts: Record<number, number> = {};
  const collapsedNames: Record<number, string> = {};
  const displayNodes: PhyloNode[] = [];
  const visibleTaxa: string[] = [];

  const stack: number[] = [tree.rootId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    const orig = nodeMap.get(id);
    if (!orig) continue;

    const shouldCollapse =
      id !== tree.rootId && orig.children.length > 0 && requested.has(id);

    if (shouldCollapse) {
      const count = leafCount.get(id) ?? 0;
      const first = firstLeaf.get(id);
      const last = lastLeaf.get(id);
      const summary =
        first && last && first !== last
          ? `${count} taxa (${first}…${last})`
          : `${count} taxa`;

      collapsedCounts[id] = count;
      collapsedNames[id] = summary;

      const tipCopy: PhyloNode = {
        id: orig.id,
        name: summary,
        parent: orig.parent,
        children: [],
        length: orig.length,
        rawLength: orig.rawLength,
      };
      if (orig.support !== undefined) tipCopy.support = orig.support;
      if (orig.height !== undefined) tipCopy.height = orig.height;
      displayNodes.push(tipCopy);
      visibleTaxa.push(summary);
      continue;
    }

    const nodeCopy: PhyloNode = {
      id: orig.id,
      parent: orig.parent,
      children: [...orig.children],
      length: orig.length,
      rawLength: orig.rawLength,
    };
    if (orig.name !== undefined) nodeCopy.name = orig.name;
    if (orig.support !== undefined) nodeCopy.support = orig.support;
    if (orig.height !== undefined) nodeCopy.height = orig.height;
    displayNodes.push(nodeCopy);

    if (orig.children.length === 0 && orig.name !== undefined) {
      visibleTaxa.push(orig.name);
    }

    for (let i = orig.children.length - 1; i >= 0; i--) {
      stack.push(orig.children[i]!);
    }
  }

  displayNodes.sort((a, b) => a.id - b.id);
  let negativeBranchCount = 0;
  for (const nd of displayNodes) {
    if (nd.length < 0) negativeBranchCount++;
  }

  return {
    tree: {
      nodes: displayNodes,
      rootId: tree.rootId,
      rooted: tree.rooted,
      method: tree.method,
      negativeBranchMode: tree.negativeBranchMode,
      taxa: visibleTaxa,
      negativeBranchCount,
      tieWarnings: tree.tieWarnings.map((w) => ({
        ...w,
        pairA: [w.pairA[0], w.pairA[1]] as [number, number],
        pairB: [w.pairB[0], w.pairB[1]] as [number, number],
      })),
      steps: tree.steps.map((s) => ({ ...s })),
    },
    collapsedCounts,
    collapsedNames,
  };
}
