import { QueryClient } from '@tanstack/react-query';

/**
 * Shared TanStack Query client for async / server state:
 *  - NCBI GenBank accession fetches (/api/ncbi-fetch)
 *  - Optional Render Phase-2 batch offload jobs
 *  - Cached heavy worker computations
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      gcTime: 30 * 60 * 1000,
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});
