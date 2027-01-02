import { useMemo, useState } from 'react';
import {
  columnFilteringFeature,
  columnPinningFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, RotateCcw, Search, X } from 'lucide-react';
import type { DistanceMatrix } from '@/core/phylo/types.ts';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DEFAULT_TIE_EPS,
  computeHeatIntensity,
  findNearTieCells,
  formatDistance,
  formatScientific,
  getMatrixMaxOffDiagonal,
  nearTieCellKey,
} from './formatters';

interface MatrixRow {
  rowIndex: number;
  taxon: string;
  values: number[];
}

const matrixFeatures = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  columnPinningFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  filterFns: { includesString: filterFn_includesString },
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
});

const matrixColumnHelper = createColumnHelper<typeof matrixFeatures, MatrixRow>();

export interface DistanceMatrixTableProps {
  matrix: DistanceMatrix;
  tieEps?: number;
  className?: string;
}

function DistanceMatrixTableInner({
  matrix,
  tieEps = DEFAULT_TIE_EPS,
  className,
}: DistanceMatrixTableProps) {
  const [globalFilter, setGlobalFilter] = useState('');
  const [sorting, setSorting] = useState<SortingState>([]);

  const maxDistance = useMemo(() => getMatrixMaxOffDiagonal(matrix), [matrix]);
  const nearTies = useMemo(
    () => findNearTieCells(matrix, tieEps),
    [matrix, tieEps],
  );

  const data = useMemo<MatrixRow[]>(() => {
    const rows: MatrixRow[] = [];
    const { n, taxa, data: flat } = matrix;
    for (let i = 0; i < n; i++) {
      const values: number[] = [];
      const rowOffset = i * n;
      for (let j = 0; j < n; j++) {
        values.push(flat[rowOffset + j] ?? Number.NaN);
      }
      rows.push({
        rowIndex: i,
        taxon: taxa[i] ?? `Taxon_${i}`,
        values,
      });
    }
    return rows;
  }, [matrix]);

  const columns = useMemo<
    Array<ColumnDef<typeof matrixFeatures, MatrixRow, any>>
  >(() => {
    const taxonCol = matrixColumnHelper.accessor('taxon', {
      id: 'taxon',
      header: 'Taxon',
      enableGlobalFilter: true,
      enablePinning: true,
      sortFn: 'alphanumeric',
      cell: (info) => (
        <span className="block max-w-[180px] truncate font-medium text-foreground">
          {info.getValue()}
        </span>
      ),
    });

    const distCols = matrix.taxa.map((taxon, colIdx) =>
      matrixColumnHelper.accessor((row) => row.values[colIdx] ?? Number.NaN, {
        id: `col_${colIdx}`,
        header: () => (
          <span className="block max-w-[110px] truncate" title={taxon}>
            {taxon}
          </span>
        ),
        enableGlobalFilter: false,
        sortFn: 'basic',
        cell: (info) => {
          const val = info.getValue();
          const rowIndex = info.row.original.rowIndex;
          const isDiagonal = rowIndex === colIdx;
          const isNearTie = !isDiagonal && nearTies.keys.has(nearTieCellKey(rowIndex, colIdx));
          const heat = isDiagonal ? 0 : computeHeatIntensity(val, maxDistance);
          const shadePct = Math.round(heat * 28);

          return (
            <div
              className={cn(
                'px-2.5 py-1.5 text-right font-mono text-xs tabular-nums',
                isDiagonal && 'text-muted-foreground/60',
                !Number.isFinite(val) &&
                  'font-semibold text-red-600 dark:text-red-400',
                isNearTie &&
                  'font-medium text-amber-800 ring-1 ring-inset ring-amber-500/60 dark:text-amber-200 dark:ring-amber-400/60',
              )}
              style={
                !isDiagonal && Number.isFinite(val) && shadePct > 0
                  ? {
                      backgroundColor: `color-mix(in oklch, var(--accent) ${shadePct}%, transparent)`,
                    }
                  : undefined
              }
              title={
                isNearTie
                  ? `Near-tied off-diagonal distance (within ${formatScientific(nearTies.eps)})`
                  : isDiagonal
                    ? 'Self-distance diagonal'
                    : `${info.row.original.taxon} ↔ ${taxon}: ${val}`
              }
            >
              {formatDistance(val, 5)}
            </div>
          );
        },
      }),
    );

    return [taxonCol, ...distCols];
  }, [matrix, maxDistance, nearTies]);

  const table = useTable({
    features: matrixFeatures,
    columns,
    data,
    initialState: {
      columnPinning: { start: ['taxon'], end: [] },
    },
    state: {
      globalFilter,
      sorting,
    },
    onGlobalFilterChange: setGlobalFilter,
    onSortingChange: setSorting,
    globalFilterFn: 'includesString',
    getRowId: (row) => String(row.rowIndex),
  });

  const rows = table.getRowModel().rows;
  const headerGroups = table.getHeaderGroups();

  return (
    <div
      className={cn(
        'flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3 text-card-foreground shadow-xs',
        className,
      )}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold tracking-tight">
            Distance Matrix
          </h3>
          <Badge variant="secondary" className="font-mono">
            {matrix.n} × {matrix.n}
          </Badge>
          <Badge variant="outline" className="font-mono">
            max {formatDistance(maxDistance, 5)}
          </Badge>
          <Badge variant={nearTies.pairCount > 0 ? 'warning' : 'success'}>
            {nearTies.pairCount} near-tied{' '}
            {nearTies.pairCount === 1 ? 'pair' : 'pairs'} (
            {formatScientific(nearTies.eps)})
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          {sorting.length > 0 && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setSorting([])}
              title="Reset matrix row order"
            >
              <RotateCcw className="size-3" />
              Reset order
            </Button>
          )}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={globalFilter}
              onChange={(e) => setGlobalFilter(e.target.value)}
              placeholder="Filter taxa..."
              aria-label="Filter taxa in distance matrix"
              className="h-7 w-44 rounded-md border border-border bg-background pr-7 pl-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            />
            {globalFilter && (
              <button
                type="button"
                onClick={() => setGlobalFilter('')}
                aria-label="Clear taxon filter"
                className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {rows.length}/{matrix.n}
          </span>
        </div>
      </div>

      {/* Scrollable Table */}
      <div className="max-h-[520px] overflow-auto rounded-md border border-border">
        <table className="w-full border-separate border-spacing-0 text-left text-xs">
          <thead>
            {headerGroups.map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const isPinned = header.column.getIsPinned() === 'start';
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      className={cn(
                        'sticky top-0 border-r border-b border-border bg-muted px-2.5 py-2 text-[11px] font-semibold text-muted-foreground last:border-r-0',
                        isPinned ? 'left-0 z-30 min-w-[130px] text-left' : 'z-20 text-right',
                      )}
                    >
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className={cn(
                          'inline-flex w-full items-center gap-1 hover:text-foreground cursor-pointer',
                          !isPinned && 'justify-end',
                        )}
                      >
                        <table.FlexRender header={header} />
                        {sorted === 'asc' ? (
                          <ArrowUp className="size-3 shrink-0 text-accent" />
                        ) : sorted === 'desc' ? (
                          <ArrowDown className="size-3 shrink-0 text-accent" />
                        ) : (
                          <ArrowUpDown className="size-3 shrink-0 opacity-40" />
                        )}
                      </button>
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-4 py-8 text-center text-xs text-muted-foreground"
                >
                  No taxa match “{globalFilter}”.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="group hover:bg-muted/30">
                  {[
                    ...row.getStartVisibleCells(),
                    ...row.getCenterVisibleCells(),
                    ...row.getEndVisibleCells(),
                  ].map((cell) => {
                    const isPinned = cell.column.getIsPinned() === 'start';
                    return (
                      <td
                        key={cell.id}
                        className={cn(
                          'border-r border-b border-border last:border-r-0 group-last:border-b-0',
                          isPinned
                            ? 'sticky left-0 z-10 bg-card px-2.5 py-1.5 group-hover:bg-muted'
                            : 'p-0',
                        )}
                      >
                        <table.FlexRender cell={cell} />
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          IEEE-754 Float64 distances shown to 5 decimals; shading scales linearly from 0
          to max off-diagonal distance.
        </span>
        {nearTies.pairCount > 0 && (
          <span className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
            <span className="inline-block size-2.5 rounded-xs ring-1 ring-amber-500/70 bg-amber-500/15" />
            Highlighted cells are within {formatScientific(nearTies.eps)} of another
            off-diagonal pair or zero.
          </span>
        )}
      </div>
    </div>
  );
}

export function DistanceMatrixTable(props: DistanceMatrixTableProps) {
  const matrixKey = `${props.matrix.n}:${props.matrix.taxa.join('\u0000')}`;
  return <DistanceMatrixTableInner key={matrixKey} {...props} />;
}
