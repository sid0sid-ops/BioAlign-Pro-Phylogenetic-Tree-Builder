import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { wrap, type Remote } from 'comlink';
import { createActor, type ActorRefFrom, type SnapshotFrom } from 'xstate';
import {
  applyCollapsedClades,
  computeTreeLayout,
  ladderizeTree,
  parseNewick,
  rerootAtMidpoint,
  rerootAtOutgroup,
  toNewick,
  type ClusteringMethod,
  type DistanceMatrix,
  type GapPolicy,
  type NegativeBranchMode,
  type PhyloTree,
  type PrecisionAudit,
  type SaturatedPair,
  type SubstitutionModel,
  type TreeLayout,
  type TreeLayoutMode,
} from '@/core/phylo/index.ts';
import { exportTreeToSvg } from '@/core/renderer/svgExporter.ts';
import { decodeShareableHash, encodeShareableHash } from '@/core/storage/persistence.ts';
import { GOLDEN_DATASETS } from '@/data/goldenDatasets.ts';
import { getDevInspector } from '@/store/inspector.ts';
import { createPhyloPipelineMachine } from '@/store/pipelineMachine.ts';
import type { LadderizeDirection, PhyloTab } from '@/store/urlState.ts';
import { usePhyloUIStore, type RootMode } from '@/store/usePhyloStore.ts';
import type { PhyloWorkerApi, PipelineOutput } from '@/workers/phylo.worker.ts';
import type { InputModalSubmission } from '@/components/controls/InputModal.tsx';

const ALL_METHODS: ClusteringMethod[] = ['upgma', 'wpgma', 'nj', 'bionj'];

export interface ShareableStatePayload {
  dataset: string;
  method: ClusteringMethod;
  compare: ClusteringMethod;
  negMode: NegativeBranchMode;
  model: SubstitutionModel;
  layout: TreeLayoutMode;
  ladderize: LadderizeDirection;
  tab: PhyloTab;
  supports: boolean;
  rootMode: RootMode;
  rootOutgroupId: number | null;
  rootSplitFraction: number;
  collapsedNodeIds: number[];
}

export interface ToastMessage {
  id: number;
  kind: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export interface UsePhyloPipelineOptions {
  layoutMode: TreeLayoutMode;
  viewportWidth: number;
  viewportHeight: number;
  compareMethod: ClusteringMethod;
  model: SubstitutionModel;
  tab: PhyloTab;
  onSyncUrlParams?: (next: Partial<ShareableStatePayload>) => void;
}

export type PipelineStatus = 'idle' | 'computing' | 'ready' | 'saturated' | 'error';

type WorkerClient = Remote<PhyloWorkerApi> | PhyloWorkerApi;
type PipelineMachine = ReturnType<typeof createPhyloPipelineMachine>;
type PipelineActor = ActorRefFrom<PipelineMachine>;
type PipelineSnapshot = SnapshotFrom<PipelineMachine>;

export function findGoldenDatasetById(datasetId: string) {
  return (
    Object.values(GOLDEN_DATASETS).find((ds) => ds.id === datasetId) ??
    GOLDEN_DATASETS.phylipMammals
  );
}

export function readInitialShareHash(): ShareableStatePayload | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash;
  if (!hash.startsWith('#state=')) return null;
  return decodeShareableHash<ShareableStatePayload>(hash.slice('#state='.length));
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

async function createFallbackWorkerApi(): Promise<PhyloWorkerApi> {
  const phylo = await import('@/core/phylo/index.ts');
  const buildByMethod = (
    matrix: DistanceMatrix,
    method: ClusteringMethod,
    negativeBranchMode: NegativeBranchMode,
  ): PhyloTree => {
    switch (method) {
      case 'upgma':
        return phylo.buildUPGMA(matrix);
      case 'wpgma':
        return phylo.buildWPGMA(matrix);
      case 'nj':
        return phylo.buildNJ(matrix, negativeBranchMode);
      case 'bionj':
        return phylo.buildBioNJ(matrix, negativeBranchMode);
    }
  };

  const api: PhyloWorkerApi = {
    parseFastaInput(fasta) {
      const records = phylo.parseFasta(fasta);
      return { records, validation: phylo.validateSequences(records, 'auto') };
    },
    parsePhylipInput(text) {
      return phylo.parsePhylipMatrix(text);
    },
    runFromMatrix(req) {
      const trees: Partial<Record<ClusteringMethod, PhyloTree>> = {};
      const newicks: Partial<Record<ClusteringMethod, string>> = {};
      const audits: Partial<Record<ClusteringMethod, PrecisionAudit>> = {};
      for (const method of req.methods) {
        const tree = buildByMethod(req.matrix, method, req.negativeBranchMode);
        trees[method] = tree;
        newicks[method] = phylo.toNewick(tree, 5);
        audits[method] = phylo.auditTreePrecision(tree, req.matrix, 0);
      }
      return { matrix: req.matrix, trees, newicks, audits };
    },
    runFromSequences(req) {
      const records = phylo.parseFasta(req.fasta);
      const validation = phylo.validateSequences(records, 'nucleotide');
      if (!validation.ok) {
        const firstError = validation.issues.find((i) => i.severity === 'error');
        throw new Error(firstError?.message ?? 'Invalid FASTA input.');
      }
      let distanceResult;
      let optimalK: number | undefined;
      if (req.model === 'fracminhash') {
        const scaled = req.scaled ?? 1;
        optimalK =
          req.kmerSize === 'auto' || req.kmerSize === undefined
            ? phylo.selectOptimalOddK(records, scaled)
            : req.kmerSize;
        distanceResult = phylo.computeFracMinHashDistances(records, optimalK, scaled);
      } else {
        if (!validation.isAligned) {
          throw new Error(
            'Substitution models require equal-length aligned sequences. Switch to FracMinHash or align first.',
          );
        }
        distanceResult = phylo.computeSubstitutionDistances(records, {
          model: req.model,
          gapPolicy: req.gapPolicy,
        });
      }
      if (distanceResult.saturatedPairs.length > 0) {
        return {
          matrix: distanceResult.matrix,
          distanceResult,
          trees: {},
          newicks: {},
          audits: {},
          optimalK,
        };
      }
      return {
        ...api.runFromMatrix({
          matrix: distanceResult.matrix,
          methods: req.methods,
          negativeBranchMode: req.negativeBranchMode,
        }),
        distanceResult,
        optimalK,
      };
    },
    compare(treeA, treeB) {
      return phylo.compareTrees(treeA, treeB);
    },
  };

  return api;
}

function applyReroot(
  tree: PhyloTree,
  rootMode: RootMode,
  rootOutgroupId: number | null,
  rootSplitFraction: number,
): PhyloTree {
  if (rootMode === 'midpoint') {
    try {
      return rerootAtMidpoint(tree);
    } catch {
      return tree;
    }
  }
  if (rootMode === 'outgroup' && rootOutgroupId !== null) {
    const exists = tree.nodes.some((n) => n.id === rootOutgroupId && n.id !== tree.rootId);
    if (!exists) return tree;
    try {
      return rerootAtOutgroup(tree, rootOutgroupId, rootSplitFraction);
    } catch {
      return tree;
    }
  }
  return tree;
}

/**
 * Modular React hook bridging the Comlink Web Worker (`src/workers/phylo.worker.ts`),
 * XState v5 pipeline machine (`src/store/pipelineMachine.ts`), Zustand/zundo UI state,
 * tree ops (rerooting, ladderize, clade collapse), layout computation, and exports.
 */
export function usePhyloPipeline(options: UsePhyloPipelineOptions) {
  const {
    layoutMode,
    viewportWidth,
    viewportHeight,
    compareMethod,
    model,
    tab,
    onSyncUrlParams,
  } = options;

  const activeDatasetId = usePhyloUIStore((s) => s.activeDatasetId);
  const activeMethod = usePhyloUIStore((s) => s.activeMethod);
  const negativeBranchMode = usePhyloUIStore((s) => s.negativeBranchMode);
  const showSupportValues = usePhyloUIStore((s) => s.showSupportValues);
  const ladderizeDirection = usePhyloUIStore((s) => s.ladderizeDirection);
  const collapsedNodeIds = usePhyloUIStore((s) => s.collapsedNodeIds);
  const rootMode = usePhyloUIStore((s) => s.rootMode);
  const rootOutgroupId = usePhyloUIStore((s) => s.rootOutgroupId);
  const rootSplitFraction = usePhyloUIStore((s) => s.rootSplitFraction);

  const workerClientRef = useRef<WorkerClient | null>(null);
  const workerInstanceRef = useRef<Worker | null>(null);
  const actorRef = useRef<PipelineActor | null>(null);
  const precomputedRef = useRef<WeakMap<DistanceMatrix, PipelineOutput>>(new WeakMap());
  const toastSeqRef = useRef(0);

  const [snapshot, setSnapshot] = useState<PipelineSnapshot | null>(null);
  const [customTree, setCustomTree] = useState<PhyloTree | null>(null);
  const [customDatasetLabel, setCustomDatasetLabel] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const pushToast = useCallback((kind: ToastMessage['kind'], message: string) => {
    const id = ++toastSeqRef.current;
    setToast({ id, kind, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const getWorkerClient = useCallback(async (): Promise<WorkerClient> => {
    if (workerClientRef.current) return workerClientRef.current;
    const fallback = await createFallbackWorkerApi();
    workerClientRef.current = fallback;
    return fallback;
  }, []);

  const dispatchRunMatrix = useCallback(
    (matrix: DistanceMatrix, negMode: NegativeBranchMode) => {
      const actor = actorRef.current;
      if (!actor) return;
      if (actor.getSnapshot().matches('computing')) {
        actor.send({ type: 'RESET' });
      }
      actor.send({
        type: 'RUN_MATRIX',
        matrix,
        methods: ALL_METHODS,
        negativeBranchMode: negMode,
      });
    },
    [],
  );

  // Lifecycle: construct Comlink Web Worker + XState v5 actor (StrictMode-safe cleanup).
  useEffect(() => {
    let disposed = false;
    let worker: Worker | null = null;

    if (typeof Worker !== 'undefined') {
      try {
        worker = new Worker(new URL('../workers/phylo.worker.ts', import.meta.url), {
          type: 'module',
        });
        workerInstanceRef.current = worker;
        workerClientRef.current = wrap<PhyloWorkerApi>(worker);
      } catch {
        workerInstanceRef.current = null;
        workerClientRef.current = null;
      }
    }

    const machine = createPhyloPipelineMachine({
      runMatrix: async ({ matrix, methods, negativeBranchMode: negMode }) => {
        const precomputed = precomputedRef.current.get(matrix);
        if (precomputed) {
          precomputedRef.current.delete(matrix);
          return precomputed;
        }
        const client = await getWorkerClient();
        return client.runFromMatrix({
          matrix,
          methods,
          negativeBranchMode: negMode,
        });
      },
    });

    const startActor = (inspect?: Awaited<ReturnType<typeof getDevInspector>>) => {
      if (disposed) return;
      const actor = createActor(machine, inspect ? { inspect: inspect.inspect } : undefined);
      actorRef.current = actor;
      const subscription = actor.subscribe((next) => {
        if (!disposed) setSnapshot(next);
      });
      actor.start();
      setSnapshot(actor.getSnapshot());

      const initialState = usePhyloUIStore.getState();
      const dataset = findGoldenDatasetById(initialState.activeDatasetId);
      actor.send({
        type: 'RUN_MATRIX',
        matrix: dataset.matrix,
        methods: ALL_METHODS,
        negativeBranchMode: initialState.negativeBranchMode,
      });

      return () => {
        subscription.unsubscribe();
        actor.stop();
        if (actorRef.current === actor) actorRef.current = null;
      };
    };

    let stopActor: (() => void) | undefined;

    if (import.meta.env.DEV && window.location.search.includes('inspect=1')) {
      void getDevInspector().then((inspector) => {
        stopActor = startActor(inspector);
      });
    } else {
      stopActor = startActor();
    }

    return () => {
      disposed = true;
      stopActor?.();
      if (workerInstanceRef.current) {
        workerInstanceRef.current.terminate();
        workerInstanceRef.current = null;
      } else if (worker) {
        worker.terminate();
      }
      workerClientRef.current = null;
    };
  }, [getWorkerClient]);

  // Keep XState pipeline synchronized if zundo undo/redo reverts negativeBranchMode.
  useEffect(() => {
    if (customTree) return;
    const actor = actorRef.current;
    if (!actor) return;
    const current = actor.getSnapshot();
    if (current.matches('ready') && current.context.negativeBranchMode !== negativeBranchMode) {
      actor.send({ type: 'SET_NEGATIVE_MODE', negativeBranchMode });
    }
  }, [customTree, negativeBranchMode]);

  const runGoldenDataset = useCallback(
    (datasetId: string) => {
      const dataset = findGoldenDatasetById(datasetId);
      const store = usePhyloUIStore.getState();
      setCustomTree(null);
      setCustomDatasetLabel(null);
      setCustomError(null);
      store.setActiveDatasetId(dataset.id);
      store.clearCollapsed();
      store.resetRoot();
      onSyncUrlParams?.({ dataset: dataset.id });
      dispatchRunMatrix(dataset.matrix, store.negativeBranchMode);
    },
    [dispatchRunMatrix, onSyncUrlParams],
  );

  const runCustomInput = useCallback(
    async (submission: InputModalSubmission) => {
      const store = usePhyloUIStore.getState();
      setCustomError(null);

      try {
        if (submission.kind === 'newick') {
          const parsed = parseNewick(submission.text);
          setCustomTree(parsed);
          setCustomDatasetLabel(`Custom Newick (${parsed.taxa.length} taxa)`);
          store.setActiveDatasetId('custom-newick');
          store.clearCollapsed();
          store.resetRoot();
          actorRef.current?.send({ type: 'RESET' });
          onSyncUrlParams?.({ dataset: 'custom-newick' });
          pushToast('success', `Loaded Newick tree with ${parsed.taxa.length} taxa.`);
          return;
        }

        const client = await getWorkerClient();

        if (submission.kind === 'phylip') {
          const matrix = await client.parsePhylipInput(submission.text);
          setCustomTree(null);
          setCustomDatasetLabel(`Custom PHYLIP (${matrix.n} taxa)`);
          store.setActiveDatasetId('custom-phylip');
          store.clearCollapsed();
          store.resetRoot();
          onSyncUrlParams?.({ dataset: 'custom-phylip' });
          dispatchRunMatrix(matrix, store.negativeBranchMode);
          pushToast('success', `Loaded PHYLIP matrix (${matrix.n}×${matrix.n}).`);
          return;
        }

        // FASTA submission via Web Worker (substitution or FracMinHash)
        const output = await client.runFromSequences({
          fasta: submission.fasta,
          model: submission.model as SubstitutionModel,
          gapPolicy: submission.gapPolicy as GapPolicy,
          methods: ALL_METHODS,
          negativeBranchMode: store.negativeBranchMode,
          kmerSize: submission.model === 'fracminhash' ? 'auto' : undefined,
        });

        setCustomTree(null);
        const kSuffix = output.optimalK ? ` · k=${output.optimalK}` : '';
        setCustomDatasetLabel(
          `Custom FASTA (${output.matrix.n} taxa · ${submission.model.toUpperCase()}${kSuffix})`,
        );
        store.setActiveDatasetId('custom-fasta');
        store.clearCollapsed();
        store.resetRoot();
        precomputedRef.current.set(output.matrix, output);
        onSyncUrlParams?.({ dataset: 'custom-fasta', model: submission.model });
        dispatchRunMatrix(output.matrix, store.negativeBranchMode);

        const satCount = output.distanceResult?.saturatedPairs.length ?? 0;
        if (satCount > 0) {
          pushToast(
            'warning',
            `${satCount} saturated taxon pair${satCount === 1 ? '' : 's'} detected — inspect the Precision Auditor before clustering.`,
          );
        } else {
          pushToast(
            'success',
            `Built ${output.matrix.n}-taxon trees using ${submission.model.toUpperCase()}${kSuffix}.`,
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setCustomError(message);
        pushToast('error', message);
      }
    },
    [dispatchRunMatrix, getWorkerClient, onSyncUrlParams, pushToast],
  );

  const setNegativeMode = useCallback(
    (mode: NegativeBranchMode) => {
      const store = usePhyloUIStore.getState();
      store.setNegativeBranchMode(mode);
      onSyncUrlParams?.({ negMode: mode });
      if (customTree) return;
      const actor = actorRef.current;
      if (!actor) return;
      if (actor.getSnapshot().matches('ready')) {
        actor.send({ type: 'SET_NEGATIVE_MODE', negativeBranchMode: mode });
      } else {
        const matrix = actor.getSnapshot().context.matrix;
        if (matrix) dispatchRunMatrix(matrix, mode);
      }
    },
    [customTree, dispatchRunMatrix, onSyncUrlParams],
  );

  const setActiveMethod = useCallback(
    (method: ClusteringMethod) => {
      usePhyloUIStore.getState().setActiveMethod(method);
      onSyncUrlParams?.({ method });
      actorRef.current?.send({ type: 'SET_ACTIVE_METHOD', method });
    },
    [onSyncUrlParams],
  );

  const rerootAtNode = useCallback(
    (nodeId: number, splitFraction = 0.5) => {
      const store = usePhyloUIStore.getState();
      const currentBase = customTree ?? actorRef.current?.getSnapshot().context.trees[store.activeMethod] ?? null;
      if (!currentBase) {
        pushToast('warning', 'No tree loaded to reroot.');
        return;
      }
      if (nodeId === currentBase.rootId) {
        store.resetRoot();
        pushToast('info', 'Restored original algorithm root.');
        return;
      }
      if (!currentBase.nodes.some((n) => n.id === nodeId)) {
        pushToast('warning', 'Selected node cannot be used as an outgroup on the current base tree.');
        return;
      }
      store.setRootOutgroupId(nodeId, splitFraction);
      pushToast('info', 'Tree rerooted on selected outgroup (bipartition supports preserved).');
    },
    [customTree, pushToast],
  );

  const midpointReroot = useCallback(() => {
    usePhyloUIStore.getState().setRootState('midpoint', null, 0.5);
    pushToast('info', 'Midpoint root applied via Float64 diameter DP.');
  }, [pushToast]);

  const resetRoot = useCallback(() => {
    usePhyloUIStore.getState().resetRoot();
    pushToast('info', 'Restored original algorithm root.');
  }, [pushToast]);

  // Derived pipeline outputs
  const machineValue = snapshot?.value;
  const status: PipelineStatus = customTree
    ? 'ready'
    : machineValue === 'computing'
      ? 'computing'
      : machineValue === 'ready'
        ? 'ready'
        : machineValue === 'saturated'
          ? 'saturated'
          : machineValue === 'error'
            ? 'error'
            : 'idle';

  const matrix: DistanceMatrix | null = customTree ? null : (snapshot?.context.matrix ?? null);
  const saturatedPairs: readonly SaturatedPair[] = customTree
    ? []
    : (snapshot?.context.saturatedPairs ?? []);
  const audit: PrecisionAudit | null = customTree
    ? null
    : (snapshot?.context.audits[activeMethod] ?? null);
  const error = customError ?? snapshot?.context.error ?? null;

  const baseTree: PhyloTree | null = useMemo(() => {
    if (customTree) return customTree;
    return snapshot?.context.trees[activeMethod] ?? null;
  }, [activeMethod, customTree, snapshot]);

  const rawTree: PhyloTree | null = baseTree;

  const fullTree: PhyloTree | null = useMemo(() => {
    if (!baseTree) return null;
    const rooted = applyReroot(baseTree, rootMode, rootOutgroupId, rootSplitFraction);
    return ladderizeDirection === 'none' ? rooted : ladderizeTree(rooted, ladderizeDirection);
  }, [baseTree, ladderizeDirection, rootMode, rootOutgroupId, rootSplitFraction]);

  const collapsedResult = useMemo(() => {
    if (!fullTree) {
      return {
        tree: null as PhyloTree | null,
        collapsedCounts: {} as Record<number, number>,
        collapsedNames: {} as Record<number, string>,
      };
    }
    if (collapsedNodeIds.length === 0) {
      return {
        tree: fullTree,
        collapsedCounts: {} as Record<number, number>,
        collapsedNames: {} as Record<number, string>,
      };
    }
    return applyCollapsedClades(fullTree, collapsedNodeIds);
  }, [collapsedNodeIds, fullTree]);

  const activeTree = collapsedResult.tree;
  const collapsedCounts = collapsedResult.collapsedCounts;
  const collapsedNames = collapsedResult.collapsedNames;

  const newick = useMemo(() => {
    if (!activeTree) return '';
    try {
      return toNewick(activeTree, 5);
    } catch {
      return '';
    }
  }, [activeTree]);

  const layout: TreeLayout | null = useMemo(() => {
    if (!activeTree) return null;
    return computeTreeLayout(activeTree, {
      mode: layoutMode,
      width: Math.max(320, viewportWidth),
      height: Math.max(240, viewportHeight),
      collapsedCounts,
    });
  }, [activeTree, collapsedCounts, layoutMode, viewportHeight, viewportWidth]);

  const exportSvg = useCallback(
    (themeChoice: 'system' | 'light' | 'dark', systemTheme: 'light' | 'dark') => {
      if (!activeTree || !layout) {
        pushToast('warning', 'No tree available to export.');
        return;
      }
      const resolvedTheme = themeChoice === 'system' ? systemTheme : themeChoice;
      const svg = exportTreeToSvg(activeTree, layout, {
        theme: resolvedTheme,
        collapsedCounts,
      });
      const filename = `bioalign-${activeDatasetId}-${activeMethod}-${layoutMode}-${resolvedTheme}.svg`;
      downloadTextFile(filename, svg, 'image/svg+xml;charset=utf-8');
      pushToast('success', `Exported ${filename}`);
    },
    [activeDatasetId, activeMethod, activeTree, collapsedCounts, layout, layoutMode, pushToast],
  );

  const exportNewick = useCallback(() => {
    if (!newick) {
      pushToast('warning', 'No tree available to export.');
      return;
    }
    const filename = `bioalign-${activeDatasetId}-${activeMethod}.nwk`;
    downloadTextFile(filename, `${newick}\n`, 'text/plain;charset=utf-8');
    pushToast('success', `Exported ${filename}`);
  }, [activeDatasetId, activeMethod, newick, pushToast]);

  const copyShareLink = useCallback(async () => {
    const store = usePhyloUIStore.getState();
    const payload: ShareableStatePayload = {
      dataset: store.activeDatasetId,
      method: store.activeMethod,
      compare: compareMethod,
      negMode: store.negativeBranchMode,
      model,
      layout: layoutMode,
      ladderize: store.ladderizeDirection,
      tab,
      supports: store.showSupportValues,
      rootMode: store.rootMode,
      rootOutgroupId: store.rootOutgroupId,
      rootSplitFraction: store.rootSplitFraction,
      collapsedNodeIds: store.collapsedNodeIds,
    };
    const encoded = encodeShareableHash(payload);
    const url = new URL(window.location.href);
    url.searchParams.set('dataset', payload.dataset);
    url.searchParams.set('method', payload.method);
    url.searchParams.set('compare', payload.compare);
    url.searchParams.set('negMode', payload.negMode);
    url.searchParams.set('model', payload.model);
    url.searchParams.set('layout', payload.layout);
    url.searchParams.set('ladderize', payload.ladderize);
    url.searchParams.set('tab', payload.tab);
    url.searchParams.set('supports', String(payload.supports));
    url.hash = `state=${encoded}`;

    const shareUrl = url.toString();
    window.history.replaceState(null, '', shareUrl);

    try {
      await navigator.clipboard.writeText(shareUrl);
      pushToast('success', 'Shareable state link copied to clipboard.');
    } catch {
      pushToast('info', 'Shareable link written to address bar.');
    }
  }, [compareMethod, layoutMode, model, pushToast, tab]);

  const dismissToast = useCallback(() => setToast(null), []);

  return {
    activeTree,
    fullTree,
    rawTree,
    collapsedCounts,
    collapsedNames,
    layout,
    newick,
    audit,
    matrix,
    saturatedPairs,
    status,
    error,
    customDatasetLabel,
    isCustomTree: customTree !== null,
    toast,
    dismissToast,
    showSupportValues,
    runGoldenDataset,
    runCustomInput,
    setActiveMethod,
    setNegativeMode,
    rerootAtNode,
    midpointReroot,
    resetRoot,
    exportSvg,
    exportNewick,
    copyShareLink,
  };
}
