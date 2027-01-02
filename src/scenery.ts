import { Box3, BoxGeometry, type BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D, PlaneGeometry, SRGBColorSpace, SphereGeometry, Vector3 } from 'three'
import type { Arena } from './arena.ts'
import { Cloth } from './cloth.ts'
import { type Flag, REACH } from './flags.ts'
import type { Character } from './match.ts'

export const COLORS: Record<Character, string> = { police: '#4da3ff', rioter: '#ff4438' }
export const NOBODY = '#d8d2c6'

export function picture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

const POLE = 4.6 // metres
const CLOTH = { width: 1.8, height: 1.2 }

/** The threads of a cloth, and where the wind has worn it, towards the loose end. */
function weave(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas
  ctx.fillStyle = '#0002'
  for (let x = 0; x < width; x += 4) ctx.fillRect(x, 0, 1, height)
  for (let y = 0; y < height; y += 4) ctx.fillRect(0, y, width, 1)
  const wear = ctx.createLinearGradient(0, 0, width, 0)
  wear.addColorStop(0, '#0003')
  wear.addColorStop(0.12, '#0000')
  wear.addColorStop(0.85, '#fff0')
  wear.addColorStop(1, '#fff3')
  ctx.fillStyle = wear
  ctx.fillRect(0, 0, width, height)
}

/** Dyed cloth: a weave, a hem all around, eyelets at the pole and the letter of the flag. */
function dye(ctx: CanvasRenderingContext2D, letter: string, color: string, print: string) {
  const { width, height } = ctx.canvas
  ctx.fillStyle = color
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = print
  ctx.font = `800 ${height * 0.62}px "Barlow Condensed", sans-serif`
  ctx.textAlign = 'center'
  ctx.fillText(letter, width / 2, height * 0.72)
  weave(ctx)
  ctx.fillStyle = '#e9e4d8'
  ctx.fillRect(0, 0, 16, height)
  ctx.strokeStyle = '#0005'
  ctx.setLineDash([5, 3])
  ctx.strokeRect(22, 9, width - 32, height - 18)
  ctx.setLineDash([])
  for (const y of [14, height - 14]) {
    ctx.beginPath()
    ctx.arc(8, y, 5, 0, 7)
    ctx.fillStyle = '#6b6558'
    ctx.fill()
  }
}

/** The flags of capture the flag, and those of the map. The cloth sinks and rises with who holds it, the ring shows where to stand. */
export class Flagpoles {
  readonly group = new Group()
  // All fly in the same wind, so one cloth does for all.
  private cloth = new Cloth(CLOTH.width, CLOTH.height)
  private poles: { flag: Flag; cloth: Mesh; ring: MeshBasicMaterial; paint: (color: string) => void; color?: string }[]

  constructor(flags: Flag[], arena: Arena, map: Object3D) {
    map.traverse((o) => {
      if (o instanceof Mesh && o.material.name === 'soft_flag') this.group.add(this.redWhite(o))
    })
    const pole = new CylinderGeometry(0.03, 0.05, POLE, 12).translate(0, POLE / 2, 0)
    const steel = new MeshStandardMaterial({ color: '#c3c7cb', metalness: 0.7, roughness: 0.35 })
    const brass = new MeshStandardMaterial({ color: '#b98a3a', metalness: 0.8, roughness: 0.3 })
    const concrete = new MeshStandardMaterial({ color: '#8f8a82', roughness: 1 })
    const parts: [BufferGeometry, MeshStandardMaterial][] = [
      [pole, steel],
      [new SphereGeometry(0.075, 16, 12).translate(0, POLE + 0.06, 0), brass],
      [new CylinderGeometry(0.09, 0.09, 0.14, 12).translate(0, 0.3, 0), steel],
      [new CylinderGeometry(0.26, 0.34, 0.24, 16).translate(0, 0.12, 0), concrete],
      // The rope, down to its cleat.
      [new CylinderGeometry(0.006, 0.006, POLE - 1.2, 5).translate(0.075, POLE / 2 + 0.55, 0), concrete],
      [new BoxGeometry(0.03, 0.16, 0.03).translate(0.065, 1.2, 0), steel],
    ]
    const edge = new CylinderGeometry(REACH, REACH, 1.5, 40, 1, true)
    this.poles = flags.map((flag) => {
      const map = picture(576, 384, () => {})
      map.anisotropy = 8
      const paint = (color: string) => {
        dye((map.image as HTMLCanvasElement).getContext('2d')!, flag.letter, color, color === NOBODY ? '#2a2722' : '#f4f1ea')
        map.needsUpdate = true
      }
      const ring = new MeshBasicMaterial({ transparent: true, opacity: 0.35, side: DoubleSide, depthWrite: false, toneMapped: false })
      const cloth = this.piece(map)
      cloth.position.x = 0.05
      const stand = new Group().add(...parts.map(([geometry, material]) => new Mesh(geometry, material)), cloth)
      for (const mesh of stand.children) mesh.castShadow = mesh.receiveShadow = true
      stand.add(new Mesh(edge, ring))
      stand.position.set(flag.at.x, arena.ground(flag.at), flag.at.z)
      this.group.add(stand)
      return { flag, cloth, ring, paint }
    })
  }

  private piece(map: CanvasTexture) {
    // A little light comes through the cloth.
    const cloth = new Mesh(this.cloth.geometry, new MeshStandardMaterial({ map, side: DoubleSide, roughness: 0.95, emissive: '#fff', emissiveMap: map, emissiveIntensity: 0.12 }))
    cloth.castShadow = cloth.receiveShadow = true
    cloth.frustumCulled = false // its box is that of the first moment
    return cloth
  }

  /** The flag of Indonesia, in place of the stiff one that the map has at the same pole. */
  private redWhite(stiff: Mesh) {
    stiff.visible = false
    const { min, max } = new Box3().setFromObject(stiff)
    const cloth = this.piece(picture(576, 384, (ctx) => {
      for (const [color, y] of [['#d1101c', 0], ['#f4f1ea', 192]] as const) {
        ctx.fillStyle = color
        ctx.fillRect(0, y, 576, 192)
      }
      weave(ctx)
    }))
    const size = (max.x - min.x) / CLOTH.width
    cloth.scale.setScalar(size)
    const { position } = stiff.geometry.attributes
    const held = Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i).applyMatrix4(stiff.matrixWorld)).find((p) => p.x < min.x + 0.01)!
    cloth.position.set(min.x, max.y - (size * CLOTH.height) / 2, held.z)
    return cloth
  }

  update(dt: number, teams: Character[]) {
    if (!this.group.children.length) return
    this.cloth.update(dt)
    for (const pole of this.poles) {
      const { flag, cloth, ring, paint } = pole
      cloth.position.y = MathUtils.lerp(1.6, POLE - CLOTH.height / 2 - 0.05, Math.abs(flag.hold))
      const color = flag.owner === null ? NOBODY : COLORS[teams[flag.owner]]
      if (color === pole.color) continue
      pole.color = color
      paint(color)
      ring.color.set(color)
    }
  }
}

const SPRAY = { width: 6.4, height: 2.1 }

/** A place for a graffiti: a flat piece of wall behind a team start, seen from the start. */
function wallBehind(arena: Arena, start: Vector3) {
  const out = new Vector3(Math.sign(start.x), 0, 0)
  const from = start.clone().setY(arena.ground(start) + 1.65)
  let best: { point: Vector3; normal: Vector3 } | undefined
  for (const aside of [0, 2, -2, 4, -4, 6, -6, 8, -8]) {
    const eye = from.clone().add(new Vector3(0, 0, aside))
    const rays = [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1], [0, -1], [0, 1]].map(([y, z]) => arena.impact(eye.clone().add(new Vector3(0, (y * SPRAY.height) / 2, (z * SPRAY.width) / 2)), out))
    const [centre] = rays
    if (!centre) continue
    best ??= centre
    if (rays.every((r) => r && Math.abs(r.distance - centre.distance) < 0.15)) return centre
  }
  return best
}

/** The name of a team, sprayed on the wall of its base. */
export async function graffiti(arena: Arena, start: Vector3, character: Character) {
  const spot = wallBehind(arena, start)
  if (!spot) return
  await document.fonts.load('150px "Rubik Spray Paint"')
  const map = picture(1024, 336, (ctx) => {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '150px "Rubik Spray Paint", sans-serif'
    ctx.fillStyle = character === 'police' ? '#1c5fd0' : '#c81f16'
    ctx.shadowColor = ctx.fillStyle
    ctx.shadowBlur = 26 // the mist around the paint
    ctx.fillText(character === 'police' ? 'Police Base' : 'Rioters Base', 512, 150, 960)
    ctx.shadowBlur = 4
    for (let i = 0; i < 9; i++) ctx.fillRect(110 + i * 97 + Math.random() * 40, 190, 4 + Math.random() * 3, 30 + Math.random() * 90) // runs
  })
  map.anisotropy = 8
  const paint = new Mesh(new PlaneGeometry(SPRAY.width, SPRAY.height), new MeshStandardMaterial({ map, transparent: true, opacity: 0.92, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }))
  paint.position.copy(spot.point).addScaledVector(spot.normal, 0.02)
  paint.lookAt(paint.position.clone().add(spot.normal))
  paint.receiveShadow = true
  return paint
}
