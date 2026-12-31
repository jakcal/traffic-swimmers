import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  // Each driving simulation covers hours of play and takes a few seconds.
  test: { testTimeout: 60_000, maxWorkers: 4 },
});
