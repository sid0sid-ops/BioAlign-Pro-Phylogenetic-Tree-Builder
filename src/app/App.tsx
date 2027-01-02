import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSetAtom } from 'jotai';
import { useQueryStates } from 'nuqs';
import { useStore } from 'zustand';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  ShieldAlert,
  ShieldCheck,
  Table2,
  X,
} from 'lucide-react';
import { PrecisionAuditorDrawer } from '@/components/audit/PrecisionAuditorDrawer.tsx';
import { CommandPalette } from '@/components/controls/CommandPalette.tsx';
import { InputModal } from '@/components/controls/InputModal.tsx';
import { StudioToolbar, type StudioTab } from '@/components/controls/StudioToolbar.tsx';
import { AgglomerationStepsTable } from '@/components/tables/AgglomerationStepsTable.tsx';
import { DistanceMatrixTable } from '@/components/tables/DistanceMatrixTable.tsx';
import { NodeActionBar } from '@/components/tree/NodeActionBar.tsx';
import { TreeCanvas, type TreeCanvasHandle } from '@/components/tree/TreeCanvas.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card.tsx';
import { useSystemTheme } from '@/core/renderer/treeTheme.ts';
import type { TreeLayoutMode } from '@/core/phylo/layout/treeLayout.ts';
import {
  readInitialShareHash,
  usePhyloPipeline,
  type ShareableStatePayload,
} from '@/hooks/usePhyloPipeline.ts';
import { cn } from '@/lib/utils.ts';
import { phyloSearchParams } from '@/store/urlState.ts';
import { selectedNodeIdAtom, usePhyloUIStore } from '@/store/usePhyloStore.ts';

export function App() {
  const [urlState, setUrlState] = useQueryStates(phyloSearchParams);
  const systemTheme = useSystemTheme();

  const canvasRef = useRef<TreeCanvasHandle | null>(null);
  const viewportContainerRef = useRef<HTMLDivElement | null>(null);
  const hydratedRef = useRef(false);

  const [viewportSize, setViewportSize] = useState({ width: 1200, height: 700 });
  const [commandOpen, setCommandOpen] = useState(false);
  const [inputModalOpen, setInputModalOpen] = useState(false);
  const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);

  const setSelectedNodeId = useSetAtom(selectedNodeIdAtom);

  const activeDatasetId = usePhyloUIStore((s) => s.activeDatasetId);
  const activeMethod = usePhyloUIStore((s) => s.activeMethod);
  const negativeBranchMode = usePhyloUIStore((s) => s.negativeBranchMode);
  const showSupportValues = usePhyloUIStore((s) => s.showSupportValues);
  const ladderizeDirection = usePhyloUIStore((s) => s.ladderizeDirection);
  const collapsedNodeIds = usePhyloUIStore((s) => s.collapsedNodeIds);
  const toggleCollapseNode = usePhyloUIStore((s) => s.toggleCollapseNode);
  const expandAllClades = usePhyloUIStore((s) => s.expandAllClades);
  const setShowSupportValues = usePhyloUIStore((s) => s.setShowSupportValues);
  const setLadderizeDirection = usePhyloUIStore((s) => s.setLadderizeDirection);

  const canUndo = useStore(usePhyloUIStore.temporal, (s) => s.pastStates.length > 0);
  const canRedo = useStore(usePhyloUIStore.temporal, (s) => s.futureStates.length > 0);

  // Hydrate initial state from optional lz-string URL hash, otherwise from nuqs query params.
  // Declared before usePhyloPipeline so the worker runs with the hydrated dataset/mode on mount.
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    const store = usePhyloUIStore.getState();
    const hashState = readInitialShareHash();
    if (hashState) {
      store.setActiveDatasetId(hashState.dataset);
      store.setActiveMethod(hashState.method);
      store.setNegativeBranchMode(hashState.negMode);
      store.setShowSupportValues(hashState.supports);
      store.setLadderizeDirection(hashState.ladderize);
      store.setCollapsedNodeIds(hashState.collapsedNodeIds ?? []);
      store.setRootState(
        hashState.rootMode ?? 'none',
        hashState.rootOutgroupId ?? null,
        hashState.rootSplitFraction ?? 0.5,
      );
      usePhyloUIStore.temporal.getState().clear();
      void setUrlState({
        dataset: hashState.dataset,
        method: hashState.method,
        compare: hashState.compare,
        negMode: hashState.negMode,
        model: hashState.model,
        layout: hashState.layout,
        ladderize: hashState.ladderize,
        tab: hashState.tab,
        supports: hashState.supports,
      });
      return;
    }

    store.setActiveDatasetId(urlState.dataset);
    store.setActiveMethod(urlState.method);
    store.setNegativeBranchMode(urlState.negMode);
    store.setShowSupportValues(urlState.supports);
    store.setLadderizeDirection(urlState.ladderize);
    usePhyloUIStore.temporal.getState().clear();
  }, [setUrlState, urlState]);

  // Reactively measure TreeCanvas container for exact layout & scale-bar calibration.
  useEffect(() => {
    const el = viewportContainerRef.current;
    if (!el || urlState.tab !== 'tree') return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };

    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [urlState.tab]);

  const handleSyncUrlParams = useCallback(
    (next: Partial<ShareableStatePayload>) => {
      const patch: Record<string, unknown> = {};
      if (next.dataset !== undefined) patch.dataset = next.dataset;
      if (next.method !== undefined) patch.method = next.method;
      if (next.compare !== undefined) patch.compare = next.compare;
      if (next.negMode !== undefined) patch.negMode = next.negMode;
      if (next.model !== undefined) patch.model = next.model;
      if (next.layout !== undefined) patch.layout = next.layout;
      if (next.ladderize !== undefined) patch.ladderize = next.ladderize;
      if (next.tab !== undefined) patch.tab = next.tab;
      if (next.supports !== undefined) patch.supports = next.supports;
      if (Object.keys(patch).length > 0) {
        void setUrlState(patch as Partial<typeof urlState>);
      }
    },
    [setUrlState],
  );

  const pipeline = usePhyloPipeline({
    layoutMode: urlState.layout,
    viewportWidth: viewportSize.width,
    viewportHeight: viewportSize.height,
    compareMethod: urlState.compare,
    model: urlState.model,
    tab: urlState.tab,
    onSyncUrlParams: handleSyncUrlParams,
  });

  const handleTabChange = useCallback(
    (tab: StudioTab) => {
      void setUrlState({ tab });
    },
    [setUrlState],
  );

  const handleLayoutChange = useCallback(
    (layout: TreeLayoutMode) => {
      void setUrlState({ layout });
    },
    [setUrlState],
  );

  const handleCycleLadderize = useCallback(() => {
    const next =
      ladderizeDirection === 'none'
        ? 'asc'
        : ladderizeDirection === 'asc'
          ? 'desc'
          : 'none';
    setLadderizeDirection(next);
    void setUrlState({ ladderize: next });
  }, [ladderizeDirection, setLadderizeDirection, setUrlState]);

  const handleSetLadderize = useCallback(
    (direction: 'asc' | 'desc') => {
      setLadderizeDirection(direction);
      void setUrlState({ ladderize: direction });
    },
    [setLadderizeDirection, setUrlState],
  );

  const handleToggleSupportValues = useCallback(() => {
    const next = !showSupportValues;
    setShowSupportValues(next);
    void setUrlState({ supports: next });
  }, [setShowSupportValues, setUrlState, showSupportValues]);

  const handleSelectDataset = useCallback(
    (datasetId: string) => {
      setSelectedNodeId(null);
      pipeline.runGoldenDataset(datasetId);
    },
    [pipeline, setSelectedNodeId],
  );

  const handleRerootAtNode = useCallback(
    (nodeId: number) => {
      pipeline.rerootAtNode(nodeId);
    },
    [pipeline],
  );

  const handleToggleCollapse = useCallback(
    (nodeId: number) => {
      toggleCollapseNode(nodeId);
    },
    [toggleCollapseNode],
  );

  const handleFitView = useCallback(() => {
    canvasRef.current?.fitView();
  }, []);

  const handleUndo = useCallback(() => {
    usePhyloUIStore.temporal.getState().undo();
  }, []);

  const handleRedo = useCallback(() => {
    usePhyloUIStore.temporal.getState().redo();
  }, []);

  const handleExportSvg = useCallback(
    (themeChoice: 'system' | 'light' | 'dark') => {
      pipeline.exportSvg(themeChoice, systemTheme);
    },
    [pipeline, systemTheme],
  );

  const isClockMethod = activeMethod === 'upgma' || activeMethod === 'wpgma';
  const auditIssueCount = useMemo(() => {
    const satCount = pipeline.saturatedPairs.length;
    if (!pipeline.audit) return satCount;
    const clockViolation = isClockMethod && !pipeline.audit.ultrametricPass ? 1 : 0;
    return (
      pipeline.audit.negativeBranchCount +
      pipeline.audit.tieWarningCount +
      clockViolation +
      satCount
    );
  }, [isClockMethod, pipeline.audit, pipeline.saturatedPairs.length]);

  const collapsedCount = Object.keys(pipeline.collapsedCounts).length;
  const toolbarLadderize = ladderizeDirection === 'none' ? null : ladderizeDirection;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      <StudioToolbar
        activeDatasetId={activeDatasetId}
        customDatasetLabel={pipeline.customDatasetLabel}
        activeMethod={activeMethod}
        negativeBranchMode={negativeBranchMode}
        layoutMode={urlState.layout}
        activeTab={urlState.tab}
        showSupportValues={showSupportValues}
        canUndo={canUndo}
        canRedo={canRedo}
        auditIssueCount={auditIssueCount}
        negativeBranchCount={pipeline.activeTree?.negativeBranchCount ?? 0}
        ladderizeDirection={toolbarLadderize}
        onSelectDataset={handleSelectDataset}
        onOpenInputModal={() => setInputModalOpen(true)}
        onOpenCommandPalette={() => setCommandOpen(true)}
        onTabChange={handleTabChange}
        onMethodChange={pipeline.setActiveMethod}
        onNegativeBranchModeChange={pipeline.setNegativeMode}
        onLayoutModeChange={handleLayoutChange}
        onMidpointReroot={pipeline.midpointReroot}
        onLadderize={handleCycleLadderize}
        onToggleSupportValues={handleToggleSupportValues}
        onFitView={handleFitView}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onExportSvg={handleExportSvg}
        onExportNewick={pipeline.exportNewick}
        onCopyShareLink={pipeline.copyShareLink}
      />

      <main className="relative flex min-h-0 flex-1 overflow-hidden">
        {urlState.tab === 'tree' && (
          <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
            <div ref={viewportContainerRef} className="relative min-h-0 min-w-0 flex-1">
              {pipeline.activeTree && pipeline.layout ? (
                <TreeCanvas
                  ref={canvasRef}
                  tree={pipeline.activeTree}
                  layout={pipeline.layout}
                  showSupportValues={showSupportValues}
                  theme={systemTheme}
                  collapsedCounts={pipeline.collapsedCounts}
                  onBackgroundClick={() => setSelectedNodeId(null)}
                  className="h-full w-full"
                />
              ) : pipeline.status === 'saturated' ? (
                <div className="flex h-full items-center justify-center p-6">
                  <Card className="max-w-lg border-amber-500/40">
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        Substitution Model Saturated
                      </CardTitle>
                      <CardDescription>
                        {pipeline.saturatedPairs.length} taxon pair
                        {pipeline.saturatedPairs.length === 1 ? '' : 's'} reached logarithmic
                        saturation. Clustering was paused to avoid emitting NaN or Infinity.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setAuditDrawerOpen(true)}
                        className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground hover:opacity-90"
                      >
                        Inspect saturated pairs
                      </button>
                      <button
                        type="button"
                        onClick={() => setInputModalOpen(true)}
                        className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted"
                      >
                        Switch model (p-distance / FracMinHash)
                      </button>
                    </CardContent>
                  </Card>
                </div>
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  {pipeline.status === 'error'
                    ? pipeline.error ?? 'Pipeline computation failed.'
                    : 'Computing Float64Array phylogenetic layout…'}
                </div>
              )}

              {/* Quick Precision Auditor toggle badge in top-right corner of the canvas */}
              {!auditDrawerOpen && (
                <button
                  type="button"
                  onClick={() => setAuditDrawerOpen(true)}
                  aria-label="Open precision auditor drawer"
                  className={cn(
                    'absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium shadow-sm backdrop-blur transition-colors',
                    auditIssueCount > 0
                      ? 'border-amber-500/40 bg-card/90 text-amber-700 hover:bg-muted dark:text-amber-400'
                      : 'border-border bg-card/90 text-foreground hover:bg-muted',
                  )}
                >
                  {auditIssueCount > 0 ? (
                    <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  )}
                  <span>Auditor</span>
                  <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                    {auditIssueCount > 0 ? auditIssueCount : 'OK'}
                  </span>
                </button>
              )}

              {pipeline.activeTree && (
                <NodeActionBar
                  tree={pipeline.activeTree}
                  collapsedNodeIds={collapsedNodeIds}
                  collapsedCounts={pipeline.collapsedCounts}
                  onRerootAtNode={handleRerootAtNode}
                  onToggleCollapse={handleToggleCollapse}
                />
              )}
            </div>

            {auditDrawerOpen && (
              <div className="flex h-full w-full max-w-sm shrink-0 flex-col overflow-hidden border-l border-border bg-card shadow-lg">
                <PrecisionAuditorDrawer
                  audit={pipeline.audit}
                  tree={pipeline.fullTree}
                  rawTree={pipeline.rawTree}
                  saturatedPairs={pipeline.saturatedPairs}
                  negativeBranchMode={negativeBranchMode}
                  onNegativeBranchModeChange={pipeline.setNegativeMode}
                  open={auditDrawerOpen}
                  onClose={() => setAuditDrawerOpen(false)}
                  className="h-full overflow-y-auto border-0"
                />
              </div>
            )}
          </div>
        )}

        {urlState.tab === 'matrix' && (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
              {pipeline.matrix ? (
                <DistanceMatrixTable matrix={pipeline.matrix} />
              ) : (
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Table2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      Distance Matrix Unavailable
                    </CardTitle>
                    <CardDescription>
                      {pipeline.isCustomTree
                        ? 'Imported Newick trees do not include a pairwise distance matrix.'
                        : 'Load a dataset or import a FASTA/PHYLIP input to inspect Float64 pairwise distances.'}
                    </CardDescription>
                  </CardHeader>
                </Card>
              )}

              {pipeline.fullTree && pipeline.fullTree.steps.length > 0 && (
                <AgglomerationStepsTable tree={pipeline.fullTree} />
              )}
            </div>
          </div>
        )}

        {urlState.tab === 'audit' && (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
              <PrecisionAuditorDrawer
                audit={pipeline.audit}
                tree={pipeline.fullTree}
                rawTree={pipeline.rawTree}
                saturatedPairs={pipeline.saturatedPairs}
                negativeBranchMode={negativeBranchMode}
                onNegativeBranchModeChange={pipeline.setNegativeMode}
                open={true}
              />

              {pipeline.fullTree && pipeline.fullTree.steps.length > 0 && (
                <AgglomerationStepsTable tree={pipeline.fullTree} />
              )}
            </div>
          </div>
        )}

        {/* Inline toast banner */}
        {pipeline.toast && (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              'fixed top-24 left-1/2 z-50 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium shadow-lg backdrop-blur',
              pipeline.toast.kind === 'success' &&
                'border-emerald-500/35 bg-card/95 text-emerald-700 dark:text-emerald-300',
              pipeline.toast.kind === 'warning' &&
                'border-amber-500/40 bg-card/95 text-amber-700 dark:text-amber-300',
              pipeline.toast.kind === 'error' &&
                'border-red-500/40 bg-card/95 text-red-700 dark:text-red-300',
              pipeline.toast.kind === 'info' && 'border-border bg-card/95 text-foreground',
            )}
          >
            {pipeline.toast.kind === 'success' && (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            {pipeline.toast.kind === 'warning' && (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            {pipeline.toast.kind === 'error' && (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            {pipeline.toast.kind === 'info' && (
              <Info className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
            )}
            <span className="truncate">{pipeline.toast.message}</span>
            <button
              type="button"
              onClick={pipeline.dismissToast}
              aria-label="Dismiss notification"
              className="ml-1 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        )}
      </main>

      <CommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        activeDatasetId={activeDatasetId}
        activeMethod={activeMethod}
        negativeBranchMode={negativeBranchMode}
        layoutMode={urlState.layout}
        activeTab={urlState.tab}
        showSupportValues={showSupportValues}
        canUndo={canUndo}
        canRedo={canRedo}
        collapsedCount={collapsedCount}
        onSelectDataset={handleSelectDataset}
        onOpenCustomInput={() => setInputModalOpen(true)}
        onMethodChange={pipeline.setActiveMethod}
        onNegativeBranchModeChange={pipeline.setNegativeMode}
        onLayoutModeChange={handleLayoutChange}
        onTabChange={handleTabChange}
        onMidpointReroot={pipeline.midpointReroot}
        onResetRoot={pipeline.resetRoot}
        onLadderize={handleSetLadderize}
        onExpandAllClades={expandAllClades}
        onFitView={handleFitView}
        onToggleSupportValues={handleToggleSupportValues}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onExportSvg={handleExportSvg}
        onExportNewick={pipeline.exportNewick}
        onCopyShareLink={() => {
          void pipeline.copyShareLink();
        }}
      />

      <InputModal
        open={inputModalOpen}
        onOpenChange={setInputModalOpen}
        defaultModel={urlState.model}
        onSubmit={(payload) => {
          void pipeline.runCustomInput(payload);
        }}
      />
    </div>
  );
}
