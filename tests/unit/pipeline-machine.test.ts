import { createActor, waitFor } from 'xstate';
import { describe, expect, it } from 'vitest';
import { createPhyloPipelineMachine } from '../../src/store/pipelineMachine.ts';
import { buildNJ, toNewick, auditTreePrecision } from '../../src/core/phylo/index.ts';
import { GREAT_APE_5_PRIMATE } from '../../src/data/goldenDatasets.ts';

describe('XState v5 phylogenetic pipeline machine', () => {
  it('transitions idle -> computing -> ready and handles SET_NEGATIVE_MODE & RESET', async () => {
    const machine = createPhyloPipelineMachine({
      runMatrix: async ({ matrix, methods, negativeBranchMode }) => {
        const tree = buildNJ(matrix, negativeBranchMode);
        return {
          matrix,
          trees: Object.fromEntries(methods.map((m) => [m, tree])),
          newicks: Object.fromEntries(methods.map((m) => [m, toNewick(tree, 5)])),
          audits: Object.fromEntries(
            methods.map((m) => [m, auditTreePrecision(tree, matrix, 0)]),
          ),
        };
      },
    });

    const actor = createActor(machine).start();
    expect(actor.getSnapshot().value).toBe('idle');

    actor.send({
      type: 'RUN_MATRIX',
      matrix: GREAT_APE_5_PRIMATE,
      methods: ['nj'],
      negativeBranchMode: 'raw',
    });

    const readyRaw = await waitFor(actor, (s) => s.matches('ready'));
    expect(readyRaw.context.trees.nj?.negativeBranchCount).toBeGreaterThanOrEqual(1);

    actor.send({ type: 'SET_NEGATIVE_MODE', negativeBranchMode: 'kuhner-felsenstein' });
    const readyKf = await waitFor(
      actor,
      (s) => s.matches('ready') && s.context.negativeBranchMode === 'kuhner-felsenstein',
    );
    expect(readyKf.context.trees.nj?.negativeBranchCount).toBe(0);

    actor.send({ type: 'SET_ACTIVE_METHOD', method: 'bionj' });
    expect(actor.getSnapshot().context.activeMethod).toBe('bionj');

    actor.send({ type: 'RESET' });
    expect(actor.getSnapshot().value).toBe('idle');
    actor.stop();
  });

  it('transitions to saturated state when saturatedPairs are returned', async () => {
    const machine = createPhyloPipelineMachine({
      runMatrix: async ({ matrix }) => ({
        matrix,
        distanceResult: {
          matrix,
          model: 'jc69',
          gapPolicy: 'pairwise-deletion',
          saturatedPairs: [
            {
              taxonA: 'A',
              taxonB: 'B',
              indexA: 0,
              indexB: 1,
              model: 'jc69',
              reason: 'p >= 0.75',
              pDistance: 0.85,
            },
          ],
          nearTieCount: 0,
        },
        trees: {},
        newicks: {},
        audits: {},
      }),
    });

    const actor = createActor(machine).start();
    actor.send({ type: 'RUN_MATRIX', matrix: GREAT_APE_5_PRIMATE });
    const sat = await waitFor(actor, (s) => s.matches('saturated'));
    expect(sat.context.saturatedPairs).toHaveLength(1);
    actor.stop();
  });

  it('transitions to error state when worker actor throws', async () => {
    const machine = createPhyloPipelineMachine({
      runMatrix: async () => {
        throw new Error('Worker crashed');
      },
    });

    const actor = createActor(machine).start();
    actor.send({ type: 'RUN_MATRIX', matrix: GREAT_APE_5_PRIMATE });
    const err = await waitFor(actor, (s) => s.matches('error'));
    expect(err.context.error).toBe('Worker crashed');
    actor.stop();
  });
});
