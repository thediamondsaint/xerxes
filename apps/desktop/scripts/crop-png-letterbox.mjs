// Trim pure-black letterbox bars off a generated PNG.
//
// Gemini's image models honour "widescreen" by drawing a wide frame INSIDE a square canvas
// and filling the rest with black, so the asset arrives 1024x1024 with dead bars. Cropping
// to the real content is deterministic, where asking the model again is not.
//
// Rows/columns are judged by their MEAN brightness, not by individual pixels, so a dark
// scene (mountains, night sky) is not mistaken for a bar.
import fs from 'node:fs'
import path from 'node:path'

import { chromium } from '@playwright/test'

const [input, output] = process.argv.slice(2)
if (!input || !output) throw new Error('usage: node crop-letterbox.mjs <in.png> <out.png>')

const dataUrl = `data:image/png;base64,${fs.readFileSync(input).toString('base64')}`
const EDGE_FALLBACK = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'

async function launch() {
  try {
    return await chromium.launch({ headless: true, channel: 'msedge' })
  } catch (error) {
    if (!fs.existsSync(EDGE_FALLBACK)) throw error
    return await chromium.launch({ headless: true, executablePath: EDGE_FALLBACK })
  }
}

const browser = await launch()
try {
  const page = await browser.newPage()
  await page.setContent('<canvas id="c"></canvas>')

  const result = await page.evaluate(async ([url, threshold]) => {
    const img = new Image()
    img.src = url
    await img.decode()

    const canvas = document.getElementById('c')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)

    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const rowMean = y => {
      let sum = 0
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4
        sum += data[i] + data[i + 1] + data[i + 2]
      }
      return sum / (width * 3)
    }
    const colMean = x => {
      let sum = 0
      for (let y = 0; y < height; y += 1) {
        const i = (y * width + x) * 4
        sum += data[i] + data[i + 1] + data[i + 2]
      }
      return sum / (height * 3)
    }

    let top = 0
    while (top < height - 1 && rowMean(top) < threshold) top += 1
    let bottom = height - 1
    while (bottom > top && rowMean(bottom) < threshold) bottom -= 1
    let left = 0
    while (left < width - 1 && colMean(left) < threshold) left += 1
    let right = width - 1
    while (right > left && colMean(right) < threshold) right -= 1

    const out = document.createElement('canvas')
    out.width = right - left + 1
    out.height = bottom - top + 1
    out.getContext('2d').drawImage(canvas, left, top, out.width, out.height, 0, 0, out.width, out.height)

    return { box: { left, top, width: out.width, height: out.height }, source: { width, height }, dataUrl: out.toDataURL('image/png') }
  }, [dataUrl, 6])

  fs.mkdirSync(path.dirname(output), { recursive: true })
  fs.writeFileSync(output, Buffer.from(result.dataUrl.split(',')[1], 'base64'))
  console.log(`${path.basename(input)} ${result.source.width}x${result.source.height}`
    + ` -> ${path.basename(output)} ${result.box.width}x${result.box.height} (trimmed ${result.box.left},${result.box.top})`)
} finally {
  await browser.close()
}
