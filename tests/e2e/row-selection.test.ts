import { fileURLToPath } from 'node:url'
import { setup, url, createPage } from '@nuxt/test-utils/e2e'
import { chromium } from 'playwright-core'
import type { Page } from 'playwright-core'
import { describe, expect, it } from 'vitest'

// RegalBooksRow's optional selection delegate on the synthetic layer host
// (tests/fixtures/layer-host/app/pages/selection.vue): one measured trace of
// keyboard + pointer interception, real mesh projection, hold/release,
// resize/reduced-motion/context-loss/source/removal invalidation, and the
// labelled 2D fallback when WebGL is unavailable. No frame snapshots.
type Rect = { left: number, top: number, width: number, height: number }
type Measure = {
  bookId: string
  face: string
  rect: Rect
  clip: Rect | null
  corners: Record<string, [number, number][]>
  pose: { position: number[], quaternion: number[], thickness: number, height: number, depth: number }
  camera: { fov: number, aspect: number, position: number[], quaternion: number[], viewOffset: unknown }
  canvas: { rect: Rect, cssWidth: number, cssHeight: number, pixelRatio: number }
  time: number
}
type Fixture = {
  selection: unknown
  measure: () => Measure | null
  hold: () => boolean
  release: () => void
  events: () => string[]
  invalidations: () => string[]
  removeBook: (id: string) => void
  renameBook: (id: string, title: string) => void
}
const fixture = () => (window as unknown as { __rowSelection: Fixture }).__rowSelection

async function openSelection(page: Page) {
  await page.addInitScript(() => {
    const empty = {
      measure: () => null,
      hold: () => false,
      release: () => {},
      events: () => [],
      invalidations: () => [],
      removeBook: () => {},
      renameBook: () => {},
    }
    ;(window as unknown as { fixture?: () => unknown }).fixture = () => (window as unknown as { __rowSelection?: unknown }).__rowSelection ?? empty
  })
  await page.goto(url('/selection'), { waitUntil: 'networkidle' })
  const row = page.locator('section.row-card')
  await row.locator('canvas').waitFor({ state: 'attached', timeout: 20_000 })
  await expect.poll(() => row.evaluate(element => element.className), { timeout: 20_000 }).toContain('row-card--intro-done')
  await page.waitForTimeout(150)
  return row
}

async function selectWithKeyboard(page: Page, row: ReturnType<Page['locator']>) {
  await row.locator('.row-card__scroller').focus()
  await page.keyboard.press('Tab')
  await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('data-book-id') ?? ''), { timeout: 5_000 }).not.toBe('')
  // The accessible list focus centres its Book (smooth scroll): let it settle before activating.
  await page.waitForTimeout(700)
  const beforeScroll = await row.locator('.row-card__scroller').evaluate(element => element.scrollLeft)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.evaluate(() => fixture().events().length), { timeout: 5_000 }).toBeGreaterThan(0)
  return beforeScroll
}

function measureOf(page: Page) {
  return page.evaluate(() => fixture().measure())
}

function invalidationCount(page: Page, reason: string) {
  return page.evaluate(name => fixture().invalidations().filter(item => item === name).length, reason)
}

function cornerBounds(corners: [number, number][]) {
  const xs = corners.map(point => point[0])
  const ys = corners.map(point => point[1])
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}

function center(corners: [number, number][]) {
  return {
    x: corners.reduce((sum, point) => sum + point[0], 0) / corners.length,
    y: corners.reduce((sum, point) => sum + point[1], 0) / corners.length,
  }
}

async function canvasPng(row: ReturnType<Page['locator']>) {
  return (await row.locator('canvas').screenshot({ type: 'png' })).toString('base64')
}

/** Compares the canvas pixels before/after a hold: changed pixels must be the held mesh, not other meshes. */
async function pixelDiff(page: Page, before: string, after: string, measure: Measure) {
  return page.evaluate(async ({ beforePng, afterPng, rect, canvasRect }) => {
    const load = async (data: string) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')!
      context.drawImage(image, 0, 0)
      return { image, data: context.getImageData(0, 0, image.width, image.height).data }
    }
    const a = await load(beforePng)
    const b = await load(afterPng)
    let changed = 0
    let inside = 0
    let farOutside = 0
    for (let index = 0; index < a.data.length; index += 4) {
      const pixel = index / 4
      const px = pixel % a.image.width
      const py = Math.floor(pixel / a.image.width)
      // Ignore the 4 px anti-aliased canvas edge (it changes on redraws, not with the scene).
      if (px < 4 || px >= a.image.width - 4 || py < 4 || py >= a.image.height - 4) continue
      const delta = Math.abs(a.data[index]! - b.data[index]!) + Math.abs(a.data[index + 1]! - b.data[index + 1]!) + Math.abs(a.data[index + 2]! - b.data[index + 2]!)
      if (delta <= 24) continue
      changed++
      const vx = canvasRect.left + (px + 0.5) * canvasRect.width / a.image.width
      const vy = canvasRect.top + (py + 0.5) * canvasRect.height / a.image.height
      if (vx >= rect.left - 4 && vx <= rect.left + rect.width + 4 && vy >= rect.top - 4 && vy <= rect.top + rect.height + 4) inside++
      // Other Books stand to the left of the held one; only its own shadow may spill to its right.
      else if (vx < rect.left - 40) farOutside++
    }
    return { changed, inside, farOutside }
  }, { beforePng: before, afterPng: after, rect: measure.rect, canvasRect: measure.canvas.rect })
}

/** Close enough to be the same projected pose (no movement; time is ignored). */
function expectSameMeasure(actual: Measure | null, expected: Measure, tolerance = 0.5) {
  expect(actual, 'measure after hold/release').not.toBeNull()
  expect(actual!.bookId).toBe(expected.bookId)
  expect(actual!.rect.left).toBeCloseTo(expected.rect.left, -Math.log10(tolerance))
  expect(actual!.rect.top).toBeCloseTo(expected.rect.top, -Math.log10(tolerance))
  expect(actual!.rect.width).toBeCloseTo(expected.rect.width, -Math.log10(tolerance))
  expect(actual!.rect.height).toBeCloseTo(expected.rect.height, -Math.log10(tolerance))
  for (const [face, points] of Object.entries(expected.corners)) {
    actual!.corners[face]!.forEach((point, index) => {
      expect(Math.abs(point[0] - points[index]![0]), `${face}[${index}].x`).toBeLessThan(tolerance)
      expect(Math.abs(point[1] - points[index]![1]), `${face}[${index}].y`).toBeLessThan(tolerance)
    })
  }
}

describe('RegalBooksRow selection API (e2e)', async () => {
  await setup({
    rootDir: fileURLToPath(new URL('../fixtures/layer-host', import.meta.url)),
    browser: true,
    browserOptions: {
      type: 'chromium',
      launch: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
    },
  })

  it('intercepts keyboard and pointer, measures the actual mesh, holds/releases and invalidates', async () => {
    const errors: string[] = []
    const page = await createPage()
    page.on('pageerror', error => errors.push(error.message))
    const row = await openSelection(page)
    const historyBefore = await page.evaluate(() => ({ length: history.length, state: JSON.stringify(history.state) }))
    const keyboardScroll = await selectWithKeyboard(page, row)

    // Keyboard via the accessible list: consumed, no pick/dialog/breakout/history/focus/scroll change.
    const eventsAfterKey = await page.evaluate(() => fixture().events())
    expect(eventsAfterKey).toHaveLength(1)
    expect(eventsAfterKey[0]).toMatch(/^keyboard\|accessible-list\|fx-00[1-5]$/)
    expect(await row.getAttribute('data-picked')).toBe('')
    expect(await page.locator('.row-card__details').count()).toBe(0)
    expect(await page.locator('.row-card__view--out').count()).toBe(0)
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')
    expect(await row.locator('.row-card__scroller').evaluate(element => element.scrollLeft)).toBe(keyboardScroll)
    expect(await page.evaluate(() => ({ length: history.length, state: JSON.stringify(history.state) }))).toEqual(historyBefore)

    const keyboardMeasure = await measureOf(page)
    expect(keyboardMeasure).not.toBeNull()
    const m0 = keyboardMeasure!
    expect(m0.bookId).toMatch(/^fx-00[1-5]$/)
    expect(m0.face).toBe('front')
    expect(m0.rect.width).toBeGreaterThan(2)
    expect(m0.rect.height).toBeGreaterThan(5)
    expect(m0.clip).not.toBeNull()
    expect(Object.keys(m0.corners).sort()).toEqual(['back', 'fore', 'front', 'head', 'spine', 'tail'])
    for (const points of Object.values(m0.corners)) expect(points).toHaveLength(4)
    // rect is the tight AABB of all corners (viewport CSS px).
    const all = Object.values(m0.corners).flat()
    const bounds = cornerBounds(all as [number, number][])
    expect(m0.rect.left).toBeCloseTo(bounds.left, 1)
    expect(m0.rect.top).toBeCloseTo(bounds.top, 1)
    expect(m0.rect.width).toBeCloseTo(bounds.right - bounds.left, 1)
    expect(m0.rect.height).toBeCloseTo(bounds.bottom - bounds.top, 1)
    expect(m0.pose.thickness).toBeGreaterThan(0)
    expect(m0.pose.height).toBeGreaterThan(0.05)
    expect(m0.pose.depth).toBeGreaterThan(0.05)
    expect(m0.camera.fov).toBeCloseTo(30, 0)
    expect(m0.camera.position).toHaveLength(3)
    expect(m0.camera.quaternion).toHaveLength(4)
    expect(m0.canvas.rect.width).toBeGreaterThan(100)
    expect(m0.canvas.cssWidth).toBeGreaterThan(100)
    expect(m0.canvas.pixelRatio).toBeGreaterThan(0)
    expect(m0.time).toBeGreaterThan(0)
    // The canvas' visible clip is inside the card and the window.
    expect(m0.clip!.left).toBeGreaterThanOrEqual(m0.canvas.rect.left - 1)
    expect(m0.clip!.top).toBeGreaterThanOrEqual(m0.canvas.rect.top - 1)

    // A horizontal scroll moves the mesh: measure follows the real projection (no resting rowProject).
    await row.locator('.row-card__scroller').evaluate((element) => {
      element.scrollLeft = Math.max(0, element.scrollLeft - 80)
    })
    await page.waitForTimeout(300)
    const scrolled = (await measureOf(page))!
    expect(scrolled.bookId).toBe(m0.bookId)
    expect(Math.abs(scrolled.rect.left - m0.rect.left)).toBeGreaterThan(5)

    // Pointer activation on the measured spine centre: pointer/canvas intercepted too.
    const spineCentre = center(scrolled.corners.spine!)
    await page.mouse.move(spineCentre.x, spineCentre.y)
    await page.mouse.down()
    await page.mouse.up()
    await expect.poll(() => page.evaluate(() => fixture().events().length), { timeout: 5_000 }).toBe(2)
    const eventsAfterPointer = await page.evaluate(() => fixture().events())
    expect(eventsAfterPointer[1]).toMatch(/^pointer\|canvas\|fx-00[1-5]$/)
    expect(await row.getAttribute('data-picked')).toBe('')
    expect(await page.locator('.row-card__details').count()).toBe(0)
    expect(await page.locator('.row-card__view--out').count()).toBe(0)
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')
    expect(await page.evaluate(() => ({ length: history.length, state: JSON.stringify(history.state) }))).toEqual(historyBefore)

    // Let the hover/glint from the pointer settle first so the canvas is quiet before measuring.
    await page.waitForTimeout(1100)
    const pointerMeasure = (await measureOf(page))!
    expect(pointerMeasure.bookId).toBe(eventsAfterPointer[1]!.split('|')[2])
    expect(await row.getAttribute('data-held')).toBe('')

    // Hold: only the selected mesh hides; measure stays the actual pose; row scroll/input freezes.
    const beforeHoldPng = await canvasPng(row)
    const heldOnce = await page.evaluate(() => fixture().hold())
    const heldTwice = await page.evaluate(() => fixture().hold())
    expect(heldOnce).toBe(true)
    expect(heldTwice).toBe(true)
    await expect.poll(() => row.getAttribute('data-held'), { timeout: 5_000 }).toBe(pointerMeasure.bookId)
    await page.waitForTimeout(250)
    const heldPng = await canvasPng(row)
    expectSameMeasure(await measureOf(page), pointerMeasure, 1)
    const diff = await pixelDiff(page, beforeHoldPng, heldPng, pointerMeasure)
    expect(diff.inside, JSON.stringify(diff)).toBeGreaterThan(20)
    expect(diff.farOutside, JSON.stringify(diff)).toBe(0)

    const heldScroll = await row.locator('.row-card__scroller').evaluate(element => element.scrollLeft)
    await row.locator('.row-card__scroller').evaluate((element) => {
      element.scrollLeft += 90
    })
    await page.waitForTimeout(200)
    expect(await row.locator('.row-card__scroller').evaluate(element => element.scrollLeft)).toBeCloseTo(heldScroll, 0)
    await row.locator('.row-card__scroller').focus()
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(120)
    expect(await row.locator('.row-card__scroller').evaluate(element => element.scrollLeft)).toBeCloseTo(heldScroll, 0)
    const box = (await row.locator('canvas').boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(120, 0)
    await page.waitForTimeout(200)
    expect(await row.locator('.row-card__scroller').evaluate(element => element.scrollLeft)).toBeCloseTo(heldScroll, 0)
    expectSameMeasure(await measureOf(page), pointerMeasure, 1)

    // Release restores the mesh and the exact row pose, idempotently, without pick/history/dialog.
    await page.evaluate(() => fixture().release())
    await page.evaluate(() => fixture().release())
    await expect.poll(() => row.getAttribute('data-held'), { timeout: 5_000 }).toBe('')
    await page.waitForTimeout(700)
    expectSameMeasure(await measureOf(page), pointerMeasure, 1)
    const releasedPng = await canvasPng(row)
    const releaseDiff = await pixelDiff(page, beforeHoldPng, releasedPng, pointerMeasure)
    expect(releaseDiff.changed, JSON.stringify(releaseDiff)).toBeLessThanOrEqual(20)
    expect(await row.getAttribute('data-picked')).toBe('')
    expect(await page.locator('.row-card__details').count()).toBe(0)
    expect(await page.evaluate(() => ({ length: history.length, state: JSON.stringify(history.state) }))).toEqual(historyBefore)

    // Resize while held invalidates 'resize' once and keeps the hold/release safe.
    expect(await page.evaluate(() => fixture().hold())).toBe(true)
    await page.setViewportSize({ width: 420, height: 844 })
    await expect.poll(() => invalidationCount(page, 'resize'), { timeout: 5_000 }).toBe(1)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.waitForTimeout(200)
    await page.evaluate(() => fixture().release())
    await expect.poll(() => row.getAttribute('data-held'), { timeout: 5_000 }).toBe('')

    // Reduced-motion preference change while held invalidates 'reduced-motion'.
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    expect(await page.evaluate(() => fixture().hold())).toBe(true)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => invalidationCount(page, 'reduced-motion'), { timeout: 5_000 }).toBe(1)
    await page.evaluate(() => fixture().release())
    await expect.poll(() => row.getAttribute('data-held'), { timeout: 5_000 }).toBe('')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.waitForTimeout(300)

    // Context loss: measure is null, 'context-lost' invalidates, fallback shows, release is safe; restore clears it.
    const canLose = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('section.row-card canvas')
      const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl')
      const extension = gl?.getExtension('WEBGL_lose_context')
      if (!extension) return false
      ;(window as unknown as { __loseContext?: WEBGL_lose_context }).__loseContext = extension
      return true
    })
    expect(canLose).toBe(true)
    expect(await page.evaluate(() => fixture().hold())).toBe(true)
    await page.evaluate(() => (window as unknown as { __loseContext: WEBGL_lose_context }).__loseContext.loseContext())
    await expect.poll(() => invalidationCount(page, 'context-lost'), { timeout: 10_000 }).toBe(1)
    expect(await measureOf(page)).toBeNull()
    await expect.poll(() => page.locator('.selection-page__fallback').getAttribute('data-reason'), { timeout: 5_000 }).toBe('context-lost')
    await page.evaluate(() => fixture().release())
    await expect.poll(() => row.getAttribute('data-held'), { timeout: 5_000 }).toBe('')
    await page.evaluate(() => (window as unknown as { __loseContext: WEBGL_lose_context }).__loseContext.restoreContext())
    await expect.poll(() => page.locator('.selection-page__fallback').count(), { timeout: 10_000 }).toBe(0)
    await expect.poll(async () => (await measureOf(page)) !== null, { timeout: 10_000 }).toBe(true)

    // Source change (same id, new Book record): 'source-changed' invalidates and auto-releases, no pick/history.
    const heldId = (await measureOf(page))!.bookId
    expect(await page.evaluate(() => fixture().hold())).toBe(true)
    await page.evaluate(id => fixture().renameBook(id, 'Renamed Book'), heldId)
    await expect.poll(() => invalidationCount(page, 'source-changed'), { timeout: 5_000 }).toBe(1)
    await expect.poll(() => row.getAttribute('data-held'), { timeout: 5_000 }).toBe('')
    expect(await row.getAttribute('data-picked')).toBe('')
    expect(await page.locator('.row-card__details').count()).toBe(0)
    expect(await page.evaluate(() => ({ length: history.length, state: JSON.stringify(history.state) }))).toEqual(historyBefore)

    // Removal of the held Book: 'removed' invalidates and releases, leaving the other Books and no pick.
    await expect.poll(async () => (await measureOf(page)) !== null, { timeout: 5_000 }).toBe(true)
    expect(await page.evaluate(() => fixture().hold())).toBe(true)
    await page.evaluate(id => fixture().removeBook(id), heldId)
    await expect.poll(() => invalidationCount(page, 'removed'), { timeout: 5_000 }).toBe(1)
    await expect.poll(() => row.getAttribute('data-held'), { timeout: 5_000 }).toBe('')
    expect(await page.locator('.row-card__details').count()).toBe(0)
    expect(await row.getAttribute('data-picked')).toBe('')
    expect(await row.getAttribute('data-book-count')).toBe('4')
    expect(await page.evaluate(() => ({ length: history.length, state: JSON.stringify(history.state) }))).toEqual(historyBefore)

    expect(errors).toEqual([])
    await page.close()
  })

  it('still calls the delegate under reduced motion and never breaks out or touches history', async () => {
    const page = await createPage()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const row = await openSelection(page)
    const historyBefore = await page.evaluate(() => ({ length: history.length, state: JSON.stringify(history.state) }))
    await selectWithKeyboard(page, row)
    expect(await page.evaluate(() => fixture().events())).toHaveLength(1)
    expect(await row.getAttribute('data-picked')).toBe('')
    expect(await row.getAttribute('data-held')).toBe('')
    expect(await page.locator('.row-card__details').count()).toBe(0)
    expect(await page.locator('.row-card__view--out').count()).toBe(0)
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe('')
    expect(await page.evaluate(() => ({ length: history.length, state: JSON.stringify(history.state) }))).toEqual(historyBefore)
    const measure = await measureOf(page)
    expect(measure).not.toBeNull()
    expect(await page.evaluate(() => fixture().hold())).toBe(true)
    expect(await page.evaluate(() => fixture().hold())).toBe(true)
    expect(await page.evaluate(() => fixture().release())).toBeUndefined()
    await expect.poll(() => row.getAttribute('data-held'), { timeout: 5_000 }).toBe('')
    expect(await page.locator('.row-card__details').count()).toBe(0)
    expect(await page.evaluate(() => ({ length: history.length, state: JSON.stringify(history.state) }))).toEqual(historyBefore)
    await page.close()
  })

  it('shows the host fallback (no 500) when WebGL is unavailable, default row included', async () => {
    const browser = await chromium.launch({ args: ['--disable-webgl', '--disable-webgl2', '--disable-gpu'] })
    try {
      const page = await browser.newPage()
      const response = await page.goto(url('/selection'), { waitUntil: 'networkidle' })
      expect(response?.status()).toBe(200)
      expect(await page.title()).not.toContain('500')
      const fallback = page.locator('.selection-page__fallback')
      await fallback.waitFor({ state: 'visible', timeout: 10_000 })
      expect(await fallback.getAttribute('data-reason')).toBe('no-webgl')
      expect(await fallback.locator('[data-book-id]').count()).toBe(5)
      expect(await fallback.locator('[data-book-id]').first().textContent()).toContain('The Index of Lost Margins')
      expect(await page.locator('section.row-card canvas').count()).toBe(0)

      const profile = await browser.newPage()
      const profileResponse = await profile.goto(url('/profile'), { waitUntil: 'networkidle' })
      expect(profileResponse?.status()).toBe(200)
      expect(await profile.title()).not.toContain('500')
      const rows = profile.locator('section.row-card')
      await rows.first().locator('.row-card__fallback').waitFor({ state: 'visible', timeout: 10_000 })
      expect(await rows.first().locator('.row-card__fallback-status').textContent()).toContain('3D view unavailable')
      expect(await rows.first().locator('canvas').count()).toBe(0)
      await profile.close()
      await page.close()
    }
    finally {
      await browser.close()
    }
  })
})
