import { Euler, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  clipRowRect,
  projectRowBox,
  projectRowPoint,
  ROW_SELECTION_FACE_LOCAL_CORNERS,
  ROW_SELECTION_FACES,
  rowRectFromPoints,
  rowSelectionReady,
  rowSelectionRect,
  transformRowPoint,
} from '../../app/utils/row/selection'
import type { RowSelectionRect } from '../../app/utils/row/selection'

const canvas = (left = 0, top = 0, width = 100, height = 100): RowSelectionRect => ({ left, top, width, height })

describe('row selection local box corners', () => {
  it('names all six BoxGeometry faces (+x front, -x back, +z spine, -z fore, +y head, -y tail)', () => {
    expect(ROW_SELECTION_FACES).toEqual(['front', 'back', 'spine', 'fore', 'head', 'tail'])
    for (const face of ROW_SELECTION_FACES) {
      const corners = ROW_SELECTION_FACE_LOCAL_CORNERS[face]
      expect(corners).toHaveLength(4)
      for (const [x] of corners) expect(Math.abs(x)).toBe(0.5)
      for (const [, y] of corners) expect(Math.abs(y)).toBe(0.5)
      for (const [, , z] of corners) expect(Math.abs(z)).toBe(0.5)
      for (const [x, y, z] of corners) expect(Number.isFinite(x + y + z)).toBe(true)
    }
    for (const [x] of ROW_SELECTION_FACE_LOCAL_CORNERS.front) expect(x).toBe(0.5)
    for (const [x] of ROW_SELECTION_FACE_LOCAL_CORNERS.back) expect(x).toBe(-0.5)
    for (const [, , z] of ROW_SELECTION_FACE_LOCAL_CORNERS.spine) expect(z).toBe(0.5)
    for (const [, , z] of ROW_SELECTION_FACE_LOCAL_CORNERS.fore) expect(z).toBe(-0.5)
    for (const [, y] of ROW_SELECTION_FACE_LOCAL_CORNERS.head) expect(y).toBe(0.5)
    for (const [, y] of ROW_SELECTION_FACE_LOCAL_CORNERS.tail) expect(y).toBe(-0.5)
  })
})

describe('row selection projection', () => {
  it('transforms a point with a column-major matrix (same as Three)', () => {
    const matrix = new Matrix4().compose(
      new Vector3(1.2, -0.4, 0.3),
      new Quaternion().setFromEuler(new Euler(0.2, -0.5, 0.3, 'XYZ')),
      new Vector3(0.1, 0.3, 0.05),
    )
    const point: [number, number, number] = [0.5, -0.5, 0.25]
    const ours = transformRowPoint(matrix.elements, point)
    const three = new Vector3(...point).applyMatrix4(matrix)
    expect(ours[0]).toBeCloseTo(three.x, 10)
    expect(ours[1]).toBeCloseTo(three.y, 10)
    expect(ours[2]).toBeCloseTo(three.z, 10)
    expect(ours[3]).toBeCloseTo(1, 10)
  })

  it('projects a centred unit box to the canvas middle with an identity projection', () => {
    const identity = new Matrix4().elements
    const rect = canvas(0, 0, 100, 100)
    const corners = projectRowBox(identity, identity, rect)
    // Front (+x) is in the fixed order bottom-left, bottom-right, top-right, top-left.
    expect(corners.front).toEqual([[75, 75], [75, 75], [75, 25], [75, 25]])
    expect(rowSelectionRect(corners)).toEqual({ left: 25, top: 25, width: 50, height: 50 })
  })

  it('maps a viewport point through the canvas CSS rect and page scroll offset', () => {
    const point: [number, number, number, number] = [0.5, 0.5, 0, 1]
    const rect = canvas(10, 20, 200, 100)
    // identity -> NDC (0.5, 0.5) -> x 10 + 0.75 * 200, y 20 + 0.25 * 100
    expect(projectRowPoint(new Matrix4().elements, point, rect)).toEqual([160, 45])
  })

  it('projects the oriented mesh with the real camera exactly like Three (pose/corners/rect)', () => {
    const position = new Vector3(0.85837, 0.09216, -0.06313)
    const quaternion = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.12)
    const scale = new Vector3(0.01516, 0.18432, 0.1235)
    const meshMatrix = new Matrix4().compose(position, quaternion, scale)

    const camera = new PerspectiveCamera(30, 340 / 298, 0.03, 20)
    camera.position.set(0.8556, 0.13 + 1.05 * Math.sin((14 * Math.PI) / 180), 1.05 * Math.cos((14 * Math.PI) / 180))
    camera.lookAt(0.8556, 0.13, 0)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()

    const rect = canvas(25, 534.78, 340, 298)
    const corners = projectRowBox(meshMatrix.elements, camera.projectionMatrix.elements, rect, camera.matrixWorldInverse.elements)

    const threePoint = (local: [number, number, number]): [number, number] => {
      const world = new Vector3(...local).applyMatrix4(meshMatrix)
      const ndc = world.clone().project(camera)
      return [rect.left + (ndc.x * 0.5 + 0.5) * rect.width, rect.top + (1 - (ndc.y * 0.5 + 0.5)) * rect.height]
    }
    for (const face of ROW_SELECTION_FACES) {
      corners[face].forEach((point, index) => {
        const expected = threePoint(ROW_SELECTION_FACE_LOCAL_CORNERS[face][index]!)
        expect(point[0]).toBeCloseTo(expected[0], 6)
        expect(point[1]).toBeCloseTo(expected[1], 6)
      })
    }

    const all = ROW_SELECTION_FACES.flatMap(face => corners[face])
    const expectedRect = rowRectFromPoints(all.map(([x, y]) => [x, y]))
    expect(rowSelectionRect(corners)).toEqual(expectedRect)
    expect(expectedRect.left).toBeGreaterThan(0)
    expect(expectedRect.top).toBeGreaterThan(0)
    expect(expectedRect.left + expectedRect.width).toBeLessThan(rect.width)
    expect(expectedRect.top + expectedRect.height).toBeLessThan(rect.top + rect.height)
  })
})

describe('row selection clip rect', () => {
  it('intersects the canvas rect with its clipping ancestors and the viewport', () => {
    const rect = canvas(20, 520, 300, 200)
    const viewport = canvas(0, 0, 390, 844)
    const card = canvas(24, 534.78, 342, 300)
    const clip = clipRowRect(rect, [viewport, card])
    expect(clip).not.toBeNull()
    expect(clip!.left).toBeCloseTo(24)
    expect(clip!.top).toBeCloseTo(534.78)
    expect(clip!.width).toBeCloseTo(296)
    expect(clip!.height).toBeCloseTo(185.22)
  })

  it('returns null when nothing of the rect is visible', () => {
    expect(clipRowRect(canvas(500, 0, 100, 100), [canvas(0, 0, 390, 844)])).toBeNull()
    expect(clipRowRect(canvas(0, 0, 100, 100), [canvas(100, 0, 50, 50)])).toBeNull()
  })
})

describe('rowSelectionReady', () => {
  const ready = {
    contextLost: false,
    intro: 'done' as const,
    visible: true,
    laidOut: true,
    hasMesh: true,
    meshVisible: true,
    held: false,
    canvasWidth: 340,
    canvasHeight: 298,
  }

  it('is true for a visible, laid-out mesh once the intro is done (or playing)', () => {
    expect(rowSelectionReady(ready)).toBe(true)
    expect(rowSelectionReady({ ...ready, intro: 'playing' })).toBe(true)
  })

  it('is false for every unavailable/waiting/hidden case listed in the contract', () => {
    expect(rowSelectionReady({ ...ready, contextLost: true })).toBe(false)
    expect(rowSelectionReady({ ...ready, visible: false })).toBe(false)
    expect(rowSelectionReady({ ...ready, laidOut: false })).toBe(false)
    expect(rowSelectionReady({ ...ready, intro: 'waiting' })).toBe(false)
    expect(rowSelectionReady({ ...ready, hasMesh: false })).toBe(false)
    expect(rowSelectionReady({ ...ready, meshVisible: false })).toBe(false)
    expect(rowSelectionReady({ ...ready, canvasWidth: 0 })).toBe(false)
    expect(rowSelectionReady({ ...ready, canvasHeight: 0 })).toBe(false)
  })

  it('still measures a mesh hidden by its own hold', () => {
    expect(rowSelectionReady({ ...ready, meshVisible: false, held: true })).toBe(true)
  })
})
