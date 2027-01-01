import '../run-tmp'
import '../fix-electron-tracing'

import { defineConfig } from '@playwright/test'

/**
 * The run-by-hand lane: specs a person drives, not a CI job.
 *
 * A spec here either parks so a window can be interacted with (`test.setTimeout(0)` plus a
 * promise that never resolves), or deliberately attaches to the live profile and the running
 * daily gateway. Neither may live in `e2e/core`: the required Desktop core CI job runs every
 * `*.spec.ts` there (`scripts/ci/playwright_shards.py` globs the directory), so a spec that
 * never returns hangs that job until its own timeout — and a spec pointed at the real home
 * would touch a user's install from CI.
 *
 * Run one by naming it:
 *   HERMES_E2E_PYTHON=... pnpm exec playwright test -c e2e/manual/playwright.config.ts \
 *     e2e/manual/group-chat-live-window.spec.ts
 * Close the window (or Ctrl-C the runner) to end it.
 */
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  // No test timeout: a parked spec is the point, not a hang to be reported.
  timeout: 0,
  expect: { timeout: 60_000 },
  retries: 0,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  outputDir: '../../test-results/manual',
  use: {
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure'
  }
})
