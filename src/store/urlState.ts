import { parseAsBoolean, parseAsString, parseAsStringEnum } from 'nuqs';
import type {
  ClusteringMethod,
  NegativeBranchMode,
  SubstitutionModel,
} from '../core/phylo/types.ts';
import type { TreeLayoutMode } from '../core/phylo/layout/treeLayout.ts';

export type LadderizeDirection = 'none' | 'asc' | 'desc';
export type PhyloTab = 'tree' | 'matrix' | 'audit';

/**
 * Type-safe URL query parameter parsers via `nuqs`.
 * Keeps active dataset, algorithm, negative-branch mode, comparison tree,
 * substitution model, layout, ladderize direction, support visibility, and tab
 * bookmarkable & shareable.
 */
export const phyloSearchParams = {
  dataset: parseAsString.withDefault('phylip-7-mammal'),
  method: parseAsStringEnum<ClusteringMethod>(['upgma', 'wpgma', 'nj', 'bionj']).withDefault('nj'),
  compare: parseAsStringEnum<ClusteringMethod>(['upgma', 'wpgma', 'nj', 'bionj']).withDefault(
    'bionj',
  ),
  negMode: parseAsStringEnum<NegativeBranchMode>([
    'raw',
    'clamp',
    'kuhner-felsenstein',
  ]).withDefault('kuhner-felsenstein'),
  model: parseAsStringEnum<SubstitutionModel>([
    'p',
    'jc69',
    'k2p',
    'tn93',
    'fracminhash',
  ]).withDefault('jc69'),
  layout: parseAsStringEnum<TreeLayoutMode>([
    'rectangular',
    'cladogram',
    'radial',
    'unrooted',
  ]).withDefault('rectangular'),
  ladderize: parseAsStringEnum<LadderizeDirection>(['none', 'asc', 'desc']).withDefault('none'),
  tab: parseAsStringEnum<PhyloTab>(['tree', 'matrix', 'audit']).withDefault('tree'),
  supports: parseAsBoolean.withDefault(true),
};
