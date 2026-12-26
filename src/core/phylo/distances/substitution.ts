import type {
  DistanceResult,
  GapPolicy,
  SaturatedPair,
  SequenceRecord,
  SubstitutionModel,
} from '../types.ts';

const VALID_BASES = new Set(['A', 'C', 'G', 'T']);
const TIE_EPS = 1e-12;

function normalizeBase(ch: string): string {
  return ch === 'U' ? 'T' : ch;
}

function isTransition(a: string, b: string): boolean {
  return (a === 'A' && b === 'G') || (a === 'G' && b === 'A') || (a === 'C' && b === 'T') || (a === 'T' && b === 'C');
}

function isPurineTransition(a: string, b: string): boolean {
  return (a === 'A' && b === 'G') || (a === 'G' && b === 'A');
}

function isPyrimidineTransition(a: string, b: string): boolean {
  return (a === 'C' && b === 'T') || (a === 'T' && b === 'C');
}

function isGapOrAmbiguous(ch: string): boolean {
  return !VALID_BASES.has(normalizeBase(ch));
}

export interface SubstitutionDistanceOptions {
  model: Exclude<SubstitutionModel, 'fracminhash'>;
  gapPolicy?: GapPolicy;
  /** Optional explicit equilibrium base frequencies (for testing exact nested collapse). */
  baseFreqs?: { A: number; C: number; G: number; T: number };
}

/**
 * Pure algebraic distance calculation for a single pair given observed proportions.
 * Exposed for direct unit testing of nested JC69 / K2P / F81 / HKY85 -> TN93 collapse.
 */
export function jc69FromP(p: number): number | null {
  const arg = 1 - (4 / 3) * p;
  if (arg <= 0) return null;
  const d = -0.75 * Math.log(arg);
  return Number.isFinite(d) ? (Object.is(d, -0) ? 0 : d) : null;
}

export function k2pFromPQ(P: number, Q: number): number | null {
  const arg1 = 1 - 2 * P - Q;
  const arg2 = 1 - 2 * Q;
  if (arg1 <= 0 || arg2 <= 0) return null;
  const d = -0.5 * Math.log(arg1) - 0.25 * Math.log(arg2);
  return Number.isFinite(d) ? (Object.is(d, -0) ? 0 : d) : null;
}

export function tn93FromStats(
  P1: number,
  P2: number,
  Q: number,
  piA: number,
  piC: number,
  piG: number,
  piT: number,
): number | null {
  const piR = piA + piG;
  const piY = piC + piT;
  if (piR <= 0 || piY <= 0) return null;

  const a1 = 1 - (P1 * piR) / (2 * piA * piG) - Q / (2 * piR);
  const a2 = 1 - (P2 * piY) / (2 * piC * piT) - Q / (2 * piY);
  const a3 = 1 - Q / (2 * piR * piY);

  if (a1 <= 0 || a2 <= 0 || a3 <= 0) return null;

  const c1 = (2 * piA * piG) / piR;
  const c2 = (2 * piC * piT) / piY;
  const c3 = 2 * piR * piY - (2 * piA * piG * piY) / piR - (2 * piC * piT * piR) / piY;

  const d = -c1 * Math.log(a1) - c2 * Math.log(a2) - c3 * Math.log(a3);
  return Number.isFinite(d) ? (Object.is(d, -0) ? 0 : d) : null;
}

/**
 * Counts off-diagonal near-ties within 1e-12 in a symmetric Float64Array distance matrix.
 */
export function countNearTies(data: Float64Array, n: number, eps = TIE_EPS): number {
  const values: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      values.push(data[i * n + j]!);
    }
  }
  values.sort((a, b) => a - b);
  let ties = 0;
  for (let i = 1; i < values.length; i++) {
    if (Math.abs(values[i]! - values[i - 1]!) <= eps) {
      ties++;
    }
  }
  return ties;
}

/**
 * Computes a symmetric Float64Array evolutionary distance matrix from aligned nucleotide sequences.
 * Never silently emits NaN or Infinity on saturated pairs — records them in `saturatedPairs`.
 */
export function computeSubstitutionDistances(
  records: readonly SequenceRecord[],
  options: SubstitutionDistanceOptions,
): DistanceResult {
  const { model, gapPolicy = 'pairwise-deletion', baseFreqs } = options;
  const n = records.length;
  if (n < 2) {
    throw new Error('At least 2 sequences are required to compute a distance matrix.');
  }

  const seqLen = records[0]!.sequence.length;
  for (let i = 1; i < n; i++) {
    if (records[i]!.sequence.length !== seqLen) {
      throw new Error(
        `Sequences must be aligned (equal length) for model "${model}". Found ${seqLen} vs ${records[i]!.sequence.length}.`,
      );
    }
  }

  // Precompute valid columns for complete-deletion policy.
  const activeCols: number[] = [];
  if (gapPolicy === 'complete-deletion') {
    for (let col = 0; col < seqLen; col++) {
      let allValid = true;
      for (let i = 0; i < n; i++) {
        if (isGapOrAmbiguous(records[i]!.sequence[col]!)) {
          allValid = false;
          break;
        }
      }
      if (allValid) activeCols.push(col);
    }
  }

  const data = new Float64Array(n * n);
  const taxa = records.map((r) => r.id);
  const saturatedPairs: SaturatedPair[] = [];

  for (let i = 0; i < n; i++) {
    const seqA = records[i]!.sequence;
    for (let j = i + 1; j < n; j++) {
      const seqB = records[j]!.sequence;

      let valid = 0;
      let diffs = 0;
      let tsPurine = 0;
      let tsPyrimidine = 0;
      let tv = 0;
      let countA = 0;
      let countC = 0;
      let countG = 0;
      let countT = 0;

      const colLimit = gapPolicy === 'complete-deletion' ? activeCols.length : seqLen;
      for (let idx = 0; idx < colLimit; idx++) {
        const col = gapPolicy === 'complete-deletion' ? activeCols[idx]! : idx;
        const a = normalizeBase(seqA[col]!);
        const b = normalizeBase(seqB[col]!);
        if (!VALID_BASES.has(a) || !VALID_BASES.has(b)) continue;

        valid++;
        if (a === 'A') countA++;
        else if (a === 'C') countC++;
        else if (a === 'G') countG++;
        else countT++;

        if (b === 'A') countA++;
        else if (b === 'C') countC++;
        else if (b === 'G') countG++;
        else countT++;

        if (a !== b) {
          diffs++;
          if (isPurineTransition(a, b)) tsPurine++;
          else if (isPyrimidineTransition(a, b)) tsPyrimidine++;
          else if (!isTransition(a, b)) tv++;
        }
      }

      if (valid === 0) {
        saturatedPairs.push({
          taxonA: taxa[i]!,
          taxonB: taxa[j]!,
          indexA: i,
          indexB: j,
          model,
          reason: 'No comparable non-gap sites between sequence pair.',
          pDistance: 0,
        });
        data[i * n + j] = 0;
        data[j * n + i] = 0;
        continue;
      }

      const p = diffs / valid;
      const P1 = tsPurine / valid;
      const P2 = tsPyrimidine / valid;
      const P = P1 + P2;
      const Q = tv / valid;

      let d: number | null = p;
      let reason = '';

      if (model === 'p') {
        d = p;
      } else if (model === 'jc69') {
        d = jc69FromP(p);
        if (d === null) {
          reason = `JC69 saturated: p = ${p.toFixed(5)} >= 0.75 (log argument <= 0).`;
        }
      } else if (model === 'k2p') {
        d = k2pFromPQ(P, Q);
        if (d === null) {
          reason = `K2P saturated: P = ${P.toFixed(5)}, Q = ${Q.toFixed(5)} (log argument <= 0).`;
        }
      } else if (model === 'tn93') {
        const totalBases = 2 * valid;
        const piA = baseFreqs?.A ?? countA / totalBases;
        const piC = baseFreqs?.C ?? countC / totalBases;
        const piG = baseFreqs?.G ?? countG / totalBases;
        const piT = baseFreqs?.T ?? countT / totalBases;
        d = tn93FromStats(P1, P2, Q, piA, piC, piG, piT);
        if (d === null) {
          reason = `TN93 saturated: P1=${P1.toFixed(5)}, P2=${P2.toFixed(5)}, Q=${Q.toFixed(5)} (log argument <= 0 or zero base frequency).`;
        }
      }

      if (d === null) {
        saturatedPairs.push({
          taxonA: taxa[i]!,
          taxonB: taxa[j]!,
          indexA: i,
          indexB: j,
          model,
          reason,
          pDistance: p,
        });
        // Never write NaN/Infinity into the matrix.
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
    model,
    gapPolicy,
    saturatedPairs,
    nearTieCount: countNearTies(data, n),
  };
}
