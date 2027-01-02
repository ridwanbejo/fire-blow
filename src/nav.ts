export interface Spot {
  x: number
  z: number
  /** Height, where it matters whether something is on the ground or on a roof. */
  y?: number
}

/** A staircase: the places to pass from the ground to the roof. */
export type Stairs = Spot[]

/** How high one stands at a place: null where nobody can, undefined where there is no upper layer at all. */
type Height = (x: number, z: number, upper: boolean) => number | null | undefined

/** A place to walk to. To some one gets only over stairs, or with a jump off a roof. */
export interface Step extends Spot {
  over?: { points: Spot[]; jump: boolean }
}

const STEP = 0.85 // metres one can step up
const LEVEL = 2 // metres of height that still count as the same floor
const FALL = 3 // cells one gets past the edge of a roof

/**
 * A square grid of free and blocked cells that finds ways around walls, up stairs and down from roofs. With `decks` there is a
 * second layer of cells above the first, for bridges and upper floors that one can also walk under.
 */
export class NavGrid {
  readonly cells: number
  private open: Uint8Array
  /** Free cells, pockets included. */
  private clean: Uint8Array
  private heights: Float32Array
  /** The open cells that are not on a roof. */
  private ground: number[] = []
  private roofs: number[] = []
  /** From a cell to others that are not beside it. */
  private links = new Map<number, { to: number; cost: number; over: NonNullable<Step['over']> }[]>()
  private stairs: Stairs[]
  private height: Height
  /** Whether no wall is in the way of a jump off an upper floor. */
  private passes: (from: Spot, to: Spot) => boolean
  /** Cells of one layer, and of all. */
  private layer: number
  private size: number
  /** Cells of the ground with a deck above them, where nobody lands. */
  private covered: Uint8Array
  private half: number
  private cell: number

  constructor(half: number, height: Height, stairs: Stairs[] = [], cell = 1.5, decks = false, passes: (from: Spot, to: Spot) => boolean = () => true) {
    this.passes = passes
    this.half = half
    this.cell = cell
    this.cells = Math.floor((2 * half) / cell)
    this.height = height
    this.stairs = stairs
    this.layer = this.cells ** 2
    this.size = this.layer * (decks ? 2 : 1)
    this.heights = new Float32Array(this.size)
    this.open = new Uint8Array(this.size)
    this.clean = new Uint8Array(this.size)
    this.covered = new Uint8Array(this.layer)
    this.refresh({ x: 0, z: 0 }, Infinity)
  }

  /** Looks again at the cells around a spot. */
  refresh(around: Spot, radius: number) {
    for (let i = 0; i < this.open.length; i++) {
      const { x, z } = this.spot(i)
      if (Math.hypot(x - around.x, z - around.z) >= radius) continue
      const height = this.height(x, z, i >= this.layer)
      this.clean[i] = height == null ? 0 : 1
      if (i >= this.layer) this.covered[i - this.layer] = height === undefined ? 0 : 1
      this.heights[i] = height ?? 0
    }
    this.open.set(this.clean)
    this.closePockets()
  }

  /** Keeps only the largest connected area and the roofs that stairs lead to, so nobody ends up somewhere without a way out. */
  private closePockets() {
    const seen = new Uint8Array(this.layer)
    let largest: number[] = []
    for (let first = 0; first < seen.length; first++) {
      if (!this.open[first] || seen[first]) continue
      const found = [first]
      seen[first] = 1
      for (const i of found) {
        const x = i % this.cells
        for (const j of [x > 0 ? i - 1 : -1, x < this.cells - 1 ? i + 1 : -1, i - this.cells, i + this.cells]) {
          if (!(j >= 0 && j < this.layer) || !this.open[j] || seen[j] || Math.abs(this.heights[j] - this.heights[i]) > STEP) continue
          seen[j] = 1
          found.push(j)
        }
      }
      if (found.length > largest.length) largest = found
    }
    this.open.fill(0)
    for (const i of largest) this.open[i] = 1
    this.ground = largest
    this.roofs = []
    this.links.clear()
    const link = (from: number, to: number, cost: number, points: Spot[], jump: boolean) => this.links.set(from, [...(this.links.get(from) ?? []), { to, cost, over: { points, jump } }])
    for (const points of this.stairs) {
      const top = points.at(-1)!
      // In a narrow place, such as a wagon or a doorway, the cell at an end can be half a wall: then the free one next to it.
      const beside = (end: Spot, free: Uint8Array) => {
        const at = this.index(end)
        return [at, at - 1, at + 1, at - this.cells, at + this.cells].find((i) => free[i] && (i === at || this.level(i, end))) ?? at
      }
      const foot = beside(points[0], this.open)
      const roof = beside(top, this.clean)
      if (!this.open[foot] || !this.clean[roof]) continue
      const cost = points.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z) : 0), 0) / this.cell
      link(foot, roof, cost, points, false)
      link(roof, foot, cost, [...points].reverse(), false)
      if (this.open[roof]) continue
      const found = [roof]
      this.open[roof] = 1
      for (const i of found) for (const j of [i - 1, i + 1, i - this.cells, i + this.cells]) if (this.clean[j] && !this.open[j] && j >= this.layer === i >= this.layer && Math.abs(this.heights[j] - this.heights[i]) <= STEP) found.push(j) && (this.open[j] = 1)
      this.roofs.push(...found)
      for (const i of found) {
        for (const way of [-1, 1, -this.cells, this.cells]) {
          if (i >= this.layer && this.open[i + way]) continue // still on the deck
          const j = Array.from({ length: FALL }, (_, k) => (i % this.layer) + (k + 1) * way).find((j) => j < this.layer && this.open[j] && !this.covered[j])
          if (j !== undefined && this.heights[i] - this.heights[j] > LEVEL && (i < this.layer || this.passes(this.spot(i), this.spot(j)))) link(i, j, Math.abs(j - i) / Math.abs(way) + 2, [this.spot(j)], true)
        }
      }
    }
  }

  private spot(i: number) {
    return { x: ((i % this.cells) + 0.5) * this.cell - this.half, y: this.heights[i], z: (Math.floor((i % this.layer) / this.cells) + 0.5) * this.cell - this.half }
  }

  /** Whether a cell is on the floor of a place. */
  private level(i: number, { y }: Spot) {
    return y === undefined || Math.abs(this.heights[i] - y) < LEVEL
  }

  private index({ x, y, z }: Spot) {
    const at = (v: number) => Math.min(this.cells - 1, Math.max(0, Math.floor((v + this.half) / this.cell)))
    const i = at(z) * this.cells + at(x)
    return this.size > this.layer && y !== undefined && y > this.heights[i] + LEVEL ? i + this.layer : i
  }

  /** Whether one can be there, at the height of `at` if it has one. */
  free(at: Spot) {
    const i = this.index(at)
    return Math.max(Math.abs(at.x), Math.abs(at.z)) < this.half && this.open[i] === 1 && this.level(i, at)
  }

  /** A free place on the ground, or on a roof if there is one with stairs. */
  random(roof = false): Spot {
    const cells = roof && this.roofs.length ? this.roofs : this.ground
    return this.spot(cells[Math.floor(Math.random() * cells.length)])
  }

  /** Whether the straight line crosses only free cells of one floor. */
  clear(a: Spot, b: Spot) {
    if (!this.level(this.index(b), b)) return false
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (this.cell / 3))
    for (let i = 1; i <= steps; i++) {
      const t = i / steps
      const cell = this.index({ x: a.x + (b.x - a.x) * t, y: a.y, z: a.z + (b.z - a.z) * t })
      if (!this.open[cell] || !this.level(cell, a) || (i === steps && cell !== this.index(b))) return false
    }
    return true
  }

  /** The point to walk to next on the way from a to b: b itself, or the last visible bend before it. */
  next(a: Spot, b: Spot): Step {
    if (this.clear(a, b)) return b
    const path = this.path(a, this.closest(b))
    for (let i = path.length - 1; i > 0; i--) if (this.clear(a, path[i])) return path[i]
    return path[0] ?? b
  }

  /** The closest free cell, for goals right beside a wall. */
  nearest(at: Spot): Spot {
    return this.spot(this.closest(at))
  }

  private closest(at: Spot) {
    const goal = this.index({ x: at.x, z: at.z })
    const [x, z] = [goal % this.cells, Math.floor(goal / this.cells)]
    const layers = at.y === undefined || this.size === this.layer ? [0] : [0, this.layer]
    for (let ring = 0; ring < this.cells; ring++) {
      let best = -1
      let least = Infinity
      for (let j = Math.max(0, z - ring); j <= Math.min(this.cells - 1, z + ring); j++) {
        for (let i = Math.max(0, x - ring); i <= Math.min(this.cells - 1, x + ring); i++) {
          const away = Math.hypot(i - x, j - z)
          for (const layer of layers) {
            const cell = layer + j * this.cells + i
            if (this.open[cell] && this.level(cell, at) && away < least) [best, least] = [cell, away]
          }
        }
      }
      if (best >= 0) return best
    }
    return goal
  }

  /** A* over the eight neighbours and the links, without the start cell. Empty when there is no way. */
  private path(at: Spot, goal: number): Step[] {
    const n = this.cells
    const start = this.index(at)
    const cost = new Map([[start, 0]])
    const from = new Map<number, { i: number; over?: Step['over'] }>()
    const far = (i: number) => Math.hypot((i % n) - (goal % n), Math.floor((i % this.layer) / n) - Math.floor((goal % this.layer) / n))
    // Entries stay sorted by estimate, lowest last.
    const queue: [number, number][] = [[start, 0]]
    const done = new Set<number>()
    const reach = (i: number, j: number, step: number, over?: Step['over']) => {
      const g = cost.get(i)! + step
      if (g >= (cost.get(j) ?? Infinity)) return
      cost.set(j, g)
      from.set(j, { i, over })
      const estimate = g + far(j)
      let [lo, hi] = [0, queue.length]
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (queue[mid][1] > estimate) lo = mid + 1
        else hi = mid
      }
      queue.splice(lo, 0, [j, estimate])
    }
    while (queue.length) {
      const [i] = queue.pop()!
      if (i === goal) break
      if (done.has(i)) continue
      done.add(i)
      const [x, z] = [i % n, Math.floor((i % this.layer) / n)]
      const base = i - (i % this.layer)
      for (const { to, cost, over } of this.links.get(i) ?? []) reach(i, to, cost, over)
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [nx, nz] = [x + dx, z + dz]
          if ((!dx && !dz) || nx < 0 || nz < 0 || nx >= n || nz >= n) continue
          const j = base + nz * n + nx
          if (!this.open[j] || (i === start ? !this.level(j, at) : Math.abs(this.heights[j] - this.heights[i]) > STEP)) continue
          if (dx && dz && !(this.open[base + z * n + nx] && this.open[base + nz * n + x])) continue // no squeezing past corners
          reach(i, j, Math.hypot(dx, dz))
        }
      }
    }
    if (!from.has(goal)) return []
    const path: Step[] = []
    for (let i = goal; i !== start; i = from.get(i)!.i) path.push({ ...this.spot(i), over: from.get(i)!.over })
    return path.reverse()
  }
}
