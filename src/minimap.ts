import { Box3, Mesh, type Object3D, type Quaternion, Vector3 } from 'three'
import type { Loose } from './arena.ts'
import type { Fighter } from './fighter.ts'
import type { Flag } from './flags.ts'
import type { Spot } from './nav.ts'
import type { Character } from './match.ts'
import { COLORS, NOBODY } from './scenery.ts'

const RANGE = 40 // metres from the centre to the rim
const WALLS = '#a39a8c'
const DETAIL = 6 // pixels per metre

/** The walls seen from above, painted once because a map has many thousand triangles. */
function outline(map: Object3D) {
  const { max } = new Box3().setFromObject(map)
  const half = Math.max(max.x, max.z)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 2 * half * DETAIL
  const ctx = canvas.getContext('2d')!
  ctx.scale(DETAIL, DETAIL)
  ctx.translate(half, half)
  ctx.strokeStyle = ctx.fillStyle = WALLS
  ctx.lineWidth = 0.4 // closes the seams between triangles
  map.traverse((o) => {
    if (!(o instanceof Mesh) || !o.name.startsWith('wall')) return
    const { index, attributes } = o.geometry
    for (let i = 0; i < (index ?? attributes.position).count; i++) {
      const { x, z } = new Vector3().fromBufferAttribute(attributes.position, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld)
      if (i % 3 === 0) ctx.beginPath()
      ctx.lineTo(x, z)
      if (i % 3 < 2) continue
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
  })
  return { canvas, half }
}

/** A round map with one fighter in the middle, looking up. Whoever is out of range sticks to the rim. */
export class Minimap {
  private walls: ReturnType<typeof outline>

  constructor(map: Object3D) {
    this.walls = outline(map)
  }

  draw(canvas: HTMLCanvasElement, centre: Fighter, fighters: Fighter[], loose: Loose[], finds: { at: Spot; gun?: unknown; color: string }[], flags: Flag[], teams: Character[]) {
    const ctx = canvas.getContext('2d')!
    const half = canvas.width / 2
    const radius = half - 12
    const scale = radius / RANGE
    ctx.setTransform(1, 0, 0, 1, half, half)
    ctx.clearRect(-half, -half, canvas.width, canvas.width)

    ctx.save()
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, 2 * Math.PI)
    ctx.fillStyle = '#0b0a09b3'
    ctx.fill()
    ctx.clip()
    ctx.rotate(centre.yaw)
    ctx.scale(scale, scale)
    ctx.translate(-centre.position.x, -centre.position.z)
    const { canvas: walls, half: reach } = this.walls
    ctx.drawImage(walls, -reach, -reach, 2 * reach, 2 * reach)
    ctx.fillStyle = WALLS
    for (const { body, half } of loose) {
      const { x, z } = body.translation()
      if (Math.hypot(x - centre.position.x, z - centre.position.z) > RANGE) continue
      const way = new Vector3(1, 0, 0).applyQuaternion(body.rotation() as Quaternion)
      ctx.save()
      ctx.translate(x, z)
      ctx.rotate(Math.atan2(way.z, way.x))
      ctx.fillRect(-half.x, -half.z, 2 * half.x, 2 * half.z)
      ctx.restore()
    }
    ctx.restore()

    ctx.strokeStyle = '#ece5d8'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, 2 * Math.PI)
    ctx.stroke()

    const place = (at: Spot): [number, number] => {
      const x = at.x - centre.position.x
      const z = at.z - centre.position.z
      const angle = Math.atan2(z, x) + centre.yaw
      const away = Math.min(Math.hypot(x, z), RANGE) * scale
      return [Math.cos(angle) * away, Math.sin(angle) * away]
    }
    for (const { at, gun, color } of finds) {
      if (Math.hypot(at.x - centre.position.x, at.z - centre.position.z) > RANGE) continue
      const [x, y] = place(at)
      ctx.fillStyle = color
      if (gun) {
        ctx.fillRect(x - 13, y - 4, 26, 4) // barrel and stock
        ctx.fillRect(x - 13, y - 4, 7, 9)
        ctx.fillRect(x - 1, y, 5, 8) // magazine
      } else {
        ctx.fillRect(x - 8, y - 7, 16, 4) // lid
        ctx.fillRect(x - 7, y - 1, 14, 8)
      }
    }

    ctx.font = '800 24px "Barlow Condensed", sans-serif'
    ctx.textAlign = 'center'
    for (const { letter, at, owner } of [...flags].sort((a, b) => centre.position.distanceToSquared({ ...b.at, y: 0 }) - centre.position.distanceToSquared({ ...a.at, y: 0 }))) {
      const [x, y] = place(at)
      ctx.fillStyle = owner === null ? NOBODY : COLORS[teams[owner]]
      ctx.fillRect(x - 12, y - 12, 24, 24)
      ctx.fillStyle = '#0b0a09'
      ctx.fillText(letter, x, y + 9)
    }

    for (const fighter of fighters) {
      if (fighter === centre || fighter.health === 0) continue
      ctx.beginPath()
      ctx.arc(...place(fighter.position), 8, 0, 2 * Math.PI)
      ctx.fillStyle = COLORS[fighter.character]
      ctx.fill()
    }

    ctx.beginPath()
    ctx.moveTo(0, -17)
    ctx.lineTo(12, 13)
    ctx.lineTo(0, 6)
    ctx.lineTo(-12, 13)
    ctx.closePath()
    ctx.fillStyle = COLORS[centre.character]
    ctx.strokeStyle = '#fff'
    ctx.stroke()
    ctx.fill()
  }
}
