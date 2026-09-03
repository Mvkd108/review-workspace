import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    /**
     * The host's suites create real Git repositories, SQLite databases, and HTTP
     * servers, and their cleanup retries `rm` against Windows file locks that
     * linger briefly after a database closes. Under a full monorepo run, with
     * the conductor and web suites executing alongside, that cleanup can exceed
     * the ten-second default and fail a test that has already passed.
     *
     * The timeout is raised rather than the retries removed: the retries are
     * what make cleanup correct on Windows, and a slow teardown is not a defect
     * worth failing a suite over.
     */
    hookTimeout: 30_000,
    testTimeout: 30_000,
  },
});
