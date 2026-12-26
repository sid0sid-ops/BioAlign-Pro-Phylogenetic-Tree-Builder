import { expose } from 'comlink';
import {
  auditTreePrecision,
  buildBioNJ,
  buildNJ,
  buildUPGMA,
  buildWPGMA,
  compareTrees,
  computeFracMinHashDistances,
  computeSubstitutionDistances,
  parseFasta,
  parsePhylipMatrix,
  selectOptimalOddK,
  toNewick,
  validateSequences,
  type ClusteringMethod,
  type DistanceMatrix,
  type DistanceResult,
  type GapPolicy,
  type NegativeBranchMode,
  type PhyloTree,
  type PrecisionAudit,
  type SubstitutionModel,
  type TreeComparisonResult,
} from '../core/phylo/index.ts';

export interface RunFromMatrixRequest {
  matrix: DistanceMatrix;
  methods: ClusteringMethod[];
  negativeBranchMode: NegativeBranchMode;
}

export interface RunFromSequencesRequest {
  fasta: string;
  model: SubstitutionModel;
  gapPolicy: GapPolicy;
  methods: ClusteringMethod[];
  negativeBranchMode: NegativeBranchMode;
  kmerSize?: number | 'auto';
  scaled?: number;
}

export interface PipelineOutput {
  matrix: DistanceMatrix;
  distanceResult?: DistanceResult;
  trees: Partial<Record<ClusteringMethod, PhyloTree>>;
  newicks: Partial<Record<ClusteringMethod, string>>;
  audits: Partial<Record<ClusteringMethod, PrecisionAudit>>;
  optimalK?: number;
}

function buildTreeByMethod(
  matrix: DistanceMatrix,
  method: ClusteringMethod,
  negativeBranchMode: NegativeBranchMode,
): PhyloTree {
  switch (method) {
    case 'upgma':
      return buildUPGMA(matrix);
    case 'wpgma':
      return buildWPGMA(matrix);
    case 'nj':
      return buildNJ(matrix, negativeBranchMode);
    case 'bionj':
      return buildBioNJ(matrix, negativeBranchMode);
  }
}

const phyloWorkerApi = {
  parseFastaInput(fasta: string) {
    const records = parseFasta(fasta);
    const validation = validateSequences(records, 'auto');
    return { records, validation };
  },

  parsePhylipInput(text: string) {
    return parsePhylipMatrix(text);
  },

  runFromMatrix(req: RunFromMatrixRequest): PipelineOutput {
    const trees: Partial<Record<ClusteringMethod, PhyloTree>> = {};
    const newicks: Partial<Record<ClusteringMethod, string>> = {};
    const audits: Partial<Record<ClusteringMethod, PrecisionAudit>> = {};

    for (const method of req.methods) {
      const tree = buildTreeByMethod(req.matrix, method, req.negativeBranchMode);
      trees[method] = tree;
      newicks[method] = toNewick(tree, 5);
      audits[method] = auditTreePrecision(tree, req.matrix, 0);
    }

    return { matrix: req.matrix, trees, newicks, audits };
  },

  runFromSequences(req: RunFromSequencesRequest): PipelineOutput {
    const records = parseFasta(req.fasta);
    const validation = validateSequences(records, 'nucleotide');
    if (!validation.ok) {
      const firstError = validation.issues.find((i) => i.severity === 'error');
      throw new Error(firstError?.message ?? 'Invalid FASTA input.');
    }

    let distanceResult: DistanceResult;
    let optimalK: number | undefined;

    if (req.model === 'fracminhash') {
      const scaled = req.scaled ?? 1;
      optimalK =
        req.kmerSize === 'auto' || req.kmerSize === undefined
          ? selectOptimalOddK(records, scaled)
          : req.kmerSize;
      distanceResult = computeFracMinHashDistances(records, optimalK, scaled);
    } else {
      if (!validation.isAligned) {
        throw new Error(
          'Substitution models require equal-length aligned sequences. Switch to FracMinHash or align first.',
        );
      }
      distanceResult = computeSubstitutionDistances(records, {
        model: req.model,
        gapPolicy: req.gapPolicy,
      });
    }

    // Never silently continue past saturated pairs
    if (distanceResult.saturatedPairs.length > 0) {
      return {
        matrix: distanceResult.matrix,
        distanceResult,
        trees: {},
        newicks: {},
        audits: {},
        optimalK,
      };
    }

    const result = phyloWorkerApi.runFromMatrix({
      matrix: distanceResult.matrix,
      methods: req.methods,
      negativeBranchMode: req.negativeBranchMode,
    });

    return { ...result, distanceResult, optimalK };
  },

  compare(treeA: PhyloTree, treeB: PhyloTree): TreeComparisonResult {
    return compareTrees(treeA, treeB);
  },
};

export type PhyloWorkerApi = typeof phyloWorkerApi;

expose(phyloWorkerApi);
