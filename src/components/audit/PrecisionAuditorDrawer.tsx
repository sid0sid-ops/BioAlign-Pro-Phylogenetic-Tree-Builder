import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Scale,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  NegativeBranchMode,
  PhyloTree,
  PrecisionAudit,
  SaturatedPair,
} from '@/core/phylo/types.ts';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  buildNegativeBranchComparison,
  formatDistance,
  formatNodeLabel,
  formatScientific,
  formatSignedDelta,
} from '@/components/tables/formatters';

export interface PrecisionAuditorProps {
  audit: PrecisionAudit | null;
  tree: PhyloTree | null;
  rawTree?: PhyloTree | null;
  saturatedPairs: readonly SaturatedPair[];
  negativeBranchMode: NegativeBranchMode;
  onNegativeBranchModeChange: (mode: NegativeBranchMode) => void;
  open?: boolean;
  onClose?: () => void;
  className?: string;
}

const NEGATIVE_MODE_OPTIONS: ReadonlyArray<{
  value: NegativeBranchMode;
  label: string;
  shortDesc: string;
}> = [
  {
    value: 'raw',
    label: 'Raw',
    shortDesc: 'Keep signed negative lengths verbatim',
  },
  {
    value: 'clamp',
    label: 'Clamp-to-Zero',
    shortDesc: 'Set b_i = 0 (inflates b_i + b_j)',
  },
  {
    value: 'kuhner-felsenstein',
    label: 'Kuhner–Felsenstein',
    shortDesc: 'Set b_i = 0 and b_j += b_i',
  },
];

export function PrecisionAuditorDrawer({
  audit,
  tree,
  rawTree,
  saturatedPairs,
  negativeBranchMode,
  onNegativeBranchModeChange,
  open = true,
  onClose,
  className,
}: PrecisionAuditorProps) {
  const [tiesExpanded, setTiesExpanded] = useState(false);

  const negativeRows = useMemo(
    () => (tree ? buildNegativeBranchComparison(tree, rawTree) : []),
    [tree, rawTree],
  );

  if (!open) return null;

  const isClockMethod = tree?.method === 'upgma' || tree?.method === 'wpgma';
  const clockViolated = Boolean(isClockMethod && audit && !audit.ultrametricPass);
  const hasSaturated = saturatedPairs.length > 0;
  const isExactAdditive = audit ? audit.fourPointMaxResidual <= 1e-10 : false;
  const tieCount = audit?.tieWarningCount ?? tree?.tieWarnings.length ?? 0;

  const hasCriticalIssue = clockViolated || hasSaturated;
  const hasWarning =
    negativeRows.length > 0 || tieCount > 0 || (audit !== null && !isExactAdditive);

  return (
    <aside
      aria-label="Precision Auditor"
      className={cn(
        '@container flex flex-col gap-3 rounded-lg border border-border bg-background p-4 text-foreground',
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            {hasCriticalIssue ? (
              <ShieldAlert className="size-4 text-red-600 dark:text-red-400" />
            ) : (
              <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400" />
            )}
            <h2 className="text-sm font-semibold tracking-tight">
              Precision Auditor
            </h2>
            <Badge variant="outline" className="font-mono text-[10px]">
              No Silent Bugs · Float64
            </Badge>
            {audit && (
              <Badge
                variant={
                  hasCriticalIssue
                    ? 'destructive'
                    : hasWarning
                      ? 'warning'
                      : 'success'
                }
              >
                {hasCriticalIssue
                  ? 'Action Required'
                  : hasWarning
                    ? 'Notes Detected'
                    : 'All Checks Pass'}
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Numerical diagnostics evaluated directly on IEEE-754 Float64Array distance
            matrices and unrounded agglomeration outputs.
          </p>
        </div>

        {onClose && (
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close Precision Auditor"
            className="size-7"
          >
            <X className="size-4" />
          </Button>
        )}
      </div>

      {/* Check 5: Saturated Taxon Pairs (shown whenever any exist, even before tree) */}
      {hasSaturated && (
        <Card className="border-red-500/40 bg-red-500/5 dark:border-red-400/35 dark:bg-red-500/10">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <AlertTriangle className="size-4 text-red-600 dark:text-red-400" />
                <CardTitle className="text-red-800 dark:text-red-200">
                  Saturated Taxon Pairs
                </CardTitle>
              </div>
              <Badge variant="destructive">
                {saturatedPairs.length}{' '}
                {saturatedPairs.length === 1 ? 'pair' : 'pairs'} flagged
              </Badge>
            </div>
            <CardDescription className="text-red-700/90 dark:text-red-200/80">
              Substitution formula domain exceeded — zero silent NaN or Infinity values
              were emitted. Switch to p-distance or a lower-saturation model/alignment.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded border border-red-500/25 bg-card">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/60 text-[11px] text-muted-foreground">
                  <tr>
                    <th className="px-2.5 py-1.5 font-medium">Taxon Pair</th>
                    <th className="px-2.5 py-1.5 font-medium">Model</th>
                    <th className="px-2.5 py-1.5 text-right font-medium">
                      Observed p
                    </th>
                    <th className="px-2.5 py-1.5 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {saturatedPairs.map((pair) => (
                    <tr
                      key={`${pair.indexA}:${pair.indexB}:${pair.model}`}
                      className="hover:bg-muted/40"
                    >
                      <td className="px-2.5 py-1.5 font-medium whitespace-nowrap">
                        {pair.taxonA} ↔ {pair.taxonB}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono uppercase text-muted-foreground">
                        {pair.model}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                        {formatDistance(pair.pDistance, 5)}
                      </td>
                      <td className="px-2.5 py-1.5 text-muted-foreground">
                        {pair.reason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {!audit || !tree ? (
        <Card>
          <CardContent className="py-8 text-center text-xs text-muted-foreground">
            Load a distance matrix or aligned sequence dataset to inspect additivity,
            molecular clock, tie-sensitivity, and negative-branch diagnostics.
          </CardContent>
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Grid for checks 1–3 (stacks cleanly inside narrow Tree-tab drawer) */}
          <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-3">
            {/* Check 1: 4-Point Additivity */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-1.5">
                    <Scale className="size-3.5 text-accent" />
                    4-Point Additivity
                  </CardTitle>
                  <Badge variant={isExactAdditive ? 'success' : 'warning'}>
                    {isExactAdditive ? 'Exact Additive' : 'Residual > 1e-10'}
                  </Badge>
                </div>
                <CardDescription>
                  Quartet metric test (max of two largest path sums minus second).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Max residual</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatScientific(audit.fourPointMaxResidual)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Mean residual</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatScientific(audit.fourPointMeanResidual)}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Check 2: Ultrametricity / Molecular Clock */}
            <Card
              className={cn(
                clockViolated &&
                  'border-amber-500/50 bg-amber-500/5 dark:border-amber-400/40 dark:bg-amber-500/10',
              )}
            >
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-1.5">
                    {audit.ultrametricPass ? (
                      <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <AlertTriangle className="size-3.5 text-amber-600 dark:text-amber-400" />
                    )}
                    Molecular Clock
                  </CardTitle>
                  <Badge variant={audit.ultrametricPass ? 'success' : 'warning'}>
                    {audit.ultrametricPass ? 'Ultrametric' : 'Non-Ultrametric'}
                  </Badge>
                </div>
                <CardDescription>
                  Triple ultrametricity check required for UPGMA / WPGMA.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Max residual</span>
                  <span className="font-mono font-medium tabular-nums">
                    {formatScientific(audit.ultrametricMaxResidual)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Active method</span>
                  <span className="font-mono uppercase font-medium">
                    {tree.method}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Check 3: Backeljau Tie-Sensitivity */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle>Backeljau Ties (1e-12)</CardTitle>
                  <Badge variant={tieCount === 0 ? 'success' : 'warning'}>
                    {tieCount === 0
                      ? '0 ties'
                      : `${tieCount} ${tieCount === 1 ? 'tie' : 'ties'}`}
                  </Badge>
                </div>
                <CardDescription>
                  Near-equal clustering criteria within 1e-12; bootstrap applies
                  taxon-order jumbling.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {tree.tieWarnings.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No tied agglomeration steps detected.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => setTiesExpanded((prev) => !prev)}
                      aria-expanded={tiesExpanded}
                      className="w-fit"
                    >
                      {tiesExpanded ? (
                        <ChevronDown className="size-3" />
                      ) : (
                        <ChevronRight className="size-3" />
                      )}
                      {tiesExpanded ? 'Hide' : 'Show'} {tree.tieWarnings.length}{' '}
                      tie {tree.tieWarnings.length === 1 ? 'event' : 'events'}
                    </Button>

                    {tiesExpanded && (
                      <div className="max-h-40 overflow-auto rounded border border-border bg-muted/30">
                        <table className="w-full text-left text-[11px]">
                          <thead className="sticky top-0 border-b border-border bg-muted text-muted-foreground">
                            <tr>
                              <th className="px-2 py-1 font-medium">Step</th>
                              <th className="px-2 py-1 font-medium">Pair A</th>
                              <th className="px-2 py-1 font-medium">Pair B</th>
                              <th className="px-2 py-1 text-right font-medium">
                                Δ
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border font-mono">
                            {tree.tieWarnings.map((tw, idx) => (
                              <tr
                                key={`${tw.step}-${tw.pairA[0]}-${tw.pairA[1]}-${tw.pairB[0]}-${tw.pairB[1]}-${idx}`}
                              >
                                <td className="px-2 py-1 tabular-nums">
                                  {tw.step}
                                </td>
                                <td
                                  className="px-2 py-1 whitespace-nowrap"
                                  title={`${formatNodeLabel(tree, tw.pairA[0])} / ${formatNodeLabel(tree, tw.pairA[1])}`}
                                >
                                  ({tw.pairA[0]}, {tw.pairA[1]})
                                </td>
                                <td
                                  className="px-2 py-1 whitespace-nowrap"
                                  title={`${formatNodeLabel(tree, tw.pairB[0])} / ${formatNodeLabel(tree, tw.pairB[1])}`}
                                >
                                  ({tw.pairB[0]}, {tw.pairB[1]})
                                </td>
                                <td className="px-2 py-1 text-right tabular-nums">
                                  {formatScientific(tw.delta)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Explicit molecular-clock violation banner for UPGMA/WPGMA */}
          {clockViolated && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-200"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Molecular clock violated under {tree.method.toUpperCase()}
                </p>
                <p className="opacity-90">
                  Max ultrametric triple residual is{' '}
                  <span className="font-mono font-medium">
                    {formatScientific(audit.ultrametricMaxResidual)}
                  </span>
                  . {tree.method.toUpperCase()} assumes equal evolutionary rates and may
                  produce an incorrect topology — switch to NJ or BioNJ for
                  rate-heterogeneous data.
                </p>
              </div>
            </div>
          )}

          {/* Check 4: Negative Branch Inspector */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GitBranch className="size-4 text-accent" />
                  <CardTitle>Negative Branch Inspector</CardTitle>
                  <Badge
                    variant={
                      tree.negativeBranchCount > 0
                        ? 'destructive'
                        : negativeRows.length > 0
                          ? 'warning'
                          : 'success'
                    }
                  >
                    {tree.negativeBranchCount} active · {negativeRows.length} raw
                    negative
                  </Badge>
                </div>

                {/* Mode switcher */}
                <div
                  role="group"
                  aria-label="Negative branch handling mode"
                  className="inline-flex flex-wrap items-center gap-1 rounded-md border border-border bg-muted/60 p-0.5"
                >
                  {NEGATIVE_MODE_OPTIONS.map((opt) => {
                    const active = negativeBranchMode === opt.value;
                    return (
                      <Button
                        key={opt.value}
                        size="xs"
                        variant={active ? 'default' : 'ghost'}
                        aria-pressed={active}
                        title={opt.shortDesc}
                        onClick={() => onNegativeBranchModeChange(opt.value)}
                      >
                        {opt.label}
                      </Button>
                    );
                  })}
                </div>
              </div>
              <CardDescription>
                Kuhner–Felsenstein (1994) sibling reduction sets negative{' '}
                <code className="font-mono text-[11px]">b_i = 0</code> and adds the
                signed value to its sibling (
                <code className="font-mono text-[11px]">b_j += b_i</code>, reducing{' '}
                <code className="font-mono text-[11px]">b_j</code> by{' '}
                <code className="font-mono text-[11px]">|b_i|</code>) so the total
                sibling path sum{' '}
                <code className="font-mono text-[11px]">b_i + b_j</code> is preserved.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {negativeRows.length === 0 ? (
                <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  No negative raw branch lengths detected in this tree.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto rounded-md border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-muted/60 text-[11px] text-muted-foreground">
                        <tr>
                          <th className="px-3 py-2 font-medium">
                            Edge (b_i) / Sibling (b_j)
                          </th>
                          <th
                            className={cn(
                              'px-3 py-2 text-right font-medium',
                              negativeBranchMode === 'raw' &&
                                'bg-accent/12 text-foreground',
                            )}
                          >
                            Raw
                          </th>
                          <th
                            className={cn(
                              'px-3 py-2 text-right font-medium',
                              negativeBranchMode === 'clamp' &&
                                'bg-accent/12 text-foreground',
                            )}
                          >
                            Clamp-to-Zero
                          </th>
                          <th
                            className={cn(
                              'px-3 py-2 text-right font-medium',
                              negativeBranchMode === 'kuhner-felsenstein' &&
                                'bg-accent/12 text-foreground',
                            )}
                          >
                            Kuhner–Felsenstein
                          </th>
                          <th className="px-3 py-2 text-right font-medium">
                            Sum Preservation
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border font-mono tabular-nums">
                        {negativeRows.map((row) => (
                          <tr key={row.nodeId} className="align-top hover:bg-muted/30">
                            <td className="px-3 py-2 font-sans">
                              <div className="font-medium text-foreground">
                                {row.label}{' '}
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  (#{row.nodeId})
                                </span>
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {row.siblingLabel
                                  ? `Sibling: ${row.siblingLabel} (#${row.siblingNodeId})`
                                  : 'Unpaired 3rd trifurcation branch'}
                              </div>
                            </td>

                            <td
                              className={cn(
                                'px-3 py-2 text-right',
                                negativeBranchMode === 'raw' && 'bg-accent/8',
                              )}
                            >
                              <div className="font-medium text-red-600 dark:text-red-400">
                                {formatDistance(row.rawLength)}
                              </div>
                              {row.siblingRawLength !== null && (
                                <div className="text-[11px] text-muted-foreground">
                                  sib {formatDistance(row.siblingRawLength)}
                                </div>
                              )}
                              {row.rawPairSum !== null && (
                                <div className="text-[10px] text-muted-foreground">
                                  Σ {formatDistance(row.rawPairSum)}
                                </div>
                              )}
                            </td>

                            <td
                              className={cn(
                                'px-3 py-2 text-right',
                                negativeBranchMode === 'clamp' && 'bg-accent/8',
                              )}
                            >
                              <div>{formatDistance(row.clampLength)}</div>
                              {row.siblingClampLength !== null && (
                                <div className="text-[11px] text-muted-foreground">
                                  sib {formatDistance(row.siblingClampLength)}
                                </div>
                              )}
                              {row.clampPairSum !== null && (
                                <div className="text-[10px] text-amber-700 dark:text-amber-300">
                                  Σ {formatDistance(row.clampPairSum)} (
                                  {formatSignedDelta(row.clampInflation ?? 0)})
                                </div>
                              )}
                            </td>

                            <td
                              className={cn(
                                'px-3 py-2 text-right',
                                negativeBranchMode === 'kuhner-felsenstein' &&
                                  'bg-accent/8',
                              )}
                            >
                              <div>{formatDistance(row.kfLength)}</div>
                              {row.siblingKfLength !== null && (
                                <div className="text-[11px] text-muted-foreground">
                                  sib {formatDistance(row.siblingKfLength)}
                                </div>
                              )}
                              {row.kfPairSum !== null && (
                                <div className="text-[10px] text-emerald-700 dark:text-emerald-300">
                                  Σ {formatDistance(row.kfPairSum)}
                                </div>
                              )}
                            </td>

                            <td className="px-3 py-2 text-right font-sans text-[11px]">
                              {row.kfResidual === null ? (
                                <span className="text-muted-foreground">
                                  No paired sibling
                                </span>
                              ) : Math.abs(row.kfResidual) <= 1e-12 ? (
                                <span className="font-medium text-emerald-700 dark:text-emerald-300">
                                  Exact (Δ={formatScientific(row.kfResidual)})
                                </span>
                              ) : (
                                <span className="text-amber-700 dark:text-amber-300">
                                  Both clamped (Δ=
                                  {formatScientific(row.kfResidual)})
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Clamp-to-zero leaves sibling length unchanged and inflates the pair
                    path sum by <span className="font-mono">+|b_i|</span>.
                    Kuhner–Felsenstein preserves the exact unrooted pair distance until
                    the sibling also reaches zero.
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </aside>
  );
}
