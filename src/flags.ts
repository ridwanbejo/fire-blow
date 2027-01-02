import type { Spot } from './nav.ts'

/** How close one must stand to take a flag, in metres. */
export const REACH = 2.5
/** How far the upper and the lower flag are from the middle one, as a part of the way from the middle to a base. */
const SPREAD = 0.65
const TAKE = 3 // seconds to lower an enemy flag, and as long again to raise one's own

export interface Flag {
  letter: string
  at: Spot
  /** The team it belongs to, or null while nobody has it. */
  owner: number | null
  /** 1 when team 0 has it fully up, -1 for team 1, 0 when it is down. */
  hold: number
}

const sideOf = (team: number | null) => (team === null ? 0 : team === 0 ? 1 : -1)

/** Nine flags, 1 - 2 - 3 - 2 - 1 from base to base: each base and the two halfway to the middle belong to that team, the three across the middle to nobody. */
export function placeFlags([a, b]: Spot[], free: (near: Spot) => Spot): Flag[] {
  const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }
  // Square to the line between the bases, so that both teams have it equally far.
  const across = { x: ((b.z - a.z) / 2) * SPREAD, z: ((a.x - b.x) / 2) * SPREAD }
  const upper = { x: middle.x + across.x, z: middle.z + across.z }
  const lower = { x: middle.x - across.x, z: middle.z - across.z }
  const half = (s: Spot, t: Spot) => ({ x: (s.x + t.x) / 2, z: (s.z + t.z) / 2 })
  return [a, half(a, upper), half(a, lower), upper, middle, lower, half(b, upper), half(b, lower), b].map((spot, i) => {
    const owner = i < 3 ? 0 : i > 5 ? 1 : null
    return { letter: 'ABCDEFGHI'[i], at: free(spot), owner, hold: sideOf(owner) }
  })
}

/** Moves a flag for the people around it. With both teams there nothing moves, and with nobody it goes back to its owner. */
export function pull(flag: Flag, near: Set<number>, dt: number) {
  if (near.size > 1) return
  const goal = sideOf(near.size ? [...near][0] : flag.owner)
  const step = dt / TAKE
  flag.hold += Math.max(-step, Math.min(step, goal - flag.hold))
  if (flag.owner !== null && flag.hold * sideOf(flag.owner) <= 0) flag.owner = null
  if (near.size && flag.hold === goal) flag.owner = [...near][0]
}

/** Whether a team has the flag and nobody is pulling it down. */
export const safe = (flag: Flag, team: number) => flag.owner === team && Math.abs(flag.hold) === 1

/** The team that has every flag, or null. */
export const holdsAll = (flags: Pick<Flag, 'owner'>[]) => (flags.length && flags.every((f) => f.owner === flags[0].owner) ? flags[0].owner : null)
