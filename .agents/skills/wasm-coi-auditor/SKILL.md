---
name: wasm-coi-auditor
description: Audits Cross-Origin Isolation (COOP/COEP headers), Web Worker setup, public/wasm/ assets, and OPFS checkpointing. Use after edits to vite.config.ts, vercel.json, src/workers/, or src/core/storage/.
---

# Wasm & COI Auditor

1. Check that `vite.config.ts` and `vercel.json` both send:
   - `Cross-Origin-Opener-Policy: same-origin`
   - `Cross-Origin-Embedder-Policy: require-corp`
2. Verify no remote cross-origin `.wasm` binaries are loaded without CORP headers; optional biowasm binaries belong in `public/wasm/`.
3. Confirm workers use ES module format (`worker: { format: 'es' }`) and transfer `ArrayBuffer`s without copying.
4. When the dev/preview server is running, verify `window.crossOriginIsolated === true` and confirm OPFS `createSyncAccessHandle()` checkpoints work inside workers.
