import * as fs from 'node:fs'
import * as path from 'node:path'

import { expect, test } from '@playwright/test'

import {
  coreAppEnv,
  createCoreSandbox,
  launchCoreApp,
  waitForInteractive,
  writeProviderHome
} from '../core/harness'
import { startScriptedProvider } from '../core/provider'
import { DISCOVERY_SPLASHES_SEEN, seedUiPreferences } from '../ui-preferences-seed'

// A long-lived, interactive copy of the isolated group-chat room, left open for a person to poke
// at. It is a disposable sandbox (its own HOME/HERMES_HOME, its own gateway): nothing here touches
// the daily gateway or the personal install. Not a CI journey.
//
// Two modes:
//  - default: a scripted provider, so bot replies are canned and no model is called.
//  - real: set HERMES_LIVE_MODEL (e.g. deepseek/deepseek-v4.1-flash) and HERMES_LIVE_KEY_FILE (a
//    .env path holding OPENROUTER_API_KEY); the room then runs real models, so the seated agents
//    actually answer one another. Real mode makes billable provider calls.
const REAL_MODEL = process.env.HERMES_LIVE_MODEL?.trim() || ''
const KEY_FILE = process.env.HERMES_LIVE_KEY_FILE?.trim() || ''

function realProviderConfig(model: string): string {
  return `model:
  default: ${model}
  provider: live
providers:
  live:
    api: https://openrouter.ai/api/v1
    name: OpenRouter
    api_mode: chat_completions
    key_env: OPENROUTER_API_KEY
    models:
      ${model}:
        context_length: 64000
auxiliary:
  title_generation:
    enabled: false
approvals:
  mode: "off"
tools:
  tool_search:
    defer: []
`
}

function writeRealHome(home: string, model: string): void {
  const source = fs.readFileSync(KEY_FILE, 'utf8')
  const line = source.split(/\r?\n/).find(row => row.startsWith('OPENROUTER_API_KEY='))
  const key = line?.slice('OPENROUTER_API_KEY='.length).trim()
  expect(key, `OPENROUTER_API_KEY found in ${KEY_FILE}`).toBeTruthy()
  fs.mkdirSync(home, { recursive: true })
  fs.writeFileSync(path.join(home, 'config.yaml'), realProviderConfig(model))
  fs.writeFileSync(path.join(home, '.env'), `OPENROUTER_API_KEY=${key}\n`)
  seedUiPreferences(home, DISCOVERY_SPLASHES_SEEN, { overwrite: false })
}

test('live group chat window left open for interaction', async () => {
  test.setTimeout(0)
  const real = Boolean(REAL_MODEL)
  const provider = real ? null : await startScriptedProvider()
  const sandbox = createCoreSandbox('group-live')
  const writeHome = (home: string) => real ? writeRealHome(home, REAL_MODEL)
    : writeProviderHome(home, provider!.url)
  writeHome(sandbox.hermesHome)
  writeHome(path.join(sandbox.hermesHome, 'profiles', 'programmer'))
  writeHome(path.join(sandbox.hermesHome, 'profiles', 'reviewer'))
  if (!real) {
    for (const home of [sandbox.hermesHome, path.join(sandbox.hermesHome, 'profiles', 'programmer'),
      path.join(sandbox.hermesHome, 'profiles', 'reviewer')]) {
      fs.appendFileSync(path.join(home, 'config.yaml'), '\ntools:\n  tool_search:\n    defer: []\n')
    }
  }
  const { app, page } = await launchCoreApp(coreAppEnv(sandbox, {
    HERMES_INSTALL_STATE_DIR: path.join(sandbox.root, 'install-state'),
    HERMES_DISABLE_LAZY_INSTALLS: '1',
    HERMES_DATA_DIR_SUFFIX: `-live-${path.basename(sandbox.root).split('-').at(-1)}`,
    HERMES_GATEWAY_LOCK_DIR: path.join(sandbox.root, 'gateway-locks')
  }))

  await waitForInteractive(app, page)
  await expect(page.locator('html')).toHaveAttribute('data-hermes-mode', 'dark')
  await expect(page.getByRole('button', { name: 'New group chat', exact: true }))
    .toBeVisible({ timeout: 120_000 })

  await page.getByRole('button', { name: 'New group chat', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: /new group chat/i })
  await expect(dialog.getByText('Programmer', { exact: true })).toBeVisible({ timeout: 60_000 })
  for (const member of ['Programmer', 'Reviewer']) {
    await dialog.getByText(member, { exact: true }).locator('xpath=ancestor::label').getByRole('checkbox').click()
  }
  await dialog.getByRole('textbox', { name: 'Group name' }).fill(real ? 'Live room (real model)' : 'Live room')
  await dialog.getByRole('button', { name: 'Create group (2)' }).click()
  await expect(dialog).toBeHidden({ timeout: 20_000 })

  const composer = page.getByRole('textbox', { name: 'Group message', exact: true }).filter({ visible: true })
  await expect(composer).toBeVisible()
  const marker = `U1-liverm${Math.random().toString(36).slice(2, 6)}`
  if (provider) {
    provider.script(marker, [{ text: [`Reply-${marker}: `, 'the room is alive'] }])
  }
  // No handle: the room addresses everyone, so both seated agents take the first round and may pull
  // each other into the next one on a real model.
  await composer.fill(real
    ? `Kick off: agree in two short lines on a single number between 1 and 10 that you both pick.`
    : `${marker} @programmer say the room is alive`)
  await composer.press('Enter')

  if (real) {
    // Prove the room is genuinely running a model: the transcript grows past the single user line
    // once a seated agent's real reply lands (its own model call, not one of ours).
    const log = page.getByRole('log')
    const base = (await log.innerText().catch(() => '')).length
    await expect.poll(
      async () => (await log.innerText().catch(() => '')).length,
      { timeout: 150_000, message: 'a seated agent produced a real model reply' }
    ).toBeGreaterThan(base + 40)
    const shot = process.env.HERMES_E2E_GROUP_SCREENSHOT
    if (shot) { await page.screenshot({ path: shot }) }
  }

  console.log(`LIVE GROUP CHAT WINDOW OPEN${real ? ` (real model ${REAL_MODEL})` : ' (scripted)'} — sandbox ${sandbox.root}`)
  await new Promise(() => {})
})
