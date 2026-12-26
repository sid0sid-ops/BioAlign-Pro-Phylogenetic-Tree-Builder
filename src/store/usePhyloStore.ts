import { create } from 'zustand';
import { temporal } from 'zundo';
import { atom } from 'jotai';
import type { ClusteringMethod, NegativeBranchMode } from '../core/phylo/types.ts';

/**
 * High-frequency Jotai atoms for hover/selection updates across 50k+ tree nodes.
 * Kept separate from Zustand so pointer interaction never re-renders form panels.
 */
export const hoveredNodeIdAtom = atom<number | null>(null);
export const selectedNodeIdAtom = atom<number | null>(null);
export const compareMethodAtom = atom<ClusteringMethod>('bionj');

/**
 * Coarse Zustand store with `zundo` undo/redo time-travel middleware
 * for tree editing actions (rerooting, clade collapsing, annotations).
 */
interface PhyloUIState {
  activeDatasetId: string;
  activeMethod: ClusteringMethod;
  negativeBranchMode: NegativeBranchMode;
  showSupportValues: boolean;
  collapsedNodeIds: number[];
  rootOutgroupId: number | null;
  setActiveDatasetId: (id: string) => void;
  setActiveMethod: (method: ClusteringMethod) => void;
  setNegativeBranchMode: (mode: NegativeBranchMode) => void;
  setShowSupportValues: (show: boolean) => void;
  toggleCollapseNode: (nodeId: number) => void;
  setRootOutgroupId: (nodeId: number | null) => void;
}

export const usePhyloUIStore = create<PhyloUIState>()(
  temporal(
    (set) => ({
      activeDatasetId: 'phylip-7-mammal',
      activeMethod: 'nj',
      negativeBranchMode: 'kuhner-felsenstein',
      showSupportValues: true,
      collapsedNodeIds: [],
      rootOutgroupId: null,
      setActiveDatasetId: (activeDatasetId) => set({ activeDatasetId }),
      setActiveMethod: (activeMethod) => set({ activeMethod }),
      setNegativeBranchMode: (negativeBranchMode) => set({ negativeBranchMode }),
      setShowSupportValues: (showSupportValues) => set({ showSupportValues }),
      toggleCollapseNode: (nodeId) =>
        set((s) => ({
          collapsedNodeIds: s.collapsedNodeIds.includes(nodeId)
            ? s.collapsedNodeIds.filter((id) => id !== nodeId)
            : [...s.collapsedNodeIds, nodeId],
        })),
      setRootOutgroupId: (rootOutgroupId) => set({ rootOutgroupId }),
    }),
    {
      limit: 50,
      partialize: (state) => ({
        collapsedNodeIds: state.collapsedNodeIds,
        rootOutgroupId: state.rootOutgroupId,
        negativeBranchMode: state.negativeBranchMode,
      }),
    },
  ),
);
