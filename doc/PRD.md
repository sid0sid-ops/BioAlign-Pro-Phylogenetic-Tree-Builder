# BioAlign Pro — Product Requirements Document (PRD)

- **Product:** BioAlign Pro — Zero-Upload Phylogenetic Tree Builder & Precision Auditor
- **Repository:** `https://github.com/sid0sid-ops/BioAlign-Pro-Phylogenetic-Tree-Builder`
- **Live URL (Vercel Hobby):** `https://bioalign-pro-phylo-tree-builder.vercel.app`
- **License:** MIT
- **Status:** Week 1 complete (`24/24` tests passing, live COOP/COEP verified)

---

## 1. Vision & Core Goal

Build a **free, open-source, zero-upload, browser-native phylogenetic workbench** where researchers, clinicians, and students can turn raw sequences or distance matrices into **mathematically verified, publication-ready trees** in seconds — with **no server uploads, no queues, no paid save gates, and zero silent numerical or visual bugs**.

### Measurable Goals
1. **Scientific correctness first:** 100% parity (`≤ 1e-5`) with canonical reference implementations (PHYLIP `neighbor`, Studier–Keppler, UWyo Great Ape, 4-taxon rate-heterogeneity) strictly in IEEE-754 `Float64Array`.
2. **Privacy by architecture:** Sequence data never leaves the visitor's browser (HIPAA-friendly local Web Workers + OPFS + optional self-hosted biowasm).
3. **Eliminate silent bugs:** Automatically detect and surface distance saturation, UPGMA molecular-clock violations, negative NJ branch distortion, Backeljau tie-tree bias (`1e-12`), and scale-bar/reroot label drift.
4. **$0/month operating cost:** Run permanently on Vercel Hobby (static + COOP/COEP), GitHub Actions (public CI/CD), and optional Render Free Phase-2 Docker batch offload.
5. **Library-first modularity:** Delegate plumbing (state, RPC, layout, spatial indexing, camera, charts, tables, persistence, command palette) to battle-tested libraries and keep every source file focused on one clear responsibility.

---

## 2. Target Users & Jobs-to-be-Done

| Persona | Primary Job-to-be-Done | Key Pain Solved |
| :--- | :--- | :--- |
| **Computational Biologist / Bioinformatician** | Quickly compare UPGMA, WPGMA, NJ, BioNJ, and BME topologies on real alignments or unaligned FASTA sets. | Eliminates server queues (NGPhylogeny.fr) and exposes hidden numerical artifacts (negative branches, ties, clock violations). |
| **Clinical / Outbreak Researcher** | Inspect sensitive pathogen or patient-derived sequences without uploading them to a third-party server. | 100% client-side execution with offline OPFS persistence. |
| **Student / Educator** | Understand *why* UPGMA fails under rate heterogeneity or how NJ reduces a `Q`-matrix step by step. | Step-by-step agglomeration playback + interactive Precision Auditor cards. |
| **Publication Author** | Export crisp, vector-editable SVG/PNG trees with mathematically exact scale bars and shareable links. | Replaces iTOL v7 paid-tier save restrictions and avoids legacy `phylotree.js v2.6.0` scale-bar/reroot defects. |

---

## 3. Competitive Gap & Differentiators

| Platform | Gap BioAlign Pro Closes |
| :--- | :--- |
| **iTOL v7** | Viewer only; uploads to external server; free tier blocks saving views/annotations. |
| **NGPhylogeny.fr** | Server-side queue; requires uploading sequence data. |
| **Microreact** | Cloud viewer only; no sequence-to-tree inference; reported lockups on massive trees. |
| **Phylo.io** | Viewer/comparator only; D3/SVG bottlenecks on large trees. |
| **phylotree.js v2.6.0** | Documented scale-bar mismatch (80% scale) and rerooting leaves bootstrap labels on wrong branches. |
| **ViralWasm / Clockor2 / Delphy** | Specialized single-purpose browser tools rather than a unified inference + comparison + precision-audit workbench. |

### Five Core Differentiators
1. **Algorithmic Microscope & Synchronized Tanglegram Diff** — run UPGMA, WPGMA, NJ, BioNJ, and BME+BNNI concurrently; compare any two trees with Day's `O(n)` Robinson–Foulds (RF), normalized RF, and Kuhner–Felsenstein (KF) branch score; step-by-step `Q`-matrix playback for `n ≤ 60`.
2. **Dual-Path Sequence Pipeline** — alignment-free **FracMinHash** (with Peafowl-inspired max-entropy odd `k ∈ [9..31]`) for instant unaligned FASTA trees, plus optional lazy-loaded **biowasm MSA** (`muscle`/`kalign`) for substitution models.
3. **Built-In Precision Auditor ("No Silent Bugs" Drawer)** — 4-point additivity residual, ultrametricity & *Clockor2*-style root-to-tip `R²` regression, Backeljau `1e-12` tie-sensitivity counter, and live negative-branch toggle (**Raw** / **Clamp-to-Zero** / **Kuhner–Felsenstein**).
4. **Parallel Worker Bootstrapping with TBE** — Felsenstein Bootstrap + Transfer Bootstrap Expectation (TBE) with mandatory taxon-order jumbling and OPFS checkpoints.
5. **Zero-Server Workspaces & Interoperability** — OPFS binary checkpoints + IndexedDB metadata + `lz-string` / `CompressionStream` URL-hash sharing; lossless Newick, NEXUS, PhyloXML, Auspice v2 JSON, and calibrated SVG/PNG export.

---

## 4. Functional Requirements

### 4.1 Input & Defensive Validation
- Accept pasted or uploaded **FASTA**, **PHYLIP** (square or lower-triangular), **Newick**, **NEXUS**, **PhyloXML**, and **Auspice v2 JSON**.
- Bundle the **4 Golden Reference Matrices** as one-click built-in presets.
- Reject or warn explicitly on: empty input, `< 3` taxa, duplicate IDs, empty/short sequences, protein alphabet pasted in nucleotide mode, and unaligned length mismatches.
- Expose **pairwise-deletion** vs **complete-deletion** gap policies.

### 4.2 Distance Estimation (`Float64Array`)
- Aligned nucleotide models: **`p`-distance**, **JC69**, **K2P / K80**, **TN93**.
- Alignment-free: **FracMinHash** canonical `k`-mer sketching + **Mash mutation distance** + Peafowl max-entropy odd `k` selector.
- **No silent `NaN`/`Infinity`:** Whenever any logarithm argument `≤ 0`, record the exact saturated taxon pair, block clustering, and prompt the user for a fallback choice.
- Verify exact algebraic collapse of JC69 and K2P inside TN93 within IEEE-754 double epsilon (`≤ 1e-15`).

### 4.3 Clustering & Refinement (`Float64Array`)
- Separate **UPGMA** (leaf-count weighted Lance–Williams) and **WPGMA** (equal-weight McQuitty).
- Canonical **Neighbor-Joining** (Saitou & Nei 1987; Studier & Keppler 1988) with optional RapidNJ upper-bound pruning for `n > 500`.
- **BioNJ** (Gascuel 1997) with companion variance matrix and clamped `λ ∈ [0, 1]`.
- Negative-branch modes: **Raw**, **Clamp-to-Zero**, and **Kuhner–Felsenstein (1994)** sibling reduction (`b_j += b_i`, preserving `b_i + b_j`).
- Week 3/4 frontier: **BME + BNNI/BSPR** refinement and **Felsenstein + TBE** bootstrap with taxon-order jumbling.

### 4.4 Visualization, Interaction & Export
- Single pure-TS layout kernel (`d3-hierarchy` + `d3-scale`) emitting flat `Float64Array` coordinates for **rectangular phylogram**, **cladogram**, and **radial/circular** views (plus unrooted equal-daylight in Week 2+).
- **`flatbush`** 2D spatial index for microsecond pointer hit-testing across thousands of nodes.
- **PixiJS v8 (WebGL2 default)** + **`pixi-viewport`** camera (wheel zoom-to-cursor, pinch, inertia).
- **Deterministic WYSIWYG SVG exporter** reading the exact same `TreeLayout` with a mathematically exact scale bar (`error < 0.01px`).
- **`cmdk`** command palette (`Cmd+K` / `Ctrl+K`) for reroot, ladderize, collapse, mode toggles, and export actions.
- Interactive midpoint/outgroup rerooting that **preserves bootstrap/TBE labels on exact bipartitions**.
- Undo/redo time-travel via **`zundo`** on collapsing, rerooting, and editing actions.

---

## 5. Non-Functional Requirements

| Category | Requirement |
| :--- | :--- |
| **Numerical Precision** | `Float64Array` exclusively for matrices, `Q`-matrix reductions, variances, branch lengths, and coordinates. Never `Float32Array` or GPU `f32` for clustering. |
| **Privacy & Security** | Zero sequence uploads by default. Self-hosted `.wasm` binaries inside `public/wasm/`. Zod validation on all untrusted imports. |
| **Cross-Origin Isolation** | `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` in `vite.config.ts` and `vercel.json`. |
| **Theme & Accessibility** | Automatic **system dark/light mode** (`prefers-color-scheme`) via CSS semantic tokens; keyboard-accessible controls & `cmdk` palette. |
| **Browser Support** | WebGL2 default (97%+ global browser support); modern Chromium, Firefox, Safari. |
| **Performance** | Non-blocking UI: heavy parsing, distance math, clustering, and bootstrapping run inside Web Workers (`comlink` / `workerpool`). |
| **Hosting Cost** | `$0/month` on Vercel Hobby (`*.vercel.app`) + GitHub Actions public repo CI. |

---

## 6. Modular Architecture & State Split

### State Split by Responsibility (No Giant Store)
| Responsibility | Library | Module |
| :--- | :--- | :--- |
| Server / async caching | **TanStack Query** | `src/store/queryClient.ts` |
| Pipeline workflow orchestration | **XState v5** + `@statelyai/inspect` | `src/store/pipelineMachine.ts`, `src/store/inspector.ts` |
| Coarse UI preferences + undo/redo | **Zustand** + **`zundo`** | `src/store/usePhyloStore.ts` |
| High-frequency hover / selection | **Jotai** atoms | `src/store/usePhyloStore.ts` |
| Bookmarkable / shareable URL state | **nuqs** | `src/store/urlState.ts` |

### Directory & Module Boundaries
Every file owns one cohesive responsibility and stays pure where possible:

```text
src/
├── app/                     # App shell, providers, system dark/light theme tokens
├── components/ui/           # shadcn/ui reusable primitives (cmdk, drawer, table, tabs)
├── core/
│   ├── phylo/               # PURE TypeScript (zero DOM/React/Float32Array)
│   │   ├── types.ts         # Shared immutable data structures & error codes
│   │   ├── parsers/         # fasta.ts, phylip.ts, newick.ts (PhyloJS wrapper)
│   │   ├── distances/       # substitution.ts (p, JC69, K2P, TN93), fracminhash.ts
│   │   ├── clustering/      # upgma.ts (UPGMA/WPGMA), nj.ts (NJ/BioNJ/KF reduction)
│   │   ├── metrics/         # audit.ts (4-pt, ultrametric, RF/nRF/KF, PrecisionAudit)
│   │   ├── layout/          # treeLayout.ts (d3-hierarchy + d3-scale + flatbush)
│   │   └── index.ts         # Public barrel export
│   ├── renderer/            # svgExporter.ts (calibrated SVG) + PixiJS v8 viewport (Week 2)
│   └── storage/             # persistence.ts (opfs-tools + idb-keyval + lz-string)
├── data/                    # goldenDatasets.ts (4 verified benchmark matrices)
├── lib/                     # utils.ts (cn helper)
├── store/                   # Split state modules (Query, XState, Zustand+zundo, Jotai, nuqs)
└── workers/                 # phylo.worker.ts (Comlink RPC) + workerpool bootstrap (Week 3)
```

---

## 7. Roadmap & Release Gates

| Phase | Scope | Release Gate | Status |
| :--- | :--- | :--- | :--- |
| **Week 1** | Exact `Float64Array` math core, parsers, XState v5 + Comlink worker, split state, `d3`+`flatbush` layout, calibrated SVG exporter, system dark/light tokens, CI, Vercel Hobby live deploy. | `24/24` Vitest tests pass (4 Golden Benchmarks `≤ 1e-5`), CI green, live `COOP`/`COEP` headers verified. | **Done** (`9ae3182`) |
| **Week 2** | Modular PixiJS v8 + `pixi-viewport` canvas, interactive rerooting & clade collapsing, `cmdk` command palette, `@tanstack/react-table` distance/audit tables, Precision Auditor drawer. | `/phylo-canvas-qa` confirms calibrated scale bar, preserved bootstrap labels after reroot, clean dark/light rendering. | Next |
| **Week 3** | Synchronized Tanglegram Diff (RF/nRF/KF), step-by-step `Q`-matrix playback (`n ≤ 60`), `workerpool` jumbled Felsenstein + **TBE** bootstrap, unrooted equal-daylight layout. | Playwright E2E: 500 unaligned FASTA → FracMinHash → BioNJ + 100 TBE replicates off-main-thread. | Planned |
| **Week 4** | Self-hosted biowasm MSA (`public/wasm/`), BME+BNNI toggle, *Clockor2* root-to-tip `R²` (`Recharts`), NEXUS/PhyloXML/Auspice v2 JSON export (`Zod`), offline OPFS reload test. | Offline OPFS reload passes; Auspice v2 JSON validates; zero console errors. | Planned |

---

## 8. Non-Goals (Out of Scope)
- Cloud user accounts, paid tiers, or server-side storage of user sequence files.
- Running phylogenetic clustering or distance reductions in `Float32Array` or WebGPU `f32` shaders.
- Replacing the core frontend host with Render Free (reserved strictly for optional Phase-2 Docker batch offload).
