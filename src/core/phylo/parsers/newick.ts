import { readNewick } from 'phylojs';
import type { PhyloNode, PhyloTree } from '../types.ts';

function formatLength(len: number, decimals = 5): string {
  const value = Math.abs(len) < 1e-12 ? 0 : len;
  return value.toFixed(decimals);
}

function escapeLabel(label: string): string {
  if (/[\s(),:;[\]]/.test(label)) {
    return `'${label.replaceAll("'", "''")}'`;
  }
  return label;
}

/**
 * Deterministic Newick serializer preserving exact Float64 branch lengths
 * (formatted to `decimals`, default 5 to match PHYLIP neighbor convention).
 */
export function toNewick(tree: PhyloTree, decimals = 5): string {
  const nodeById = new Map<number, PhyloNode>();
  for (const node of tree.nodes) {
    nodeById.set(node.id, node);
  }

  const serialize = (nodeId: number, isRoot: boolean): string => {
    const node = nodeById.get(nodeId);
    if (!node) throw new Error(`Missing node id ${nodeId} during Newick serialization.`);

    if (node.children.length === 0) {
      const label = escapeLabel(node.name ?? `T${node.id}`);
      return isRoot ? label : `${label}:${formatLength(node.length, decimals)}`;
    }

    const inner = node.children.map((cid) => serialize(cid, false)).join(',');
    const supportStr = node.support !== undefined ? `${node.support}` : '';
    const branchStr = isRoot ? '' : `:${formatLength(node.length, decimals)}`;
    return `(${inner})${supportStr}${branchStr}`;
  };

  return `${serialize(tree.rootId, true)};`;
}

/**
 * Parses a Newick string via PhyloJS's non-recursive stack-based parser
 * into our flat PhyloTree structure.
 */
export function parseNewick(newick: string): PhyloTree {
  const parsed = readNewick(newick.trim());
  const nodes: PhyloNode[] = [];
  const taxa: string[] = [];

  const visit = (
    pNode: ReturnType<typeof readNewick>['root'],
    parentId: number | null,
  ): number => {
    const id = nodes.length;
    const rawLen = typeof pNode.branchLength === 'number' ? pNode.branchLength : 0;
    const node: PhyloNode = {
      id,
      parent: parentId,
      children: [],
      length: rawLen,
      rawLength: rawLen,
    };

    if (pNode.label && pNode.children.length === 0) {
      node.name = pNode.label;
      taxa.push(pNode.label);
    } else if (pNode.label) {
      const sup = Number.parseFloat(pNode.label);
      if (Number.isFinite(sup)) {
        node.support = sup;
      } else {
        node.name = pNode.label;
      }
    }

    nodes.push(node);
    for (const child of pNode.children) {
      const cid = visit(child, id);
      node.children.push(cid);
    }
    return id;
  };

  const rootId = visit(parsed.root, null);
  return {
    nodes,
    rootId,
    rooted: (nodes[rootId]?.children.length ?? 0) === 2,
    method: 'nj',
    negativeBranchMode: 'raw',
    taxa,
    negativeBranchCount: nodes.filter((n) => n.length < 0).length,
    tieWarnings: [],
    steps: [],
  };
}
