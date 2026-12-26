import type {
  AgglomerationStep,
  DistanceMatrix,
  PhyloNode,
  PhyloTree,
  TieWarning,
} from '../types.ts';

const TIE_EPS = 1e-12;

/**
 * Shared Lance–Williams hierarchical agglomerative clustering engine for:
 *  - UPGMA (weighted = false): leaf-count weighted average (n_i * d_ik + n_j * d_jk) / (n_i + n_j)
 *  - WPGMA (weighted = true):  McQuitty equal-weight average (d_ik + d_jk) / 2
 */
function runPairGroupMethod(matrix: DistanceMatrix, mode: 'upgma' | 'wpgma'): PhyloTree {
  const n = matrix.n;
  if (n < 3) throw new Error(`${mode.toUpperCase()} requires at least 3 taxa.`);

  const totalNodes = 2 * n - 1;
  const dist = new Float64Array(totalNodes * totalNodes);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      dist[i * totalNodes + j] = matrix.data[i * n + j]!;
    }
  }

  const nodes: PhyloNode[] = [];
  const active: number[] = [];
  const sizes = new Int32Array(totalNodes);
  const heights = new Float64Array(totalNodes);

  for (let i = 0; i < n; i++) {
    nodes.push({
      id: i,
      name: matrix.taxa[i],
      parent: null,
      children: [],
      length: 0,
      rawLength: 0,
      height: 0,
    });
    active.push(i);
    sizes[i] = 1;
    heights[i] = 0;
  }

  const tieWarnings: TieWarning[] = [];
  const steps: AgglomerationStep[] = [];
  let nextNodeId = n;
  let stepNum = 0;

  while (active.length > 1) {
    stepNum++;
    let minD = Infinity;
    let bestPosA = 0;
    let bestPosB = 1;

    for (let a = 0; a < active.length; a++) {
      const idA = active[a]!;
      for (let b = a + 1; b < active.length; b++) {
        const idB = active[b]!;
        const d = dist[idA * totalNodes + idB]!;
        if (d < minD - TIE_EPS) {
          minD = d;
          bestPosA = a;
          bestPosB = b;
        } else if (Math.abs(d - minD) <= TIE_EPS) {
          tieWarnings.push({
            step: stepNum,
            pairA: [active[bestPosA]!, active[bestPosB]!],
            pairB: [idA, idB],
            delta: Math.abs(d - minD),
          });
        }
      }
    }

    const idA = active[bestPosA]!;
    const idB = active[bestPosB]!;
    const sizeA = sizes[idA]!;
    const sizeB = sizes[idB]!;
    const newHeight = minD / 2;
    const lenA = newHeight - heights[idA]!;
    const lenB = newHeight - heights[idB]!;

    const newNodeId = nextNodeId++;
    nodes.push({
      id: newNodeId,
      parent: null,
      children: [idA, idB],
      length: 0,
      rawLength: 0,
      height: newHeight,
    });

    const nodeA = nodes[idA]!;
    const nodeB = nodes[idB]!;
    nodeA.parent = newNodeId;
    nodeB.parent = newNodeId;
    nodeA.length = lenA;
    nodeB.length = lenB;
    nodeA.rawLength = lenA;
    nodeB.rawLength = lenB;

    sizes[newNodeId] = sizeA + sizeB;
    heights[newNodeId] = newHeight;

    // Lance–Williams distance update
    for (let k = 0; k < active.length; k++) {
      const idK = active[k]!;
      if (idK === idA || idK === idB) continue;
      const dAK = dist[idA * totalNodes + idK]!;
      const dBK = dist[idB * totalNodes + idK]!;
      const newDist =
        mode === 'upgma'
          ? (sizeA * dAK + sizeB * dBK) / (sizeA + sizeB)
          : 0.5 * (dAK + dBK);

      dist[newNodeId * totalNodes + idK] = newDist;
      dist[idK * totalNodes + newNodeId] = newDist;
    }

    steps.push({
      step: stepNum,
      activeCount: active.length,
      mergedA: idA,
      mergedB: idB,
      newNodeId,
      labelA: nodeA.name ?? `Node_${idA}`,
      labelB: nodeB.name ?? `Node_${idB}`,
      branchLengthA: lenA,
      branchLengthB: lenB,
      rawBranchLengthA: lenA,
      rawBranchLengthB: lenB,
      criterionValue: minD,
    });

    // Replace active pair with merged node
    active.splice(bestPosB, 1);
    active.splice(bestPosA, 1);
    active.push(newNodeId);
  }

  return {
    nodes,
    rootId: active[0]!,
    rooted: true,
    method: mode,
    negativeBranchMode: 'raw',
    taxa: [...matrix.taxa],
    negativeBranchCount: nodes.filter((nd) => nd.length < 0).length,
    tieWarnings,
    steps,
  };
}

/** UPGMA: leaf-count weighted Lance–Williams average linkage (assumes strict molecular clock). */
export function buildUPGMA(matrix: DistanceMatrix): PhyloTree {
  return runPairGroupMethod(matrix, 'upgma');
}

/** WPGMA: equal-weight McQuitty average linkage. */
export function buildWPGMA(matrix: DistanceMatrix): PhyloTree {
  return runPairGroupMethod(matrix, 'wpgma');
}
