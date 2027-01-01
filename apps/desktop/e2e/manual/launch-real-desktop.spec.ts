import { expect, test } from '@playwright/test'

import { launchCoreApp, waitForInteractive } from '../core/harness'

const REPO_ROOT = 'C:/Users/lord_/Documents/Codex/HermesAgent-group-chat-milestone'
const REAL_HOME = 'C:\\Users\\lord_'
const REAL_HERMES_HOME = 'C:\\Users\\lord_\\AppData\\Local\\hermes'
const BACKEND_PYTHON = 'C:/Users/lord_/AppData/Local/hermes/profiles/the-coder/cache/scratch/group-chat-test-env2/Scripts/python.exe'

// Launch the source-built (fixed) Desktop against the REAL Hermes home, so existing chats/agents
// are served by the running daily gateway. Not a CI journey: it parks with the window open.
test('source-built Desktop on the real profile', async () => {
  test.setTimeout(0)

  // The runner's env minus the HERMES_* knobs (which would repoint or isolate the app), keeping
  // PATH and the rest of the Windows environment.
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (!value || /^_?HERMES_/.test(key) || key === 'VIRTUAL_ENV') {continue}
    env[key] = value
  }
  Object.assign(env, {
    HOME: REAL_HOME,
    USERPROFILE: REAL_HOME,
    HERMES_HOME: REAL_HERMES_HOME,
    // Run the backend from THIS checkout (the fix lives in gateway/), not the app's bundled payload.
    HERMES_DESKTOP_HERMES_ROOT: REPO_ROOT,
    HERMES_DESKTOP_PYTHON: BACKEND_PYTHON,
    HERMES_DESKTOP_SKIP_QUIT_CONFIRM: '1',
    HERMES_DESKTOP_SKIP_PROTOCOL_REGISTRATION: '1',
    HERMES_DESKTOP_CDP_PORT: 'off',
    GIT_NO_LAZY_FETCH: '1'
  })

  const { app, page } = await launchCoreApp(env)
  await waitForInteractive(app, page)

  await expect(page.getByRole('button', { name: 'New group chat', exact: true }))
    .toBeVisible({ timeout: 120_000 })
  const shot = process.env.HERMES_LIVE_SCREENSHOT
  if (shot) { await page.screenshot({ path: shot }) }
  const sessions = await page.evaluate(() => document.body.innerText.match(/\d+\s+chats?/i)?.[0] ?? '')
  console.log(`SOURCE DESKTOP OPEN — home ${REAL_HERMES_HOME} sessions~=${sessions}`)
  await new Promise(() => {})
})
