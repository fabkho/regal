import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { FLICK_REST_MS, FLICK_SPEED, isFlick, smoothSpeed } from '../../app/utils/books/flick'

const row = readFileSync(new URL('../../app/components/row/Books.vue', import.meta.url), 'utf8')
const meshes = readFileSync(new URL('../../app/components/books/Meshes.vue', import.meta.url), 'utf8')

describe('isFlick (the sideways flick-to-flip, the row and the Stage share it)', () => {
  it('a fast release flicks, either direction', () => {
    expect(isFlick({ dragging: true, speed: FLICK_SPEED + 0.1, idleMs: 0 })).toBe(true)
    expect(isFlick({ dragging: true, speed: -(FLICK_SPEED + 0.1), idleMs: 0 })).toBe(true)
  })

  it('too slow is no flick: the release glides on instead', () => {
    expect(isFlick({ dragging: true, speed: FLICK_SPEED, idleMs: 0 })).toBe(false)
    expect(isFlick({ dragging: true, speed: 0.2, idleMs: 0 })).toBe(false)
  })

  it('rested before letting go is no flick, and not a drag is no flick', () => {
    expect(isFlick({ dragging: true, speed: FLICK_SPEED + 1, idleMs: FLICK_REST_MS })).toBe(false)
    expect(isFlick({ dragging: true, speed: FLICK_SPEED + 1, idleMs: 500 })).toBe(false)
    expect(isFlick({ dragging: false, speed: FLICK_SPEED + 1, idleMs: 0 })).toBe(false)
  })

  it('smoothSpeed folds one move in as the row always has: half old, half the new rate', () => {
    expect(smoothSpeed(0, 16, 16)).toBe(0.5)
    expect(smoothSpeed(1, 0, 16)).toBe(0.5)
    expect(smoothSpeed(0, 10, 1)).toBe(5)
  })

  it('the threshold lives in the one util: neither scene keeps its own', () => {
    expect(row).toContain("from '#layers/regal/app/utils/books/flick'")
    expect(meshes).toContain("from '#layers/regal/app/utils/books/flick'")
    expect(row).not.toContain('FLICK_SPEED =')
    expect(meshes).not.toContain('FLICK_SPEED =')
    expect(meshes).not.toContain('>= 80')
  })

  it('the row and the Stage call the same predicate and the same flip', () => {
    for (const scene of [row, meshes]) {
      expect(scene).toContain('isFlick({ dragging')
      expect(scene).toMatch(/smoothSpeed\(dragSpeed, d[xy], (dt|ms)\)/)
    }
    expect(row).toContain('ctx.pick.value = flip(ctx.pick.value)')
    expect(meshes).toContain('flip()')
  })
})
