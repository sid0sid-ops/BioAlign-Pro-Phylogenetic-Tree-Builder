import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownNarrowWide,
  ArrowUpNarrowWide,
  Check,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  GitFork,
  Link2,
  Maximize2,
  Monitor,
  Moon,
  Redo2,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Table2,
  Undo2,
  Upload,
} from 'lucide-react';
import type {
  ClusteringMethod,
  NegativeBranchMode,
} from '../../core/phylo/types.ts';
import type { TreeLayoutMode } from '../../core/phylo/layout/treeLayout.ts';
import { GOLDEN_DATASETS } from '../../data/goldenDatasets.ts';
import { cn } from '@/lib/utils';

export type ControlLayoutMode = TreeLayoutMode;
export type StudioTab = 'tree' | 'matrix' | 'audit';

export interface StudioToolbarProps {
  activeDatasetId: string;
  customDatasetLabel?: string | null;
  activeMethod: ClusteringMethod;
  negativeBranchMode: NegativeBranchMode;
  layoutMode: ControlLayoutMode;
  activeTab: StudioTab;
  showSupportValues: boolean;
  canUndo: boolean;
  canRedo: boolean;
  auditIssueCount?: number;
  negativeBranchCount?: number;
  ladderizeDirection?: 'asc' | 'desc' | null;
  onSelectDataset: (datasetId: string) => void;
  onOpenInputModal: () => void;
  onOpenCommandPalette: () => void;
  onTabChange: (tab: StudioTab) => void;
  onMethodChange: (method: ClusteringMethod) => void;
  onNegativeBranchModeChange: (mode: NegativeBranchMode) => void;
  onLayoutModeChange: (mode: ControlLayoutMode) => void;
  onMidpointReroot: () => void;
  onLadderize: () => void;
  onToggleSupportValues: () => void;
  onFitView: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onExportSvg: (theme: 'system' | 'light' | 'dark') => void;
  onExportNewick: () => void;
  onCopyShareLink: () => void | Promise<void>;
  className?: string;
}

const METHODS: readonly { value: ClusteringMethod; label: string; title: string }[] = [
  { value: 'upgma', label: 'UPGMA', title: 'Unweighted Pair Group Method (leaf-count weighted)' },
  { value: 'wpgma', label: 'WPGMA', title: 'Weighted Pair Group Method (equal-weight McQuitty)' },
  { value: 'nj', label: 'NJ', title: 'Neighbor-Joining (Saitou–Nei)' },
  { value: 'bionj', label: 'BioNJ', title: 'BioNJ variance-weighted Neighbor-Joining (Gascuel)' },
];

const NEGATIVE_MODES: readonly { value: NegativeBranchMode; label: string; title: string }[] = [
  { value: 'raw', label: 'Raw', title: 'Preserve exact raw negative branch lengths' },
  { value: 'clamp', label: 'Clamp', title: 'Clamp negative branches to 0' },
  {
    value: 'kuhner-felsenstein',
    label: 'KF',
    title: 'Kuhner–Felsenstein sibling reduction (b_j += b_i)',
  },
];

const LAYOUTS: readonly { value: ControlLayoutMode; label: string; title: string }[] = [
  { value: 'rectangular', label: 'Rect', title: 'Rectangular phylogram layout' },
  { value: 'cladogram', label: 'Clado', title: 'Cladogram (aligned tips)' },
  { value: 'radial', label: 'Radial', title: 'Radial rooted layout' },
  { value: 'unrooted', label: 'Unrooted', title: 'Unrooted equal-daylight layout' },
];

const GHOST_BTN = cn(
  'inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-card px-2 text-xs font-medium text-foreground transition-colors',
  'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
  'disabled:pointer-events-none disabled:opacity-40',
);

const ACTION_BTN = cn(
  'inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-foreground transition-colors',
  'hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60',
  'disabled:pointer-events-none disabled:opacity-40',
);

function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return true;
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);
}

export function StudioToolbar({
  activeDatasetId,
  customDatasetLabel = null,
  activeMethod,
  negativeBranchMode,
  layoutMode,
  activeTab,
  showSupportValues,
  canUndo,
  canRedo,
  auditIssueCount = 0,
  negativeBranchCount = 0,
  ladderizeDirection = null,
  onSelectDataset,
  onOpenInputModal,
  onOpenCommandPalette,
  onTabChange,
  onMethodChange,
  onNegativeBranchModeChange,
  onLayoutModeChange,
  onMidpointReroot,
  onLadderize,
  onToggleSupportValues,
  onFitView,
  onUndo,
  onRedo,
  onExportSvg,
  onExportNewick,
  onCopyShareLink,
  className,
}: StudioToolbarProps) {
  const [svgMenuOpen, setSvgMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const copiedTimerRef = useRef<number | null>(null);

  const datasets = Object.values(GOLDEN_DATASETS);
  const isGoldenDataset = datasets.some((d) => d.id === activeDatasetId);
  const shortcutLabel = isMacPlatform() ? '⌘K' : 'Ctrl K';

  useEffect(() => {
    if (!svgMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setSvgMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSvgMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [svgMenuOpen]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  const handleShareClick = () => {
    void Promise.resolve(onCopyShareLink()).then(() => {
      setCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copiedTimerRef.current = null;
      }, 2000);
    });
  };

  return (
    <header
      className={cn(
        'relative z-30 w-full border-b border-border bg-card/95 text-card-foreground backdrop-blur supports-[backdrop-filter]:bg-card/85',
        className,
      )}
    >
      {/* Primary studio toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {/* Brand mark */}
          <div className="flex shrink-0 items-center gap-2">
            <span
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-accent text-accent-foreground shadow-xs"
              aria-hidden="true"
            >
              <GitFork className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold tracking-tight text-foreground">
              BioAlign Pro
            </span>
          </div>

          <span
            className="hidden items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 md:inline-flex"
            title="Zero-upload browser-local IEEE-754 Float64 execution"
          >
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            Local · Float64
          </span>

          <span className="hidden h-4 w-px bg-border sm:inline-block" aria-hidden="true" />

          {/* Dataset selector + Import */}
          <div className="flex min-w-0 items-center gap-1.5">
            <select
              aria-label="Select dataset"
              value={activeDatasetId}
              onChange={(event) => onSelectDataset(event.target.value)}
              className={cn(
                'h-7 max-w-[210px] truncate rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 sm:max-w-[260px]',
              )}
            >
              {!isGoldenDataset && (
                <option value={activeDatasetId}>
                  {customDatasetLabel ?? `Custom dataset (${activeDatasetId})`}
                </option>
              )}
              {datasets.map((dataset) => (
                <option key={dataset.id} value={dataset.id}>
                  {dataset.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onOpenInputModal}
              className={GHOST_BTN}
              title="Import FASTA, PHYLIP matrix, or Newick tree locally"
            >
              <Upload className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span>Import</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Tab switcher */}
          <div
            role="tablist"
            aria-label="Studio views"
            className="inline-flex h-7 items-center rounded-md border border-border bg-muted p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tree'}
              onClick={() => onTabChange('tree')}
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded-[5px] px-2.5 text-xs font-medium transition-colors',
                activeTab === 'tree'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <GitFork className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tree</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'matrix'}
              onClick={() => onTabChange('matrix')}
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded-[5px] px-2.5 text-xs font-medium transition-colors',
                activeTab === 'matrix'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Matrix</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'audit'}
              onClick={() => onTabChange('audit')}
              className={cn(
                'inline-flex h-6 items-center gap-1 rounded-[5px] px-2.5 text-xs font-medium transition-colors',
                activeTab === 'audit'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Audit</span>
              {auditIssueCount > 0 && (
                <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500/20 px-1 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  {auditIssueCount}
                </span>
              )}
            </button>
          </div>

          {/* Undo / Redo */}
          <div className="inline-flex items-center rounded-md border border-border bg-card">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Undo"
              title="Undo last tree edit"
              className="inline-flex h-7 w-7 items-center justify-center rounded-l-md text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="h-4 w-px bg-border" aria-hidden="true" />
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="Redo"
              title="Redo tree edit"
              className="inline-flex h-7 w-7 items-center justify-center rounded-r-md text-foreground transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Cmd+K trigger */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className={cn(GHOST_BTN, 'text-muted-foreground hover:text-foreground')}
            aria-label="Open command palette"
            title="Open command palette"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">Commands</span>
            <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px] leading-none text-muted-foreground">
              {shortcutLabel}
            </kbd>
          </button>

          {/* Export SVG menu */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setSvgMenuOpen((prev) => !prev)}
              aria-haspopup="menu"
              aria-expanded={svgMenuOpen}
              className={GHOST_BTN}
              title="Export calibrated publication SVG"
            >
              <Download className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span>SVG</span>
              <ChevronDown className="h-3 w-3 opacity-60" aria-hidden="true" />
            </button>

            {svgMenuOpen && (
              <div
                role="menu"
                aria-label="SVG export theme"
                className="absolute right-0 top-full z-40 mt-1 w-44 overflow-hidden rounded-lg border border-border bg-card p-1 text-card-foreground shadow-lg"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSvgMenuOpen(false);
                    onExportSvg('system');
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-muted"
                >
                  <Monitor className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>SVG (current theme)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSvgMenuOpen(false);
                    onExportSvg('light');
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-muted"
                >
                  <Sun className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>SVG (light / print)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSvgMenuOpen(false);
                    onExportSvg('dark');
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-muted"
                >
                  <Moon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>SVG (dark)</span>
                </button>
              </div>
            )}
          </div>

          {/* Export Newick */}
          <button
            type="button"
            onClick={onExportNewick}
            className={GHOST_BTN}
            title="Download deterministic Newick (.nwk) tree"
          >
            <FileCode2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span className="hidden sm:inline">Newick</span>
          </button>

          {/* Share URL */}
          <button
            type="button"
            onClick={handleShareClick}
            className={cn(
              GHOST_BTN,
              copied &&
                'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
            )}
            title="Copy shareable URL with current parameters"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                <span className="hidden sm:inline">Share URL</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Responsive secondary tree controls bar */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/70 bg-muted/35 px-3 py-1.5 sm:px-4">
        {/* Clustering Method */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">Method</span>
          <div
            role="group"
            aria-label="Clustering method"
            className="inline-flex items-center rounded-md border border-border bg-background p-0.5"
          >
            {METHODS.map((method) => {
              const active = activeMethod === method.value;
              return (
                <button
                  key={method.value}
                  type="button"
                  title={method.title}
                  aria-pressed={active}
                  onClick={() => onMethodChange(method.value)}
                  className={cn(
                    'rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-colors',
                    active
                      ? 'bg-accent text-accent-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {method.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Negative Branch Mode */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">Negatives</span>
          <div
            role="group"
            aria-label="Negative branch handling"
            className="inline-flex items-center rounded-md border border-border bg-background p-0.5"
          >
            {NEGATIVE_MODES.map((mode) => {
              const active = negativeBranchMode === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  title={mode.title}
                  aria-pressed={active}
                  onClick={() => onNegativeBranchModeChange(mode.value)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-colors',
                    active
                      ? 'bg-accent text-accent-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>
          {negativeBranchCount > 0 && (
            <span
              className="rounded-full border border-amber-500/35 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300"
              title={`${negativeBranchCount} raw negative branch length(s) detected`}
            >
              {negativeBranchCount} neg
            </span>
          )}
        </div>

        {/* Layout Mode */}
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">Layout</span>
          <div
            role="group"
            aria-label="Tree layout"
            className="inline-flex items-center rounded-md border border-border bg-background p-0.5"
          >
            {LAYOUTS.map((layout) => {
              const active = layoutMode === layout.value;
              return (
                <button
                  key={layout.value}
                  type="button"
                  title={layout.title}
                  aria-pressed={active}
                  onClick={() => onLayoutModeChange(layout.value)}
                  className={cn(
                    'rounded-[4px] px-2 py-0.5 text-[11px] font-medium transition-colors',
                    active
                      ? 'bg-accent text-accent-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {layout.label}
                </button>
              );
            })}
          </div>
        </div>

        <span className="hidden h-4 w-px bg-border lg:inline-block" aria-hidden="true" />

        {/* Tree action buttons */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onMidpointReroot}
            className={ACTION_BTN}
            title="Reroot tree at exact midpoint of longest tip-to-tip path"
          >
            <Sparkles className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span>Midpoint</span>
          </button>

          <button
            type="button"
            onClick={onLadderize}
            className={ACTION_BTN}
            title="Ladderize branches by descendant leaf count"
          >
            {ladderizeDirection === 'asc' ? (
              <ArrowUpNarrowWide className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ArrowDownNarrowWide
                className="h-3.5 w-3.5 text-muted-foreground"
                aria-hidden="true"
              />
            )}
            <span>Ladderize</span>
          </button>

          <button
            type="button"
            aria-pressed={showSupportValues}
            onClick={onToggleSupportValues}
            className={cn(
              ACTION_BTN,
              showSupportValues && 'bg-accent/12 text-foreground ring-1 ring-inset ring-accent/30',
            )}
            title="Toggle bootstrap/TBE support labels"
          >
            {showSupportValues ? (
              <Eye className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            )}
            <span>Supports</span>
          </button>

          <button
            type="button"
            onClick={onFitView}
            className={ACTION_BTN}
            title="Fit entire tree inside viewport"
          >
            <Maximize2 className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span>Fit</span>
          </button>
        </div>
      </div>
    </header>
  );
}
