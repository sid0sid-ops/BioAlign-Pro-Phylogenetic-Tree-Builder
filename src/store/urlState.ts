import { parseAsStringEnum } from 'nuqs';
import type {
  ClusteringMethod,
  NegativeBranchMode,
  SubstitutionModel,
} from '../core/phylo/types.ts';

/**
 * Type-safe URL query parameter parsers via `nuqs`.
 * Keeps active dataset, algorithm, negative-branch mode, comparison tree,
 * substitution model, and view tab bookmarkable & shareable.
 */
export const phyloSearchParams = {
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
  tab: parseAsStringEnum<'tree' | 'compare' | 'matrix' | 'audit'>([
    'tree',
    'compare',
    'matrix',
    'audit',
  ]).withDefault('tree'),
};
