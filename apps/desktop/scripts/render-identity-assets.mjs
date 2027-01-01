/**
 * Rasterises the Xerxes identity sheet into real PNG assets.
 *
 * The marks live as one vector builder in ../../design/xerxes-identity.html, so this drives
 * that page in a real browser and renders every asset from the SAME functions the sheet
 * displays — there is no second copy of the artwork to drift out of sync.
 *
 * Two details that are easy to get wrong and are handled here:
 *
 *  - Transparency comes from Playwright's omitBackground rather than a painted colour. A
 *    tray icon is composited over the user's taskbar, so a "transparent" fill would show
 *    as a block the moment that taskbar is light.
 *  - The wrapper is display:grid with line-height 0 and the svg is display:block. An inline
 *    svg sits on a text baseline, so a bare div would screenshot 16px icons ~20px tall with
 *    transparent slack underneath — quietly wrong in every size in the ladder.
 *
 * Usage: node scripts/render-identity-assets.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { chromium } from '@playwright/test'

const DESKTOP = path.resolve(import.meta.dirname, '..')
const REPO = path.resolve(DESKTOP, '..', '..')
const SHEET = path.join(REPO, 'design', 'xerxes-identity.html')
const OUT = path.join(REPO, 'design', 'assets')
const EDGE_FALLBACK = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

// The full ladder, because an installer and macOS both want the whole set.
const APP_SIZES = [1024, 512, 256, 128, 64, 48, 32, 24, 16]
const TRAY_SIZES = [24, 16]

if (!fs.existsSync(SHEET)) throw new Error(`identity sheet not found at ${SHEET}`)
fs.mkdirSync(OUT, { recursive: true })

async function launch() {
  try {
    return await chromium.launch({ headless: true, channel: 'msedge' })
  } catch (error) {
    if (!fs.existsSync(EDGE_FALLBACK)) throw error
    return await chromium.launch({ headless: true, executablePath: EDGE_FALLBACK })
  }
}

const browser = await launch()
const written = []

try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1 })
  await page.goto(pathToFileURL(SHEET).href)
  // The sheet builds its ladders on load: three concepts x six rungs.
  await page.waitForFunction(() => document.querySelectorAll('.step').length >= 18)

  const shoot = async (file, spec) => {
    const box = await page.evaluate(([item]) => {
      const markup = item.kind === 'app'
        ? icon(item.concept, item.size, { detail: detailFor(item.size), pad: 0.17 })
        : mono(item.concept, item.size, item.color)
      document.body.innerHTML = `<div id="asset-target">${markup}</div>`

      const rect = document.getElementById('asset-target').getBoundingClientRect()

      return { width: rect.width, height: rect.height }
    }, [spec])

    // Both axes, not just height: a block-level wrapper spans the viewport, which once
    // produced 1000px-wide "icons" with the mark at the left edge — and a height-only
    // assertion sailed straight past it.
    if (Math.abs(box.height - spec.size) > 0.5 || Math.abs(box.width - spec.size) > 0.5) {
      throw new Error(`${file}: rendered ${box.width}x${box.height}, expected ${spec.size}x${spec.size}`)
    }

    const out = path.join(OUT, file)
    await page.locator('#asset-target').screenshot({ path: out, omitBackground: true })
    written.push(out)
  }

  // ── 1. The sheet's own panels, so what is shown matches the sheet exactly ──
  for (const concept of ['A', 'B', 'C']) {
    const card = page.locator(`#${concept.toLowerCase()}-hero`).locator('xpath=ancestor::div[@class="card"]')
    const out = path.join(OUT, `concept-${concept}.png`)
    await card.screenshot({ path: out })
    written.push(out)
  }

  for (const [file, selector] of [['splash.png', '.window'], ['recommendation.png', '.card.pick']]) {
    const out = path.join(OUT, file)
    await page.locator(selector).screenshot({ path: out })
    written.push(out)
  }

  // ── 2. Real export assets: exact pixel size, transparent outside the mark ──
  await page.evaluate(() => {
    document.documentElement.style.background = 'transparent'
    document.body.style.background = 'transparent'
    document.body.style.margin = '0'
    document.body.style.padding = '0'
    document.body.style.zoom = '1'

    const css = document.createElement('style')
    // width:max-content, not a bare grid: a block-level grid spans its parent, so the
    // element screenshot would be viewport-wide with the mark hugging the left edge.
    css.textContent = '#asset-target{display:grid;width:max-content;line-height:0}'
      + '#asset-target svg{display:block}'
    document.head.appendChild(css)
  })

  for (const size of APP_SIZES) {
    await shoot(`xerxes-app-${size}.png`, { kind: 'app', concept: 'C', size })
  }
  for (const concept of ['A', 'B']) {
    await shoot(`xerxes-app-${concept}-256.png`, { kind: 'app', concept, size: 256 })
  }
  for (const size of TRAY_SIZES) {
    await shoot(`xerxes-tray-${size}.png`, { kind: 'tray', concept: 'C', size, color: '#c9d0ee' })
  }
} finally {
  await browser.close()
}

for (const file of written) {
  console.log(`${String(fs.statSync(file).size).padStart(7)}  ${path.relative(REPO, file).replace(/\\/g, '/')}`)
}
console.log(`\n${written.length} assets written to ${path.relative(REPO, OUT).replace(/\\/g, '/')}`)
