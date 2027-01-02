import { Container, Graphics, Text } from 'pixi.js';
import type { PhyloNode, PhyloTree } from '../phylo/types.ts';
import type { TreeLayout, TreeLayoutMode } from '../phylo/layout/treeLayout.ts';
import { chooseScaleBarLength } from './svgExporter.ts';
import type { TreeThemePalette } from './treeTheme.ts';

export interface RenderTreeSceneParams {
  container: Container;
  tree: PhyloTree;
  layout: TreeLayout;
  palette: TreeThemePalette;
  showSupportValues: boolean;
  hoveredNodeId: number | null;
  selectedNodeId: number | null;
  collapsedCounts?: Record<number, number>;
}

export interface RenderScaleBarParams {
  container: Container;
  layout: TreeLayout;
  palette: TreeThemePalette;
  viewportWidth: number;
  viewportHeight: number;
  scaleX: number;
}

const FONT_FAMILY = 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const MONO_FONT_FAMILY = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const MAX_STATIC_LABELS = 450;
const MAX_STATIC_DOTS = 2500;
const NEGATIVE_DASH_LEN = 6;
const NEGATIVE_GAP_LEN = 4;

function clearContainer(container: Container): void {
  const children = container.removeChildren();
  for (const child of children) {
    child.destroy({ children: true });
  }
}

function isStraightEdgeMode(mode: TreeLayoutMode): boolean {
  return mode === 'radial' || mode === 'unrooted';
}

function drawDashedSegment(
  g: Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  dashLen = NEGATIVE_DASH_LEN,
  gapLen = NEGATIVE_GAP_LEN,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return;
  const ux = dx / dist;
  const uy = dy / dist;
  const step = dashLen + gapLen;
  for (let d = 0; d < dist; d += step) {
    const end = Math.min(dist, d + dashLen);
    g.moveTo(x1 + ux * d, y1 + uy * d);
    g.lineTo(x1 + ux * end, y1 + uy * end);
  }
}

function formatSupportValue(support: number): string {
  if (Number.isInteger(support)) return String(support);
  return String(Number(support.toFixed(2)));
}

function formatScaleBarUnits(units: number): string {
  if (units === 0) return '0';
  if (units >= 1e-3 && units < 1e4) {
    return String(Number(units.toPrecision(4)));
  }
  return units.toExponential(1);
}

/**
 * Chooses a clean 1-2-5 × 10^k scale-bar length matching `svgExporter.ts` at default zoom,
 * and smoothly re-steps when heavily zoomed in or out so the bar stays legible on screen.
 * The rendered pixel width is ALWAYS strictly `barUnits * layout.pixelsPerUnit * scaleX`.
 */
export function chooseViewportScaleBarUnits(
  layout: TreeLayout,
  viewportWidth: number,
  scaleX: number,
): number {
  const { maxDepth, pixelsPerUnit } = layout;
  if (maxDepth <= 0 || pixelsPerUnit <= 0 || !Number.isFinite(scaleX) || scaleX <= 0) {
    return 0;
  }

  const effectivePxPerUnit = pixelsPerUnit * scaleX;
  const baseUnits = chooseScaleBarLength(maxDepth);
  const basePx = baseUnits * effectivePxPerUnit;
  const maxBarPx = Math.max(80, Math.min(260, viewportWidth * 0.34));
  const minBarPx = 44;

  if (basePx >= minBarPx && basePx <= maxBarPx) {
    return baseUnits;
  }

  // Target ~130 screen pixels with a clean 1 / 2 / 5 × 10^k step.
  const targetPx = Math.min(maxBarPx, Math.max(minBarPx, 130));
  const targetUnits = targetPx / effectivePxPerUnit;
  if (!Number.isFinite(targetUnits) || targetUnits <= 0) return 0;

  const exp = Math.floor(Math.log10(targetUnits));
  const base = 10 ** exp;
  const norm = targetUnits / base;
  if (norm < 1.5) return base;
  if (norm < 3.5) return 2 * base;
  if (norm < 7.5) return 5 * base;
  return 10 * base;
}

function computeBranchDirection(
  node: PhyloNode,
  x: Float64Array,
  y: Float64Array,
  centerX: number,
  centerY: number,
  mode: string,
): { angle: number; ux: number; uy: number } {
  const nx = x[node.id] ?? centerX;
  const ny = y[node.id] ?? centerY;

  if (mode === 'radial') {
    const dx = nx - centerX;
    const dy = ny - centerY;
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) {
      return { angle: Math.atan2(dy, dx), ux: dx / len, uy: dy / len };
    }
    return { angle: 0, ux: 1, uy: 0 };
  }

  if (mode === 'unrooted') {
    if (node.parent !== null) {
      const px = x[node.parent] ?? centerX;
      const py = y[node.parent] ?? centerY;
      const dx = nx - px;
      const dy = ny - py;
      const len = Math.hypot(dx, dy);
      if (len > 1e-6) {
        return { angle: Math.atan2(dy, dx), ux: dx / len, uy: dy / len };
      }
    }
    const dx = nx - centerX;
    const dy = ny - centerY;
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) {
      return { angle: Math.atan2(dy, dx), ux: dx / len, uy: dy / len };
    }
  }

  return { angle: 0, ux: 1, uy: 0 };
}

function getTextResolution(): number {
  if (typeof window === 'undefined') return 1;
  return Math.min(2, Math.max(1, window.devicePixelRatio || 1));
}

/**
 * Pure PixiJS v8 scene builder consuming the shared Float64Array `TreeLayout`.
 * Zero React imports. Batches edges by stroke style for fast 50k+ node rendering.
 */
export function renderTreeScene(params: RenderTreeSceneParams): void {
  const {
    container,
    tree,
    layout,
    palette,
    showSupportValues,
    hoveredNodeId,
    selectedNodeId,
  } = params;

  const effectiveCollapsed = params.collapsedCounts ?? layout.collapsedCounts;

  clearContainer(container);

  const { x, y, mode } = layout;
  const straightEdges = isStraightEdgeMode(mode);
  const centerX = layout.width / 2;
  const centerY = layout.height / 2;
  const textResolution = getTextResolution();

  const normalEdges = new Graphics();
  const negativeEdges = new Graphics();
  const hoverHaloEdges = new Graphics();
  const selectedHaloEdges = new Graphics();
  const wedgeGraphics = new Graphics();
  const nodeGraphics = new Graphics();
  const highlightNodeGraphics = new Graphics();
  const labelLayer = new Container();

  let tipCount = 0;
  let supportCount = 0;
  for (const node of tree.nodes) {
    const collapsedCount = effectiveCollapsed?.[node.id] ?? 0;
    if (node.children.length === 0 || collapsedCount > 0) {
      tipCount += 1;
    } else if (node.support !== undefined) {
      supportCount += 1;
    }
  }

  const drawAllTipLabels = tipCount <= MAX_STATIC_LABELS;
  const drawAllSupports = showSupportValues && supportCount <= MAX_STATIC_LABELS;
  const drawAllNodeDots = tree.nodes.length <= MAX_STATIC_DOTS;

  // 1. Batched branch geometry
  for (const node of tree.nodes) {
    if (node.parent === null) continue;
    const px = x[node.parent];
    const py = y[node.parent];
    const cx = x[node.id];
    const cy = y[node.id];
    if (px === undefined || py === undefined || cx === undefined || cy === undefined) continue;

    const isNegative = node.length < 0;
    const isSelected = node.id === selectedNodeId;
    const isHovered = node.id === hoveredNodeId;

    if (straightEdges) {
      if (isNegative) {
        const dist = Math.hypot(cx - px, cy - py);
        if (dist < 2) {
          // Near-zero clamped layout edge: draw a visible dashed stub + ring without distorting coordinates.
          drawDashedSegment(negativeEdges, cx - 10, cy, cx, cy, 3, 2);
          negativeEdges.circle(cx, cy, 4.5);
        } else {
          drawDashedSegment(negativeEdges, px, py, cx, cy);
        }
      } else {
        normalEdges.moveTo(px, py);
        normalEdges.lineTo(cx, cy);
      }
      if (isSelected) {
        selectedHaloEdges.moveTo(px, py);
        selectedHaloEdges.lineTo(cx, cy);
      } else if (isHovered) {
        hoverHaloEdges.moveTo(px, py);
        hoverHaloEdges.lineTo(cx, cy);
      }
    } else {
      // Orthogonal connector: vertical shoulder stays solid, horizontal length segment carries sign.
      normalEdges.moveTo(px, py);
      normalEdges.lineTo(px, cy);
      if (isNegative) {
        if (Math.abs(cx - px) < 2) {
          // Near-zero clamped layout edge: draw a visible dashed stub + ring without distorting coordinates.
          drawDashedSegment(negativeEdges, cx - 10, cy, cx, cy, 3, 2);
          negativeEdges.circle(cx, cy, 4.5);
        } else {
          drawDashedSegment(negativeEdges, px, cy, cx, cy);
        }
      } else {
        normalEdges.moveTo(px, cy);
        normalEdges.lineTo(cx, cy);
      }
      if (isSelected) {
        selectedHaloEdges.moveTo(px, py);
        selectedHaloEdges.lineTo(px, cy);
        selectedHaloEdges.lineTo(cx, cy);
      } else if (isHovered) {
        hoverHaloEdges.moveTo(px, py);
        hoverHaloEdges.lineTo(px, cy);
        hoverHaloEdges.lineTo(cx, cy);
      }
    }
  }

  normalEdges.stroke({
    width: 1.5,
    color: palette.branch,
    cap: 'round',
    join: 'round',
  });
  negativeEdges.stroke({
    width: 1.8,
    color: palette.negativeBranch,
    cap: 'round',
  });
  if (hoveredNodeId !== null) {
    hoverHaloEdges.stroke({
      width: 4,
      color: palette.nodeHover,
      alpha: 0.45,
      cap: 'round',
      join: 'round',
    });
  }
  if (selectedNodeId !== null) {
    selectedHaloEdges.stroke({
      width: 4.5,
      color: palette.nodeSelected,
      alpha: 0.55,
      cap: 'round',
      join: 'round',
    });
  }

  // 2. Collapsed clade wedges, node dots, tip labels, and internal support values
  for (const node of tree.nodes) {
    const nx = x[node.id];
    const ny = y[node.id];
    if (nx === undefined || ny === undefined) continue;

    const collapsedCount = effectiveCollapsed?.[node.id] ?? 0;
    const isCollapsed = collapsedCount > 0;
    const isTip = node.children.length === 0 || isCollapsed;
    const isHovered = node.id === hoveredNodeId;
    const isSelected = node.id === selectedNodeId;
    const { angle, ux, uy } = computeBranchDirection(node, x, y, centerX, centerY, mode);

    if (isCollapsed) {
      const wedgeLen = 30;
      const wedgeHalfH = Math.min(18, 7 + Math.log2(collapsedCount + 1) * 3.2);
      const perpX = -uy;
      const perpY = ux;
      const bx = nx + ux * wedgeLen;
      const by = ny + uy * wedgeLen;

      wedgeGraphics.poly([
        nx,
        ny,
        bx + perpX * wedgeHalfH,
        by + perpY * wedgeHalfH,
        bx - perpX * wedgeHalfH,
        by - perpY * wedgeHalfH,
      ]);
      wedgeGraphics.fill({ color: palette.collapsedFill, alpha: 0.92 });
      wedgeGraphics.stroke({
        width: isSelected ? 2.2 : isHovered ? 2 : 1.4,
        color: isSelected
          ? palette.nodeSelected
          : isHovered
            ? palette.nodeHover
            : palette.collapsedStroke,
        join: 'round',
      });
    }

    // Subtle node dots
    if (drawAllNodeDots) {
      nodeGraphics.circle(nx, ny, isTip ? 2.5 : 1.9);
      nodeGraphics.fill({
        color: isCollapsed
          ? palette.collapsedStroke
          : isTip
            ? palette.tipLabel
            : palette.nodeDot,
        alpha: isTip ? 0.85 : 0.72,
      });
    }

    if (isHovered || isSelected) {
      const accent = isSelected ? palette.nodeSelected : palette.nodeHover;
      highlightNodeGraphics.circle(nx, ny, isSelected ? 10.5 : 9.5);
      highlightNodeGraphics.fill({ color: accent, alpha: 0.22 });
      highlightNodeGraphics.circle(nx, ny, isSelected ? 6 : 5.5);
      highlightNodeGraphics.stroke({ width: 2, color: accent });
      highlightNodeGraphics.circle(nx, ny, 3);
      highlightNodeGraphics.fill({ color: accent });
    }

    // Tip / collapsed clade label
    if (isTip && (drawAllTipLabels || isCollapsed || isHovered || isSelected)) {
      const rawName = node.name?.trim();
      const labelText = isCollapsed
        ? rawName && rawName.length > 0
          ? rawName.includes('taxa')
            ? rawName
            : `${rawName} (${collapsedCount} taxa)`
          : `${collapsedCount} taxa`
        : rawName;

      if (labelText && labelText.length > 0) {
        const offset = isCollapsed ? 38 : 8;
        const label = new Text({
          text: labelText,
          resolution: textResolution,
          style: {
            fontFamily: FONT_FAMILY,
            fontSize: isCollapsed ? 11 : 11.5,
            fontWeight: isSelected || isHovered || isCollapsed ? '600' : '400',
            fill: isSelected
              ? palette.nodeSelected
              : isHovered
                ? palette.nodeHover
                : isCollapsed
                  ? palette.collapsedStroke
                  : palette.tipLabel,
          },
        });

        label.x = nx + ux * offset;
        label.y = ny + uy * offset;

        if (straightEdges) {
          const flip = angle > Math.PI / 2 || angle < -Math.PI / 2;
          label.rotation = flip ? angle + Math.PI : angle;
          label.anchor.set(flip ? 1 : 0, 0.5);
        } else {
          label.anchor.set(0, 0.5);
        }
        labelLayer.addChild(label);
      }
    }

    // Internal bipartition support label
    if (
      !isCollapsed &&
      node.children.length > 0 &&
      node.support !== undefined &&
      showSupportValues &&
      (drawAllSupports || isHovered || isSelected)
    ) {
      const supportText = new Text({
        text: formatSupportValue(node.support),
        resolution: textResolution,
        style: {
          fontFamily: MONO_FONT_FAMILY,
          fontSize: 9.5,
          fontWeight: isSelected || isHovered ? '700' : '500',
          fill: isSelected
            ? palette.nodeSelected
            : isHovered
              ? palette.nodeHover
              : palette.supportLabel,
        },
      });
      if (straightEdges) {
        supportText.x = nx + 4;
        supportText.y = ny - 6;
        supportText.anchor.set(0, 1);
      } else {
        supportText.x = nx + 4;
        supportText.y = ny - 4;
        supportText.anchor.set(0, 1);
      }
      labelLayer.addChild(supportText);
    }
  }

  container.addChild(
    hoverHaloEdges,
    selectedHaloEdges,
    normalEdges,
    negativeEdges,
    wedgeGraphics,
    nodeGraphics,
    highlightNodeGraphics,
    labelLayer,
  );
}

/**
 * Renders a viewport-scale-aware, mathematically exact calibrated scale bar in screen space.
 * Width in screen pixels is strictly `barUnits * layout.pixelsPerUnit * scaleX` (zero drift).
 */
export function renderScaleBar(params: RenderScaleBarParams): void {
  const { container, layout, palette, viewportWidth, viewportHeight, scaleX } = params;
  clearContainer(container);

  if (
    layout.mode === 'cladogram' ||
    layout.maxDepth <= 0 ||
    layout.pixelsPerUnit <= 0 ||
    !Number.isFinite(scaleX) ||
    scaleX <= 0
  ) {
    return;
  }

  const barUnits = chooseViewportScaleBarUnits(layout, viewportWidth, scaleX);
  if (barUnits <= 0) return;

  const barPx = barUnits * layout.pixelsPerUnit * scaleX;
  const textResolution = getTextResolution();
  const marginLeft = 16;
  const marginBottom = 16;
  const padX = 12;

  const valueLabel = new Text({
    text: `${formatScaleBarUnits(barUnits)} subs/site`,
    resolution: textResolution,
    style: {
      fontFamily: MONO_FONT_FAMILY,
      fontSize: 10.5,
      fontWeight: '600',
      fill: palette.scaleBar,
    },
  });

  const innerW = Math.max(barPx, valueLabel.width);
  const cardW = innerW + padX * 2;
  const cardH = 44;
  const cardX = marginLeft;
  const cardY = Math.max(8, viewportHeight - cardH - marginBottom);

  const bg = new Graphics();
  bg.roundRect(cardX, cardY, cardW, cardH, 8);
  bg.fill({ color: palette.scaleBarBg, alpha: 0.9 });
  bg.stroke({ width: 1, color: palette.branch, alpha: 0.3 });

  const x1 = cardX + (cardW - barPx) / 2;
  const x2 = x1 + barPx;
  const barY = cardY + cardH - 11;

  const bar = new Graphics();
  bar.moveTo(x1, barY);
  bar.lineTo(x2, barY);
  bar.moveTo(x1, barY - 4);
  bar.lineTo(x1, barY + 4);
  bar.moveTo(x2, barY - 4);
  bar.lineTo(x2, barY + 4);
  bar.stroke({ width: 1.8, color: palette.scaleBar, cap: 'square' });

  valueLabel.anchor.set(0.5, 0);
  valueLabel.x = cardX + cardW / 2;
  valueLabel.y = cardY + 7;

  container.addChild(bg, bar, valueLabel);
}
