import { adjustSiblingBranches } from '../../core/phylo/clustering/nj.ts';
import type {
  AgglomerationStep,
  DistanceMatrix,
  PhyloTree,
} from '../../core/phylo/types.ts';

export const DEFAULT_TIE_EPS = 1e-12;

export function formatDistance(value: number, decimals = 5): string {
  if (!Number.isFinite(value)) {
    if (Number.isNaN(value)) return 'NaN';
    return value > 0 ? '∞' : '-∞';
  }
  const threshold = 0.5 * 10 ** -decimals;
  const normalized = Math.abs(value) < threshold ? 0 : value;
  return normalized.toFixed(decimals);
}

export function formatSignedDelta(value: number, decimals = 5): string {
  if (!Number.isFinite(value)) {
    return formatDistance(value, decimals);
  }
  const threshold = 0.5 * 10 ** -decimals;
  if (Math.abs(value) < threshold) {
    return (0).toFixed(decimals);
  }
  return `${value > 0 ? '+' : ''}${value.toFixed(decimals)}`;
}

export function formatScientific(value: number, significantDigits = 3): string {
  if (!Number.isFinite(value)) {
    if (Number.isNaN(value)) return 'NaN';
    return value > 0 ? '∞' : '-∞';
  }
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs < 1e-4 || abs >= 1e6) {
    return value.toExponential(Math.max(0, significantDigits - 1));
  }
  return value.toPrecision(significantDigits).replace(/\.?0+$/, '');
}

export function formatNodeLabel(tree: PhyloTree, nodeId: number): string {
  const node = tree.nodes[nodeId];
  if (!node) return `Node_${nodeId}`;
  return node.name ?? `Node_${node.id}`;
}

export function hasAdjustedStepLengths(
  step: AgglomerationStep,
  eps = 1e-15,
): boolean {
  return (
    Math.abs(step.branchLengthA - step.rawBranchLengthA) > eps ||
    Math.abs(step.branchLengthB - step.rawBranchLengthB) > eps
  );
}

export function getMatrixMaxOffDiagonal(matrix: DistanceMatrix): number {
  const { n, data } = matrix;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const rowOffset = i * n;
    for (let j = i + 1; j < n; j++) {
      const val = data[rowOffset + j];
      if (val !== undefined && Number.isFinite(val) && val > max) {
        max = val;
      }
    }
  }
  return max;
}

export function computeHeatIntensity(value: number, maxDistance: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(maxDistance) || maxDistance <= 0) {
    return 0;
  }
  if (value <= 0) return 0;
  const ratio = value / maxDistance;
  return ratio >= 1 ? 1 : ratio;
}

export function nearTieCellKey(rowIndex: number, colIndex: number): string {
  return `${rowIndex}:${colIndex}`;
}

export interface NearTieGroup {
  distance: number;
  pairs: Array<[number, number]>;
  maxDelta: number;
  isZeroPair: boolean;
}

export interface NearTieResult {
  /** Symmetric lookup keys `${row}:${col}` for all cells involved in a near-tie or zero off-diagonal pair. */
  keys: Set<string>;
  /** Number of distinct upper-triangular pairs `(i, j)` flagged. */
  pairCount: number;
  groups: NearTieGroup[];
  eps: number;
}

interface UpperEntry {
  i: number;
  j: number;
  value: number;
}

/**
 * Detects off-diagonal matrix entries within `eps` of another off-diagonal pair
 * or within `eps` of zero (Backeljau tie-sensitivity diagnostic).
 */
export function findNearTieCells(
  matrix: DistanceMatrix,
  eps = DEFAULT_TIE_EPS,
): NearTieResult {
  const { n, data } = matrix;
  const entries: UpperEntry[] = [];

  for (let i = 0; i < n; i++) {
    const rowOffset = i * n;
    for (let j = i + 1; j < n; j++) {
      const val = data[rowOffset + j];
      if (val !== undefined && Number.isFinite(val)) {
        entries.push({ i, j, value: val });
      }
    }
  }

  entries.sort((a, b) => a.value - b.value);

  const keys = new Set<string>();
  const groups: NearTieGroup[] = [];
  const flaggedPairs = new Set<string>();

  let idx = 0;
  while (idx < entries.length) {
    const start = entries[idx]!;
    let end = idx;
    while (end + 1 < entries.length) {
      const prev = entries[end]!;
      const next = entries[end + 1]!;
      if (Math.abs(next.value - prev.value) <= eps) {
        end++;
      } else {
        break;
      }
    }

    const clusterLen = end - idx + 1;
    const isZeroPair = Math.abs(start.value) <= eps;

    if (clusterLen >= 2 || isZeroPair) {
      const pairs: Array<[number, number]> = [];
      let maxDelta = 0;
      for (let k = idx; k <= end; k++) {
        const entry = entries[k]!;
        pairs.push([entry.i, entry.j]);
        const delta = Math.abs(entry.value - start.value);
        if (delta > maxDelta) maxDelta = delta;
        const symA = nearTieCellKey(entry.i, entry.j);
        const symB = nearTieCellKey(entry.j, entry.i);
        keys.add(symA);
        keys.add(symB);
        flaggedPairs.add(symA);
      }
      groups.push({
        distance: start.value,
        pairs,
        maxDelta,
        isZeroPair,
      });
    }

    idx = end + 1;
  }

  return {
    keys,
    pairCount: flaggedPairs.size,
    groups,
    eps,
  };
}

export interface NegativeBranchComparisonRow {
  nodeId: number;
  label: string;
  siblingNodeId: number | null;
  siblingLabel: string | null;
  rawLength: number;
  siblingRawLength: number | null;
  clampLength: number;
  siblingClampLength: number | null;
  kfLength: number;
  siblingKfLength: number | null;
  rawPairSum: number | null;
  clampPairSum: number | null;
  kfPairSum: number | null;
  /** Inflation introduced by clamp-to-zero (`clampPairSum - rawPairSum`). */
  clampInflation: number | null;
  /** Difference between KF pair sum and raw pair sum (`kfPairSum - rawPairSum`). */
  kfResidual: number | null;
}

/**
 * Builds side-by-side Raw / Clamp-to-Zero / Kuhner–Felsenstein comparison rows
 * for every edge where `rawLength < 0`.
 */
export function buildNegativeBranchComparison(
  tree: PhyloTree,
  rawTree?: PhyloTree | null,
): NegativeBranchComparisonRow[] {
  const source = rawTree ?? tree;
  const rows: NegativeBranchComparisonRow[] = [];

  for (const node of source.nodes) {
    if (node.parent === null || node.rawLength >= 0) continue;

    const parent = source.nodes[node.parent];
    let siblingId: number | null = null;

    if (parent) {
      if (parent.children.length === 2) {
        const other = parent.children.find((cid) => cid !== node.id);
        siblingId = other ?? null;
      } else if (parent.children.length === 3) {
        // Matches NJ final trifurcation handling in src/core/phylo/clustering/nj.ts:
        // only children[0] and children[1] are paired for sibling reduction.
        const c0 = parent.children[0];
        const c1 = parent.children[1];
        if (node.id === c0 && c1 !== undefined) siblingId = c1;
        else if (node.id === c1 && c0 !== undefined) siblingId = c0;
      }
    }

    const sibling = siblingId !== null ? source.nodes[siblingId] : undefined;
    if (!sibling) {
      const clampLength = 0;
      rows.push({
        nodeId: node.id,
        label: formatNodeLabel(source, node.id),
        siblingNodeId: null,
        siblingLabel: null,
        rawLength: node.rawLength,
        siblingRawLength: null,
        clampLength,
        siblingClampLength: null,
        kfLength: clampLength,
        siblingKfLength: null,
        rawPairSum: null,
        clampPairSum: null,
        kfPairSum: null,
        clampInflation: null,
        kfResidual: null,
      });
      continue;
    }

    const [clampLength, siblingClampLength] = adjustSiblingBranches(
      node.rawLength,
      sibling.rawLength,
      'clamp',
    );
    const [kfLength, siblingKfLength] = adjustSiblingBranches(
      node.rawLength,
      sibling.rawLength,
      'kuhner-felsenstein',
    );

    const rawPairSum = node.rawLength + sibling.rawLength;
    const clampPairSum = clampLength + siblingClampLength;
    const kfPairSum = kfLength + siblingKfLength;

    rows.push({
      nodeId: node.id,
      label: formatNodeLabel(source, node.id),
      siblingNodeId: sibling.id,
      siblingLabel: formatNodeLabel(source, sibling.id),
      rawLength: node.rawLength,
      siblingRawLength: sibling.rawLength,
      clampLength,
      siblingClampLength,
      kfLength,
      siblingKfLength,
      rawPairSum,
      clampPairSum,
      kfPairSum,
      clampInflation: clampPairSum - rawPairSum,
      kfResidual: kfPairSum - rawPairSum,
    });
  }

  return rows;
}
