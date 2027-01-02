import {
  type ChangeEvent,
  type DragEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileText,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { parseFasta, validateSequences } from '../../core/phylo/parsers/fasta.ts';
import { parseNewick } from '../../core/phylo/parsers/newick.ts';
import { parsePhylipMatrix } from '../../core/phylo/parsers/phylip.ts';
import type {
  GapPolicy,
  SubstitutionModel,
  ValidationIssue,
  ValidationResult,
} from '../../core/phylo/types.ts';
import { cn } from '@/lib/utils';

export type InputFormatTab = 'fasta' | 'phylip' | 'newick';

export type InputModalSubmission =
  | { kind: 'fasta'; fasta: string; model: SubstitutionModel; gapPolicy: GapPolicy }
  | { kind: 'phylip'; text: string }
  | { kind: 'newick'; text: string };

export interface InputModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultTab?: InputFormatTab;
  defaultModel?: SubstitutionModel;
  defaultGapPolicy?: GapPolicy;
  onSubmit: (payload: InputModalSubmission) => void;
}

const SAMPLE_FASTA = `>Human
ATGCGATACGCTAGCTAGCTAGCATCGATCGTACGATCGAT
>Chimp
ATGCGATACGCTAGCTAGCTAGCATCGATCGTACGATCGAC
>Gorilla
ATGCGATACGCTAGCTTGCTAGCATCGATCGTACGTTCGAC
>Orangutan
ATGCGTTACGCTAGCTTGCTAGCATCGTTCGTACGTTCAAC`;

const SAMPLE_PHYLIP = `5
a 0.0 5.0 9.0 9.0 8.0
b 5.0 0.0 10.0 10.0 9.0
c 9.0 10.0 0.0 8.0 7.0
d 9.0 10.0 8.0 0.0 3.0
e 8.0 9.0 7.0 3.0 0.0`;

const SAMPLE_NEWICK = '(Bovine:0.91769,Mouse:0.76891,(Gibbon:0.35793,(Orang:0.28469,(Gorilla:0.15393,(Chimp:0.15167,Human:0.11753)98:0.03982)85:0.02696)92:0.04648)100:0.42027);';

const MODEL_OPTIONS: readonly { value: SubstitutionModel; label: string; hint: string }[] = [
  { value: 'p', label: 'p-distance', hint: 'Observed proportion of differences' },
  { value: 'jc69', label: 'JC69', hint: 'Jukes–Cantor (1969) equal rates' },
  { value: 'k2p', label: 'K2P', hint: 'Kimura 2-parameter (Ts/Tv)' },
  { value: 'tn93', label: 'TN93', hint: 'Tamura–Nei (1993)' },
  { value: 'fracminhash', label: 'FracMinHash', hint: 'Alignment-free k-mer sketching' },
];

const GAP_OPTIONS: readonly { value: GapPolicy; label: string }[] = [
  { value: 'pairwise-deletion', label: 'Pairwise deletion' },
  { value: 'complete-deletion', label: 'Complete deletion' },
];

interface SimpleMessage {
  severity: 'error' | 'warning';
  message: string;
}

interface PhylipValidation {
  ok: boolean;
  taxaCount: number | null;
  messages: SimpleMessage[];
}

interface NewickValidation {
  ok: boolean;
  taxaCount: number | null;
  nodeCount: number | null;
  negativeCount: number;
  messages: SimpleMessage[];
}

function inferTabFromFile(fileName: string, content: string): InputFormatTab | null {
  const lower = fileName.toLowerCase();
  if (/\.(fa|fasta|fna|faa|fas|aln)$/.test(lower)) return 'fasta';
  if (/\.(phy|phylip|dist|mat)$/.test(lower)) return 'phylip';
  if (/\.(nwk|newick|tree|tre|nh)$/.test(lower)) return 'newick';

  const trimmed = content.trim();
  if (trimmed.startsWith('>')) return 'fasta';
  if (trimmed.startsWith('(')) return 'newick';
  if (/^\d+\s*$/m.test(trimmed.split(/\r?\n/)[0] ?? '')) return 'phylip';
  return null;
}

function validatePhylipText(text: string): PhylipValidation {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      ok: false,
      taxaCount: null,
      messages: [
        {
          severity: 'error',
          message: 'No PHYLIP matrix provided. Paste or upload a square or lower-triangular matrix.',
        },
      ],
    };
  }

  try {
    const matrix = parsePhylipMatrix(trimmed);
    const messages: SimpleMessage[] = [];
    const seen = new Set<string>();
    const duplicates: string[] = [];

    for (const taxon of matrix.taxa) {
      if (seen.has(taxon)) duplicates.push(taxon);
      seen.add(taxon);
    }

    if (duplicates.length > 0) {
      messages.push({
        severity: 'error',
        message: `Duplicate taxon IDs detected: ${duplicates.join(', ')}.`,
      });
    }

    let negCount = 0;
    let maxAsym = 0;
    for (let i = 0; i < matrix.n; i++) {
      for (let j = i + 1; j < matrix.n; j++) {
        const a = matrix.data[i * matrix.n + j] ?? 0;
        const b = matrix.data[j * matrix.n + i] ?? 0;
        if (a < 0 || b < 0) negCount++;
        const diff = Math.abs(a - b);
        if (diff > maxAsym) maxAsym = diff;
      }
    }

    if (negCount > 0) {
      messages.push({
        severity: 'warning',
        message: `Detected ${negCount} negative off-diagonal distance entr${negCount === 1 ? 'y' : 'ies'}.`,
      });
    }

    if (maxAsym > 1e-9) {
      messages.push({
        severity: 'warning',
        message: `Matrix is slightly asymmetric (max |d_ij - d_ji| = ${maxAsym.toExponential(2)}).`,
      });
    }

    return {
      ok: !messages.some((m) => m.severity === 'error'),
      taxaCount: matrix.n,
      messages,
    };
  } catch (err) {
    return {
      ok: false,
      taxaCount: null,
      messages: [
        {
          severity: 'error',
          message: err instanceof Error ? err.message : 'Unable to parse PHYLIP matrix.',
        },
      ],
    };
  }
}

function validateNewickText(text: string): NewickValidation {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      ok: false,
      taxaCount: null,
      nodeCount: null,
      negativeCount: 0,
      messages: [
        {
          severity: 'error',
          message: "No Newick string provided. Paste or upload a tree ending with ';'.",
        },
      ],
    };
  }

  const messages: SimpleMessage[] = [];
  if (!trimmed.startsWith('(')) {
    return {
      ok: false,
      taxaCount: null,
      nodeCount: null,
      negativeCount: 0,
      messages: [
        {
          severity: 'error',
          message: 'Newick tree must begin with "(" and encode nested clades.',
        },
      ],
    };
  }

  if (!trimmed.endsWith(';')) {
    messages.push({
      severity: 'warning',
      message: 'Newick string is missing a trailing semicolon ";". It will be parsed if valid.',
    });
  }

  try {
    const normalized = trimmed.endsWith(';') ? trimmed : `${trimmed};`;
    const tree = parseNewick(normalized);

    if (tree.taxa.length < 3) {
      messages.push({
        severity: 'error',
        message: `Found ${tree.taxa.length} taxon label(s). At least 3 taxa are required.`,
      });
    }

    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const taxon of tree.taxa) {
      if (seen.has(taxon)) duplicates.push(taxon);
      seen.add(taxon);
    }

    if (duplicates.length > 0) {
      messages.push({
        severity: 'error',
        message: `Duplicate tip labels detected: ${duplicates.join(', ')}.`,
      });
    }

    if (tree.negativeBranchCount > 0) {
      messages.push({
        severity: 'warning',
        message: `Tree contains ${tree.negativeBranchCount} negative branch length(s).`,
      });
    }

    return {
      ok: !messages.some((m) => m.severity === 'error'),
      taxaCount: tree.taxa.length,
      nodeCount: tree.nodes.length,
      negativeCount: tree.negativeBranchCount,
      messages,
    };
  } catch (err) {
    return {
      ok: false,
      taxaCount: null,
      nodeCount: null,
      negativeCount: 0,
      messages: [
        {
          severity: 'error',
          message: err instanceof Error ? err.message : 'Unable to parse Newick tree.',
        },
      ],
    };
  }
}

function IssueRow({ severity, message }: { severity: 'error' | 'warning'; message: string }) {
  const isError = severity === 'error';
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs',
        isError
          ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
          : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300',
      )}
    >
      {isError ? (
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      )}
      <span className="leading-snug">{message}</span>
    </div>
  );
}

export function InputModal({
  open,
  onOpenChange,
  defaultTab = 'fasta',
  defaultModel = 'jc69',
  defaultGapPolicy = 'pairwise-deletion',
  onSubmit,
}: InputModalProps) {
  const titleId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [tab, setTab] = useState<InputFormatTab>(defaultTab);
  const [fastaText, setFastaText] = useState('');
  const [phylipText, setPhylipText] = useState('');
  const [newickText, setNewickText] = useState('');
  const [model, setModel] = useState<SubstitutionModel>(defaultModel);
  const [gapPolicy, setGapPolicy] = useState<GapPolicy>(defaultGapPolicy);
  const [isDragging, setIsDragging] = useState(false);
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(defaultTab);
    setModel(defaultModel);
    setGapPolicy(defaultGapPolicy);
    setFileError(null);
  }, [open, defaultTab, defaultModel, defaultGapPolicy]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onOpenChange(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    window.setTimeout(() => textareaRef.current?.focus(), 0);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onOpenChange]);

  const fastaRecords = useMemo(() => parseFasta(fastaText), [fastaText]);

  const fastaValidation: ValidationResult = useMemo(() => {
    const expectedMode = model === 'fracminhash' ? 'auto' : 'nucleotide';
    return validateSequences(fastaRecords, expectedMode);
  }, [fastaRecords, model]);

  const recommendFracMinHash =
    fastaRecords.length >= 2 && !fastaValidation.isAligned && model !== 'fracminhash';

  const phylipValidation = useMemo(() => validatePhylipText(phylipText), [phylipText]);
  const newickValidation = useMemo(() => validateNewickText(newickText), [newickText]);

  const activeText = tab === 'fasta' ? fastaText : tab === 'phylip' ? phylipText : newickText;
  const setActiveText = (next: string) => {
    setFileError(null);
    if (tab === 'fasta') setFastaText(next);
    else if (tab === 'phylip') setPhylipText(next);
    else setNewickText(next);
  };

  const canSubmit =
    tab === 'fasta'
      ? fastaValidation.ok
      : tab === 'phylip'
        ? phylipValidation.ok
        : newickValidation.ok;

  const handleLoadFile = (file: File) => {
    setFileError(null);
    void file
      .text()
      .then((content) => {
        const inferred = inferTabFromFile(file.name, content) ?? tab;
        setTab(inferred);
        setLoadedFileName(file.name);
        if (inferred === 'fasta') setFastaText(content);
        else if (inferred === 'phylip') setPhylipText(content);
        else setNewickText(content);
      })
      .catch((err: unknown) => {
        setFileError(err instanceof Error ? err.message : 'Failed to read local file.');
      });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) handleLoadFile(file);
    event.target.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) handleLoadFile(file);
  };

  const handleLoadSample = () => {
    setFileError(null);
    setLoadedFileName(null);
    if (tab === 'fasta') setFastaText(SAMPLE_FASTA);
    else if (tab === 'phylip') setPhylipText(SAMPLE_PHYLIP);
    else setNewickText(SAMPLE_NEWICK);
  };

  const handleSubmit = () => {
    if (!canSubmit) return;
    if (tab === 'fasta') {
      onSubmit({ kind: 'fasta', fasta: fastaText, model, gapPolicy });
    } else if (tab === 'phylip') {
      onSubmit({ kind: 'phylip', text: phylipText });
    } else {
      const normalized = newickText.trim().endsWith(';')
        ? newickText.trim()
        : `${newickText.trim()};`;
      onSubmit({ kind: 'newick', text: normalized });
    }
    onOpenChange(false);
  };

  if (!open || typeof document === 'undefined') return null;

  const fastaIssues: readonly ValidationIssue[] = fastaValidation.issues;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onOpenChange(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="space-y-1">
            <h2 id={titleId} className="text-base font-semibold tracking-tight text-foreground">
              Import Local Data
            </h2>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Parsed entirely in your browser (Float64). Zero files are uploaded.</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Close import modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Format Tabs + Sample */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Input format"
              className="inline-flex rounded-lg border border-border bg-muted p-0.5"
            >
              {(
                [
                  { id: 'fasta', label: 'FASTA' },
                  { id: 'phylip', label: 'PHYLIP' },
                  { id: 'newick', label: 'Newick' },
                ] as const
              ).map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(item.id)}
                    className={cn(
                      'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                      active
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Load sample</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                <Upload className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                <span>Choose file</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".fa,.fasta,.fna,.faa,.fas,.aln,.phy,.phylip,.dist,.mat,.nwk,.newick,.tree,.tre,.txt"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          </div>

          {/* Drag & drop textarea zone */}
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={cn(
              'relative rounded-lg border-2 border-dashed transition-colors',
              isDragging
                ? 'border-accent bg-accent/10'
                : 'border-border bg-background focus-within:border-accent/70',
            )}
          >
            <textarea
              ref={textareaRef}
              value={activeText}
              onChange={(event) => setActiveText(event.target.value)}
              spellCheck={false}
              rows={8}
              aria-label={`${tab.toUpperCase()} input`}
              placeholder={
                tab === 'fasta'
                  ? '>TaxonA\nATGCGATACG...\n>TaxonB\nATGCGATACT...\n>TaxonC\nATGCGTTACT...'
                  : tab === 'phylip'
                    ? '5\na 0 5 9 9 8\nb 5 0 10 10 9\n...'
                    : '(A:0.1,B:0.2,(C:0.3,D:0.4)95:0.1);'
              }
              className="w-full resize-y rounded-lg bg-transparent p-3 font-mono text-xs leading-relaxed text-foreground placeholder:text-muted-foreground/70 outline-none"
            />
            {isDragging && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-lg bg-accent/10 text-sm font-medium text-accent">
                Drop FASTA, PHYLIP, or Newick file to load locally
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              Drag & drop `.fasta`, `.phy`, or `.nwk` directly onto the box above.
              {loadedFileName ? ` Loaded: ${loadedFileName}` : ''}
            </span>
            {activeText.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setLoadedFileName(null);
                  setActiveText('');
                }}
                className="underline decoration-border underline-offset-2 hover:text-foreground"
              >
                Clear
              </button>
            )}
          </div>

          {fileError && <IssueRow severity="error" message={fileError} />}

          {/* FASTA Distance Options */}
          {tab === 'fasta' && (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-muted/35 p-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="flex items-center justify-between text-xs font-medium text-foreground">
                  <span>Substitution model</span>
                  {recommendFracMinHash && (
                    <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                      Recommended: FracMinHash
                    </span>
                  )}
                </span>
                <select
                  value={model}
                  onChange={(event) => setModel(event.target.value as SubstitutionModel)}
                  className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-accent/60"
                >
                  {MODEL_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label} — {option.hint}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-medium text-foreground">Gap policy</span>
                <select
                  value={gapPolicy}
                  disabled={model === 'fracminhash'}
                  onChange={(event) => setGapPolicy(event.target.value as GapPolicy)}
                  className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground outline-none focus:ring-2 focus:ring-accent/60 disabled:opacity-50"
                >
                  {GAP_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              {recommendFracMinHash && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-800 dark:text-amber-300 sm:col-span-2">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Unaligned lengths detected — alignment-free FracMinHash is recommended.
                  </span>
                  <button
                    type="button"
                    onClick={() => setModel('fracminhash')}
                    className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-foreground transition-opacity hover:opacity-90"
                  >
                    Switch to FracMinHash
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Live defensive validation readout */}
          <div className="space-y-2" aria-live="polite">
            {tab === 'fasta' && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {fastaValidation.ok ? (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Valid FASTA
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-medium text-red-700 dark:text-red-300">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Fix errors to continue
                    </span>
                  )}
                  <span className="text-muted-foreground">
                    {fastaRecords.length} {fastaRecords.length === 1 ? 'taxon' : 'taxa'}
                    {fastaRecords.length > 0 && ` · ${fastaValidation.alphabet.toUpperCase()}`}
                    {fastaRecords.length > 0 &&
                      (fastaValidation.isAligned && fastaValidation.sequenceLength !== null
                        ? ` · Aligned (${fastaValidation.sequenceLength} sites)`
                        : ' · Unaligned')}
                  </span>
                </div>
                {fastaIssues.map((issue, idx) => (
                  <IssueRow
                    key={`${issue.code}-${idx}`}
                    severity={issue.severity}
                    message={issue.message}
                  />
                ))}
              </>
            )}

            {tab === 'phylip' && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {phylipValidation.ok ? (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Valid PHYLIP matrix
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-medium text-red-700 dark:text-red-300">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Fix errors to continue
                    </span>
                  )}
                  {phylipValidation.taxaCount !== null && (
                    <span className="text-muted-foreground">
                      {phylipValidation.taxaCount} taxa · symmetric Float64Array
                    </span>
                  )}
                </div>
                {phylipValidation.messages.map((msg, idx) => (
                  <IssueRow key={idx} severity={msg.severity} message={msg.message} />
                ))}
              </>
            )}

            {tab === 'newick' && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {newickValidation.ok ? (
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Valid Newick tree
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-medium text-red-700 dark:text-red-300">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Fix errors to continue
                    </span>
                  )}
                  {newickValidation.taxaCount !== null && newickValidation.nodeCount !== null && (
                    <span className="text-muted-foreground">
                      {newickValidation.taxaCount} taxa · {newickValidation.nodeCount} nodes
                    </span>
                  )}
                </div>
                {newickValidation.messages.map((msg, idx) => (
                  <IssueRow key={idx} severity={msg.severity} message={msg.message} />
                ))}
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/40 px-5 py-3">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="inline-flex h-8 items-center rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={handleSubmit}
            className={cn(
              'inline-flex h-8 items-center rounded-md bg-accent px-3.5 text-xs font-medium text-accent-foreground transition-opacity',
              'hover:opacity-90 disabled:pointer-events-none disabled:opacity-40',
            )}
          >
            {tab === 'fasta'
              ? 'Compute Distances & Build Tree'
              : tab === 'phylip'
                ? 'Load Distance Matrix'
                : 'Load Newick Tree'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
