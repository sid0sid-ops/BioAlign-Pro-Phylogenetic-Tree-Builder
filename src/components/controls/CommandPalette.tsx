import { useEffect, useRef, useState } from 'react';
import { Command } from 'cmdk';
import {
  AlertTriangle,
  ArrowDownNarrowWide,
  ArrowUpNarrowWide,
  Check,
  Database,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileText,
  GitBranch,
  GitFork,
  Link2,
  Maximize2,
  Monitor,
  Moon,
  Network,
  Redo2,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Sun,
  Table2,
  Undo2,
  UnfoldVertical,
  Upload,
  Waypoints,
} from 'lucide-react';
import type {
  ClusteringMethod,
  NegativeBranchMode,
} from '../../core/phylo/types.ts';
import { GOLDEN_DATASETS } from '../../data/goldenDatasets.ts';
import { cn } from '@/lib/utils';
import type { ControlLayoutMode, StudioTab } from './StudioToolbar.tsx';

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeDatasetId: string;
  activeMethod: ClusteringMethod;
  negativeBranchMode: NegativeBranchMode;
  layoutMode: ControlLayoutMode;
  activeTab: StudioTab;
  showSupportValues: boolean;
  canUndo: boolean;
  canRedo: boolean;
  collapsedCount?: number;
  onSelectDataset: (datasetId: string) => void;
  onOpenCustomInput: () => void;
  onMethodChange: (method: ClusteringMethod) => void;
  onNegativeBranchModeChange: (mode: NegativeBranchMode) => void;
  onLayoutModeChange: (mode: ControlLayoutMode) => void;
  onTabChange: (tab: StudioTab) => void;
  onMidpointReroot: () => void;
  onResetRoot: () => void;
  onLadderize: (direction: 'asc' | 'desc') => void;
  onExpandAllClades: () => void;
  onFitView: () => void;
  onToggleSupportValues: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onExportSvg: (theme: 'system' | 'light' | 'dark') => void;
  onExportNewick: () => void;
  onCopyShareLink: () => void;
}

const ALGORITHM_OPTIONS: readonly {
  value: ClusteringMethod;
  label: string;
  hint: string;
  keywords: string[];
}[] = [
  {
    value: 'upgma',
    label: 'UPGMA',
    hint: 'Ultrametric · leaf-count weighted',
    keywords: ['algorithm', 'method', 'molecular clock', 'average linkage'],
  },
  {
    value: 'wpgma',
    label: 'WPGMA',
    hint: 'Ultrametric · McQuitty equal-weight',
    keywords: ['algorithm', 'method', 'mcquitty', 'weighted'],
  },
  {
    value: 'nj',
    label: 'NJ',
    hint: 'Neighbor-Joining · Saitou–Nei',
    keywords: ['algorithm', 'method', 'neighbor joining', 'saitou', 'nei'],
  },
  {
    value: 'bionj',
    label: 'BioNJ',
    hint: 'Variance-weighted NJ · Gascuel',
    keywords: ['algorithm', 'method', 'gascuel', 'variance'],
  },
];

const NEGATIVE_BRANCH_OPTIONS: readonly {
  value: NegativeBranchMode;
  label: string;
  hint: string;
  keywords: string[];
}[] = [
  {
    value: 'raw',
    label: 'Raw',
    hint: 'Preserve exact negative lengths',
    keywords: ['negative', 'branch', 'unclamped', 'exact'],
  },
  {
    value: 'clamp',
    label: 'Clamp-to-Zero',
    hint: 'Set b_i < 0 to 0 without sibling shift',
    keywords: ['negative', 'branch', 'zero', 'truncate'],
  },
  {
    value: 'kuhner-felsenstein',
    label: 'Kuhner–Felsenstein',
    hint: 'b_j += b_i preserves b_i + b_j sum',
    keywords: ['negative', 'branch', 'kf', 'sibling reduction', 'kuhner', 'felsenstein'],
  },
];

const LAYOUT_OPTIONS: readonly {
  value: ControlLayoutMode;
  label: string;
  hint: string;
  keywords: string[];
}[] = [
  {
    value: 'rectangular',
    label: 'Rectangular',
    hint: 'Orthogonal phylogram',
    keywords: ['layout', 'phylogram', 'rect', 'orthogonal'],
  },
  {
    value: 'cladogram',
    label: 'Cladogram',
    hint: 'Aligned tips, topology focus',
    keywords: ['layout', 'clado', 'equal tips'],
  },
  {
    value: 'radial',
    label: 'Radial',
    hint: 'Circular rooted layout',
    keywords: ['layout', 'circular', 'fan'],
  },
  {
    value: 'unrooted',
    label: 'Unrooted Equal-Daylight',
    hint: 'Felsenstein equal-angle + daylight',
    keywords: ['layout', 'unrooted', 'daylight', 'equal angle', 'radial'],
  },
];

const ITEM_CLASS = cn(
  'relative flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground outline-none transition-colors',
  'data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground',
  'data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-45',
);

const GROUP_CLASS = cn(
  '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2.5',
  '[&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold',
  '[&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider',
  '[&_[cmdk-group-heading]]:text-muted-foreground',
);

/**
 * Exact/prefix/substring-prioritized filter preventing non-contiguous fuzzy
 * false positives (e.g. "unrooted" matching "four-taxon-rate-het").
 */
function commandFilter(value: string, search: string, keywords?: string[]): number {
  const query = search.trim().toLowerCase();
  if (!query) return 1;

  const normalizedValue = value.toLowerCase();
  const normalizedKeywords = (keywords ?? []).map((k) => k.toLowerCase());
  const words = normalizedValue.split(/[\s\-_/]+/).filter(Boolean);
  const tokens = query.split(/\s+/).filter(Boolean);

  let totalScore = 0;
  for (const token of tokens) {
    let tokenScore = 0;
    if (normalizedValue === token || normalizedKeywords.includes(token)) {
      tokenScore = 1;
    } else if (
      words.some((w) => w === token) ||
      normalizedKeywords.some((k) => k.startsWith(token))
    ) {
      tokenScore = 0.95;
    } else if (
      normalizedValue.startsWith(token) ||
      words.some((w) => w.startsWith(token))
    ) {
      tokenScore = 0.9;
    } else if (normalizedValue.includes(token)) {
      tokenScore = 0.78;
    } else if (normalizedKeywords.some((k) => k.includes(token))) {
      tokenScore = 0.65;
    } else {
      return 0;
    }
    totalScore += tokenScore;
  }

  return totalScore / tokens.length;
}

export function CommandPalette({
  open,
  onOpenChange,
  activeDatasetId,
  activeMethod,
  negativeBranchMode,
  layoutMode,
  activeTab,
  showSupportValues,
  canUndo,
  canRedo,
  collapsedCount = 0,
  onSelectDataset,
  onOpenCustomInput,
  onMethodChange,
  onNegativeBranchModeChange,
  onLayoutModeChange,
  onTabChange,
  onMidpointReroot,
  onResetRoot,
  onLadderize,
  onExpandAllClades,
  onFitView,
  onToggleSupportValues,
  onUndo,
  onRedo,
  onExportSvg,
  onExportNewick,
  onCopyShareLink,
}: CommandPaletteProps) {
  const [search, setSearch] = useState('');
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        onOpenChange(!openRef.current);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onOpenChange]);

  useEffect(() => {
    if (!open) {
      setSearch('');
    }
  }, [open]);

  const runAction = (action: () => void) => {
    onOpenChange(false);
    action();
  };

  const datasets = Object.values(GOLDEN_DATASETS);

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="BioAlign Pro Command Palette"
      filter={commandFilter}
      loop
      overlayClassName="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px]"
      contentClassName={cn(
        'fixed left-1/2 top-[12vh] z-50 w-[min(600px,calc(100vw-1.5rem))] -translate-x-1/2 overflow-hidden rounded-xl',
        'border border-border bg-card text-card-foreground shadow-2xl',
      )}
    >
      <div className="flex items-center gap-2 border-b border-border px-3">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Command.Input
          value={search}
          onValueChange={setSearch}
          placeholder="Search datasets, algorithms, layouts, actions..."
          className={cn(
            'h-12 w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground',
            'outline-none',
          )}
        />
        <kbd className="hidden shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:inline-block">
          Esc
        </kbd>
      </div>

      <Command.List
        label="Available commands"
        className="max-h-[min(62vh,460px)] overflow-y-auto overscroll-contain p-2"
      >
        <Command.Empty className="px-3 py-8 text-center text-sm text-muted-foreground">
          No matching commands found.
        </Command.Empty>

        <Command.Group heading="Datasets" className={GROUP_CLASS}>
          {datasets.map((dataset) => {
            const isActive = activeDatasetId === dataset.id;
            return (
              <Command.Item
                key={dataset.id}
                value={`dataset-${dataset.id} ${dataset.name}`}
                keywords={['dataset', 'golden', 'benchmark', 'matrix', dataset.id]}
                onSelect={() => runAction(() => onSelectDataset(dataset.id))}
                className={ITEM_CLASS}
              >
                <Database className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{dataset.name}</span>
                <span className="shrink-0 font-mono text-[11px] opacity-70">
                  {dataset.matrix.n} taxa
                </span>
                {isActive && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </Command.Item>
            );
          })}
          <Command.Item
            value="open custom input import fasta phylip newick"
            keywords={['import', 'upload', 'paste', 'fasta', 'phylip', 'newick', 'custom']}
            onSelect={() => runAction(onOpenCustomInput)}
            className={ITEM_CLASS}
          >
            <Upload className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">Open custom input...</span>
            <span className="shrink-0 text-[11px] opacity-70">FASTA / PHYLIP / Newick</span>
          </Command.Item>
        </Command.Group>

        <Command.Separator className="my-1 h-px bg-border" />

        <Command.Group heading="Algorithm" className={GROUP_CLASS}>
          {ALGORITHM_OPTIONS.map((option) => {
            const isActive = activeMethod === option.value;
            return (
              <Command.Item
                key={option.value}
                value={`algorithm-${option.value} ${option.label}`}
                keywords={option.keywords}
                onSelect={() => runAction(() => onMethodChange(option.value))}
                className={ITEM_CLASS}
              >
                <GitBranch className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate font-medium">{option.label}</span>
                <span className="hidden shrink-0 text-[11px] opacity-70 sm:inline">
                  {option.hint}
                </span>
                {isActive && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </Command.Item>
            );
          })}
        </Command.Group>

        <Command.Separator className="my-1 h-px bg-border" />

        <Command.Group heading="Negative Branches" className={GROUP_CLASS}>
          {NEGATIVE_BRANCH_OPTIONS.map((option) => {
            const isActive = negativeBranchMode === option.value;
            return (
              <Command.Item
                key={option.value}
                value={`negative-mode-${option.value} ${option.label}`}
                keywords={option.keywords}
                onSelect={() => runAction(() => onNegativeBranchModeChange(option.value))}
                className={ITEM_CLASS}
              >
                <AlertTriangle className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate font-medium">{option.label}</span>
                <span className="hidden shrink-0 text-[11px] opacity-70 sm:inline">
                  {option.hint}
                </span>
                {isActive && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </Command.Item>
            );
          })}
        </Command.Group>

        <Command.Separator className="my-1 h-px bg-border" />

        <Command.Group heading="Layout" className={GROUP_CLASS}>
          {LAYOUT_OPTIONS.map((option) => {
            const isActive = layoutMode === option.value;
            return (
              <Command.Item
                key={option.value}
                value={`layout-${option.value} ${option.label}`}
                keywords={option.keywords}
                onSelect={() => runAction(() => onLayoutModeChange(option.value))}
                className={ITEM_CLASS}
              >
                <Waypoints className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                <span className="hidden shrink-0 text-[11px] opacity-70 sm:inline">
                  {option.hint}
                </span>
                {isActive && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </Command.Item>
            );
          })}
        </Command.Group>

        <Command.Separator className="my-1 h-px bg-border" />

        <Command.Group heading="Tree Actions" className={GROUP_CLASS}>
          <Command.Item
            value="midpoint reroot"
            keywords={['root', 'midpoint', 'reroot', 'diameter']}
            onSelect={() => runAction(onMidpointReroot)}
            className={ITEM_CLASS}
          >
            <Sparkles className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Midpoint reroot</span>
          </Command.Item>
          <Command.Item
            value="reset root"
            keywords={['root', 'original', 'unroot', 'default']}
            onSelect={() => runAction(onResetRoot)}
            className={ITEM_CLASS}
          >
            <RotateCcw className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Reset root</span>
          </Command.Item>
          <Command.Item
            value="ladderize ascending"
            keywords={['sort', 'order', 'ladder', 'asc', 'up']}
            onSelect={() => runAction(() => onLadderize('asc'))}
            className={ITEM_CLASS}
          >
            <ArrowUpNarrowWide className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Ladderize ascending</span>
          </Command.Item>
          <Command.Item
            value="ladderize descending"
            keywords={['sort', 'order', 'ladder', 'desc', 'down']}
            onSelect={() => runAction(() => onLadderize('desc'))}
            className={ITEM_CLASS}
          >
            <ArrowDownNarrowWide className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Ladderize descending</span>
          </Command.Item>
          <Command.Item
            value="expand all clades"
            keywords={['uncollapse', 'open', 'clade', 'expand']}
            disabled={collapsedCount === 0}
            onSelect={() => runAction(onExpandAllClades)}
            className={ITEM_CLASS}
          >
            <UnfoldVertical className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Expand all clades</span>
            {collapsedCount > 0 && (
              <span className="shrink-0 font-mono text-[11px] opacity-70">{collapsedCount}</span>
            )}
          </Command.Item>
          <Command.Item
            value="fit view"
            keywords={['zoom', 'center', 'reset viewport', 'fit']}
            onSelect={() => runAction(onFitView)}
            className={ITEM_CLASS}
          >
            <Maximize2 className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Fit view</span>
          </Command.Item>
          <Command.Item
            value="toggle support labels"
            keywords={['bootstrap', 'tbe', 'support', 'labels', 'hide', 'show']}
            onSelect={() => runAction(onToggleSupportValues)}
            className={ITEM_CLASS}
          >
            {showSupportValues ? (
              <EyeOff className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            )}
            <span className="flex-1">Toggle support labels</span>
            <span className="shrink-0 text-[11px] opacity-70">
              {showSupportValues ? 'On' : 'Off'}
            </span>
          </Command.Item>
          <Command.Item
            value="undo"
            keywords={['history', 'back', 'revert']}
            disabled={!canUndo}
            onSelect={() => runAction(onUndo)}
            className={ITEM_CLASS}
          >
            <Undo2 className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Undo</span>
          </Command.Item>
          <Command.Item
            value="redo"
            keywords={['history', 'forward', 'reapply']}
            disabled={!canRedo}
            onSelect={() => runAction(onRedo)}
            className={ITEM_CLASS}
          >
            <Redo2 className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Redo</span>
          </Command.Item>
        </Command.Group>

        <Command.Separator className="my-1 h-px bg-border" />

        <Command.Group heading="View & Export" className={GROUP_CLASS}>
          <Command.Item
            value="tree tab"
            keywords={['view', 'canvas', 'viewport', 'tree']}
            onSelect={() => runAction(() => onTabChange('tree'))}
            className={ITEM_CLASS}
          >
            <GitFork className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Tree tab</span>
            {activeTab === 'tree' && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
          </Command.Item>
          <Command.Item
            value="matrix tab"
            keywords={['view', 'distance', 'table', 'steps', 'matrix']}
            onSelect={() => runAction(() => onTabChange('matrix'))}
            className={ITEM_CLASS}
          >
            <Table2 className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Matrix tab</span>
            {activeTab === 'matrix' && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
          </Command.Item>
          <Command.Item
            value="audit tab"
            keywords={['view', 'precision', 'residual', 'tie', 'audit']}
            onSelect={() => runAction(() => onTabChange('audit'))}
            className={ITEM_CLASS}
          >
            <ShieldAlert className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Audit tab</span>
            {activeTab === 'audit' && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
          </Command.Item>
          <Command.Item
            value="export svg theme"
            keywords={['download', 'vector', 'svg', 'system', 'theme']}
            onSelect={() => runAction(() => onExportSvg('system'))}
            className={ITEM_CLASS}
          >
            <Monitor className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Export SVG (theme)</span>
            <Download className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
          </Command.Item>
          <Command.Item
            value="export svg light"
            keywords={['download', 'vector', 'svg', 'light', 'paper', 'publication']}
            onSelect={() => runAction(() => onExportSvg('light'))}
            className={ITEM_CLASS}
          >
            <Sun className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Export SVG (light)</span>
            <Download className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
          </Command.Item>
          <Command.Item
            value="export svg dark"
            keywords={['download', 'vector', 'svg', 'dark']}
            onSelect={() => runAction(() => onExportSvg('dark'))}
            className={ITEM_CLASS}
          >
            <Moon className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Export SVG (dark)</span>
            <Download className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
          </Command.Item>
          <Command.Item
            value="export newick"
            keywords={['download', 'nwk', 'newick', 'tree file']}
            onSelect={() => runAction(onExportNewick)}
            className={ITEM_CLASS}
          >
            <FileCode2 className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Export Newick</span>
            <Network className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
          </Command.Item>
          <Command.Item
            value="copy shareable link"
            keywords={['share', 'url', 'permalink', 'copy', 'link']}
            onSelect={() => runAction(onCopyShareLink)}
            className={ITEM_CLASS}
          >
            <Link2 className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
            <span className="flex-1">Copy shareable link</span>
            <FileText className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
          </Command.Item>
        </Command.Group>
      </Command.List>

      <div className="flex items-center justify-between border-t border-border bg-muted/50 px-3 py-1.5 text-[11px] text-muted-foreground">
        <span>BioAlign Pro · Float64 local compute</span>
        <div className="flex items-center gap-3">
          <span>↑↓ Navigate</span>
          <span>↵ Run</span>
          <span>Esc Close</span>
        </div>
      </div>
    </Command.Dialog>
  );
}
