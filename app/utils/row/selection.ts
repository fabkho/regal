// The row's optional host selection contract (RegalBooksRow's `selection`):
// a host can intercept a Book activation before Regal's own pick, measure the
// actual mesh in viewport CSS pixels, hold that one mesh/the row and release
// it idempotently. Plain numbers and arrays only: a host never imports Three.
//
// Coordinates: viewport CSS px, origin at the viewport's top-left (the same
// as getBoundingClientRect, so page scroll is included); metres for poses and
// camera positions; NDC is never exposed. All face corners are in a fixed
// order (see ROW_SELECTION_FACES): bottom-left, bottom-right, top-right,
// top-left as seen from outside the face, with +y up.
import type { Book } from '#layers/regal/shared/types/book'

/** What activated the Book. */
export type RowSelectionTrigger = 'pointer' | 'keyboard' | 'host'

/** Where the activation came from. */
export type RowSelectionOrigin = 'canvas' | 'scroller' | 'accessible-list' | 'host'

/** Why an active hold was invalidated; the host must cancel its flight and release. */
export type RowSelectionInvalidation = 'context-lost' | 'removed' | 'source-changed' | 'resize' | 'layout' | 'reduced-motion' | 'unmount'

/** Why the row's 3D surface is not available (the `#fallback` slot's reason). */
export type RowUnavailableReason = 'no-webgl' | 'error' | 'context-lost'

/** A box in viewport CSS px. */
export interface RowSelectionRect {
  left: number
  top: number
  width: number
  height: number
}

/** A viewport CSS px point. */
export type RowSelectionPoint = [number, number]

/** A point in the unit box's local mesh space (metres), before the mesh matrix. */
export type RowSelectionLocalPoint = [number, number, number]

/** The orientated box's faces, as Three's BoxGeometry material order names them. */
export type RowSelectionFace = 'front' | 'back' | 'spine' | 'fore' | 'head' | 'tail'

/** Projected corners of each face: 4 points in the fixed order documented above. */
export type RowSelectionCorners = Record<RowSelectionFace, [RowSelectionPoint, RowSelectionPoint, RowSelectionPoint, RowSelectionPoint]>

/** Local corners of each face on the unit box: 4 points in the fixed order documented above. */
export type RowSelectionLocalCorners = Record<RowSelectionFace, [RowSelectionLocalPoint, RowSelectionLocalPoint, RowSelectionLocalPoint, RowSelectionLocalPoint]>

/** The camera's view offset when broken out (null in the card). */
export interface RowSelectionViewOffset {
  fullWidth: number
  fullHeight: number
  x: number
  y: number
  width: number
  height: number
}

/** Everything a host needs to reproduce the row's current perspective for this mesh. */
export interface RowSelectionMeasure {
  bookId: string
  /** The face the selection starts on (front); reserved for M1's flip. */
  face: 'front' | 'back'
  /** Tight AABB of all six projected faces, unclipped, in viewport CSS px. */
  rect: RowSelectionRect
  /** Visible part of the canvas in viewport CSS px, or null if nothing of it shows. */
  clip: RowSelectionRect | null
  /** Projected corners of each face (see RowSelectionFace), viewport CSS px. */
  corners: RowSelectionCorners
  /** The mesh's actual world pose and size at measure time (world metres / quaternion xyzw). */
  pose: {
    position: [number, number, number]
    quaternion: [number, number, number, number]
    thickness: number
    height: number
    depth: number
  }
  /** The live camera's projection parameters (nDC uses projectionMatrix; this is for M1's own volume). */
  camera: {
    fov: number
    aspect: number
    position: [number, number, number]
    quaternion: [number, number, number, number]
    viewOffset: RowSelectionViewOffset | null
  }
  /** The canvas element in viewport CSS px and its CSS/pixel ratio. */
  canvas: {
    rect: RowSelectionRect
    cssWidth: number
    cssHeight: number
    pixelRatio: number
  }
  /** performance.now() at measure time; stale after any invalidation. */
  time: number
}

/** What the delegate receives synchronously before Regal's default activation. */
export interface RowSelection {
  id: string
  book: Book
  trigger: RowSelectionTrigger
  origin: RowSelectionOrigin
  /** The original activation event, non-reactive (undefined for host calls). */
  event?: Event
  /** Read-only; null when unavailable/not laid out/context lost or the Book is gone. */
  measure: () => RowSelectionMeasure | null
  /** True when this Book/row is held (idempotent); a new held Book supersedes the previous one. */
  hold: () => boolean
  /** Idempotent; restores the held mesh and row input; never touches history or Regal's pick. */
  release: () => void
  /** Fires once for the first invalidation of this hold; unsubscribe with the returned function. */
  onInvalidate: (listener: (reason: RowSelectionInvalidation) => void) => () => void
}

/** Return true to consume the activation; anything else (or a throw) runs Regal's default path. */
export type RowSelectionDelegate = (selection: RowSelection) => boolean

/** The faces' local corners on the unit BoxGeometry (1×1×1, scaled by the mesh matrix). */
export const ROW_SELECTION_FACE_LOCAL_CORNERS: RowSelectionLocalCorners = {
  // +x cover face, seen from +x: right is -z, up is +y.
  front: [
    [0.5, -0.5, 0.5],
    [0.5, -0.5, -0.5],
    [0.5, 0.5, -0.5],
    [0.5, 0.5, 0.5],
  ],
  // -x back face, seen from -x: right is +z, up is +y.
  back: [
    [-0.5, -0.5, -0.5],
    [-0.5, -0.5, 0.5],
    [-0.5, 0.5, 0.5],
    [-0.5, 0.5, -0.5],
  ],
  // +z spine face, seen from +z: right is +x, up is +y.
  spine: [
    [-0.5, -0.5, 0.5],
    [0.5, -0.5, 0.5],
    [0.5, 0.5, 0.5],
    [-0.5, 0.5, 0.5],
  ],
  // -z fore-edge face, seen from -z: right is -x, up is +y.
  fore: [
    [0.5, -0.5, -0.5],
    [-0.5, -0.5, -0.5],
    [-0.5, 0.5, -0.5],
    [0.5, 0.5, -0.5],
  ],
  // +y head edge: (x, z) ring bottom-left to bottom-right as seen from +x.
  head: [
    [-0.5, 0.5, -0.5],
    [0.5, 0.5, -0.5],
    [0.5, 0.5, 0.5],
    [-0.5, 0.5, 0.5],
  ],
  // -y tail edge.
  tail: [
    [-0.5, -0.5, -0.5],
    [0.5, -0.5, -0.5],
    [0.5, -0.5, 0.5],
    [-0.5, -0.5, 0.5],
  ],
}

export const ROW_SELECTION_FACES: readonly RowSelectionFace[] = ['front', 'back', 'spine', 'fore', 'head', 'tail']

/**
 * Three's matrices are column-major arrays (Matrix4.elements):
 * out = m * [x, y, z, 1], returning [x, y, z, w].
 */
export function transformRowPoint(matrix: ArrayLike<number>, point: readonly [number, number, number]): [number, number, number, number] {
  const [x, y, z] = point
  return [
    matrix[0]! * x + matrix[4]! * y + matrix[8]! * z + matrix[12]!,
    matrix[1]! * x + matrix[5]! * y + matrix[9]! * z + matrix[13]!,
    matrix[2]! * x + matrix[6]! * y + matrix[10]! * z + matrix[14]!,
    matrix[3]! * x + matrix[7]! * y + matrix[11]! * z + matrix[15]!,
  ]
}

/**
 * Projects a point through `projectionMatrix` (world→clip) and maps NDC into
 * the canvas' viewport CSS rect. Returns null when the point is behind the
 * camera (clip w <= 0).
 */
export function projectRowPoint(
  projectionMatrix: ArrayLike<number>,
  point: readonly [number, number, number, number],
  canvasRect: RowSelectionRect,
): RowSelectionPoint {
  const [x, y, z, w] = point
  const cx = projectionMatrix[0]! * x + projectionMatrix[4]! * y + projectionMatrix[8]! * z + projectionMatrix[12]! * w
  const cy = projectionMatrix[1]! * x + projectionMatrix[5]! * y + projectionMatrix[9]! * z + projectionMatrix[13]! * w
  const cw = projectionMatrix[3]! * x + projectionMatrix[7]! * y + projectionMatrix[11]! * z + projectionMatrix[15]! * w
  const inv = cw === 0 ? Number.POSITIVE_INFINITY : 1 / cw
  const ndcX = cx * inv
  const ndcY = cy * inv
  return [canvasRect.left + (ndcX * 0.5 + 0.5) * canvasRect.width, canvasRect.top + (1 - (ndcY * 0.5 + 0.5)) * canvasRect.height]
}

/**
 * Projects the unit box's six faces with the mesh's world matrix, the camera's
 * world inverse (view matrix) and the camera's projection matrix.
 */
export function projectRowBox(
  matrixWorld: ArrayLike<number>,
  projectionMatrix: ArrayLike<number>,
  canvasRect: RowSelectionRect,
  viewMatrix?: ArrayLike<number>,
): RowSelectionCorners {
  const corners = {} as RowSelectionCorners
  for (const face of ROW_SELECTION_FACES) {
    const local = ROW_SELECTION_FACE_LOCAL_CORNERS[face]
    corners[face] = local.map((point) => {
      const world = transformRowPoint(matrixWorld, point)
      const view = viewMatrix
        ? transformRowPoint(viewMatrix, [world[0], world[1], world[2]])
        : world
      return projectRowPoint(projectionMatrix, view, canvasRect)
    }) as RowSelectionCorners[typeof face]
  }
  return corners
}

/** The tight axis-aligned box around points, viewport CSS px. */
export function rowRectFromPoints(points: readonly RowSelectionPoint[]): RowSelectionRect {
  if (!points.length) return { left: 0, top: 0, width: 0, height: 0 }
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  let right = Number.NEGATIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const [x, y] of points) {
    if (x < left) left = x
    if (x > right) right = x
    if (y < top) top = y
    if (y > bottom) bottom = y
  }
  return { left, top, width: right - left, height: bottom - top }
}

/** The tight AABB of all projected face corners. */
export function rowSelectionRect(corners: RowSelectionCorners): RowSelectionRect {
  const points: RowSelectionPoint[] = []
  for (const face of ROW_SELECTION_FACES) points.push(...corners[face])
  return rowRectFromPoints(points)
}

/** Intersects a rect with any number of clips; null when nothing is left. */
export function clipRowRect(rect: RowSelectionRect, clips: readonly RowSelectionRect[]): RowSelectionRect | null {
  let left = rect.left
  let top = rect.top
  let right = rect.left + rect.width
  let bottom = rect.top + rect.height
  for (const clip of clips) {
    left = Math.max(left, clip.left)
    top = Math.max(top, clip.top)
    right = Math.min(right, clip.left + clip.width)
    bottom = Math.min(bottom, clip.top + clip.height)
  }
  if (right <= left || bottom <= top) return null
  return { left, top, width: right - left, height: bottom - top }
}

/** Whether the row can measure a mesh right now (null cases are part of the contract). */
export interface RowSelectionReadiness {
  contextLost: boolean
  intro: 'waiting' | 'playing' | 'done'
  visible: boolean
  laidOut: boolean
  hasMesh: boolean
  /** The mesh's own visibility flag before a hold (held meshes are measured though hidden). */
  meshVisible: boolean
  held: boolean
  canvasWidth: number
  canvasHeight: number
}

/** True when a real mesh projection can be returned; false means measure() returns null. */
export function rowSelectionReady(state: RowSelectionReadiness): boolean {
  if (state.contextLost) return false
  if (!state.visible || !state.laidOut) return false
  if (state.intro === 'waiting') return false
  if (!state.hasMesh) return false
  if (!state.meshVisible && !state.held) return false
  return state.canvasWidth > 0 && state.canvasHeight > 0
}
