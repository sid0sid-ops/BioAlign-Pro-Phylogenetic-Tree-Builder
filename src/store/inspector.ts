/**
 * Dev-only `@statelyai/inspect` connector for visualizing XState v5 pipeline transitions live.
 */
export async function getDevInspector() {
  if (!import.meta.env.DEV) return undefined;
  const { createBrowserInspector } = await import('@statelyai/inspect');
  return createBrowserInspector();
}
