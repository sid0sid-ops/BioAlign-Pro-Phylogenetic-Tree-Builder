import type { DistanceResult, SaturatedPair, SequenceRecord } from '../types.ts';
import { countNearTies } from './substitution.ts';

const COMPLEMENT: Record<string, string> = {
  A: 'T',
  T: 'A',
  C: 'G',
  G: 'C',
};

const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

/**
 * Deterministic 64-bit FNV-1a hash returning unsigned BigInt in [0, 2^64 - 1].
 */
function hash64(str: string): bigint {
  let h = FNV_OFFSET_BASIS;
  for (let i = 0; i < str.length; i++) {
    h ^= BigInt(str.charCodeAt(i));
    h = (h * FNV_PRIME) & MASK_64;
  }
  return h;
}

function reverseComplement(kmer: string): string {
  let out = '';
  for (let i = kmer.length - 1; i >= 0; i--) {
    const ch = kmer[i]!;
    out += COMPLEMENT[ch] ?? ch;
  }
  return out;
}

function canonicalKmer(kmer: string): string {
  const rc = reverseComplement(kmer);
  return kmer < rc ? kmer : rc;
}

/**
 * Exact Mash mutation distance formula from Jaccard index J and k-mer length k.
 * Reference checks at k = 21:
 *   J = 0.90 -> D = 0.00257
 *   J = 0.10 -> D = 0.08118
 */
export function mashDistanceFromJaccard(jaccard: number, k: number): number | null {
  if (k <= 0) return null;
  if (jaccard <= 0) return null;
  if (jaccard >= 1) return 0;
  const arg = (2 * jaccard) / (1 + jaccard);
  if (arg <= 0) return null;
  const d = (-1 / k) * Math.log(arg);
  return Number.isFinite(d) ? (Object.is(d, -0) ? 0 : d) : null;
}

export interface FracMinHashSketch {
  id: string;
  hashes: bigint[];
  k: number;
  scaled: number;
}

/**
 * Generates a FracMinHash sketch retaining canonical k-mer hashes <= 2^64 / scaled.
 * Unbiased across genomes of sharply dissimilar lengths (HyperGen / Sourmash).
 */
export function sketchSequenceFracMinHash(
  record: SequenceRecord,
  k = 21,
  scaled = 1,
): FracMinHashSketch {
  if (scaled < 1) throw new Error('FracMinHash scaled factor must be >= 1.');
  const threshold = MASK_64 / BigInt(Math.floor(scaled));
  const seq = record.sequence.toUpperCase().replaceAll('U', 'T');
  const set = new Set<bigint>();

  for (let i = 0; i <= seq.length - k; i++) {
    const kmer = seq.slice(i, i + k);
    if (!/^[ACGT]+$/.test(kmer)) continue;
    const h = hash64(canonicalKmer(kmer));
    if (h <= threshold) {
      set.add(h);
    }
  }

  const hashes = Array.from(set).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { id: record.id, hashes, k, scaled };
}

/**
 * Estimates Jaccard index between two sorted FracMinHash sketches.
 */
export function jaccardFromSketches(a: FracMinHashSketch, b: FracMinHashSketch): number {
  let i = 0;
  let j = 0;
  let inter = 0;
  const ha = a.hashes;
  const hb = b.hashes;

  while (i < ha.length && j < hb.length) {
    const va = ha[i]!;
    const vb = hb[j]!;
    if (va === vb) {
      inter++;
      i++;
      j++;
    } else if (va < vb) {
      i++;
    } else {
      j++;
    }
  }

  const union = ha.length + hb.length - inter;
  if (union === 0) return 0;
  return inter / union;
}

/**
 * Peafowl-inspired automatic odd k-mer length selector (k in {9, 11, ..., 31})
 * maximizing binary presence/absence entropy across the input sequences.
 */
export function selectOptimalOddK(records: readonly SequenceRecord[], scaled = 1): number {
  const candidates = [9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31];
  const minLen = records.reduce((m, r) => Math.min(m, r.sequence.length), Infinity);
  const validCandidates = candidates.filter((k) => k <= minLen);
  if (validCandidates.length === 0) return 9;

  let bestK = validCandidates[0]!;
  let bestEntropy = -1;
  const n = records.length;

  for (const k of validCandidates) {
    const counts = new Map<bigint, number>();
    for (const rec of records) {
      const sketch = sketchSequenceFracMinHash(rec, k, scaled);
      for (const h of sketch.hashes) {
        counts.set(h, (counts.get(h) ?? 0) + 1);
      }
    }
    if (counts.size === 0) continue;

    let totalEntropy = 0;
    for (const c of counts.values()) {
      const p = c / n;
      if (p > 0 && p < 1) {
        totalEntropy += -p * Math.log2(p) - (1 - p) * Math.log2(1 - p);
      }
    }
    const meanEntropy = totalEntropy / counts.size;
    if (meanEntropy > bestEntropy) {
      bestEntropy = meanEntropy;
      bestK = k;
    }
  }

  return bestK;
}

/**
 * Computes an alignment-free FracMinHash + Mash distance matrix in Float64Array.
 */
export function computeFracMinHashDistances(
  records: readonly SequenceRecord[],
  k = 21,
  scaled = 1,
): DistanceResult {
  const n = records.length;
  const taxa = records.map((r) => r.id);
  const sketches = records.map((r) => sketchSequenceFracMinHash(r, k, scaled));
  const data = new Float64Array(n * n);
  const saturatedPairs: SaturatedPair[] = [];

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const jac = jaccardFromSketches(sketches[i]!, sketches[j]!);
      const d = mashDistanceFromJaccard(jac, k);
      if (d === null) {
        saturatedPairs.push({
          taxonA: taxa[i]!,
          taxonB: taxa[j]!,
          indexA: i,
          indexB: j,
          model: 'fracminhash',
          reason: `FracMinHash zero k-mer overlap (Jaccard = 0) at k=${k}. Try smaller k or scaled=1.`,
          pDistance: 1,
        });
        data[i * n + j] = 0;
        data[j * n + i] = 0;
      } else {
        data[i * n + j] = d;
        data[j * n + i] = d;
      }
    }
  }

  return {
    matrix: { taxa, n, data },
    model: 'fracminhash',
    gapPolicy: 'pairwise-deletion',
    saturatedPairs,
    nearTieCount: countNearTies(data, n),
  };
}
