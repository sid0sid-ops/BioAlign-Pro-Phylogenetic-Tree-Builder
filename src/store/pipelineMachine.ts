import { assign, fromPromise, setup } from 'xstate';
import type {
  ClusteringMethod,
  DistanceMatrix,
  GapPolicy,
  NegativeBranchMode,
  PhyloTree,
  PrecisionAudit,
  SaturatedPair,
  SubstitutionModel,
} from '../core/phylo/types.ts';
import type { PipelineOutput } from '../workers/phylo.worker.ts';

export interface PhyloPipelineContext {
  model: SubstitutionModel;
  gapPolicy: GapPolicy;
  activeMethod: ClusteringMethod;
  methods: ClusteringMethod[];
  negativeBranchMode: NegativeBranchMode;
  matrix: DistanceMatrix | null;
  trees: Partial<Record<ClusteringMethod, PhyloTree>>;
  newicks: Partial<Record<ClusteringMethod, string>>;
  audits: Partial<Record<ClusteringMethod, PrecisionAudit>>;
  saturatedPairs: SaturatedPair[];
  optimalK: number | null;
  error: string | null;
}

export type PhyloPipelineEvent =
  | {
      type: 'RUN_MATRIX';
      matrix: DistanceMatrix;
      methods?: ClusteringMethod[];
      negativeBranchMode?: NegativeBranchMode;
    }
  | {
      type: 'SET_NEGATIVE_MODE';
      negativeBranchMode: NegativeBranchMode;
    }
  | {
      type: 'SET_ACTIVE_METHOD';
      method: ClusteringMethod;
    }
  | {
      type: 'RESET';
    };

export interface PipelineActors {
  runMatrix: (input: {
    matrix: DistanceMatrix;
    methods: ClusteringMethod[];
    negativeBranchMode: NegativeBranchMode;
  }) => Promise<PipelineOutput>;
}

/**
 * Creates the XState v5 workflow machine orchestrating the phylogenetic pipeline:
 *   idle -> computing -> ready | saturated | error
 * Supports live negative-branch mode switching and cancellation/reset.
 */
export function createPhyloPipelineMachine(actors: PipelineActors) {
  return setup({
    types: {
      context: {} as PhyloPipelineContext,
      events: {} as PhyloPipelineEvent,
    },
    actors: {
      runMatrixActor: fromPromise<
        PipelineOutput,
        {
          matrix: DistanceMatrix;
          methods: ClusteringMethod[];
          negativeBranchMode: NegativeBranchMode;
        }
      >(({ input }) => actors.runMatrix(input)),
    },
  }).createMachine({
    id: 'phyloPipeline',
    initial: 'idle',
    context: {
      model: 'jc69',
      gapPolicy: 'pairwise-deletion',
      activeMethod: 'nj',
      methods: ['upgma', 'wpgma', 'nj', 'bionj'],
      negativeBranchMode: 'kuhner-felsenstein',
      matrix: null,
      trees: {},
      newicks: {},
      audits: {},
      saturatedPairs: [],
      optimalK: null,
      error: null,
    },
    states: {
      idle: {
        on: {
          RUN_MATRIX: {
            target: 'computing',
            actions: assign({
              matrix: ({ event }) => event.matrix,
              methods: ({ event, context }) => event.methods ?? context.methods,
              negativeBranchMode: ({ event, context }) =>
                event.negativeBranchMode ?? context.negativeBranchMode,
              error: () => null,
              saturatedPairs: () => [],
            }),
          },
        },
      },
      computing: {
        invoke: {
          src: 'runMatrixActor',
          input: ({ context }) => ({
            matrix: context.matrix!,
            methods: context.methods,
            negativeBranchMode: context.negativeBranchMode,
          }),
          onDone: [
            {
              guard: ({ event }) => (event.output.distanceResult?.saturatedPairs.length ?? 0) > 0,
              target: 'saturated',
              actions: assign({
                matrix: ({ event }) => event.output.matrix,
                saturatedPairs: ({ event }) => event.output.distanceResult?.saturatedPairs ?? [],
                trees: () => ({}),
                newicks: () => ({}),
                audits: () => ({}),
              }),
            },
            {
              target: 'ready',
              actions: assign({
                matrix: ({ event }) => event.output.matrix,
                trees: ({ event }) => event.output.trees,
                newicks: ({ event }) => event.output.newicks,
                audits: ({ event }) => event.output.audits,
                optimalK: ({ event }) => event.output.optimalK ?? null,
                saturatedPairs: () => [],
                error: () => null,
              }),
            },
          ],
          onError: {
            target: 'error',
            actions: assign({
              error: ({ event }) =>
                event.error instanceof Error ? event.error.message : String(event.error),
            }),
          },
        },
        on: {
          RESET: {
            target: 'idle',
            actions: assign({
              matrix: () => null,
              trees: () => ({}),
              newicks: () => ({}),
              audits: () => ({}),
              saturatedPairs: () => [],
              error: () => null,
            }),
          },
        },
      },
      ready: {
        on: {
          RUN_MATRIX: {
            target: 'computing',
            actions: assign({
              matrix: ({ event }) => event.matrix,
              methods: ({ event, context }) => event.methods ?? context.methods,
              negativeBranchMode: ({ event, context }) =>
                event.negativeBranchMode ?? context.negativeBranchMode,
              error: () => null,
            }),
          },
          SET_ACTIVE_METHOD: {
            actions: assign({
              activeMethod: ({ event }) => event.method,
            }),
          },
          SET_NEGATIVE_MODE: {
            target: 'computing',
            guard: ({ context }) => context.matrix !== null,
            actions: assign({
              negativeBranchMode: ({ event }) => event.negativeBranchMode,
            }),
          },
          RESET: {
            target: 'idle',
            actions: assign({
              matrix: () => null,
              trees: () => ({}),
              newicks: () => ({}),
              audits: () => ({}),
              saturatedPairs: () => [],
              error: () => null,
            }),
          },
        },
      },
      saturated: {
        on: {
          RUN_MATRIX: {
            target: 'computing',
            actions: assign({
              matrix: ({ event }) => event.matrix,
              methods: ({ event, context }) => event.methods ?? context.methods,
              negativeBranchMode: ({ event, context }) =>
                event.negativeBranchMode ?? context.negativeBranchMode,
              error: () => null,
              saturatedPairs: () => [],
            }),
          },
          RESET: {
            target: 'idle',
            actions: assign({
              matrix: () => null,
              saturatedPairs: () => [],
            }),
          },
        },
      },
      error: {
        on: {
          RUN_MATRIX: {
            target: 'computing',
            actions: assign({
              matrix: ({ event }) => event.matrix,
              methods: ({ event, context }) => event.methods ?? context.methods,
              negativeBranchMode: ({ event, context }) =>
                event.negativeBranchMode ?? context.negativeBranchMode,
              error: () => null,
              saturatedPairs: () => [],
            }),
          },
          RESET: {
            target: 'idle',
            actions: assign({ error: () => null }),
          },
        },
      },
    },
  });
}
