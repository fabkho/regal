// A flick: a quick sideways drag let go, turning the picked Book over.
// Shared by the row (row/Books.vue) and the Stage (books/Meshes.vue) so both
// feel the same. Pure, so it's unit-testable; the scenes drive it.

/** Px per ms of sideways speed a release must carry to count as a flick. */
export const FLICK_SPEED = 0.9

/** Ms without a move that counts as held still: no flick, and no glide. */
export const FLICK_REST_MS = 80

export interface FlickReading {
  /** A drag was under way when the pointer let go. */
  dragging: boolean
  /** The smoothed sideways speed (px per ms, signed). */
  speed: number
  /** Ms since the last move event. */
  idleMs: number
}

/** Whether the release turns the picked Book over: fast, and not rested first. */
export function isFlick({ dragging, speed, idleMs }: FlickReading): boolean {
  return dragging && Math.abs(speed) > FLICK_SPEED && idleMs < FLICK_REST_MS
}

/** Folds one move's sideways speed into the smoothed speed, as the row always has. */
export function smoothSpeed(previous: number, dx: number, dtMs: number): number {
  return previous * 0.5 + (dx / Math.max(1, dtMs)) * 0.5
}
