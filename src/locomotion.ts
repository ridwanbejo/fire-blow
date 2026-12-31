// Speeds in m/s. RUN matches the foot speed of the pistol-run clip.
export const RUN = 3.2
export const WALK = 1.5
export const CROUCH = 1.2

export type LegClip = 'pistol-run' | 'pistol-run-backward' | 'rifle-run-forward-left' | 'rifle-run-forward-right'

// How fast the feet travel in each clip once the character is 1.8 m tall.
export const CLIP_SPEED: Record<LegClip, number> = {
  'pistol-run': 3.15,
  'pistol-run-backward': 3.37,
  'rifle-run-forward-left': 4.71,
  'rifle-run-forward-right': 4.71,
}

/**
 * Picks the leg clip for a travel angle (radians, 0 = forward, positive = left) and how far the hips
 * must turn so its feet move that way. Only 45-degree strafe clips exist, so a pure strafe turns the
 * hips by the other 45 degrees.
 */
export function legsFor(angle: number): { clip: LegClip; hipYaw: number } {
  const side = Math.sign(angle)
  const a = Math.abs(angle)
  if (a > (100 * Math.PI) / 180) return { clip: 'pistol-run-backward', hipYaw: angle - side * Math.PI }
  if (a < Math.PI / 8) return { clip: 'pistol-run', hipYaw: angle }
  return {
    clip: side > 0 ? 'rifle-run-forward-left' : 'rifle-run-forward-right',
    hipYaw: angle - (side * Math.PI) / 4,
  }
}

// Points in every run clip's cycle where the left and right foot touch down.
export const FOOTFALLS = [0.36, 0.89]

/** Whether a looping 0..1 phase passed `mark` between two frames. */
export const passed = (mark: number, before: number, after: number) =>
  before <= after ? before < mark && mark <= after : before < mark || mark <= after

/** Splits a speed change between shorter steps and slower steps; their product keeps the feet planted. */
export function gait(speed: number, clipSpeed: number) {
  const ratio = speed / clipSpeed
  return { stride: ratio ** 0.7, rate: ratio ** 0.3 }
}
