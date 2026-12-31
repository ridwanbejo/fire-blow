import { BoxGeometry, type BufferGeometry, CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, TorusGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { picture } from './scenery.ts'
import { AMMO, type AmmoKind } from './weapons.ts'

const SIZE = { long: 0.42, high: 0.27, wide: 0.23 } // metres
const SHEET = 0.006
const OPEN = 1.95 // radians the lid is turned back

/** Each kind has a paint of its own, so that one can tell them apart from afar. `long` and `wide` are the case of a cartridge in metres, a bit larger
 * than real ones, and `bullet` how long and what colour its bullet is. */
const LOOK: Record<AmmoKind, { paint: string; dark: string; light: string; ink: string; what: string; long: number; wide: number; bullet: [long: number, color: string] }> = {
  pistol: { paint: '#4b5135', dark: '#3d432b22', light: '#5e654422', ink: '#d9b93f', what: '9 MM BALL', long: 0.036, wide: 0.0085, bullet: [0.023, '#b5673a'] },
  rifle: { paint: '#27405c', dark: '#1b2f4622', light: '#3f5f8222', ink: '#e6e9ec', what: 'RIFLE', long: 0.062, wide: 0.0078, bullet: [0.034, '#4f9a57'] },
  sniper: { paint: '#8a3324', dark: '#6a241922', light: '#a8493722', ink: '#f1d9a8', what: 'SNIPER', long: 0.078, wide: 0.0102, bullet: [0.043, '#2b2c30'] },
}

/** Paint that is scratched to the metal along the edges, with the stencil on it. */
function paint(kind: AmmoKind, stencil: boolean) {
  const { paint, dark, light, ink, what } = LOOK[kind]
  return picture(512, 330, (ctx) => {
    ctx.fillStyle = paint
    ctx.fillRect(0, 0, 512, 330)
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = [dark, light, '#2b2c1e1c'][i % 3]
      ctx.fillRect(Math.random() * 512, Math.random() * 330, 2 + Math.random() * 26, 1 + Math.random() * 5)
    }
    const dirt = ctx.createLinearGradient(0, 200, 0, 330)
    dirt.addColorStop(0, '#5a482c00')
    dirt.addColorStop(1, '#5a482c9c')
    ctx.fillStyle = dirt
    ctx.fillRect(0, 0, 512, 330)
    if (stencil) {
      ctx.fillStyle = ink
      ctx.textAlign = 'center'
      ctx.font = '700 62px "Barlow Condensed", sans-serif'
      ctx.fillText(`${AMMO[kind].rounds} CARTRIDGES`, 256, 218)
      ctx.font = '700 46px "Barlow Condensed", sans-serif'
      ctx.fillText(what, 256, 272)
      ctx.fillStyle = paint
      for (let i = 0; i < 260; i++) ctx.fillRect(80 + Math.random() * 352, 164 + Math.random() * 118, 1 + Math.random() * 7, 1 + Math.random() * 2)
    }
    for (let i = 0; i < 240; i++) {
      // Mostly along the edges.
      const edge = Math.random() < 0.8
      const x = edge && i % 2 ? (Math.random() < 0.5 ? Math.random() ** 3 * 26 : 512 - Math.random() ** 3 * 26) : Math.random() * 512
      const y = edge && !(i % 2) ? (Math.random() < 0.5 ? Math.random() ** 3 * 20 : 330 - Math.random() ** 3 * 20) : Math.random() * 330
      ctx.fillStyle = Math.random() < 0.6 ? '#8d8c84' : '#6b4327'
      ctx.fillRect(x, y, 1 + Math.random() * (i % 2 ? 4 : 16), 1 + Math.random() * (i % 2 ? 14 : 3))
    }
  })
}

const box = (x: number, y: number, z: number, at: [number, number, number]) => new BoxGeometry(x, y, z).translate(...at)

/** An open steel ammunition can full of cartridges, with some beside it. It stands on the ground. */
export function ammoBox(kind: AmmoKind) {
  const { long, high, wide } = SIZE
  const { long: tall, wide: radius, bullet: [point, tip] } = LOOK[kind]
  const plain = new MeshStandardMaterial({ map: paint(kind, false), roughness: 0.62, metalness: 0.35 })
  const marked = new MeshStandardMaterial({ map: paint(kind, true), roughness: 0.62, metalness: 0.35 })
  const steel = new MeshStandardMaterial({ color: '#7c7d78', roughness: 0.45, metalness: 0.8 })
  const rubber = new MeshStandardMaterial({ color: '#171716', roughness: 0.95 })
  const brass = new MeshStandardMaterial({ color: '#c9953f', roughness: 0.32, metalness: 0.85, emissive: '#2a1a05' })
  const copper = new MeshStandardMaterial({ color: tip, roughness: 0.35, metalness: 0.8, emissive: '#1f0d05' })
  const can = new Group()
  const add = (material: MeshStandardMaterial, ...parts: BufferGeometry[]) => {
    const mesh = new Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed())), material)
    mesh.castShadow = mesh.receiveShadow = true
    can.add(mesh)
  }

  const y = high / 2
  add(marked, box(long, high, SHEET, [0, y, wide / 2]), box(long, high, SHEET, [0, y, -wide / 2]))
  // The lid hangs open at the back, on its hinge.
  const lid = (g: BufferGeometry) => g.translate(0, 0, wide / 2 + 0.008).rotateX(-OPEN).translate(0, high, -wide / 2 - 0.008)
  add(
    plain,
    box(SHEET, high, wide, [long / 2, y, 0]),
    box(SHEET, high, wide, [-long / 2, y, 0]),
    box(long, SHEET, wide, [0, SHEET / 2, 0]),
    // Pressed ribs, and the rim around the opening.
    ...[-1, 1].flatMap((side) => [box(long * 0.88, 0.012, 0.005, [0, high * 0.16, (side * wide) / 2 + side * 0.004]), box(long * 0.88, 0.012, 0.005, [0, high * 0.84, (side * wide) / 2 + side * 0.004])]),
    ...[-1, 1].flatMap((side) => [box(long + 0.02, 0.018, 0.012, [0, high - 0.009, (side * wide) / 2 + side * 0.006]), box(0.012, 0.018, wide + 0.012, [(side * long) / 2 + side * 0.006, high - 0.009, 0])]),
    lid(box(long + 0.022, SHEET, wide + 0.022, [0, 0.016, 0])),
    ...[-1, 1].flatMap((side) => [lid(box(long + 0.022, 0.026, SHEET, [0, 0.004, side * (wide / 2 + 0.011)])), lid(box(SHEET, 0.026, wide + 0.022, [side * (long / 2 + 0.011), 0.004, 0]))]),
  )
  const grip = new TorusGeometry(0.055, 0.006, 8, 20, Math.PI)
  add(
    steel,
    lid(grip.clone().rotateX(1.35).translate(0, 0.026, 0)),
    new CylinderGeometry(0.007, 0.007, long * 0.8, 10).rotateZ(Math.PI / 2).translate(0, high, -wide / 2 - 0.014),
    // The latch in front, and handles on both ends.
    box(0.045, 0.075, 0.006, [0, high * 0.8, wide / 2 + 0.013]),
    new CylinderGeometry(0.006, 0.006, 0.06, 8).rotateZ(Math.PI / 2).translate(0, high * 0.92, wide / 2 + 0.018),
    new CylinderGeometry(0.006, 0.006, 0.06, 8).rotateZ(Math.PI / 2).translate(0, high * 0.68, wide / 2 + 0.018),
    ...[-1, 1].map((side) => grip.clone().scale(0.8, 0.8, 0.8).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(side * (long / 2 + 0.012), high * 0.62, 0)),
  )
  add(rubber, lid(box(long - 0.02, 0.006, wide - 0.02, [0, 0.01, 0])))

  const shell = new CylinderGeometry(radius, radius * 1.02, tall, 9).translate(0, tall / 2, 0)
  const rim = new CylinderGeometry(radius * 1.08, radius * 1.08, 0.003, 9).translate(0, 0.0015, 0)
  const bullet = new CapsuleGeometry(radius * 0.9, 1, 3, 9).scale(1, point / (1 + 1.8 * radius), 1).translate(0, tall + point / 2 - 0.007, 0)
  const shells: BufferGeometry[] = []
  const bullets: BufferGeometry[] = []
  const cartridge = (place: (g: BufferGeometry) => BufferGeometry) => {
    shells.push(place(shell.clone()), place(rim.clone()))
    bullets.push(place(bullet.clone()))
  }
  const gap = radius * 2.25
  for (let row = 0; row < Math.floor((wide - 0.03) / gap); row++) {
    for (let i = 0; i < Math.floor((long - 0.03) / gap); i++) {
      const [x, z] = [-long / 2 + 0.024 + i * gap, -wide / 2 + 0.024 + row * gap]
      const [a, b, up] = [Math.random() - 0.5, Math.random() - 0.5, Math.random()]
      cartridge((g) => g.rotateX(a * 0.3).rotateZ(b * 0.3).translate(x, high - 0.049 - tall + up * 0.012, z))
    }
  }
  for (const [x, z, turn] of [[0.31, 0.06, 0.4], [0.29, 0.13, 2.1], [0.36, -0.04, 1.3], [-0.12, 0.2, 2.8], [0.05, 0.23, 0.9]]) cartridge((g) => g.rotateZ(Math.PI / 2).rotateY(turn).translate(x, radius, z))
  add(brass, ...shells)
  add(copper, ...bullets)
  // What stands under the cartridges, out of sight.
  add(rubber, box(long - 0.01, 0.01, wide - 0.01, [0, high - 0.054 - tall, 0]))
  return can
}
