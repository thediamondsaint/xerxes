import * as path from 'node:path'

import { expect, test } from '@playwright/test'

import { coreAppEnv, createCoreSandbox, launchCoreApp, writeProviderHome } from '../core/harness'

// A fresh sandbox follows the new dark-first default even when Windows prefers light.
test('fresh source app starts dark when the OS prefers light', async () => {
  const sandbox = createCoreSandbox('dark-mode-probe')
  writeProviderHome(sandbox.hermesHome, 'http://127.0.0.1:9/v1')
  const { app, page } = await launchCoreApp(coreAppEnv(sandbox, {
    HERMES_INSTALL_STATE_DIR: path.join(sandbox.root, 'install-state'),
    HERMES_DISABLE_LAZY_INSTALLS: '1',
    HERMES_DATA_DIR_SUFFIX: `-dark-probe-${path.basename(sandbox.root).split('-').at(-1)}`,
    HERMES_GATEWAY_LOCK_DIR: path.join(sandbox.root, 'gateway-locks')
  }))

  try {
    await page.emulateMedia({ colorScheme: 'light' })
    // This probe concerns theme boot, not gateway setup; onboarding may cover the composer
    // indefinitely in a sandbox with no configured local backend.
    await page.waitForFunction(() => document.documentElement.dataset.hermesMode === 'dark', undefined, { timeout: 30_000 })
    const rendered = await page.evaluate(() => ({
      activeProfile: localStorage.getItem('hermes-desktop-active-profile-v1'),
      legacyMode: localStorage.getItem('hermes-desktop-mode-v1'),
      modes: localStorage.getItem('hermes-desktop-profile-modes-v1'),
      mode: document.documentElement.dataset.hermesMode,
      classDark: document.documentElement.classList.contains('dark'),
      theme: document.documentElement.dataset.hermesTheme,
      bootScheme: localStorage.getItem('hermes-boot-color-scheme'),
      background: getComputedStyle(document.body).backgroundColor
    }))

    console.log('DARK MODE STARTUP ' + JSON.stringify(rendered))
    expect(rendered.legacyMode, 'the default does not need a fabricated saved preference').toBeNull()
    expect(rendered.mode, 'the Desktop applies dark mode to the rendered root').toBe('dark')
    expect(rendered.classDark, 'the rendered root is dark').toBe(true)
    expect(rendered.bootScheme, 'the first-paint hint matches the final mode').toBe('dark')
  } finally {
    await app.close().catch(() => undefined)
    sandbox.cleanup()
  }
})
