import type {
  AlphabetKind,
  SequenceRecord,
  ValidationIssue,
  ValidationResult,
} from '../types.ts';

const DNA_CHARS = /^[ACGTRYKMSWBDHVN\-\.?]+$/;
const RNA_CHARS = /^[ACGURYKMSWBDHVN\-\.?]+$/;
const PROTEIN_ONLY_CHARS = /[EFILPQZ]/;
const PROTEIN_CHARS = /^[ACDEFGHIKLMNPQRSTVWYBXZ*\-\.?]+$/;

/**
 * Parses FASTA text into sequence records. Uppercases sequences and strips whitespace.
 */
export function parseFasta(input: string): SequenceRecord[] {
  const records: SequenceRecord[] = [];
  const lines = input.split(/\r?\n/);

  let currentId: string | null = null;
  let currentDesc = '';
  let chunks: string[] = [];

  const flush = () => {
    if (currentId !== null) {
      records.push({
        id: currentId,
        description: currentDesc,
        sequence: chunks.join('').toUpperCase(),
      });
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    if (line.startsWith('>')) {
      flush();
      const header = line.slice(1).trim();
      const firstSpace = header.search(/\s/);
      if (firstSpace === -1) {
        currentId = header || `seq_${records.length + 1}`;
        currentDesc = '';
      } else {
        currentId = header.slice(0, firstSpace);
        currentDesc = header.slice(firstSpace + 1).trim();
      }
      chunks = [];
    } else if (currentId !== null) {
      chunks.push(line.replace(/\s+/g, ''));
    }
  }
  flush();

  return records;
}

export function detectAlphabet(records: readonly SequenceRecord[]): AlphabetKind {
  if (records.length === 0) return 'unknown';
  let hasU = false;
  let hasT = false;
  let hasProteinOnly = false;
  let allDna = true;
  let allRna = true;
  let allProtein = true;

  for (const rec of records) {
    const s = rec.sequence;
    if (!s) continue;
    if (s.includes('U')) hasU = true;
    if (s.includes('T')) hasT = true;
    if (PROTEIN_ONLY_CHARS.test(s)) hasProteinOnly = true;
    if (!DNA_CHARS.test(s)) allDna = false;
    if (!RNA_CHARS.test(s)) allRna = false;
    if (!PROTEIN_CHARS.test(s)) allProtein = false;
  }

  if (hasProteinOnly && allProtein) return 'protein';
  if (allRna && hasU && !hasT) return 'rna';
  if (allDna) return 'dna';
  if (allProtein) return 'protein';
  return 'unknown';
}

/**
 * Defensive validator mirroring DigitalGens: catches empty input, too few taxa,
 * duplicate IDs, protein alphabets pasted in nucleotide mode, and unaligned lengths.
 */
export function validateSequences(
  records: readonly SequenceRecord[],
  expectedMode: 'nucleotide' | 'protein' | 'auto' = 'nucleotide',
): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (records.length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_INPUT',
      message: 'No FASTA records found. Paste or upload at least 3 sequences.',
    });
    return { ok: false, alphabet: 'unknown', isAligned: false, sequenceLength: null, issues };
  }

  if (records.length < 3) {
    issues.push({
      severity: 'error',
      code: 'TOO_FEW_TAXA',
      message: `Found ${records.length} sequence(s). At least 3 taxa are required to build a tree.`,
    });
  }

  const seenIds = new Set<string>();
  const duplicateIds: string[] = [];
  const emptyIds: string[] = [];
  const shortIds: string[] = [];
  const lengths = new Set<number>();

  for (const rec of records) {
    if (seenIds.has(rec.id)) duplicateIds.push(rec.id);
    seenIds.add(rec.id);

    const len = rec.sequence.length;
    lengths.add(len);
    if (len === 0) {
      emptyIds.push(rec.id);
    } else if (len < 10) {
      shortIds.push(rec.id);
    }
  }

  if (duplicateIds.length > 0) {
    issues.push({
      severity: 'error',
      code: 'DUPLICATE_ID',
      message: `Duplicate sequence IDs detected: ${duplicateIds.join(', ')}.`,
      taxonIds: duplicateIds,
    });
  }

  if (emptyIds.length > 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_SEQUENCE',
      message: `Empty sequence(s): ${emptyIds.join(', ')}.`,
      taxonIds: emptyIds,
    });
  }

  if (shortIds.length > 0) {
    issues.push({
      severity: 'warning',
      code: 'TOO_SHORT_SEQUENCE',
      message: `Short sequence(s) (< 10 chars) may yield noisy distances: ${shortIds.join(', ')}.`,
      taxonIds: shortIds,
    });
  }

  const alphabet = detectAlphabet(records);
  if (expectedMode === 'nucleotide' && alphabet === 'protein') {
    issues.push({
      severity: 'error',
      code: 'PROTEIN_IN_NUCLEOTIDE_MODE',
      message:
        'Protein alphabet detected while nucleotide mode is selected. Switch to alignment-free FracMinHash or protein mode.',
    });
  }

  if (alphabet === 'unknown') {
    issues.push({
      severity: 'warning',
      code: 'UNKNOWN_CHARS',
      message: 'Unrecognized characters found in one or more sequences.',
    });
  }

  const isAligned = lengths.size === 1;
  const sequenceLength = isAligned ? (lengths.values().next().value ?? null) : null;

  if (!isAligned && records.length >= 2) {
    issues.push({
      severity: 'warning',
      code: 'UNALIGNED_LENGTHS',
      message:
        'Sequences have unequal lengths. Use alignment-free FracMinHash sketching or align with biowasm MSA before substitution-model distances.',
    });
  }

  const hasError = issues.some((i) => i.severity === 'error');
  return {
    ok: !hasError,
    alphabet,
    isAligned,
    sequenceLength,
    issues,
  };
}
