---
name: phylo-math-verifier
description: Verifies numerical accuracy of phylogenetic algorithms under src/core/phylo/ against the 4 Golden Reference Benchmarks (Studier-Keppler, PHYLIP 7-Mammal, Great Ape negative-branch handling, and 4-taxon UPGMA vs NJ). Use after any change to src/core/phylo/.
---

# Phylo Math Verifier

1. Run `npm run typecheck` and `npm test`.
2. Confirm all 4 Golden Reference Benchmarks pass in Vitest:
   - **Studier–Keppler 5-Taxon Additive Matrix**: canonical NJ and BioNJ produce identical output `(d:2.00000,e:1.00000,(c:4.00000,(a:2.00000,b:3.00000):3.00000):2.00000);`.
   - **PHYLIP 7-Mammal Reference Matrix**: exact 5-decimal parity (`<= 1e-5`) against Felsenstein's PHYLIP `neighbor` C implementation.
   - **UWyo Great Ape JC69 mtDNA Matrix**: Raw `(Human:0.01575,Chimp:-0.00075)`, Clamp `(Human:0.01575,Chimp:0.00000)`, Kuhner–Felsenstein `(Human:0.01500,Chimp:0.00000)`.
   - **4-Taxon Rate-Heterogeneity Matrix**: UPGMA fails clock test as expected; NJ recovers exact additive tree `(C:1.00000,D:10.00000,(A:1.00000,B:10.00000):2.00000);`.
3. Report a concise pass/fail summary table with max absolute error.
