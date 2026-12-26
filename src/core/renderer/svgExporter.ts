import type { PhyloTree } from '../phylo/types.ts';
import type { TreeLayout } from '../phylo/layout/treeLayout.ts';

function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * Computes a clean human-readable scale bar length (1, 2, or 5 × 10^k)
 * targeting roughly 15% of the canvas width.
 */
export function chooseScaleBarLength(maxDepth: number): number {
  if (maxDepth <= 0) return 0;
  const target = maxDepth * 0.15;
  const exp = Math.floor(Math.log10(target));
  const base = 10 ** exp;
  const norm = target / base;
  if (norm < 1.5) return base;
  if (norm < 3.5) return 2 * base;
  if (norm < 7.5) return 5 * base;
  return 10 * base;
}

/**
 * Deterministic WYSIWYG SVG exporter reading directly from the shared TreeLayout.
 * Guarantees pixel-exact scale bar calibration (zero phylotree.js-style 80% drift).
 */
export function exportTreeToSvg(tree: PhyloTree, layout: TreeLayout): string {
  const lines: string[] = [];
  const { width, height, x, y, pixelsPerUnit, maxDepth, mode } = layout;

  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="ui-sans-serif, system-ui, sans-serif">`,
  );
  lines.push(`  <rect width="100%" height="100%" fill="#0a0a0a" />`);
  lines.push(`  <g id="branches" fill="none" stroke="#94a3b8" stroke-width="1.5">`);

  for (const node of tree.nodes) {
    if (node.parent === null) continue;
    const px = x[node.parent]!;
    const py = y[node.parent]!;
    const cx = x[node.id]!;
    const cy = y[node.id]!;

    if (mode === 'radial') {
      lines.push(
        `    <line x1="${px.toFixed(2)}" y1="${py.toFixed(2)}" x2="${cx.toFixed(2)}" y2="${cy.toFixed(2)}" />`,
      );
    } else {
      // Orthogonal rectangular phylogram/cladogram connector
      const d = `M ${px.toFixed(2)} ${py.toFixed(2)} L ${px.toFixed(2)} ${cy.toFixed(2)} L ${cx.toFixed(2)} ${cy.toFixed(2)}`;
      lines.push(`    <path d="${d}" />`);
    }
  }
  lines.push(`  </g>`);

  // Tip labels
  lines.push(`  <g id="labels" fill="#e2e8f0" font-size="11">`);
  for (const node of tree.nodes) {
    if (node.children.length === 0 && node.name) {
      const lx = x[node.id]! + 6;
      const ly = y[node.id]! + 4;
      lines.push(
        `    <text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}">${escapeXml(node.name)}</text>`,
      );
    }
  }
  lines.push(`  </g>`);

  // Support values attached strictly to internal bipartition nodes
  lines.push(`  <g id="supports" fill="#38bdf8" font-size="9">`);
  for (const node of tree.nodes) {
    if (node.children.length > 0 && node.support !== undefined) {
      const sx = x[node.id]! + 3;
      const sy = y[node.id]! - 3;
      lines.push(
        `    <text x="${sx.toFixed(2)}" y="${sy.toFixed(2)}">${escapeXml(String(node.support))}</text>`,
      );
    }
  }
  lines.push(`  </g>`);

  // Mathematically exact calibrated scale bar
  if (mode !== 'cladogram' && maxDepth > 0 && pixelsPerUnit > 0) {
    const barUnits = chooseScaleBarLength(maxDepth);
    const barPx = barUnits * pixelsPerUnit;
    const x1 = 48;
    const x2 = x1 + barPx;
    const barY = height - 18;
    lines.push(`  <g id="scale-bar" data-units="${barUnits}" data-px="${barPx.toFixed(3)}">`);
    lines.push(
      `    <line x1="${x1.toFixed(2)}" y1="${barY}" x2="${x2.toFixed(2)}" y2="${barY}" stroke="#e2e8f0" stroke-width="2" />`,
    );
    lines.push(
      `    <line x1="${x1.toFixed(2)}" y1="${barY - 4}" x2="${x1.toFixed(2)}" y2="${barY + 4}" stroke="#e2e8f0" stroke-width="1.5" />`,
    );
    lines.push(
      `    <line x1="${x2.toFixed(2)}" y1="${barY - 4}" x2="${x2.toFixed(2)}" y2="${barY + 4}" stroke="#e2e8f0" stroke-width="1.5" />`,
    );
    lines.push(
      `    <text x="${((x1 + x2) / 2).toFixed(2)}" y="${barY - 6}" fill="#cbd5e1" font-size="10" text-anchor="middle">${barUnits}</text>`,
    );
    lines.push(`  </g>`);
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}
