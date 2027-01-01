import * as fs from 'node:fs'
import * as path from 'node:path'

import { expect, test } from '@playwright/test'

import { DISCOVERY_SPLASHES_SEEN, seedUiPreferences } from '../ui-preferences-seed'

import {
  coreAppEnv,
  createCoreSandbox,
  launchCoreApp,
  recordWebSockets,
  waitForInteractive,
  writeProviderHome
} from './harness'
import { gate, startScriptedProvider } from './provider'

// Native Electron UI + a disposable local gateway + scripted inference only.
test('Desktop group chat creates a room and routes a member turn', async () => {
  test.setTimeout(240_000)
  const provider = await startScriptedProvider()
  const sandbox = createCoreSandbox('group-desktop')
  writeProviderHome(sandbox.hermesHome, provider.url)
  writeProviderHome(path.join(sandbox.hermesHome, 'profiles', 'programmer'), provider.url)
  writeProviderHome(path.join(sandbox.hermesHome, 'profiles', 'reviewer'), provider.url)
  // delegate_task is one of the deferred tools; make the scripted member's direct call land without
  // a tool_search round first, as the Webapp journey does for todo_list.
  for (const home of [sandbox.hermesHome, path.join(sandbox.hermesHome, 'profiles', 'programmer'),
    path.join(sandbox.hermesHome, 'profiles', 'reviewer')]) {
    fs.appendFileSync(path.join(home, 'config.yaml'), '\ntools:\n  tool_search:\n    defer: []\n')
  }
  seedUiPreferences(sandbox.hermesHome, DISCOVERY_SPLASHES_SEEN, { overwrite: false })
  const { app, page } = await launchCoreApp(coreAppEnv(sandbox, {
    HERMES_INSTALL_STATE_DIR: path.join(sandbox.root, 'install-state'),
    HERMES_DISABLE_LAZY_INSTALLS: '1',
    // Isolate Windows profile enumeration and gateway locks from the user's installation.
    HERMES_DATA_DIR_SUFFIX: `-e2e-${path.basename(sandbox.root).split('-').at(-1)}`,
    HERMES_GATEWAY_LOCK_DIR: path.join(sandbox.root, 'gateway-locks')
  }))
  const wire = recordWebSockets(page)
  const marker = `U1-desktopgroup${Math.random().toString(36).slice(2, 6)}`

  try {
    const isolated = await app.evaluate(({ app }) => ({
      userData: app.getPath('userData'),
      hermesHome: process.env.HERMES_HOME,
      remoteUrl: process.env.HERMES_DESKTOP_REMOTE_URL
    }))
    expect(isolated.userData === sandbox.userDataDir, 'Electron must use only its disposable user-data directory').toBe(true)
    expect(isolated.hermesHome === sandbox.hermesHome, 'Desktop must not read the personal Hermes home').toBe(true)
    expect(isolated.remoteUrl, 'the test must use the sandbox gateway, never the shared host gateway').toBeUndefined()

    await waitForInteractive(app, page)
    await expect.poll(() => wire.sockets.length, { timeout: 60_000, message: 'Desktop connected to its isolated gateway' }).toBeGreaterThan(0)
    expect(new URL(wire.sockets[0]!.url).hostname, 'the isolated gateway must be loopback-only').toBe('127.0.0.1')
    await expect.poll(
      () => wire.responses.some(frame => Array.isArray(frame.result?.profiles)),
      { timeout: 30_000, message: 'Desktop has completed an authenticated profile inventory read' }
    ).toBe(true)
    await page.getByRole('button', { name: 'New group chat', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: /new group chat/i })
    const rosterPicker = dialog.getByTestId('group-chat-roster-picker')
    await expect(rosterPicker).toHaveClass(/dt-portal-scrollbar/)
    await expect(rosterPicker).toHaveCSS('overflow-y', 'auto')
    await expect.poll(
      () => wire.responses.find(frame => Array.isArray(frame.result?.seatable_profiles))?.result.seatable_profiles ?? null,
      {
        timeout: 30_000,
        message: `group capabilities response; sent=${JSON.stringify(wire.sent.map(frame => frame.method).slice(-30))}; responses=${JSON.stringify(wire.responses.map(frame => ({ error: frame.error, resultKeys: Object.keys(frame.result ?? {}) })).slice(-30))}`
      }
    ).not.toBeNull()
    const capabilities = wire.responses.find(frame => Array.isArray(frame.result?.seatable_profiles))?.result
    expect(capabilities?.seatable_profiles, 'the sandbox gateway must expose its connected sibling profiles').toEqual(
      expect.arrayContaining(['programmer', 'reviewer'])
    )
    for (const member of ['Programmer', 'Reviewer']) {
      await dialog.getByText(member, { exact: true }).locator('xpath=ancestor::label').getByRole('checkbox').click()
    }
    await dialog.getByRole('textbox', { name: 'Group name' }).fill('Desktop smoke room')
    await dialog.getByRole('button', { name: 'Create group (2)' }).click()
    await expect(dialog).toBeHidden({ timeout: 20_000 }).catch(async () => {
      const sent = wire.sent.filter(frame => frame.method.startsWith('groups.'))
      const responses = wire.responses.filter(frame => frame.result?.seatable_profiles || frame.error)
      throw new Error(`group creation did not leave the dialog\n${await dialog.innerText()}\nframes=${JSON.stringify(sent)}\nresponses=${JSON.stringify(responses)}`)
    })

    const composer = page.getByRole('textbox', { name: 'Group message', exact: true }).filter({ visible: true })
    await expect(composer).toBeVisible()
    const toolbar = page.getByRole('tablist', { name: 'Group chat options' })
    await expect(toolbar.getByRole('tab', { name: 'Chat', exact: true })).toBeVisible()
    await expect(toolbar.getByRole('tab', { name: 'Agents', exact: true })).toBeVisible()
    await expect(toolbar.getByRole('tab', { name: 'Subagents', exact: true })).toBeVisible()
    await expect(toolbar.getByRole('tab', { name: 'Usage', exact: true })).toBeVisible()
    const nicklist = page.locator('[data-group-nicklist]')
    await expect(nicklist).toBeVisible()
    await expect(nicklist.locator('ul')).toHaveClass(/dt-portal-scrollbar/)
    await expect(nicklist.locator('li')).toHaveCount(2)
    const transcript = page.locator('[data-room-transcript]')
    await expect(transcript).toHaveClass(/dt-portal-scrollbar/)

    await page.getByRole('button', { name: 'Group appearance' }).click()
    const appearance = page.getByRole('dialog', { name: 'Group appearance' })
    await expect(appearance).toBeVisible()
    const appearanceStyle = await appearance.evaluate(node => {
      const style = getComputedStyle(node)
      const rect = node.getBoundingClientRect()
      const overlay = window.document.querySelector('[data-slot="dialog-overlay"]')
      const alpha = style.backgroundColor.match(/^rgba\([^)]*,\s*([\d.]+)\)$/)?.[1]
        ?? style.backgroundColor.match(/\/\s*([\d.]+)\s*\)$/)?.[1]
      return {
        background: style.backgroundColor,
        backgroundAlpha: alpha === undefined ? 1 : Number(alpha),
        overlayBackdropFilter: overlay ? getComputedStyle(overlay).backdropFilter : 'missing',
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: window.innerWidth,
        height: window.innerHeight
      }
    })
    expect(appearanceStyle.backgroundAlpha, 'the dialog must use an opaque theme surface').toBe(1)
    expect(appearanceStyle.overlayBackdropFilter, 'the modal scrim should soften the room behind the dialog').not.toBe('none')
    expect(appearanceStyle.left).toBeGreaterThanOrEqual(0)
    expect(appearanceStyle.top).toBeGreaterThanOrEqual(0)
    expect(appearanceStyle.right).toBeLessThanOrEqual(appearanceStyle.width)
    expect(appearanceStyle.bottom).toBeLessThanOrEqual(appearanceStyle.height)
    await appearance.getByRole('combobox', { name: 'Background effect' }).click()
    const effectMenu = page.locator('[data-slot="select-content"]')
    await expect(effectMenu).toBeVisible()
    const effectMenuStyle = await effectMenu.evaluate(node => {
      const values = getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? []
      const [red = 255, green = 255, blue = 255, alpha = 1] = values
      const linear = (channel: number) => {
        const normalized = channel / 255

        return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4
      }

      return {
        alpha,
        luminance: 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
      }
    })
    expect(effectMenuStyle.alpha, 'the Select menu must use an opaque surface').toBe(1)
    expect(effectMenuStyle.luminance, 'the Select menu must not flash a light/native surface').toBeLessThan(0.16)
    if (process.env.HERMES_CAPTURE_GROUP_CHAT_UI === '1') {
      await page.screenshot({ path: path.resolve('test-results/group-appearance-dialog.png') })
    }
    await page.getByRole('option', { name: 'Aurora glow' }).click()
    await expect(transcript).toHaveAttribute('data-group-effect', 'aurora')
    await page.keyboard.press('Escape')
    await expect(appearance).toBeHidden()
    await expect(page.getByRole('button', { name: 'Group appearance' })).toBeFocused()

    const chatTab = toolbar.getByRole('tab', { name: 'Chat', exact: true })
    await chatTab.focus()
    await page.keyboard.press('ArrowRight')
    await expect(toolbar.getByRole('tab', { name: 'Agents', exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('End')
    await expect(toolbar.getByRole('tab', { name: 'Usage', exact: true })).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Home')
    await expect(chatTab).toHaveAttribute('aria-selected', 'true')

    provider.script(marker, [{ text: [`Reply-${marker}: `, 'group route is alive'] }])
    await composer.fill(`${marker} @programmer say the desktop group route is alive`)
    await composer.press('Enter')
    await expect.poll(() => provider.completions.some(c => c.marker === marker && c.finished), { timeout: 120_000 }).toBe(true)
    await expect(page.getByRole('log')).toContainText(`Reply-${marker}`, { timeout: 60_000 })
    await toolbar.getByRole('tab', { name: 'Usage' }).click()
    const usage = page.getByRole('region', { name: 'Usage', exact: true })
    await expect(usage).toBeVisible()
    await expect.poll(
      () => wire.responses.some(frame =>
        frame.result?.member_id === 'programmer' &&
        frame.result?.supported === true &&
        frame.result?.session_exists === true
      ),
      { timeout: 30_000, message: 'the room observes Programmer’s actual group session through the gateway' }
    ).toBe(true)
    const programmer = page.getByRole('tabpanel').getByRole('listitem').filter({ hasText: 'programmer' })
    await expect(programmer).toBeVisible()
    await expect(programmer).not.toContainText('Loading group…')
    await expect(programmer).not.toContainText('No group session has run for this member yet.')
    await expect(programmer).toContainText('Not reported')
    await expect(programmer).toContainText('Cost not reported')
    await expect(usage).toContainText('Total tokens')
    await expect(usage).toContainText('Total cost')
    await expect(usage).toContainText('Cost not reported')

    // ── Subagent steer / stop against a real, scripted child ─────────────────────────────────
    // A second member turn calls delegate_task, whose child holds its stream open so it stays a
    // live subagent of the seated member's session. The toolbar's Subagents tab then offers its
    // controls, and both actions must reach the gateway and come back with their exact receipts.
    const childNonce = Math.random().toString(36).slice(2, 8)
    const childNeedle = `held child of room ${childNonce}`
    const marker2 = `U2-desktopgroup${Math.random().toString(36).slice(2, 6)}`
    const childHold = gate()
    provider.scriptPrompt('group-child', childNeedle, [
      { text: ['Child-', 'working on it'], holdBeforeFinish: childHold }
    ])
    provider.script(marker2, [
      { text: [`Delegating-${marker2}: `], toolCalls: [{ name: 'delegate_task', args: { tasks: [{ goal: childNeedle }] } }] },
      { text: [`Done-${marker2}: `, 'child settled'] }
    ])
    // Back to the Chat view: the composer only exists there, and the second turn is typed into it.
    await toolbar.getByRole('tab', { name: 'Chat', exact: true }).click()
    await expect(composer).toBeVisible()
    await composer.fill(`${marker2} @programmer delegate the held child report`)
    await composer.press('Enter')

    await toolbar.getByRole('tab', { name: 'Subagents', exact: true }).click()
    const panel = page.getByRole('tabpanel')
    const stopChild = panel.getByRole('button', { name: /^Stop / })
    await expect(stopChild, 'the seated member reports its live scripted child').toBeVisible({ timeout: 90_000 })

    const steerBox = panel.getByRole('textbox', { name: /^Steer / })
    await expect(steerBox, 'the live child accepts directions').toBeVisible({ timeout: 30_000 })
    await steerBox.fill('Hold the narrow scope')
    await panel.getByRole('button', { name: /^Send direction to / }).click()
    await expect
      .poll(
        () => wire.sent.some(frame => frame.method === 'groups.subagent.control' && frame.params?.action === 'steer'),
        { timeout: 30_000, message: 'the steer request reached the gateway' }
      )
      .toBe(true)
    await expect
      .poll(
        () => wire.responses.some(frame => frame.result && frame.result.status === 'queued'),
        { timeout: 30_000, message: 'the steer receipt came back queued' }
      )
      .toBe(true)
    const screenshotChild = process.env.HERMES_E2E_GROUP_SCREENSHOT
    if (screenshotChild) {
      await page.screenshot({ path: `${screenshotChild}.subagents.png` })
    }

    await stopChild.click()
    await expect
      .poll(
        () => wire.sent.some(frame => frame.method === 'groups.subagent.control' && frame.params?.action === 'stop'),
        { timeout: 30_000, message: 'the stop request reached the gateway' }
      )
      .toBe(true)
    await expect
      .poll(
        () => wire.responses.some(frame => frame.result && typeof frame.result.found === 'boolean'),
        { timeout: 30_000, message: 'the stop receipt came back with its found flag' }
      )
      .toBe(true)
    // Releasing the held child lets the member turn finish; its reply lands in the Chat transcript.
    childHold.open()
    await toolbar.getByRole('tab', { name: 'Chat', exact: true }).click()
    await expect(page.getByRole('log')).toContainText(`Done-${marker2}`, { timeout: 60_000 })

    const screenshotPath = process.env.HERMES_E2E_GROUP_SCREENSHOT
    if (screenshotPath) {
      await page.screenshot({ path: screenshotPath })
    }
    expect(wire.sent.some(frame => frame.method.startsWith('groups.'))).toBe(true)
  } finally {
    await app.close().catch(() => undefined)
    await provider.close()
    sandbox.cleanup()
  }
})
