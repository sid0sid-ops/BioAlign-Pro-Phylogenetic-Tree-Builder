import { describe, expect, it } from 'vitest';
import { buildBioNJ, buildNJ } from '../../src/core/phylo/index.ts';
import type { DistanceMatrix } from '../../src/core/phylo/types.ts';
import {
  GREAT_APE_5_PRIMATE,
  PHYLIP_7_MAMMAL,
} from '../../src/data/goldenDatasets.ts';
import {
  buildNegativeBranchComparison,
  computeHeatIntensity,
  findNearTieCells,
  formatDistance,
  formatNodeLabel,
  formatScientific,
  formatSignedDelta,
  getMatrixMaxOffDiagonal,
  hasAdjustedStepLengths,
  nearTieCellKey,
} from '../../src/components/tables/formatters.ts';

describe('Table & Auditor pure formatting helpers', () => {
  it('formats finite IEEE-754 distances to 5 decimals and normalizes -0', () => {
    expect(formatDistance(0.01575)).toBe('0.01575');
    expect(formatDistance(-0.00075)).toBe('-0.00075');
    expect(formatDistance(-0)).toBe('0.00000');
    expect(formatDistance(-1e-9)).toBe('0.00000');
    expect(formatDistance(Number.NaN)).toBe('NaN');
    expect(formatDistance(Number.POSITIVE_INFINITY)).toBe('∞');
    expect(formatDistance(Number.NEGATIVE_INFINITY)).toBe('-∞');
  });

  it('formats signed deltas and scientific residuals cleanly', () => {
    expect(formatSignedDelta(0.00075)).toBe('+0.00075');
    expect(formatSignedDelta(-0.00075)).toBe('-0.00075');
    expect(formatSignedDelta(0)).toBe('0.00000');
    expect(formatSignedDelta(-1e-12)).toBe('0.00000');
    expect(formatScientific(0)).toBe('0');
    expect(formatScientific(1.23e-13)).toBe('1.23e-13');
    expect(formatScientific(0.0042)).toBe('0.0042');
    expect(formatScientific(Number.NaN)).toBe('NaN');
  });

  it('computes max off-diagonal distance and clamped heat intensity', () => {
    const maxPhylip = getMatrixMaxOffDiagonal(PHYLIP_7_MAMMAL);
    expect(maxPhylip).toBeCloseTo(1.7198, 12);
    expect(computeHeatIntensity(0, maxPhylip)).toBe(0);
    expect(computeHeatIntensity(-0.5, maxPhylip)).toBe(0);
    expect(computeHeatIntensity(maxPhylip / 2, maxPhylip)).toBeCloseTo(0.5, 12);
    expect(computeHeatIntensity(maxPhylip * 2, maxPhylip)).toBe(1);
    expect(computeHeatIntensity(0.5, 0)).toBe(0);
  });
});

describe('findNearTieCells (Backeljau 1e-12 diagnostic)', () => {
  it('detects exact tied distances in GREAT_APE_5_PRIMATE symmetrically', () => {
    const res = findNearTieCells(GREAT_APE_5_PRIMATE);
    // Tied pairs in GREAT_APE_5_PRIMATE:
    //   0.126: (1,3) Chimp-Orangutan, (2,3) Gorilla-Orangutan
    //   0.179: (1,4) Chimp-Gibbon, (2,4) Gorilla-Gibbon, (3,4) Orangutan-Gibbon
    expect(res.pairCount).toBe(5);
    expect(res.groups).toHaveLength(2);
    expect(res.keys.has(nearTieCellKey(1, 3))).toBe(true);
    expect(res.keys.has(nearTieCellKey(3, 1))).toBe(true);
    expect(res.keys.has(nearTieCellKey(2, 3))).toBe(true);
    expect(res.keys.has(nearTieCellKey(1, 4))).toBe(true);
    expect(res.keys.has(nearTieCellKey(4, 1))).toBe(true);
    expect(res.keys.has(nearTieCellKey(0, 1))).toBe(false);
    expect(res.keys.has(nearTieCellKey(0, 0))).toBe(false);
  });

  it('reports zero near-ties in PHYLIP_7_MAMMAL', () => {
    const res = findNearTieCells(PHYLIP_7_MAMMAL);
    expect(res.pairCount).toBe(0);
    expect(res.groups).toHaveLength(0);
    expect(res.keys.size).toBe(0);
  });

  it('flags synthetic pairs within 1e-12 and zero off-diagonal entries', () => {
    const matrix: DistanceMatrix = {
      taxa: ['A', 'B', 'C', 'D'],
      n: 4,
      data: new Float64Array([
        0, 0, 0.5, 0.5 + 5e-13,
        0, 0, 0.8, 0.9,
        0.5, 0.8, 0, 1.2,
        0.5 + 5e-13, 0.9, 1.2, 0,
      ]),
    };
    const res = findNearTieCells(matrix, 1e-12);
    expect(res.pairCount).toBe(3);
    expect(res.keys.has(nearTieCellKey(0, 1))).toBe(true);
    expect(res.keys.has(nearTieCellKey(1, 0))).toBe(true);
    expect(res.keys.has(nearTieCellKey(0, 2))).toBe(true);
    expect(res.keys.has(nearTieCellKey(0, 3))).toBe(true);
    expect(res.groups.some((g) => g.isZeroPair)).toBe(true);
  });
});

describe('buildNegativeBranchComparison & step helpers', () => {
  it('compares Raw, Clamp-to-Zero, and Kuhner–Felsenstein on GREAT_APE_5_PRIMATE', () => {
    const rawTree = buildNJ(GREAT_APE_5_PRIMATE, 'raw');
    const clampTree = buildNJ(GREAT_APE_5_PRIMATE, 'clamp');
    const kfTree = buildNJ(GREAT_APE_5_PRIMATE, 'kuhner-felsenstein');

    const rowsRaw = buildNegativeBranchComparison(rawTree);
    const rowsClamp = buildNegativeBranchComparison(clampTree);
    const rowsKf = buildNegativeBranchComparison(kfTree, rawTree);

    expect(rowsRaw).toHaveLength(1);
    const chimp = rowsRaw[0]!;
    expect(chimp.label).toBe('Chimp');
    expect(chimp.siblingLabel).toBe('Human');
    expect(chimp.rawLength).toBeCloseTo(-0.00075, 5);
    expect(chimp.siblingRawLength).toBeCloseTo(0.01575, 5);
    expect(chimp.clampLength).toBe(0);
    expect(chimp.siblingClampLength).toBeCloseTo(0.01575, 5);
    expect(chimp.clampInflation).toBeCloseTo(0.00075, 5);
    expect(chimp.kfLength).toBe(0);
    expect(chimp.siblingKfLength).toBeCloseTo(0.015, 5);
    expect(chimp.kfPairSum).toBeCloseTo(chimp.rawPairSum!, 12);
    expect(Math.abs(chimp.kfResidual!)).toBeLessThanOrEqual(1e-12);

    // Produces identical comparison regardless of active mode
    expect(rowsClamp[0]!.rawLength).toBeCloseTo(chimp.rawLength, 12);
    expect(rowsKf[0]!.kfLength).toBe(0);
    expect(rowsKf[0]!.siblingKfLength).toBeCloseTo(chimp.siblingKfLength!, 12);

    // Step helpers detect adjusted lengths in Clamp & KF, not Raw
    expect(rawTree.steps.some((s) => hasAdjustedStepLengths(s))).toBe(false);
    expect(clampTree.steps.some((s) => hasAdjustedStepLengths(s))).toBe(true);
    expect(kfTree.steps.some((s) => hasAdjustedStepLengths(s))).toBe(true);

    // formatNodeLabel handles leaves, internal nodes, and out-of-bounds ids
    expect(formatNodeLabel(rawTree, chimp.nodeId)).toBe('Chimp');
    expect(formatNodeLabel(rawTree, rawTree.rootId)).toBe(`Node_${rawTree.rootId}`);
    expect(formatNodeLabel(rawTree, 9999)).toBe('Node_9999');
  });

  it('finds zero negative branches in PHYLIP_7_MAMMAL and exposes BioNJ lambda', () => {
    const nj = buildNJ(PHYLIP_7_MAMMAL, 'raw');
    expect(buildNegativeBranchComparison(nj)).toHaveLength(0);
    expect(nj.steps).toHaveLength(4);
    expect(nj.steps.every((s) => s.lambda === undefined)).toBe(true);

    const bionj = buildBioNJ(PHYLIP_7_MAMMAL, 'raw');
    expect(bionj.steps).toHaveLength(4);
    expect(bionj.steps.every((s) => typeof s.lambda === 'number')).toBe(true);
  });
});
