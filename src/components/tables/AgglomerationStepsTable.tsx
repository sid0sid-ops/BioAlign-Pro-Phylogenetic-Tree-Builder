import { useMemo, useState } from 'react';
import {
  columnFilteringFeature,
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
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Search,
  X,
} from 'lucide-react';
import type { AgglomerationStep, PhyloTree } from '@/core/phylo/types.ts';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { formatDistance, hasAdjustedStepLengths } from './formatters';

const stepFeatures = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  rowSortingFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  filterFns: { includesString: filterFn_includesString },
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
});

const stepColumnHelper = createColumnHelper<
  typeof stepFeatures,
  AgglomerationStep
>();

export interface AgglomerationStepsTableProps {
  tree: PhyloTree;
  className?: string;
}

export function AgglomerationStepsTable({
  tree,
  className,
}: AgglomerationStepsTableProps) {
  const [globalFilter, setGlobalFilter] = useState('');
  const [sorting, setSorting] = useState<SortingState>([]);

  const showLambda = useMemo(
    () =>
      tree.method === 'bionj' ||
      tree.steps.some((step) => step.lambda !== undefined),
    [tree.method, tree.steps],
  );

  const isPairGroup = tree.method === 'upgma' || tree.method === 'wpgma';
  const criterionHeader = isPairGroup ? 'Criterion (d)' : 'Criterion (Q)';

  const data = useMemo<AgglomerationStep[]>(
    () => [...tree.steps],
    [tree.steps],
  );

  const columns = useMemo<
    Array<ColumnDef<typeof stepFeatures, AgglomerationStep, any>>
  >(() => {
    const baseCols: Array<
      ColumnDef<typeof stepFeatures, AgglomerationStep, any>
    > = [
      stepColumnHelper.accessor('step', {
        id: 'step',
        header: 'Step',
        enableGlobalFilter: true,
        sortFn: 'basic',
        cell: (info) => (
          <span className="font-mono font-medium tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
      stepColumnHelper.accessor('activeCount', {
        id: 'activeCount',
        header: 'Active',
        enableGlobalFilter: false,
        sortFn: 'basic',
        cell: (info) => (
          <span className="font-mono text-muted-foreground tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
      stepColumnHelper.accessor(
        (step) => `${step.labelA} ${step.labelB} Node_${step.newNodeId}`,
        {
          id: 'mergedPair',
          header: 'Merged Pair',
          enableGlobalFilter: true,
          sortFn: 'alphanumeric',
          cell: (info) => {
            const step = info.row.original;
            return (
              <div className="flex flex-wrap items-center gap-1 whitespace-nowrap">
                <span className="font-medium text-foreground">
                  {step.labelA}
                </span>
                <span className="text-muted-foreground">+</span>
                <span className="font-medium text-foreground">
                  {step.labelB}
                </span>
                <ArrowRight className="size-3 text-muted-foreground" />
                <span className="font-mono text-[11px] text-muted-foreground">
                  Node_{step.newNodeId}
                </span>
              </div>
            );
          },
        },
      ),
      stepColumnHelper.accessor(
        (step) => Math.min(step.rawBranchLengthA, step.rawBranchLengthB),
        {
          id: 'rawLengths',
          header: 'Raw Lengths (A / B)',
          enableGlobalFilter: false,
          sortFn: 'basic',
          cell: (info) => {
            const step = info.row.original;
            const negA = step.rawBranchLengthA < 0;
            const negB = step.rawBranchLengthB < 0;
            return (
              <div className="flex items-center justify-end gap-1 font-mono tabular-nums whitespace-nowrap">
                <span
                  className={cn(
                    negA && 'font-semibold text-red-600 dark:text-red-400',
                  )}
                >
                  {formatDistance(step.rawBranchLengthA, 5)}
                </span>
                <span className="text-muted-foreground">/</span>
                <span
                  className={cn(
                    negB && 'font-semibold text-red-600 dark:text-red-400',
                  )}
                >
                  {formatDistance(step.rawBranchLengthB, 5)}
                </span>
              </div>
            );
          },
        },
      ),
      stepColumnHelper.accessor(
        (step) => Math.min(step.branchLengthA, step.branchLengthB),
        {
          id: 'appliedLengths',
          header: 'Applied Lengths (A / B)',
          enableGlobalFilter: false,
          sortFn: 'basic',
          cell: (info) => {
            const step = info.row.original;
            const adjusted = hasAdjustedStepLengths(step);
            return (
              <div className="flex items-center justify-end gap-1.5 font-mono tabular-nums whitespace-nowrap">
                <span
                  className={cn(
                    adjusted && 'font-medium text-amber-800 dark:text-amber-300',
                  )}
                >
                  {formatDistance(step.branchLengthA, 5)}
                </span>
                <span className="text-muted-foreground">/</span>
                <span
                  className={cn(
                    adjusted && 'font-medium text-amber-800 dark:text-amber-300',
                  )}
                >
                  {formatDistance(step.branchLengthB, 5)}
                </span>
                {adjusted && (
                  <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                    adj
                  </Badge>
                )}
              </div>
            );
          },
        },
      ),
      stepColumnHelper.accessor('criterionValue', {
        id: 'criterionValue',
        header: criterionHeader,
        enableGlobalFilter: false,
        sortFn: 'basic',
        cell: (info) => (
          <span className="block text-right font-mono tabular-nums">
            {formatDistance(info.getValue(), 5)}
          </span>
        ),
      }),
    ];

    if (showLambda) {
      return [
        ...baseCols,
        stepColumnHelper.accessor((step) => step.lambda ?? Number.NaN, {
          id: 'lambda',
          header: 'λ (BioNJ)',
          enableGlobalFilter: false,
          sortFn: 'basic',
          cell: (info) => {
            const val = info.getValue();
            return (
              <span className="block text-right font-mono text-muted-foreground tabular-nums">
                {Number.isFinite(val) ? formatDistance(val, 5) : '—'}
              </span>
            );
          },
        }),
      ];
    }

    return baseCols;
  }, [criterionHeader, showLambda]);

  const table = useTable({
    features: stepFeatures,
    columns,
    data,
    state: {
      globalFilter,
      sorting,
    },
    onGlobalFilterChange: setGlobalFilter,
    onSortingChange: setSorting,
    globalFilterFn: 'includesString',
    getRowId: (row) => String(row.step),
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
            Agglomeration Steps
          </h3>
          <Badge variant="secondary" className="font-mono uppercase">
            {tree.method}
          </Badge>
          <Badge variant="outline" className="font-mono">
            mode: {tree.negativeBranchMode}
          </Badge>
          <Badge variant="outline" className="font-mono">
            {tree.steps.length} {tree.steps.length === 1 ? 'step' : 'steps'}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={globalFilter}
              onChange={(e) => setGlobalFilter(e.target.value)}
              placeholder="Filter pairs..."
              aria-label="Filter agglomeration steps"
              className="h-7 w-44 rounded-md border border-border bg-background pr-7 pl-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            />
            {globalFilter && (
              <button
                type="button"
                onClick={() => setGlobalFilter('')}
                aria-label="Clear step filter"
                className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {rows.length}/{tree.steps.length}
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="max-h-[420px] overflow-auto rounded-md border border-border">
        <table className="w-full border-separate border-spacing-0 text-left text-xs">
          <thead>
            {headerGroups.map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  const isNumericRight =
                    header.column.id === 'rawLengths' ||
                    header.column.id === 'appliedLengths' ||
                    header.column.id === 'criterionValue' ||
                    header.column.id === 'lambda';
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      className={cn(
                        'sticky top-0 z-10 border-b border-border bg-muted px-3 py-2 text-[11px] font-semibold text-muted-foreground whitespace-nowrap',
                        isNumericRight ? 'text-right' : 'text-left',
                      )}
                    >
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className={cn(
                          'inline-flex items-center gap-1 hover:text-foreground cursor-pointer',
                          isNumericRight && 'justify-end',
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
          <tbody className="divide-y divide-border">
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-4 py-8 text-center text-xs text-muted-foreground"
                >
                  {tree.steps.length === 0
                    ? 'No recorded agglomeration steps (tree may have been imported from Newick).'
                    : `No steps match “${globalFilter}”.`}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const adjusted = hasAdjustedStepLengths(row.original);
                return (
                  <tr
                    key={row.id}
                    className={cn(
                      'hover:bg-muted/35',
                      adjusted && 'bg-amber-500/5 dark:bg-amber-400/5',
                    )}
                  >
                    {row.getAllCells().map((cell) => (
                      <td
                        key={cell.id}
                        className="px-3 py-1.5 border-b border-border/60 align-middle"
                      >
                        <table.FlexRender cell={cell} />
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
