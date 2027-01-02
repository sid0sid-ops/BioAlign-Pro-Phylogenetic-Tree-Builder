import { create } from 'zustand';
import { temporal } from 'zundo';
import { atom } from 'jotai';
import type { ClusteringMethod, NegativeBranchMode } from '../core/phylo/types.ts';
import type { LadderizeDirection } from './urlState.ts';

export type RootMode = 'none' | 'midpoint' | 'outgroup';

/**
 * High-frequency Jotai atoms for hover/selection updates across 50k+ tree nodes.
 * Kept separate from Zustand so pointer interaction never re-renders form panels.
 */
export const hoveredNodeIdAtom = atom<number | null>(null);
export const selectedNodeIdAtom = atom<number | null>(null);
export const compareMethodAtom = atom<ClusteringMethod>('bionj');

/**
 * Coarse Zustand store with `zundo` undo/redo time-travel middleware
 * for tree editing actions (rerooting, clade collapsing, ladderization, negative mode).
 */
interface PhyloUIState {
  activeDatasetId: string;
  activeMethod: ClusteringMethod;
  negativeBranchMode: NegativeBranchMode;
  showSupportValues: boolean;
  ladderizeDirection: LadderizeDirection;
  collapsedNodeIds: number[];
  rootMode: RootMode;
  rootOutgroupId: number | null;
  rootSplitFraction: number;
  setActiveDatasetId: (id: string) => void;
  setActiveMethod: (method: ClusteringMethod) => void;
  setNegativeBranchMode: (mode: NegativeBranchMode) => void;
  setShowSupportValues: (show: boolean) => void;
  setLadderizeDirection: (direction: LadderizeDirection) => void;
  toggleCollapseNode: (nodeId: number) => void;
  setCollapsedNodeIds: (nodeIds: number[]) => void;
  expandAllClades: () => void;
  clearCollapsed: () => void;
  setRootOutgroupId: (nodeId: number | null, splitFraction?: number) => void;
  setRootState: (mode: RootMode, outgroupId: number | null, splitFraction?: number) => void;
  resetRoot: () => void;
}

export const usePhyloUIStore = create<PhyloUIState>()(
  temporal(
    (set) => ({
      activeDatasetId: 'phylip-7-mammal',
      activeMethod: 'nj',
      negativeBranchMode: 'kuhner-felsenstein',
      showSupportValues: true,
      ladderizeDirection: 'none',
      collapsedNodeIds: [],
      rootMode: 'none',
      rootOutgroupId: null,
      rootSplitFraction: 0.5,
      setActiveDatasetId: (activeDatasetId) => set({ activeDatasetId }),
      setActiveMethod: (activeMethod) => set({ activeMethod }),
      setNegativeBranchMode: (negativeBranchMode) => set({ negativeBranchMode }),
      setShowSupportValues: (showSupportValues) => set({ showSupportValues }),
      setLadderizeDirection: (ladderizeDirection) => set({ ladderizeDirection }),
      toggleCollapseNode: (nodeId) =>
        set((s) => ({
          collapsedNodeIds: s.collapsedNodeIds.includes(nodeId)
            ? s.collapsedNodeIds.filter((id) => id !== nodeId)
            : [...s.collapsedNodeIds, nodeId],
        })),
      setCollapsedNodeIds: (collapsedNodeIds) => set({ collapsedNodeIds }),
      expandAllClades: () => set({ collapsedNodeIds: [] }),
      clearCollapsed: () => set({ collapsedNodeIds: [] }),
      setRootOutgroupId: (rootOutgroupId, splitFraction = 0.5) =>
        set({
          rootMode: rootOutgroupId === null ? 'none' : 'outgroup',
          rootOutgroupId,
          rootSplitFraction: splitFraction,
        }),
      setRootState: (rootMode, rootOutgroupId, rootSplitFraction = 0.5) =>
        set({
          rootMode,
          rootOutgroupId: rootMode === 'none' ? null : rootOutgroupId,
          rootSplitFraction,
        }),
      resetRoot: () =>
        set({
          rootMode: 'none',
          rootOutgroupId: null,
          rootSplitFraction: 0.5,
        }),
    }),
    {
      limit: 50,
      partialize: (state) => ({
        ladderizeDirection: state.ladderizeDirection,
        collapsedNodeIds: state.collapsedNodeIds,
        rootMode: state.rootMode,
        rootOutgroupId: state.rootOutgroupId,
        rootSplitFraction: state.rootSplitFraction,
        negativeBranchMode: state.negativeBranchMode,
      }),
    },
  ),
);
