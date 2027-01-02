import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Application, Container, RendererType } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { useAtomValue, useStore } from 'jotai';
import type { PhyloNode, PhyloTree } from '@/core/phylo/types.ts';
import { findNearestNode, type TreeLayout } from '@/core/phylo/layout/treeLayout.ts';
import { getTreeThemePalette } from '@/core/renderer/treeTheme.ts';
import { renderScaleBar, renderTreeScene } from '@/core/renderer/pixiTreeRenderer.ts';
import { hoveredNodeIdAtom, selectedNodeIdAtom } from '@/store/usePhyloStore.ts';
import { cn } from '@/lib/utils.ts';

export interface TreeCanvasHandle {
  fitView(): void;
  resetZoom(): void;
}

export interface TreeCanvasProps {
  tree: PhyloTree;
  layout: TreeLayout;
  showSupportValues: boolean;
  theme: 'light' | 'dark';
  collapsedCounts?: Record<number, number>;
  onBackgroundClick?: () => void;
  className?: string;
}

const HIT_RADIUS_SCREEN_PX = 14;
const MIN_ZOOM = 0.08;
const MAX_ZOOM = 30;

function formatBranchLength(value: number): string {
  if (Math.abs(value) < 1e-12) return '0.00000';
  if (Math.abs(value) < 1e-4) return value.toExponential(3);
  return value.toFixed(5);
}

function formatLayoutModeLabel(mode: string): string {
  switch (mode) {
    case 'rectangular':
      return 'Rectangular';
    case 'cladogram':
      return 'Cladogram';
    case 'radial':
      return 'Radial';
    case 'unrooted':
      return 'Unrooted';
    default:
      return mode;
  }
}

function detectRendererLabel(app: Application): string {
  const type = app.renderer.type;
  if (type === RendererType.WEBGL) {
    const gl = (app.renderer as unknown as { gl?: unknown }).gl;
    if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
      return 'WebGL2';
    }
    return 'WebGL';
  }
  if (type === RendererType.WEBGPU) return 'WebGPU';
  return 'Canvas';
}

function computeContentBounds(layout: TreeLayout): {
  minX: number;
  minY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < layout.x.length; i += 1) {
    const nx = layout.x[i];
    const ny = layout.y[i];
    if (nx === undefined || ny === undefined || !Number.isFinite(nx) || !Number.isFinite(ny)) {
      continue;
    }
    if (nx < minX) minX = nx;
    if (nx > maxX) maxX = nx;
    if (ny < minY) minY = ny;
    if (ny > maxY) maxY = ny;
  }

  if (!Number.isFinite(minX)) {
    return {
      minX: 0,
      minY: 0,
      width: Math.max(100, layout.width),
      height: Math.max(100, layout.height),
      cx: layout.width / 2,
      cy: layout.height / 2,
    };
  }

  const mode: string = layout.mode;
  const padLeft = mode === 'radial' || mode === 'unrooted' ? 110 : 48;
  const padRight = mode === 'radial' || mode === 'unrooted' ? 110 : 150;
  const padY = mode === 'radial' || mode === 'unrooted' ? 90 : 56;

  const bx = minX - padLeft;
  const by = minY - padY;
  const bw = Math.max(100, maxX - minX + padLeft + padRight);
  const bh = Math.max(100, maxY - minY + padY * 2);

  return {
    minX: bx,
    minY: by,
    width: bw,
    height: bh,
    cx: bx + bw / 2,
    cy: by + bh / 2,
  };
}

function findNodeById(tree: PhyloTree, nodeId: number): PhyloNode | undefined {
  const direct = tree.nodes[nodeId];
  if (direct && direct.id === nodeId) return direct;
  return tree.nodes.find((n) => n.id === nodeId);
}

interface NodeTooltipProps {
  tree: PhyloTree;
  collapsedCounts?: Record<number, number>;
  tooltipRef: React.RefObject<HTMLDivElement | null>;
  getPointerPos: () => { x: number; y: number };
  hostRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * Isolated Jotai consumer so cursor hover updates across 50k+ nodes never
 * re-render `TreeCanvas` or sibling control/table panels.
 */
function NodeTooltip({ tree, collapsedCounts, tooltipRef, getPointerPos, hostRef }: NodeTooltipProps) {
  const hoveredNodeId = useAtomValue(hoveredNodeIdAtom);
  const node: PhyloNode | undefined =
    hoveredNodeId !== null ? findNodeById(tree, hoveredNodeId) : undefined;

  useLayoutEffect(() => {
    const el = tooltipRef.current;
    const host = hostRef.current;
    if (!el || !host || !node) return;
    const { x, y } = getPointerPos();
    const tx = Math.min(Math.max(8, x + 14), Math.max(8, host.clientWidth - 220));
    const ty = Math.min(Math.max(8, y + 14), Math.max(8, host.clientHeight - 88));
    el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
  }, [getPointerPos, hostRef, node, tooltipRef]);

  if (!node) return null;

  const collapsedCount = collapsedCounts?.[node.id] ?? 0;
  const isRoot = node.id === tree.rootId;
  const wasAdjusted = Math.abs(node.rawLength - node.length) > 1e-12;
  const title = node.name?.trim() || (isRoot ? 'Root' : `Internal node #${node.id}`);

  return (
    <div
      ref={tooltipRef}
      role="tooltip"
      className="pointer-events-none absolute top-0 left-0 z-20 max-w-64 rounded-md border border-border bg-card/95 px-2.5 py-1.5 text-[11px] leading-snug text-card-foreground shadow-md backdrop-blur"
    >
      <div className="flex items-center gap-1.5 font-medium">
        <span className="truncate">{title}</span>
        {collapsedCount > 0 && (
          <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
            {collapsedCount} taxa
          </span>
        )}
      </div>
      <div className="mt-0.5 space-y-0.5 font-mono text-[10px] text-muted-foreground">
        {!isRoot && (
          <div>
            <span>len: </span>
            <span className={cn(node.length < 0 && 'text-red-500 dark:text-red-400')}>
              {formatBranchLength(node.length)}
            </span>
          </div>
        )}
        {!isRoot && wasAdjusted && (
          <div>
            <span>raw: </span>
            <span className={cn(node.rawLength < 0 && 'text-red-500 dark:text-red-400')}>
              {formatBranchLength(node.rawLength)}
            </span>
          </div>
        )}
        {node.support !== undefined && (
          <div>
            <span>support: </span>
            <span className="text-sky-600 dark:text-sky-400">{String(node.support)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Interactive PixiJS v8 + `pixi-viewport` tree canvas with microsecond `flatbush`
 * hit-testing, Jotai hover/selection isolation, and mathematically exact calibrated scale bar.
 */
export const TreeCanvas = forwardRef<TreeCanvasHandle, TreeCanvasProps>(function TreeCanvas(
  {
    tree,
    layout,
    showSupportValues,
    theme,
    collapsedCounts,
    onBackgroundClick,
    className,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<Application | null>(null);
  const viewportRef = useRef<Viewport | null>(null);
  const sceneContainerRef = useRef<Container | null>(null);
  const scaleBarContainerRef = useRef<Container | null>(null);
  const lastHoveredIdRef = useRef<number | null>(null);
  const lastPointerPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lastLayoutModeRef = useRef<string | null>(null);
  const hasFittedRef = useRef(false);

  const [rendererLabel, setRendererLabel] = useState<string>('Initializing');
  const [initError, setInitError] = useState<string | null>(null);

  const jotaiStore = useStore();
  const palette = useMemo(() => getTreeThemePalette(theme), [theme]);

  // Keep latest props in refs so Pixi event handlers and Jotai subscriptions never go stale.
  const latestRef = useRef({
    tree,
    layout,
    showSupportValues,
    palette,
    collapsedCounts,
    onBackgroundClick,
  });
  latestRef.current = {
    tree,
    layout,
    showSupportValues,
    palette,
    collapsedCounts,
    onBackgroundClick,
  };

  const redrawScaleBar = useCallback(() => {
    const app = appRef.current;
    const viewport = viewportRef.current;
    const scaleBarContainer = scaleBarContainerRef.current;
    if (!app || !viewport || !scaleBarContainer) return;

    const { layout: curLayout, palette: curPalette } = latestRef.current;
    renderScaleBar({
      container: scaleBarContainer,
      layout: curLayout,
      palette: curPalette,
      viewportWidth: app.screen.width,
      viewportHeight: app.screen.height,
      scaleX: viewport.scale.x,
    });
  }, []);

  const redrawScene = useCallback(() => {
    const sceneContainer = sceneContainerRef.current;
    if (!sceneContainer) return;

    const {
      tree: curTree,
      layout: curLayout,
      showSupportValues: curShowSupports,
      palette: curPalette,
      collapsedCounts: curCollapsed,
    } = latestRef.current;

    renderTreeScene({
      container: sceneContainer,
      tree: curTree,
      layout: curLayout,
      palette: curPalette,
      showSupportValues: curShowSupports,
      hoveredNodeId: jotaiStore.get(hoveredNodeIdAtom),
      selectedNodeId: jotaiStore.get(selectedNodeIdAtom),
      collapsedCounts: curCollapsed,
    });
  }, [jotaiStore]);

  const getPointerPos = useCallback(() => lastPointerPosRef.current, []);

  const positionTooltip = useCallback((clientOffsetX: number, clientOffsetY: number) => {
    lastPointerPosRef.current = { x: clientOffsetX, y: clientOffsetY };
    const el = tooltipRef.current;
    const host = hostRef.current;
    if (!el || !host) return;
    const tx = Math.min(Math.max(8, clientOffsetX + 14), Math.max(8, host.clientWidth - 220));
    const ty = Math.min(Math.max(8, clientOffsetY + 14), Math.max(8, host.clientHeight - 88));
    el.style.transform = `translate3d(${tx}px, ${ty}px, 0)`;
  }, []);

  const fitView = useCallback(() => {
    const app = appRef.current;
    const viewport = viewportRef.current;
    if (!app || !viewport) return;

    const bounds = computeContentBounds(latestRef.current.layout);
    const vw = Math.max(1, app.screen.width);
    const vh = Math.max(1, app.screen.height);
    const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min(vw / bounds.width, vh / bounds.height)));
    viewport.setZoom(scale, true);
    viewport.moveCenter(bounds.cx, bounds.cy);
    redrawScaleBar();
  }, [redrawScaleBar]);

  const resetZoom = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;

    const bounds = computeContentBounds(latestRef.current.layout);
    viewport.setZoom(1, true);
    viewport.moveCenter(bounds.cx, bounds.cy);
    redrawScaleBar();
  }, [redrawScaleBar]);

  useImperativeHandle(
    ref,
    () => ({
      fitView,
      resetZoom,
    }),
    [fitView, resetZoom],
  );

  // Mount PixiJS v8 Application + pixi-viewport (React StrictMode double-mount safe).
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let instance: Application | null = null;
    let viewport: Viewport | null = null;
    let cleanupDomListeners: (() => void) | null = null;

    const width = Math.max(300, host.clientWidth || 800);
    const height = Math.max(200, host.clientHeight || 560);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !instance || !viewport || disposed) return;
      const nextW = Math.max(100, Math.floor(entry.contentRect.width));
      const nextH = Math.max(100, Math.floor(entry.contentRect.height));
      instance.renderer.resize(nextW, nextH);
      viewport.resize(nextW, nextH, latestRef.current.layout.width, latestRef.current.layout.height);
      redrawScaleBar();
    });

    const unsubHover = jotaiStore.sub(hoveredNodeIdAtom, () => {
      redrawScene();
      positionTooltip(lastPointerPosRef.current.x, lastPointerPosRef.current.y);
    });
    const unsubSelect = jotaiStore.sub(selectedNodeIdAtom, () => {
      redrawScene();
    });

    const init = async () => {
      const baseInitOptions = {
        width,
        height,
        background: latestRef.current.palette.background,
        antialias: true,
        autoDensity: true,
        resolution: window.devicePixelRatio || 1,
      };

      let created = new Application();
      try {
        await created.init({ ...baseInitOptions, preference: 'webgl' });
      } catch {
        created = new Application();
        await created.init(baseInitOptions);
      }

      if (disposed) {
        created.destroy({ removeView: true }, { children: true });
        return;
      }

      instance = created;
      appRef.current = created;
      setInitError(null);
      setRendererLabel(detectRendererLabel(created));

      const canvas = created.canvas;
      canvas.style.display = 'block';
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      host.appendChild(canvas);

      const curLayout = latestRef.current.layout;
      viewport = new Viewport({
        screenWidth: width,
        screenHeight: height,
        worldWidth: curLayout.width,
        worldHeight: curLayout.height,
        events: created.renderer.events,
        passiveWheel: false,
        ignoreWheelFromOtherElements: true,
        disableOnContextMenu: true,
      });

      viewport
        .drag()
        .pinch()
        .wheel({
          trackpadPinch: true,
          trackpadPinchSpeed: 2.2,
          percent: 0.14,
        })
        .decelerate({ friction: 0.9 })
        .clampZoom({ minScale: MIN_ZOOM, maxScale: MAX_ZOOM });

      const sceneContainer = new Container();
      const scaleBarContainer = new Container();

      viewport.addChild(sceneContainer);
      created.stage.addChild(viewport);
      created.stage.addChild(scaleBarContainer);

      viewportRef.current = viewport;
      sceneContainerRef.current = sceneContainer;
      scaleBarContainerRef.current = scaleBarContainer;

      viewport.on('moved', redrawScaleBar);
      viewport.on('zoomed', redrawScaleBar);

      viewport.on('clicked', (event) => {
        const cur = latestRef.current;
        const maxRadius = HIT_RADIUS_SCREEN_PX / Math.max(MIN_ZOOM, viewport?.scale.x ?? 1);
        const hitId = findNearestNode(cur.layout, event.world.x, event.world.y, maxRadius);
        if (hitId !== null) {
          jotaiStore.set(selectedNodeIdAtom, hitId);
        } else {
          jotaiStore.set(selectedNodeIdAtom, null);
          cur.onBackgroundClick?.();
        }
      });

      const handlePointerMove = (e: PointerEvent) => {
        if (!viewport) return;
        const rect = canvas.getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        lastPointerPosRef.current = { x: sx, y: sy };

        const world = viewport.toWorld(sx, sy);
        const cur = latestRef.current;
        const maxRadius = HIT_RADIUS_SCREEN_PX / Math.max(MIN_ZOOM, viewport.scale.x);
        const hitId = findNearestNode(cur.layout, world.x, world.y, maxRadius);

        if (hitId !== lastHoveredIdRef.current) {
          lastHoveredIdRef.current = hitId;
          jotaiStore.set(hoveredNodeIdAtom, hitId);
        }
        canvas.style.cursor = hitId !== null ? 'pointer' : 'grab';
        if (hitId !== null) {
          positionTooltip(sx, sy);
        }
      };

      const handlePointerLeave = () => {
        if (lastHoveredIdRef.current !== null) {
          lastHoveredIdRef.current = null;
          jotaiStore.set(hoveredNodeIdAtom, null);
        }
      };

      canvas.addEventListener('pointermove', handlePointerMove, { passive: true });
      canvas.addEventListener('pointerleave', handlePointerLeave, { passive: true });
      cleanupDomListeners = () => {
        canvas.removeEventListener('pointermove', handlePointerMove);
        canvas.removeEventListener('pointerleave', handlePointerLeave);
      };

      resizeObserver.observe(host);
      redrawScene();
      fitView();
      hasFittedRef.current = true;
      lastLayoutModeRef.current = curLayout.mode;
    };

    void init().catch((err: unknown) => {
      if (!disposed) {
        const message = err instanceof Error ? err.message : 'Unable to initialize tree canvas.';
        setInitError(message);
        setRendererLabel('Unavailable');
      }
    });

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      unsubHover();
      unsubSelect();
      cleanupDomListeners?.();
      lastHoveredIdRef.current = null;
      hasFittedRef.current = false;

      if (viewport) {
        viewport.destroy({ children: true });
        viewport = null;
      }
      viewportRef.current = null;
      sceneContainerRef.current = null;
      scaleBarContainerRef.current = null;

      if (instance) {
        instance.destroy({ removeView: true }, { children: true });
        instance = null;
      }
      appRef.current = null;
    };
  }, [fitView, jotaiStore, positionTooltip, redrawScaleBar, redrawScene]);

  // Update background tint, scene geometry, and scale bar on prop changes.
  useEffect(() => {
    const app = appRef.current;
    const viewport = viewportRef.current;
    if (!app || !viewport) return;

    app.renderer.background.color = palette.background;
    viewport.resize(app.screen.width, app.screen.height, layout.width, layout.height);
    redrawScene();

    const modeChanged = lastLayoutModeRef.current !== layout.mode;
    if (!hasFittedRef.current || modeChanged) {
      fitView();
      hasFittedRef.current = true;
      lastLayoutModeRef.current = layout.mode;
    } else {
      redrawScaleBar();
    }
  }, [collapsedCounts, fitView, layout, palette, redrawScaleBar, redrawScene, showSupportValues, tree]);

  const tipCount = useMemo(() => {
    let count = 0;
    for (const node of tree.nodes) {
      if (node.children.length === 0 || (collapsedCounts?.[node.id] ?? 0) > 0) {
        count += 1;
      }
    }
    return count;
  }, [collapsedCounts, tree.nodes]);

  const collapsedCountTotal = collapsedCounts ? Object.keys(collapsedCounts).length : 0;

  return (
    <div
      className={cn(
        'relative h-full w-full overflow-hidden rounded-lg border border-border bg-background select-none',
        className,
      )}
    >
      <div ref={hostRef} className="h-full w-full" aria-label="Interactive phylogenetic tree canvas" />

      {initError && (
        <div className="absolute inset-0 flex items-center justify-center bg-background/90 p-6 text-center text-sm text-muted-foreground">
          <div className="max-w-sm space-y-1">
            <p className="font-medium text-foreground">Renderer unavailable</p>
            <p>{initError}</p>
          </div>
        </div>
      )}

      <NodeTooltip
        tree={tree}
        collapsedCounts={collapsedCounts}
        tooltipRef={tooltipRef}
        getPointerPos={getPointerPos}
        hostRef={hostRef}
      />

      <div className="pointer-events-none absolute right-3 bottom-3 z-10 flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-card/90 px-2.5 py-1.5 font-mono text-[10px] text-muted-foreground shadow-sm backdrop-blur">
        <span className="font-medium text-card-foreground">{tipCount} tips</span>
        {collapsedCountTotal > 0 && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-foreground">
            {collapsedCountTotal} collapsed
          </span>
        )}
        <span className="opacity-40">·</span>
        <span>{formatLayoutModeLabel(layout.mode)}</span>
        <span className="opacity-40">·</span>
        <span>{layout.mode === 'cladogram' ? 'No scale (cladogram)' : 'Scale 1:1 exact'}</span>
        {tree.negativeBranchCount > 0 && (
          <>
            <span className="opacity-40">·</span>
            <span className="text-red-500 dark:text-red-400">
              {tree.negativeBranchCount} neg
            </span>
          </>
        )}
        <span className="opacity-40">·</span>
        <span>{rendererLabel}</span>
      </div>
    </div>
  );
});

TreeCanvas.displayName = 'TreeCanvas';
