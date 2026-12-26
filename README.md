# BioAlign Pro — Phylogenetic Tree Builder

Zero-upload, client-side phylogenetic tree studio built with **Vite**, **React 19**, **strict TypeScript**, **Tailwind CSS v4**, **Zustand + Jotai**, **PixiJS v8 (WebGL2)**, and **IEEE-754 `Float64Array` compute kernels** running in Web Workers.

## Architecture
See [`doc/TypeScript Phylogenetic Tree Builder Architecture.md`](doc/TypeScript%20Phylogenetic%20Tree%20Builder%20Architecture.md) for the full 2026 architecture blueprint, algorithmic core (JC69, K2P, TN93, FracMinHash, UPGMA, WPGMA, NJ, BioNJ, BME+BNNI, TBE bootstrap), and $0 deployment plan.

## Scripts
- `npm run dev` — Start Vite dev server (with COOP/COEP headers)
- `npm run typecheck` — Run strict TypeScript check (`tsc --noEmit`)
- `npm test` — Run Vitest unit & golden reference tests
- `npm run build` — Typecheck and build for production
- `npm run test:e2e` — Run Playwright end-to-end tests

## Project Skills (`.agents/skills/`)
- `/phylo-math-verifier` — Golden reference matrix verification
- `/wasm-coi-auditor` — COOP/COEP, Worker, Wasm, and OPFS audit
- `/phylo-canvas-qa` — Scale-bar calibration, reroot label attachment, and SVG export QA

## License
MIT
