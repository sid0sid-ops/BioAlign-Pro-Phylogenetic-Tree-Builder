import { describe, expect, it } from 'vitest';
import {
  buildBioNJ,
  buildNJ,
  buildUPGMA,
  buildWPGMA,
  compareTrees,
  computeFourPointResidual,
  computeSubstitutionDistances,
  computeUltrametricResidual,
  jc69FromP,
  k2pFromPQ,
  mashDistanceFromJaccard,
  parseFasta,
  parseNewick,
  parsePhylipMatrix,
  tn93FromStats,
  toNewick,
  validateSequences,
  type PhyloTree,
} from '../../src/core/phylo/index.ts';
import {
  FOUR_TAXON_RATE_HET,
  GREAT_APE_5_PRIMATE,
  PHYLIP_7_MAMMAL,
  STUDIER_KEPPLER_5_TAXON,
} from '../../src/data/goldenDatasets.ts';

function getLeafLength(tree: PhyloTree, name: string): number {
  const node = tree.nodes.find((n) => n.name === name);
  if (!node) throw new Error(`Leaf "${name}" not found in tree`);
  return node.length;
}

describe('Golden Reference Benchmarks (Float64Array)', () => {
  it('1. Studier–Keppler 5-taxon additive: NJ and BioNJ match identically', () => {
    const nj = buildNJ(STUDIER_KEPPLER_5_TAXON, 'raw');
    const bionj = buildBioNJ(STUDIER_KEPPLER_5_TAXON, 'raw');

    expect(computeFourPointResidual(STUDIER_KEPPLER_5_TAXON).maxResidual).toBe(0);

    // Exact expected leaf lengths
    expect(getLeafLength(nj, 'a')).toBeCloseTo(2.0, 5);
    expect(getLeafLength(nj, 'b')).toBeCloseTo(3.0, 5);
    expect(getLeafLength(nj, 'c')).toBeCloseTo(4.0, 5);
    expect(getLeafLength(nj, 'd')).toBeCloseTo(2.0, 5);
    expect(getLeafLength(nj, 'e')).toBeCloseTo(1.0, 5);

    // BioNJ matches NJ identically on noise-free additive data
    const cmp = compareTrees(nj, bionj);
    expect(cmp.rfDistance).toBe(0);
    expect(cmp.kfBranchScore).toBeCloseTo(0, 12);

    // Round-trip through PhyloJS stack-based Newick parser
    const nwk = toNewick(nj, 5);
    const reparsed = parseNewick(nwk);
    expect(compareTrees(nj, reparsed).rfDistance).toBe(0);
  });

  it('2. PHYLIP 7-mammal reference: exact 5-decimal parity (<= 1e-5)', () => {
    const tree = buildNJ(PHYLIP_7_MAMMAL, 'raw');
    const expectedLeaves: Record<string, number> = {
      Bovine: 0.91769,
      Mouse: 0.76891,
      Gibbon: 0.35793,
      Orang: 0.28469,
      Gorilla: 0.15393,
      Chimp: 0.15167,
      Human: 0.11753,
    };

    for (const [taxon, expected] of Object.entries(expectedLeaves)) {
      const actual = getLeafLength(tree, taxon);
      expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1e-5);
    }

    const expectedInternals = [0.02696, 0.03982, 0.04648, 0.42027].sort((a, b) => a - b);
    const actualInternals = tree.nodes
      .filter((n) => n.children.length > 0 && n.parent !== null)
      .map((n) => n.length)
      .sort((a, b) => a - b);

    expect(actualInternals).toHaveLength(4);
    for (let i = 0; i < 4; i++) {
      expect(Math.abs(actualInternals[i]! - expectedInternals[i]!)).toBeLessThanOrEqual(1e-5);
    }
  });

  it('3. UWyo Great Ape mtDNA: Raw, Clamp-to-Zero, and Kuhner–Felsenstein sibling reduction', () => {
    const raw = buildNJ(GREAT_APE_5_PRIMATE, 'raw');
    const clamp = buildNJ(GREAT_APE_5_PRIMATE, 'clamp');
    const kf = buildNJ(GREAT_APE_5_PRIMATE, 'kuhner-felsenstein');

    // Raw preserves negative Chimp branch
    expect(getLeafLength(raw, 'Human')).toBeCloseTo(0.01575, 5);
    expect(getLeafLength(raw, 'Chimp')).toBeCloseTo(-0.00075, 5);
    expect(raw.negativeBranchCount).toBeGreaterThanOrEqual(1);

    // Clamp-to-zero inflates Human+Chimp sum from 0.01500 to 0.01575
    expect(getLeafLength(clamp, 'Human')).toBeCloseTo(0.01575, 5);
    expect(getLeafLength(clamp, 'Chimp')).toBeCloseTo(0.0, 5);
    expect(clamp.negativeBranchCount).toBe(0);

    // Kuhner–Felsenstein reduces Human by |Chimp| so Human + Chimp === 0.01500 exactly
    expect(getLeafLength(kf, 'Human')).toBeCloseTo(0.015, 5);
    expect(getLeafLength(kf, 'Chimp')).toBeCloseTo(0.0, 5);
    expect(getLeafLength(kf, 'Human') + getLeafLength(kf, 'Chimp')).toBeCloseTo(
      getLeafLength(raw, 'Human') + getLeafLength(raw, 'Chimp'),
      12,
    );
    expect(kf.negativeBranchCount).toBe(0);
  });

  it('4. 4-taxon rate heterogeneity: UPGMA fails clock, NJ recovers exact additive tree', () => {
    const ultra = computeUltrametricResidual(FOUR_TAXON_RATE_HET);
    expect(ultra.pass).toBe(false);

    const fp = computeFourPointResidual(FOUR_TAXON_RATE_HET);
    expect(fp.maxResidual).toBe(0);

    const upgma = buildUPGMA(FOUR_TAXON_RATE_HET);
    expect(getLeafLength(upgma, 'A')).toBeCloseTo(2.0, 5);
    expect(getLeafLength(upgma, 'C')).toBeCloseTo(2.0, 5);
    expect(getLeafLength(upgma, 'B')).toBeCloseTo(6.0, 5);
    expect(getLeafLength(upgma, 'D')).toBeCloseTo(7.66667, 5);

    const nj = buildNJ(FOUR_TAXON_RATE_HET, 'raw');
    expect(getLeafLength(nj, 'A')).toBeCloseTo(1.0, 5);
    expect(getLeafLength(nj, 'B')).toBeCloseTo(10.0, 5);
    expect(getLeafLength(nj, 'C')).toBeCloseTo(1.0, 5);
    expect(getLeafLength(nj, 'D')).toBeCloseTo(10.0, 5);

    // Topologies disagree: RF = 2 (max RF = 2)
    const cmp = compareTrees(upgma, nj);
    expect(cmp.rfDistance).toBe(2);
    expect(cmp.normalizedRF).toBe(1);
  });
});

describe('Substitution Models, FracMinHash, and Guardrails', () => {
  it('verifies exact nested algebraic collapse of JC69 and K2P inside TN93', () => {
    const p = 0.2;
    const dJC = jc69FromP(p)!;
    const dTN_as_JC = tn93FromStats(p / 6, p / 6, (2 * p) / 3, 0.25, 0.25, 0.25, 0.25)!;
    expect(Math.abs(dJC - dTN_as_JC)).toBeLessThanOrEqual(1e-15);

    const P = 0.14;
    const Q = 0.08;
    const dK2P = k2pFromPQ(P, Q)!;
    const dTN_as_K2P = tn93FromStats(P / 2, P / 2, Q, 0.25, 0.25, 0.25, 0.25)!;
    expect(Math.abs(dK2P - dTN_as_K2P)).toBeLessThanOrEqual(1e-15);
  });

  it('never emits silent NaN/Infinity on saturated JC69 pairs', () => {
    expect(jc69FromP(0.75)).toBeNull();
    expect(jc69FromP(0.9)).toBeNull();

    const fasta = `>s1
AAAAAAAAAAAA
>s2
CCCCCCCCCCCC
>s3
AAAACCCCGGGG`;
    const records = parseFasta(fasta);
    expect(validateSequences(records, 'nucleotide').ok).toBe(true);

    const res = computeSubstitutionDistances(records, { model: 'jc69' });
    expect(res.saturatedPairs.length).toBeGreaterThanOrEqual(1);
    for (const val of res.matrix.data) {
      expect(Number.isFinite(val)).toBe(true);
    }
  });

  it('matches Mash distance reference checks at k=21', () => {
    expect(mashDistanceFromJaccard(0.9, 21)).toBeCloseTo(0.00257, 5);
    expect(mashDistanceFromJaccard(0.1, 21)).toBeCloseTo(0.08118, 5);
    expect(mashDistanceFromJaccard(0.0, 21)).toBeNull();
  });

  it('distinguishes UPGMA (leaf-count weighted) from WPGMA (equal-weight McQuitty)', () => {
    const upgma = buildUPGMA(PHYLIP_7_MAMMAL);
    const wpgma = buildWPGMA(PHYLIP_7_MAMMAL);
    expect(upgma.method).toBe('upgma');
    expect(wpgma.method).toBe('wpgma');
    // Branch lengths differ between weighted and unweighted updates
    const cmp = compareTrees(upgma, wpgma);
    expect(cmp.kfBranchScore).toBeGreaterThan(0);
  });

  it('parses lower-triangular PHYLIP matrix accurately', () => {
    const txt = `4
A
B 11
C 4 13
D 13 22 11`;
    const mat = parsePhylipMatrix(txt);
    expect(mat.n).toBe(4);
    expect(mat.data[1 * 4 + 3]).toBe(22);
    expect(mat.data[3 * 4 + 1]).toBe(22);
  });
});
