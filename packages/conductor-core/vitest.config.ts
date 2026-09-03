import { defineConfig } from 'vitest/config';

// Tests stay scoped to src so a build step cannot surface compiled copies of
// the tests into the run, which would execute every suite twice.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
});
