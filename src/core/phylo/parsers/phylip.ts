import type { DistanceMatrix } from '../types.ts';

/**
 * Parses a PHYLIP square or lower-triangular distance matrix into a symmetric Float64Array.
 */
export function parsePhylipMatrix(input: string): DistanceMatrix {
  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('PHYLIP matrix requires a header taxon count and at least 1 row.');
  }

  const headerLine = lines[0]!;
  const n = Number.parseInt(headerLine.split(/\s+/)[0] ?? '', 10);
  if (!Number.isFinite(n) || n < 3) {
    throw new Error(`Invalid PHYLIP taxon count: "${headerLine}". Expected integer >= 3.`);
  }

  const data = new Float64Array(n * n);
  const taxa: string[] = [];
  const rows: number[][] = [];

  for (let i = 1; i < lines.length && rows.length < n; i++) {
    const tokens = lines[i]!.split(/\s+/);
    const name = tokens[0];
    if (!name) continue;
    const nums = tokens.slice(1).map((t) => {
      const val = Number.parseFloat(t);
      if (!Number.isFinite(val)) {
        throw new Error(`Non-numeric distance value "${t}" for taxon "${name}".`);
      }
      return val;
    });
    taxa.push(name);
    rows.push(nums);
  }

  if (taxa.length !== n) {
    throw new Error(`Expected ${n} taxon rows in PHYLIP matrix, found ${taxa.length}.`);
  }

  for (let i = 0; i < n; i++) {
    const row = rows[i]!;
    if (row.length === n) {
      // Full square row
      for (let j = 0; j < n; j++) {
        data[i * n + j] = row[j]!;
      }
    } else if (row.length === i) {
      // Lower-triangular without diagonal
      for (let j = 0; j < i; j++) {
        const val = row[j]!;
        data[i * n + j] = val;
        data[j * n + i] = val;
      }
      data[i * n + i] = 0;
    } else if (row.length === i + 1) {
      // Lower-triangular with diagonal
      for (let j = 0; j <= i; j++) {
        const val = row[j]!;
        data[i * n + j] = val;
        data[j * n + i] = val;
      }
    } else {
      throw new Error(
        `Invalid column count (${row.length}) for taxon "${taxa[i]}" in ${n}-taxon PHYLIP matrix.`,
      );
    }
  }

  return { taxa, n, data };
}
