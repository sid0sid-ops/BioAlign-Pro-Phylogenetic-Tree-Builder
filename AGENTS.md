# AGENTS.md — BioAlign Pro Phylogenetic Tree Builder

Always-on engineering invariants for this repository:

## Numerical Precision Guardrails
- Use **`Float64Array`** for all distance matrices, Q-matrix reductions, variance matrices (BioNJ), branch lengths, and tree coordinates. Never use `Float32Array` or GPU `f32` shaders for phylogenetic clustering.
- Never silently emit `NaN` or `Infinity` when substitution models (JC69, K2P, TN93) saturate. Flag the saturated taxon pair explicitly and require a fallback choice.
- Implement **Kuhner–Felsenstein (1994) sibling reduction** with the correct sign: when clamping negative NJ branch `b_i < 0` to `0`, add the signed negative value to sibling `b_j` (`b_j += b_i`, reducing its length by `|b_i|`) so `b_i + b_j` is preserved. Expose **Raw**, **Clamp-to-Zero**, and **Kuhner–Felsenstein** as user modes.
- Detect near-ties in distance / Q-matrices within `1e-12` (Backeljau tie-sensitivity warning) and apply taxon-order jumbling on every bootstrap replicate.
- Maintain separate **UPGMA** (leaf-count weighted) and **WPGMA** (equal-weight McQuitty) Lance–Williams updates.

## Architecture & Platform
- Zero-upload browser execution: heavy parsing, distance math, clustering, and bootstrapping run inside Web Workers (`src/workers/`) using transferable `ArrayBuffer`s / `SharedArrayBuffer`.
- Keep COOP (`same-origin`) and COEP (`require-corp`) headers configured in `vite.config.ts` and `vercel.json`. Self-host optional biowasm `.wasm` binaries inside `public/wasm/`.
- Split state by responsibility (never one giant store):
  - **TanStack Query** (`src/store/queryClient.ts`): async/server state (NCBI fetches, Render offload jobs, cached worker runs)
  - **XState v5** (`src/store/pipelineMachine.ts`): explicit workflow/pipeline orchestration & parallel worker actors
  - **Zustand** (`src/store/usePhyloStore.ts`): coarse global UI preferences
  - **Jotai atoms** (`src/store/usePhyloStore.ts`): fine-grained high-frequency hover/selection updates across 50k+ tree nodes
  - **nuqs** (`src/store/urlState.ts`): bookmarkable/shareable URL query-param state (`method`, `compare`, `negMode`, `model`, `tab`)
- Keep `src/core/phylo/` pure TypeScript with zero DOM/React imports.

## Verification
- Run `npm run typecheck` after TypeScript edits.
- Run `npm test` after any change under `src/core/phylo/`.
