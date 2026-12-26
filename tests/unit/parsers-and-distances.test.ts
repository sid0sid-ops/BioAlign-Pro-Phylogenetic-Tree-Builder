import { describe, expect, it } from 'vitest';
import {
  adjustSiblingBranches,
  auditTreePrecision,
  buildNJ,
  computeFracMinHashDistances,
  computeSubstitutionDistances,
  jaccardFromSketches,
  k2pFromPQ,
  parseFasta,
  selectOptimalOddK,
  sketchSequenceFracMinHash,
  tn93FromStats,
  validateSequences,
} from '../../src/core/phylo/index.ts';
import { GREAT_APE_5_PRIMATE, PHYLIP_7_MAMMAL } from '../../src/data/goldenDatasets.ts';

describe('Defensive FASTA validation', () => {
  it('catches empty input, too few taxa, duplicate IDs, protein-in-DNA, and unaligned lengths', () => {
    expect(validateSequences([], 'nucleotide').issues[0]?.code).toBe('EMPTY_INPUT');

    const two = parseFasta('>a\nACGTACGTACGT\n>b\nACGTACGTACGA');
    expect(validateSequences(two, 'nucleotide').issues.some((i) => i.code === 'TOO_FEW_TAXA')).toBe(
      true,
    );

    const dup = parseFasta('>a\nACGTACGTACGT\n>a\nACGTACGTACGA\n>c\nACGTACGTACGC');
    expect(validateSequences(dup, 'nucleotide').issues.some((i) => i.code === 'DUPLICATE_ID')).toBe(
      true,
    );

    const prot = parseFasta('>a\nMEEPQSDPSVEP\n>b\nMEEPQSDPSVEQ\n>c\nMEEPQSDPSVER');
    expect(
      validateSequences(prot, 'nucleotide').issues.some(
        (i) => i.code === 'PROTEIN_IN_NUCLEOTIDE_MODE',
      ),
    ).toBe(true);

    const unaligned = parseFasta('>a\nACGTACGTACGT\n>b\nACGTACGT\n>c\nACGTACGTACGTACGT');
    const res = validateSequences(unaligned, 'nucleotide');
    expect(res.isAligned).toBe(false);
    expect(res.issues.some((i) => i.code === 'UNALIGNED_LENGTHS')).toBe(true);

    const rna = parseFasta('>a\nACGUACGUACGU\n>b\nACGUACGUACGA\n>c\nACGUACGUACGC');
    expect(validateSequences(rna, 'nucleotide').alphabet).toBe('rna');
  });
});

describe('Substitution distance policies, saturation & tie detection', () => {
  it('flags K2P and TN93 saturation without NaN/Infinity', () => {
    expect(k2pFromPQ(0.4, 0.3)).toBeNull();
    expect(tn93FromStats(0.3, 0.3, 0.4, 0.25, 0.25, 0.25, 0.25)).toBeNull();
    expect(tn93FromStats(0.1, 0.1, 0.1, 0, 0.5, 0, 0.5)).toBeNull();
  });

  it('distinguishes pairwise-deletion vs complete-deletion gap policies', () => {
    const records = parseFasta(`>a
AAACCCGGGTTT
>b
AAACCC---TTT
>c
AAACCCGGGAAA`);
    const pw = computeSubstitutionDistances(records, {
      model: 'p',
      gapPolicy: 'pairwise-deletion',
    });
    const cd = computeSubstitutionDistances(records, {
      model: 'p',
      gapPolicy: 'complete-deletion',
    });
    // In a vs c: 3 diffs / 12 sites (pairwise) vs 3 diffs / 9 sites (complete)
    expect(pw.matrix.data[0 * 3 + 2]).toBeCloseTo(3 / 12, 12);
    expect(cd.matrix.data[0 * 3 + 2]).toBeCloseTo(3 / 9, 12);
  });

  it('detects near-ties within 1e-12', () => {
    const records = parseFasta(`>a
AAAAAAAAAAAA
>b
AAAAAAAAAAAC
>c
AAAAAAAAAAAG`);
    const res = computeSubstitutionDistances(records, { model: 'p' });
    expect(res.nearTieCount).toBeGreaterThanOrEqual(1);
  });
});

describe('FracMinHash sketching & Peafowl odd-k selection', () => {
  it('sketches sequences, computes Jaccard = 1 for identical, and returns valid matrix', () => {
    const records = parseFasta(`>s1
ACGTACGTACGTACGTACGTACGTACGTACGT
>s2
ACGTACGTACGTACGTACGTACGTACGTACGT
>s3
ACGTACGTACGTACGTACGTACGTACGTAAAA`);

    const sk1 = sketchSequenceFracMinHash(records[0]!, 11, 1);
    const sk2 = sketchSequenceFracMinHash(records[1]!, 11, 1);
    expect(jaccardFromSketches(sk1, sk2)).toBe(1);

    const k = selectOptimalOddK(records, 1);
    expect(k % 2).toBe(1);
    expect(k).toBeGreaterThanOrEqual(9);
    expect(k).toBeLessThanOrEqual(31);

    const res = computeFracMinHashDistances(records, 11, 1);
    expect(res.matrix.data[0 * 3 + 1]).toBe(0);
    expect(res.matrix.data[0 * 3 + 2]!).toBeGreaterThan(0);
    for (const v of res.matrix.data) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });
});

describe('Negative branch handling, tie warnings & auditTreePrecision', () => {
  it('guards Kuhner–Felsenstein sibling reduction against sign inversion', () => {
    const [a, b] = adjustSiblingBranches(0.01575, -0.00075, 'kuhner-felsenstein');
    expect(a).toBeCloseTo(0.015, 12);
    expect(b).toBe(0);

    const [c, d] = adjustSiblingBranches(-0.002, -0.003, 'kuhner-felsenstein');
    expect(c).toBe(0);
    expect(d).toBe(0);
  });

  it('emits Backeljau tie warnings on equidistant matrices', () => {
    const tied = {
      taxa: ['A', 'B', 'C', 'D'],
      n: 4,
      data: new Float64Array([
        0, 1, 1, 1,
        1, 0, 1, 1,
        1, 1, 0, 1,
        1, 1, 1, 0,
      ]),
    };
    const tree = buildNJ(tied, 'raw');
    expect(tree.tieWarnings.length).toBeGreaterThan(0);
  });

  it('computes complete PrecisionAudit summary', () => {
    const tree = buildNJ(GREAT_APE_5_PRIMATE, 'raw');
    const audit = auditTreePrecision(tree, GREAT_APE_5_PRIMATE, 0);
    expect(audit.negativeBranchCount).toBeGreaterThanOrEqual(1);
    expect(audit.saturatedPairCount).toBe(0);
    expect(Number.isFinite(audit.fourPointMaxResidual)).toBe(true);

    const mammalTree = buildNJ(PHYLIP_7_MAMMAL, 'kuhner-felsenstein');
    const mammalAudit = auditTreePrecision(mammalTree, PHYLIP_7_MAMMAL, 0);
    expect(mammalAudit.negativeBranchCount).toBe(0);
  });
});
