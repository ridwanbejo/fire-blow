import { type BufferAttribute, PlaneGeometry, Vector3 } from 'three'

const [COLUMNS, ROWS] = [18, 12]
const STEP = 1 / 60 // seconds
const WEIGHT = 0.16 // kg per square metre
const AIR = 1.2 // kg per cubic metre
const LINKS = [[1, 0], [0, 1], [1, 1], [1, -1], [2, 0], [0, 2]] // to neighbours, crosswise against shearing, and two apart against folding

/** A piece of cloth, held at its left edge, in gusts of wind. */
export class Cloth {
  readonly geometry: PlaneGeometry
  private points: Vector3[]
  private before: Vector3[]
  private links: { a: number; b: number; length: number }[] = []
  private time = Math.random() * 100
  private left = 0

  constructor(width: number, height: number) {
    this.geometry = new PlaneGeometry(width, height, COLUMNS, ROWS).translate(width / 2, 0, 0)
    const { position } = this.geometry.attributes
    this.points = Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position as BufferAttribute, i))
    this.before = this.points.map((p) => p.clone())
    for (let y = 0; y <= ROWS; y++) {
      for (let x = 0; x <= COLUMNS; x++) {
        for (const [dx, dy] of LINKS) {
          if (x + dx > COLUMNS || y + dy < 0 || y + dy > ROWS) continue
          const [a, b] = [y * (COLUMNS + 1) + x, (y + dy) * (COLUMNS + 1) + x + dx]
          this.links.push({ a, b, length: this.points[a].distanceTo(this.points[b]) })
        }
      }
    }
    for (let t = 0; t < 4; t += STEP) this.step() // it has been flying for a while
    this.show()
  }

  update(dt: number) {
    this.left = Math.min(this.left + dt, 3 * STEP) // after a hitch it goes on from where it was
    if (this.left < STEP) return
    for (; this.left >= STEP; this.left -= STEP) this.step()
    this.show()
  }

  private step() {
    this.time += STEP
    const { points, before, time } = this
    const wide = COLUMNS + 1
    const [across, down, normal, speed] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()]
    const strength = 6.5 + 2 * Math.sin(0.7 * time) + 1.2 * Math.sin(1.9 * time + 1)
    points.forEach((p, i) => {
      const [x, y] = [i % wide, Math.floor(i / wide)]
      if (x === 0) return // tied to the pole
      speed.copy(p).sub(before[i])
      before[i].copy(p)
      // Gusts drift along the cloth, so it never moves as one.
      const wind = new Vector3(strength, 0.5 * Math.sin(2.3 * time + y / 3), 1.6 * Math.sin(5.1 * time - x / 2.4 + y / 5) + 1.3 * Math.sin(2.9 * time - x / 5))
      across.copy(points[x < COLUMNS ? i + 1 : i]).sub(points[i - 1])
      down.copy(points[y < ROWS ? i + wide : i]).sub(points[y > 0 ? i - wide : i])
      normal.crossVectors(across, down).normalize()
      // Only wind that blows against the cloth pushes it.
      const push = wind.addScaledVector(speed, -1 / STEP).dot(normal)
      const pressure = (0.5 * AIR * push * Math.abs(push)) / WEIGHT
      p.addScaledVector(speed, 0.99).addScaledVector(normal, pressure * STEP ** 2)
      p.y -= 9.81 * STEP ** 2
    })
    for (let round = 0; round < 6; round++) {
      for (const { a, b, length } of this.links) {
        const [heldA, heldB] = [a % wide === 0, b % wide === 0]
        if (heldA && heldB) continue
        across.copy(points[b]).sub(points[a])
        const far = across.length()
        across.multiplyScalar((far - length) / far / (heldA || heldB ? 1 : 2))
        if (!heldA) points[a].add(across)
        if (!heldB) points[b].sub(across)
      }
    }
  }

  private show() {
    const { position } = this.geometry.attributes
    this.points.forEach(({ x, y, z }, i) => position.setXYZ(i, x, y, z))
    position.needsUpdate = true
    this.geometry.computeVertexNormals()
  }
}
