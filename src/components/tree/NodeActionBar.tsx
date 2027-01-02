import { useAtom } from 'jotai';
import { FoldVertical, GitBranch, UnfoldVertical, X } from 'lucide-react';
import type { PhyloTree } from '@/core/phylo/types.ts';
import { selectedNodeIdAtom } from '@/store/usePhyloStore.ts';
import { cn } from '@/lib/utils.ts';

export interface NodeActionBarProps {
  tree: PhyloTree;
  collapsedNodeIds?: readonly number[];
  collapsedCounts?: Record<number, number>;
  onRerootAtNode: (nodeId: number) => void;
  onToggleCollapse: (nodeId: number) => void;
  className?: string;
}

function formatLen(value: number): string {
  if (Math.abs(value) < 1e-12) return '0.00000';
  if (Math.abs(value) < 1e-4) return value.toExponential(3);
  return value.toFixed(5);
}

/**
 * Floating bottom pill bar rendered when a node is selected on the tree canvas.
 * Exposes outgroup rerooting, clade collapse/expand, and exact branch/support metadata.
 */
export function NodeActionBar({
  tree,
  collapsedNodeIds,
  collapsedCounts,
  onRerootAtNode,
  onToggleCollapse,
  className,
}: NodeActionBarProps) {
  const [selectedNodeId, setSelectedNodeId] = useAtom(selectedNodeIdAtom);

  if (selectedNodeId === null) return null;
  const direct = tree.nodes[selectedNodeId];
  const node = direct && direct.id === selectedNodeId
    ? direct
    : tree.nodes.find((n) => n.id === selectedNodeId);
  if (!node) return null;

  const isRoot = node.id === tree.rootId;
  const collapsedCount = collapsedCounts?.[node.id] ?? 0;
  const isCollapsed =
    collapsedCount > 0 || (collapsedNodeIds?.includes(node.id) ?? false);
  const canToggleCollapse = node.children.length > 0 || isCollapsed;
  const wasAdjusted = Math.abs(node.rawLength - node.length) > 1e-12;
  const rawDiff = node.length - node.rawLength;
  const label = node.name?.trim() || (isRoot ? 'Root' : `Internal #${node.id}`);

  return (
    <div
      role="region"
      aria-label="Selected node actions"
      className={cn(
        'fixed bottom-5 left-1/2 z-30 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-full border border-border bg-card/95 px-3.5 py-2 text-xs text-card-foreground shadow-lg backdrop-blur',
        className,
      )}
    >
      <div className="flex items-center gap-2 pr-1">
        <span className="max-w-44 truncate font-semibold">{label}</span>
        {isRoot && (
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
            root
          </span>
        )}
        {isCollapsed && (
          <span className="rounded-full bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] text-sky-600 dark:text-sky-400">
            {collapsedCount > 0 ? `${collapsedCount} taxa` : 'collapsed'}
          </span>
        )}
        {!isRoot && (
          <span className="font-mono text-[11px] text-muted-foreground">
            len{' '}
            <span className={cn('text-foreground', node.length < 0 && 'text-red-500 dark:text-red-400')}>
              {formatLen(node.length)}
            </span>
          </span>
        )}
        {!isRoot && wasAdjusted && (
          <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400">
            raw {formatLen(node.rawLength)} ({rawDiff >= 0 ? '+' : ''}
            {formatLen(rawDiff)})
          </span>
        )}
        {node.support !== undefined && (
          <span className="font-mono text-[11px] text-sky-600 dark:text-sky-400">
            sup {String(node.support)}
          </span>
        )}
      </div>

      <div className="h-4 w-px bg-border" aria-hidden="true" />

      <div className="flex items-center gap-1">
        <button
          type="button"
          disabled={isRoot}
          onClick={() => onRerootAtNode(node.id)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium transition-colors',
            isRoot
              ? 'cursor-not-allowed opacity-45'
              : 'hover:border-accent hover:bg-muted',
          )}
        >
          <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reroot here (outgroup)</span>
        </button>

        {canToggleCollapse && (
          <button
            type="button"
            onClick={() => onToggleCollapse(node.id)}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium transition-colors hover:border-accent hover:bg-muted"
          >
            {isCollapsed ? (
              <UnfoldVertical className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <FoldVertical className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isCollapsed ? 'Expand clade' : 'Collapse clade'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setSelectedNodeId(null)}
          aria-label="Dismiss node action bar"
          title="Dismiss"
          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
