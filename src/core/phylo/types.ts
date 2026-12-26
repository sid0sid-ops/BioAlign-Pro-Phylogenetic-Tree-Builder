/**
 * Pure TypeScript core types for BioAlign Pro phylogenetic compute kernel.
 * Zero DOM/React imports. All numerical arrays use IEEE-754 Float64Array.
 */

export type NegativeBranchMode = 'raw' | 'clamp' | 'kuhner-felsenstein';

export type GapPolicy = 'pairwise-deletion' | 'complete-deletion';

export type SubstitutionModel = 'p' | 'jc69' | 'k2p' | 'tn93' | 'fracminhash';

export type ClusteringMethod = 'upgma' | 'wpgma' | 'nj' | 'bionj';

export type AlphabetKind = 'dna' | 'rna' | 'protein' | 'unknown';

export interface SequenceRecord {
  id: string;
  description: string;
  sequence: string;
}

export interface ValidationIssue {
  severity: 'error' | 'warning';
  code:
    | 'EMPTY_INPUT'
    | 'TOO_FEW_TAXA'
    | 'EMPTY_SEQUENCE'
    | 'TOO_SHORT_SEQUENCE'
    | 'DUPLICATE_ID'
    | 'PROTEIN_IN_NUCLEOTIDE_MODE'
    | 'UNALIGNED_LENGTHS'
    | 'UNKNOWN_CHARS';
  message: string;
  taxonIds?: string[];
}

export interface ValidationResult {
  ok: boolean;
  alphabet: AlphabetKind;
  isAligned: boolean;
  sequenceLength: number | null;
  issues: ValidationIssue[];
}

/**
 * Symmetric square distance matrix stored in flat row-major IEEE-754 Float64Array.
 * Element (i, j) is at index i * n + j.
 */
export interface DistanceMatrix {
  readonly taxa: readonly string[];
  readonly n: number;
  readonly data: Float64Array;
}

export interface SaturatedPair {
  taxonA: string;
  taxonB: string;
  indexA: number;
  indexB: number;
  model: SubstitutionModel;
  reason: string;
  /** Observed p-distance before logarithmic transformation. */
  pDistance: number;
}

export interface DistanceResult {
  matrix: DistanceMatrix;
  model: SubstitutionModel;
  gapPolicy: GapPolicy;
  saturatedPairs: SaturatedPair[];
  /** Number of off-diagonal pairs within 1e-12 of another pair or zero. */
  nearTieCount: number;
}

export interface TieWarning {
  step: number;
  pairA: [number, number];
  pairB: [number, number];
  delta: number;
}

export interface AgglomerationStep {
  step: number;
  activeCount: number;
  mergedA: number;
  mergedB: number;
  newNodeId: number;
  labelA: string;
  labelB: string;
  branchLengthA: number;
  branchLengthB: number;
  rawBranchLengthA: number;
  rawBranchLengthB: number;
  criterionValue: number;
  lambda?: number;
}

export interface PhyloNode {
  id: number;
  name?: string;
  parent: number | null;
  children: number[];
  /** Branch length connecting this node to its parent (undefined/0 for root). */
  length: number;
  /** Original raw branch length prior to negative-branch handling. */
  rawLength: number;
  /** Optional bootstrap or TBE support value (0..1 or 0..100). */
  support?: number;
  /** Node height (for ultrametric UPGMA/WPGMA trees). */
  height?: number;
}

export interface PhyloTree {
  readonly nodes: PhyloNode[];
  readonly rootId: number;
  readonly rooted: boolean;
  readonly method: ClusteringMethod;
  readonly negativeBranchMode: NegativeBranchMode;
  readonly taxa: readonly string[];
  readonly negativeBranchCount: number;
  readonly tieWarnings: TieWarning[];
  readonly steps: AgglomerationStep[];
}

export interface PrecisionAudit {
  negativeBranchCount: number;
  fourPointMaxResidual: number;
  fourPointMeanResidual: number;
  ultrametricMaxResidual: number;
  ultrametricPass: boolean;
  tieWarningCount: number;
  saturatedPairCount: number;
}
