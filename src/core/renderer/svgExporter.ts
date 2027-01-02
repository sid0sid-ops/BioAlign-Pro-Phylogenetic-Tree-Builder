import type { PhyloTree } from '../phylo/types.ts';
import type { TreeLayout } from '../phylo/layout/treeLayout.ts';

export interface ExportSvgOptions {
  theme?: 'dark' | 'light';
  collapsedCounts?: Record<number, number>;
}

interface SvgPalette {
  background: string;
  branch: string;
  negativeBranch: string;
  label: string;
  support: string;
  collapsedFill: string;
  collapsedStroke: string;
  scaleBar: string;
  scaleText: string;
}

const DARK_PALETTE: SvgPalette = {
  background: '#0a0a0a',
  branch: '#94a3b8',
  negativeBranch: '#f87171',
  label: '#e2e8f0',
  support: '#38bdf8',
  collapsedFill: '#1e293b',
  collapsedStroke: '#38bdf8',
  scaleBar: '#e2e8f0',
  scaleText: '#cbd5e1',
};

const LIGHT_PALETTE: SvgPalette = {
  background: '#ffffff',
  branch: '#475569',
  negativeBranch: '#dc2626',
  label: '#0f172a',
  support: '#0284c7',
  collapsedFill: '#e0f2fe',
  collapsedStroke: '#0284c7',
  scaleBar: '#0f172a',
  scaleText: '#334155',
};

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
export function exportTreeToSvg(
  tree: PhyloTree,
  layout: TreeLayout,
  options?: ExportSvgOptions,
): string {
  const theme = options?.theme ?? 'dark';
  const collapsedCounts = options?.collapsedCounts ?? layout.collapsedCounts;
  const palette = theme === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
  const lines: string[] = [];
  const { width, height, x, y, pixelsPerUnit, maxDepth, mode } = layout;
  const isStraightLayout = mode === 'radial' || mode === 'unrooted';

  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-theme="${theme}" font-family="ui-sans-serif, system-ui, sans-serif">`,
  );
  lines.push(`  <rect width="100%" height="100%" fill="${palette.background}" />`);
  lines.push(`  <g id="branches" fill="none" stroke="${palette.branch}" stroke-width="1.5">`);

  for (const node of tree.nodes) {
    if (node.parent === null) continue;
    const px = x[node.parent]!;
    const py = y[node.parent]!;
    const cx = x[node.id]!;
    const cy = y[node.id]!;
    const isNegative = node.length < 0;
    const negAttrs = isNegative
      ? ` stroke="${palette.negativeBranch}" stroke-dasharray="4 3" data-negative="true"`
      : '';

    if (isStraightLayout) {
      const dist = Math.hypot(cx - px, cy - py);
      lines.push(
        `    <line x1="${px.toFixed(2)}" y1="${py.toFixed(2)}" x2="${cx.toFixed(2)}" y2="${cy.toFixed(2)}"${negAttrs} />`,
      );
      if (isNegative && dist < 2) {
        lines.push(
          `    <line x1="${(cx - 10).toFixed(2)}" y1="${cy.toFixed(2)}" x2="${cx.toFixed(2)}" y2="${cy.toFixed(2)}" stroke="${palette.negativeBranch}" stroke-dasharray="3 2" data-negative="true" data-negative-stub="true" />`,
        );
        lines.push(
          `    <circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="4.5" fill="none" stroke="${palette.negativeBranch}" stroke-width="1.6" data-negative-marker="true" />`,
        );
      }
    } else {
      // Orthogonal rectangular phylogram/cladogram connector
      const d = `M ${px.toFixed(2)} ${py.toFixed(2)} L ${px.toFixed(2)} ${cy.toFixed(2)} L ${cx.toFixed(2)} ${cy.toFixed(2)}`;
      lines.push(`    <path d="${d}"${negAttrs} />`);
      if (isNegative && Math.abs(cx - px) < 2) {
        lines.push(
          `    <line x1="${(cx - 10).toFixed(2)}" y1="${cy.toFixed(2)}" x2="${cx.toFixed(2)}" y2="${cy.toFixed(2)}" stroke="${palette.negativeBranch}" stroke-dasharray="3 2" data-negative="true" data-negative-stub="true" />`,
        );
        lines.push(
          `    <circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="4.5" fill="none" stroke="${palette.negativeBranch}" stroke-width="1.6" data-negative-marker="true" />`,
        );
      }
    }
  }
  lines.push(`  </g>`);

  // Collapsed clade wedges (drawn crisp triangles extending along branch direction)
  const wedgeOffsets = new Map<number, { dx: number; dy: number; len: number }>();
  if (collapsedCounts) {
    const wedgeLines: string[] = [];
    for (const node of tree.nodes) {
      const count = collapsedCounts[node.id];
      if (node.children.length !== 0 || count === undefined) continue;
      const cx = x[node.id]!;
      const cy = y[node.id]!;
      let ux = 1;
      let uy = 0;
      if (isStraightLayout && node.parent !== null) {
        const dx = cx - x[node.parent]!;
        const dy = cy - y[node.parent]!;
        const dist = Math.hypot(dx, dy);
        if (dist > 1e-9) {
          ux = dx / dist;
          uy = dy / dist;
        }
      }
      const nx = -uy;
      const ny = ux;
      const wedgeLen = Math.min(26, Math.max(14, 12 + Math.log2(count + 1) * 3));
      const halfH = Math.min(11, Math.max(5, 4 + Math.log2(count + 1) * 1.4));
      const tipX = cx + ux * wedgeLen;
      const tipY = cy + uy * wedgeLen;
      const p1x = tipX + nx * halfH;
      const p1y = tipY + ny * halfH;
      const p2x = tipX - nx * halfH;
      const p2y = tipY - ny * halfH;
      wedgeOffsets.set(node.id, { dx: ux, dy: uy, len: wedgeLen });
      wedgeLines.push(
        `    <polygon points="${cx.toFixed(2)},${cy.toFixed(2)} ${p1x.toFixed(2)},${p1y.toFixed(2)} ${p2x.toFixed(2)},${p2y.toFixed(2)}" data-collapsed-node="${node.id}" data-taxon-count="${count}" />`,
      );
    }
    if (wedgeLines.length > 0) {
      lines.push(
        `  <g id="collapsed-clades" fill="${palette.collapsedFill}" stroke="${palette.collapsedStroke}" stroke-width="1.25">`,
      );
      lines.push(...wedgeLines);
      lines.push(`  </g>`);
    }
  }

  // Tip labels
  lines.push(`  <g id="labels" fill="${palette.label}" font-size="11">`);
  for (const node of tree.nodes) {
    if (node.children.length !== 0 || !node.name) continue;
    const cx = x[node.id]!;
    const cy = y[node.id]!;
    const wedge = wedgeOffsets.get(node.id);
    const pad = wedge ? wedge.len + 6 : 6;

    if (isStraightLayout && node.parent !== null) {
      const dx = cx - x[node.parent]!;
      const dy = cy - y[node.parent]!;
      const dist = Math.hypot(dx, dy);
      const ux = dist > 1e-9 ? dx / dist : 1;
      const uy = dist > 1e-9 ? dy / dist : 0;
      const lx = cx + ux * pad;
      const ly = cy + uy * pad + 4;
      const anchor = ux < -0.25 ? ' text-anchor="end"' : ux <= 0.25 ? ' text-anchor="middle"' : '';
      lines.push(
        `    <text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}"${anchor}>${escapeXml(node.name)}</text>`,
      );
    } else {
      const lx = cx + pad;
      const ly = cy + 4;
      lines.push(
        `    <text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}">${escapeXml(node.name)}</text>`,
      );
    }
  }
  lines.push(`  </g>`);

  // Support values attached strictly to internal bipartition nodes
  lines.push(`  <g id="supports" fill="${palette.support}" font-size="9">`);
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
      `    <line x1="${x1.toFixed(2)}" y1="${barY}" x2="${x2.toFixed(2)}" y2="${barY}" stroke="${palette.scaleBar}" stroke-width="2" />`,
    );
    lines.push(
      `    <line x1="${x1.toFixed(2)}" y1="${barY - 4}" x2="${x1.toFixed(2)}" y2="${barY + 4}" stroke="${palette.scaleBar}" stroke-width="1.5" />`,
    );
    lines.push(
      `    <line x1="${x2.toFixed(2)}" y1="${barY - 4}" x2="${x2.toFixed(2)}" y2="${barY + 4}" stroke="${palette.scaleBar}" stroke-width="1.5" />`,
    );
    lines.push(
      `    <text x="${((x1 + x2) / 2).toFixed(2)}" y="${barY - 6}" fill="${palette.scaleText}" font-size="10" text-anchor="middle">${barUnits}</text>`,
    );
    lines.push(`  </g>`);
  }

  lines.push(`</svg>`);
  return lines.join('\n');
}
