import type {
  AgglomerationStep,
  DistanceMatrix,
  NegativeBranchMode,
  PhyloNode,
  PhyloTree,
  TieWarning,
} from '../types.ts';

const TIE_EPS = 1e-12;

/**
 * Applies negative branch-length handling to a sibling pair (rawA, rawB).
 *
 * CRITICAL (Kuhner & Felsenstein 1994):
 * When b_i < 0, set b_i = 0 and ADD the signed negative value to sibling b_j:
 *   b_j = b_j + b_i   (reducing b_j by |b_i| so b_i + b_j is preserved!)
 * Never add |b_i| — that doubles the distortion.
 */
export function adjustSiblingBranches(
  rawA: number,
  rawB: number,
  mode: NegativeBranchMode,
): [number, number] {
  if (mode === 'raw') {
    return [rawA, rawB];
  }
  if (mode === 'clamp') {
    return [rawA < 0 ? 0 : rawA, rawB < 0 ? 0 : rawB];
  }
  // kuhner-felsenstein sibling reduction
  let a = rawA;
  let b = rawB;
  if (a < 0 && b >= 0) {
    b = b + a; // reduces b by |a|
    a = 0;
    if (b < 0) b = 0;
  } else if (b < 0 && a >= 0) {
    a = a + b; // reduces a by |b|
    b = 0;
    if (a < 0) a = 0;
  } else if (a < 0 && b < 0) {
    a = 0;
    b = 0;
  }
  return [a, b];
}

function runNJFamily(
  matrix: DistanceMatrix,
  variant: 'nj' | 'bionj',
  negativeBranchMode: NegativeBranchMode = 'raw',
): PhyloTree {
  const n = matrix.n;
  if (n < 3) {
    throw new Error(`${variant.toUpperCase()} requires at least 3 taxa.`);
  }

  // Max nodes created in unrooted binary tree with n leaves is 2n - 2
  const maxNodes = 2 * n - 2;
  const dist = new Float64Array(maxNodes * maxNodes);
  const variance = variant === 'bionj' ? new Float64Array(maxNodes * maxNodes) : null;

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const val = matrix.data[i * n + j]!;
      dist[i * maxNodes + j] = val;
      if (variance) variance[i * maxNodes + j] = val;
    }
  }

  const nodes: PhyloNode[] = [];
  const active: number[] = [];

  for (let i = 0; i < n; i++) {
    nodes.push({
      id: i,
      name: matrix.taxa[i],
      parent: null,
      children: [],
      length: 0,
      rawLength: 0,
    });
    active.push(i);
  }

  const rowSums = new Float64Array(maxNodes);
  const tieWarnings: TieWarning[] = [];
  const steps: AgglomerationStep[] = [];
  let nextNodeId = n;
  let stepNum = 0;

  while (active.length > 3) {
    stepNum++;
    const r = active.length;

    // Compute row sums R_i = sum_{k in active} D_{i,k}
    for (let a = 0; a < r; a++) {
      const idA = active[a]!;
      let sum = 0;
      const offset = idA * maxNodes;
      for (let b = 0; b < r; b++) {
        if (a !== b) sum += dist[offset + active[b]!]!;
      }
      rowSums[idA] = sum;
    }

    // Find minimum Q(i, j) = (r - 2) * D_{i,j} - R_i - R_j
    let minQ = Infinity;
    let bestPosA = 0;
    let bestPosB = 1;

    for (let a = 0; a < r; a++) {
      const idA = active[a]!;
      const offsetA = idA * maxNodes;
      const sumA = rowSums[idA]!;
      for (let b = a + 1; b < r; b++) {
        const idB = active[b]!;
        const q = (r - 2) * dist[offsetA + idB]! - sumA - rowSums[idB]!;
        if (q < minQ - TIE_EPS) {
          minQ = q;
          bestPosA = a;
          bestPosB = b;
        } else if (Math.abs(q - minQ) <= TIE_EPS) {
          tieWarnings.push({
            step: stepNum,
            pairA: [active[bestPosA]!, active[bestPosB]!],
            pairB: [idA, idB],
            delta: Math.abs(q - minQ),
          });
        }
      }
    }

    const idA = active[bestPosA]!;
    const idB = active[bestPosB]!;
    const dAB = dist[idA * maxNodes + idB]!;

    // Raw limb lengths (Studier & Keppler 1988)
    const rawLenA = 0.5 * dAB + (rowSums[idA]! - rowSums[idB]!) / (2 * (r - 2));
    const rawLenB = dAB - rawLenA;
    const [lenA, lenB] = adjustSiblingBranches(rawLenA, rawLenB, negativeBranchMode);

    // BioNJ variance-minimizing lambda (Gascuel 1997)
    let lambda = 0.5;
    if (variance) {
      const vAB = variance[idA * maxNodes + idB]!;
      if (vAB > 0) {
        let num = 0;
        for (let k = 0; k < r; k++) {
          const idK = active[k]!;
          if (idK === idA || idK === idB) continue;
          num += variance[idB * maxNodes + idK]! - variance[idA * maxNodes + idK]!;
        }
        lambda = 0.5 + num / (2 * (r - 2) * vAB);
        if (lambda < 0) lambda = 0;
        else if (lambda > 1) lambda = 1;
      }
    }

    const newNodeId = nextNodeId++;
    nodes.push({
      id: newNodeId,
      parent: null,
      children: [idA, idB],
      length: 0,
      rawLength: 0,
    });

    const nodeA = nodes[idA]!;
    const nodeB = nodes[idB]!;
    nodeA.parent = newNodeId;
    nodeB.parent = newNodeId;
    nodeA.length = lenA;
    nodeB.length = lenB;
    nodeA.rawLength = rawLenA;
    nodeB.rawLength = rawLenB;

    // Distance and variance matrix updates
    const vAB = variance ? variance[idA * maxNodes + idB]! : 0;
    for (let k = 0; k < r; k++) {
      const idK = active[k]!;
      if (idK === idA || idK === idB) continue;

      const dAK = dist[idA * maxNodes + idK]!;
      const dBK = dist[idB * maxNodes + idK]!;

      let newDist: number;
      if (variant === 'bionj' && variance) {
        newDist =
          lambda * (dAK - rawLenA) + (1 - lambda) * (dBK - rawLenB);
        const vAK = variance[idA * maxNodes + idK]!;
        const vBK = variance[idB * maxNodes + idK]!;
        const newVar =
          lambda * (vAK - rawLenA) +
          (1 - lambda) * (vBK - rawLenB) -
          lambda * (1 - lambda) * vAB;
        variance[newNodeId * maxNodes + idK] = newVar;
        variance[idK * maxNodes + newNodeId] = newVar;
      } else {
        newDist = 0.5 * (dAK + dBK - dAB);
      }

      dist[newNodeId * maxNodes + idK] = newDist;
      dist[idK * maxNodes + newNodeId] = newDist;
    }

    steps.push({
      step: stepNum,
      activeCount: r,
      mergedA: idA,
      mergedB: idB,
      newNodeId,
      labelA: nodeA.name ?? `Node_${idA}`,
      labelB: nodeB.name ?? `Node_${idB}`,
      branchLengthA: lenA,
      branchLengthB: lenB,
      rawBranchLengthA: rawLenA,
      rawBranchLengthB: rawLenB,
      criterionValue: minQ,
      lambda: variant === 'bionj' ? lambda : undefined,
    });

    active.splice(bestPosB, 1);
    active.splice(bestPosA, 1);
    active.push(newNodeId);
  }

  // Close the exact unrooted trifurcation on the final 3 active nodes (i, j, k)
  const idI = active[0]!;
  const idJ = active[1]!;
  const idK = active[2]!;

  const dIJ = dist[idI * maxNodes + idJ]!;
  const dIK = dist[idI * maxNodes + idK]!;
  const dJK = dist[idJ * maxNodes + idK]!;

  const rawI = 0.5 * (dIJ + dIK - dJK);
  const rawJ = 0.5 * (dIJ + dJK - dIK);
  const rawK = 0.5 * (dIK + dJK - dIJ);

  const [lenI, lenJ] = adjustSiblingBranches(rawI, rawJ, negativeBranchMode);
  const lenK = negativeBranchMode === 'raw' ? rawK : Math.max(0, rawK);

  const rootId = nextNodeId++;
  nodes.push({
    id: rootId,
    parent: null,
    children: [idI, idJ, idK],
    length: 0,
    rawLength: 0,
  });

  for (const [cid, len, rawLen] of [
    [idI, lenI, rawI],
    [idJ, lenJ, rawJ],
    [idK, lenK, rawK],
  ] as const) {
    const child = nodes[cid]!;
    child.parent = rootId;
    child.length = len;
    child.rawLength = rawLen;
  }

  return {
    nodes,
    rootId,
    rooted: false,
    method: variant,
    negativeBranchMode,
    taxa: [...matrix.taxa],
    negativeBranchCount: nodes.filter((nd) => nd.length < 0).length,
    tieWarnings,
    steps,
  };
}

/**
 * Canonical Neighbor-Joining (Saitou & Nei 1987; Studier & Keppler 1988).
 */
export function buildNJ(
  matrix: DistanceMatrix,
  negativeBranchMode: NegativeBranchMode = 'raw',
): PhyloTree {
  return runNJFamily(matrix, 'nj', negativeBranchMode);
}

/**
 * BioNJ (Gascuel 1997): variance-weighted Neighbor-Joining.
 * Produces identical output to NJ on exact additive data, higher accuracy on noisy data.
 */
export function buildBioNJ(
  matrix: DistanceMatrix,
  negativeBranchMode: NegativeBranchMode = 'raw',
): PhyloTree {
  return runNJFamily(matrix, 'bionj', negativeBranchMode);
}
