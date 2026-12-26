---
name: phylo-canvas-qa
description: Visually and mathematically audits the PixiJS v8 tree viewport, layout kernels, rerooting behavior, and deterministic SVG exporter. Use after edits to src/core/renderer/, src/core/phylo/layout/, or tree UI components.
---

# Phylo Canvas QA

1. Start or connect to the local Vite dev server (`npm run dev`).
2. Verify scale-bar pixel calibration matches the tree coordinate scale exactly (no 80% scale-bar drift like legacy phylotree.js v2.6.0).
3. Verify bootstrap/TBE support labels remain attached to the exact same bipartitions after midpoint and outgroup rerooting.
4. Export SVG and validate it is well-formed XML with crisp text, accurate scale bar, and no overlapping labels on test datasets.
