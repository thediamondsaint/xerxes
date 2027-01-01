import * as fs from 'node:fs'
import * as path from 'node:path'

import { expect, test } from '@playwright/test'

import { coreAppEnv, createCoreSandbox, launchCoreApp, waitForInteractive, writeProviderHome } from '../core/harness'
import { gate, startScriptedProvider } from '../core/provider'
import { DISCOVERY_SPLASHES_SEEN, seedUiPreferences } from '../ui-preferences-seed'

// Run-by-hand probe: does the room transcript stay at its newest line while a long reply streams in?
// It prints the log's own scroll geometry at every step, so the answer comes from the real app, not a guess.
test('probe: the room transcript follows its newest line', async () => {
  test.setTimeout(300_000)
  const provider = await startScriptedProvider()
  const sandbox = createCoreSandbox('room-scroll-probe')
  writeProviderHome(sandbox.hermesHome, provider.url)
  writeProviderHome(path.join(sandbox.hermesHome, 'profiles', 'programmer'), provider.url)
  for (const home of [sandbox.hermesHome, path.join(sandbox.hermesHome, 'profiles', 'programmer')]) {
    fs.appendFileSync(path.join(home, 'config.yaml'), '\ntools:\n  tool_search:\n    defer: []\n')
  }
  seedUiPreferences(sandbox.hermesHome, DISCOVERY_SPLASHES_SEEN, { overwrite: false })
  const { app, page } = await launchCoreApp(coreAppEnv(sandbox, {
    HERMES_INSTALL_STATE_DIR: path.join(sandbox.root, 'install-state'),
    HERMES_DISABLE_LAZY_INSTALLS: '1',
    HERMES_DATA_DIR_SUFFIX: `-probe-${path.basename(sandbox.root).split('-').at(-1)}`,
    HERMES_GATEWAY_LOCK_DIR: path.join(sandbox.root, 'gateway-locks')
  }))

  const geometry = () => page.evaluate(() => {
    const log = document.querySelector('[data-room-transcript]') as HTMLElement | null

    if (!log) {return null}

    return {
      children: log.children.length,
      clientHeight: log.clientHeight,
      distance: log.scrollHeight - log.scrollTop - log.clientHeight,
      pill: Boolean(document.querySelector('[data-room-jump-to-latest]')),
      scrollHeight: log.scrollHeight,
      scrollTop: Math.round(log.scrollTop)
    }
  })

  try {
    await waitForInteractive(app, page)
    await page.getByRole('button', { name: 'New group chat', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: /new group chat/i })
    await expect(dialog.getByText('Programmer', { exact: true })).toBeVisible({ timeout: 60_000 })
    await dialog.getByText('Programmer', { exact: true }).locator('xpath=ancestor::label').getByRole('checkbox').click()
    await dialog.getByRole('textbox', { name: 'Group name' }).fill('Scroll probe room')
    await dialog.getByRole('button', { name: 'Create group (1)' }).click()
    await expect(dialog).toBeHidden({ timeout: 20_000 })

    const composer = page.getByRole('textbox', { name: 'Group message', exact: true }).filter({ visible: true })
    await expect(composer).toBeVisible()
    const marker = `U1-scrollprobe${Math.random().toString(36).slice(2, 6)}`
    // 80 chunks: enough that the reply alone is several viewports tall.
    const chunks = Array.from({ length: 80 }, (_, index) => `line ${index + 1} of a deliberately long streamed reply. `)
    provider.script(marker, [{ text: chunks }])
    await composer.fill(`${marker} @programmer write the long reply`)
    await composer.press('Enter')

    const trace: Array<Record<string, unknown>> = []
    for (let tick = 0; tick < 25; tick++) {
      const row = await geometry()
      if (row) {trace.push({ tick, ...row })}
      await page.waitForTimeout(400)
    }
    console.log('PROBE TRACE\n' + trace.map(row => JSON.stringify(row)).join('\n'))
    console.log('PROBE FINAL\n' + JSON.stringify(await geometry()))

    // The reader scrolls up, then a new long reply arrives: the log must not fight them, and the
    // pill must appear so they can come back.
    await page.evaluate(() => { (document.querySelector('[data-room-transcript]') as HTMLElement).scrollTop = 0 })
    await page.waitForTimeout(600)
    console.log('PROBE AFTER SCROLL UP\n' + JSON.stringify(await geometry()))
    const pill = page.locator('[data-room-jump-to-latest]')
    await expect(pill, 'the reader is offered a way back to the newest line').toBeVisible({ timeout: 15_000 })
    await pill.click()
    await page.waitForTimeout(400)
    console.log('PROBE AFTER JUMP\n' + JSON.stringify(await geometry()))
    const after = await geometry()
    expect(after?.distance ?? 999, 'jumping to latest lands on the newest line').toBeLessThan(48)

    // ── A slow stream, released chunk by chunk: the log must still be on the newest line at every step.
    const gates = Array.from({ length: 5 }, () => gate())
    const marker2 = `U2-scrollprobe${Math.random().toString(36).slice(2, 6)}`
    provider.script(marker2, gates.map((hold, index) => ({
      holdBeforeFinish: hold,
      text: Array.from({ length: 12 }, (_, line) => `streamed ${index}.${line} of the held reply. `)
    })))
    await composer.fill(`${marker2} @programmer write the held reply`)
    await composer.press('Enter')

    const streamed: Array<Record<string, unknown>> = []
    for (const [index, hold] of gates.entries()) {
      hold.open()
      await page.waitForTimeout(900)
      const row = await geometry()
      if (row) {streamed.push({ step: index, ...row })}
    }
    console.log('PROBE STREAM\n' + streamed.map(row => JSON.stringify(row)).join('\n'))
    const last = await geometry()
    expect(last?.distance ?? 999, 'a streamed reply leaves the log on its newest line').toBeLessThan(48)
    expect(last?.pill ?? true, 'the log is still following after a streamed reply').toBe(false)
  } finally {
    await app.close().catch(() => undefined)
    await provider.close()
    sandbox.cleanup()
  }
})
