import type { Environment } from 'vitest/runtime';

/** Compiles runes for the browser. The server build never updates a `$derived` after its first read. */
export default {
  name: 'svelte-client',
  viteEnvironment: 'client',
  setup: () => ({ teardown() {} }),
} satisfies Environment;
