import type { DistanceMatrix, PhyloTree, PrecisionAudit } from '../types.ts';

/**
 * Evaluates the 4-point additivity condition across quartets in a distance matrix.
 * A matrix is exactly additive iff for every quartet (i, j, k, l), the two largest
 * of {d_ij+d_kl, d_ik+d_jl, d_il+d_jk} are equal.
 */
export function computeFourPointResidual(
  matrix: DistanceMatrix,
  maxQuartets = 5000,
): { maxResidual: number; meanResidual: number } {
  const { n, data } = matrix;
  if (n < 4) return { maxResidual: 0, meanResidual: 0 };

  let count = 0;
  let sum = 0;
  let max = 0;

  outer: for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dij = data[i * n + j]!;
      for (let k = j + 1; k < n; k++) {
        const dik = data[i * n + k]!;
        const djk = data[j * n + k]!;
        for (let l = k + 1; l < n; l++) {
          const s1 = dij + data[k * n + l]!;
          const s2 = dik + data[j * n + l]!;
          const s3 = data[i * n + l]! + djk;

          // Sort 3 values ascending
          let a = s1;
          let b = s2;
          let c = s3;
          if (a > b) [a, b] = [b, a];
          if (b > c) [b, c] = [c, b];
          if (a > b) [a, b] = [b, a];

          const residual = c - b;
          if (residual > max) max = residual;
          sum += residual;
          count++;
          if (count >= maxQuartets) break outer;
        }
      }
    }
  }

  return {
    maxResidual: max,
    meanResidual: count > 0 ? sum / count : 0,
  };
}

/**
 * Evaluates the ultrametric (strict molecular clock) condition across triples.
 * A matrix is ultrametric iff for every triple (i, j, k), the two largest distances are equal.
 */
export function computeUltrametricResidual(
  matrix: DistanceMatrix,
  tolerance = 1e-6,
): { maxResidual: number; pass: boolean } {
  const { n, data } = matrix;
  if (n < 3) return { maxResidual: 0, pass: true };

  let max = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dij = data[i * n + j]!;
      for (let k = j + 1; k < n; k++) {
        let a = dij;
        let b = data[i * n + k]!;
        let c = data[j * n + k]!;
        if (a > b) [a, b] = [b, a];
        if (b > c) [b, c] = [c, b];
        if (a > b) [a, b] = [b, a];
        const residual = c - b;
        if (residual > max) max = residual;
      }
    }
  }

  return { maxResidual: max, pass: max <= tolerance };
}

/**
 * Extracts canonical unrooted bipartitions (splits) and their branch lengths
 * using exact BigInt bitsets keyed by a fixed shared taxon order.
 */
export function extractCanonicalSplits(
  tree: PhyloTree,
  taxaOrder: readonly string[],
): Map<bigint, number> {
  const n = taxaOrder.length;
  const taxonIndex = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    taxonIndex.set(taxaOrder[i]!, i);
  }
  const fullMask = (1n << BigInt(n)) - 1n;
  const splits = new Map<bigint, number>();
  const nodeById = new Map(tree.nodes.map((node) => [node.id, node]));

  const dfs = (nodeId: number): bigint => {
    const node = nodeById.get(nodeId)!;
    if (node.children.length === 0) {
      const idx = node.name !== undefined ? taxonIndex.get(node.name) : undefined;
      return idx !== undefined ? 1n << BigInt(idx) : 0n;
    }

    let mask = 0n;
    for (const cid of node.children) {
      const childMask = dfs(cid);
      const childNode = nodeById.get(cid)!;
      // Record non-trivial internal edges (at least 2 taxa on each side)
      const compMask = fullMask ^ childMask;
      const isTrivial =
        childMask === 0n ||
        compMask === 0n ||
        (childMask & (childMask - 1n)) === 0n ||
        (compMask & (compMask - 1n)) === 0n;

      if (!isTrivial) {
        // Canonicalize: always include taxon 0 in the bitset
        const canonical = (childMask & 1n) !== 0n ? childMask : compMask;
        splits.set(canonical, (splits.get(canonical) ?? 0) + childNode.length);
      }
      mask |= childMask;
    }
    return mask;
  };

  dfs(tree.rootId);
  return splits;
}

export interface TreeComparisonResult {
  rfDistance: number;
  normalizedRF: number;
  maxRF: number;
  kfBranchScore: number;
  sharedSplits: number;
  totalSplitsA: number;
  totalSplitsB: number;
}

/**
 * Computes Robinson–Foulds (RF), normalized RF, and Kuhner–Felsenstein (KF)
 * branch score between two trees on the same taxon set.
 */
export function compareTrees(treeA: PhyloTree, treeB: PhyloTree): TreeComparisonResult {
  const taxaOrder = [...treeA.taxa].sort();
  const splitsA = extractCanonicalSplits(treeA, taxaOrder);
  const splitsB = extractCanonicalSplits(treeB, taxaOrder);

  const allKeys = new Set<bigint>([...splitsA.keys(), ...splitsB.keys()]);
  let rf = 0;
  let shared = 0;
  let kfSumSq = 0;

  for (const key of allKeys) {
    const inA = splitsA.has(key);
    const inB = splitsB.has(key);
    const lenA = splitsA.get(key) ?? 0;
    const lenB = splitsB.get(key) ?? 0;
    const diff = lenA - lenB;
    kfSumSq += diff * diff;

    if (inA && inB) {
      shared++;
    } else {
      rf++;
    }
  }

  const maxRF = splitsA.size + splitsB.size;
  return {
    rfDistance: rf,
    normalizedRF: maxRF > 0 ? rf / maxRF : 0,
    maxRF,
    kfBranchScore: Math.sqrt(kfSumSq),
    sharedSplits: shared,
    totalSplitsA: splitsA.size,
    totalSplitsB: splitsB.size,
  };
}

/**
 * Generates a full Precision Auditor summary for a tree + its source distance matrix.
 */
export function auditTreePrecision(
  tree: PhyloTree,
  matrix: DistanceMatrix,
  saturatedPairCount = 0,
): PrecisionAudit {
  const fourPoint = computeFourPointResidual(matrix);
  const ultra = computeUltrametricResidual(matrix);
  return {
    negativeBranchCount: tree.negativeBranchCount,
    fourPointMaxResidual: fourPoint.maxResidual,
    fourPointMeanResidual: fourPoint.meanResidual,
    ultrametricMaxResidual: ultra.maxResidual,
    ultrametricPass: ultra.pass,
    tieWarningCount: tree.tieWarnings.length,
    saturatedPairCount,
  };
}
