import type { DistanceMatrix } from '../core/phylo/types.ts';

function makeMatrix(taxa: string[], rows: number[][]): DistanceMatrix {
  const n = taxa.length;
  const data = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    const row = rows[i];
    if (!row || row.length !== n) {
      throw new Error(`Invalid row ${i} for matrix of size ${n}`);
    }
    for (let j = 0; j < n; j++) {
      data[i * n + j] = row[j] ?? 0;
    }
  }
  return { taxa, n, data };
}

/**
 * Golden Benchmark 1: Studier–Keppler (1988) 5-taxon exact additive matrix.
 * Expected NJ & BioNJ (identical):
 *   (d:2.00000,e:1.00000,(c:4.00000,(a:2.00000,b:3.00000):3.00000):2.00000);
 */
export const STUDIER_KEPPLER_5_TAXON = makeMatrix(
  ['a', 'b', 'c', 'd', 'e'],
  [
    [0, 5, 9, 9, 8],
    [5, 0, 10, 10, 9],
    [9, 10, 0, 8, 7],
    [9, 10, 8, 0, 3],
    [8, 9, 7, 3, 0],
  ],
);

/**
 * Golden Benchmark 2: PHYLIP 7-mammal canonical reference matrix (Felsenstein neighbor doc).
 * Expected terminal edges (5-decimal parity <= 1e-5):
 *   Bovine:0.91769, Mouse:0.76891, Gibbon:0.35793, Orang:0.28469,
 *   Gorilla:0.15393, Chimp:0.15167, Human:0.11753
 * Expected internal edges:
 *   0.42027, 0.04648, 0.02696, 0.03982
 */
export const PHYLIP_7_MAMMAL = makeMatrix(
  ['Bovine', 'Mouse', 'Gibbon', 'Orang', 'Gorilla', 'Chimp', 'Human'],
  [
    [0.0, 1.6866, 1.7198, 1.6606, 1.5243, 1.6043, 1.5905],
    [1.6866, 0.0, 1.5232, 1.4841, 1.4465, 1.4389, 1.4629],
    [1.7198, 1.5232, 0.0, 0.7115, 0.5958, 0.6179, 0.5583],
    [1.6606, 1.4841, 0.7115, 0.0, 0.4631, 0.5061, 0.4710],
    [1.5243, 1.4465, 0.5958, 0.4631, 0.0, 0.3484, 0.3083],
    [1.6043, 1.4389, 0.6179, 0.5061, 0.3484, 0.0, 0.2692],
    [1.5905, 1.4629, 0.5583, 0.4710, 0.3083, 0.2692, 0.0],
  ],
);

/**
 * Golden Benchmark 3: UWyo Great Ape JC69 mtDNA matrix (5 primates).
 * Triggers negative branch length Chimp = -0.00075 under raw NJ:
 *   Raw:                (Human:0.01575,Chimp:-0.00075)
 *   Clamp-to-Zero:      (Human:0.01575,Chimp:0.00000)
 *   Kuhner-Felsenstein: (Human:0.01500,Chimp:0.00000)
 */
export const GREAT_APE_5_PRIMATE = makeMatrix(
  ['Human', 'Chimp', 'Gorilla', 'Orangutan', 'Gibbon'],
  [
    [0.0, 0.015, 0.045, 0.143, 0.198],
    [0.015, 0.0, 0.030, 0.126, 0.179],
    [0.045, 0.030, 0.0, 0.126, 0.179],
    [0.143, 0.126, 0.126, 0.0, 0.179],
    [0.198, 0.179, 0.179, 0.179, 0.0],
  ],
);

/**
 * Golden Benchmark 4: 4-taxon rate-heterogeneity matrix.
 * A-B=11, C-D=11, A-C=4, B-D=22 (A-D=13, B-C=13).
 * UPGMA fails molecular clock: (D:7.66667,(B:6.00000,(A:2.00000,C:2.00000):4.00000):1.66667);
 * NJ recovers exact additive: (C:1.00000,D:10.00000,(A:1.00000,B:10.00000):2.00000);
 */
export const FOUR_TAXON_RATE_HET = makeMatrix(
  ['A', 'B', 'C', 'D'],
  [
    [0, 11, 4, 13],
    [11, 0, 13, 22],
    [4, 13, 0, 11],
    [13, 22, 11, 0],
  ],
);

export const GOLDEN_DATASETS = {
  studierKeppler: {
    id: 'studier-keppler-5',
    name: 'Studier–Keppler 5-Taxon (Additive)',
    matrix: STUDIER_KEPPLER_5_TAXON,
  },
  phylipMammals: {
    id: 'phylip-7-mammal',
    name: 'PHYLIP 7-Mammal Reference',
    matrix: PHYLIP_7_MAMMAL,
  },
  greatApes: {
    id: 'great-ape-5',
    name: 'Great Ape mtDNA (Negative Branch Test)',
    matrix: GREAT_APE_5_PRIMATE,
  },
  rateHeterogeneity: {
    id: 'four-taxon-rate-het',
    name: '4-Taxon Rate Heterogeneity (UPGMA vs NJ)',
    matrix: FOUR_TAXON_RATE_HET,
  },
} as const;
