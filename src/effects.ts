import { AdditiveBlending, CanvasTexture, CylinderGeometry, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Sprite, SpriteMaterial, Vector3 } from 'three'

interface Particle {
  sprite: Sprite
  velocity: Vector3
  age: number
  life: number
  gravity: number
  size: [from: number, to: number]
  opacity: number
}

const TRACE = 0.07 // seconds that the way of a bullet shows

const { randFloat, randFloatSpread, lerp } = MathUtils
const jitter = (amount: number) => new Vector3(randFloatSpread(amount), randFloatSpread(amount), randFloatSpread(amount))

function softDot() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  fade.addColorStop(0, '#fff')
  fade.addColorStop(0.3, '#fffc')
  fade.addColorStop(1, '#fff0')
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, 64, 64)
  return new CanvasTexture(canvas)
}

/** Burning gas, as a star seen from the front or a jet from the left to the right, seen from the side. */
function flameMap(star: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.globalCompositeOperation = 'lighter'
  const tongue = (angle: number, long: number, wide: number, color: string) => {
    ctx.save()
    ctx.translate(star ? 128 : 6, 128)
    ctx.rotate(angle)
    ctx.scale(long, wide)
    const fade = ctx.createRadialGradient(0.3, 0, 0, 0.45, 0, 0.55)
    fade.addColorStop(0, color)
    fade.addColorStop(0.5, `${color}66`)
    fade.addColorStop(1, `${color}00`)
    ctx.fillStyle = fade
    ctx.fillRect(-0.2, -1, 1.3, 2)
    ctx.restore()
  }
  const count = star ? 9 : 7
  for (let i = 0; i < count; i++) {
    const angle = star ? (i / count) * 2 * Math.PI + randFloatSpread(0.4) : randFloatSpread(0.35)
    for (const [size, color] of [[1, '#c2410c'], [0.75, '#ff9d2e'], [0.45, '#fff2c4']] as const) tongue(angle, size * randFloat(0.6, 1) * (star ? 122 : 240), size * (star ? 34 : 90), color)
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  return map
}

/** Gun smoke and bullet sparks, drawn as camera-facing sprites from a fixed pool. */
export class Effects {
  readonly group = new Group()
  private next = 0
  private pool: Particle[]
  /** The flash of the last shot. One is enough: it lasts for two or three frames. */
  private flame = new Group()
  private burns = 0
  private traces: { line: Mesh<CylinderGeometry, MeshBasicMaterial>; left: number }[]

  constructor() {
    const map = softDot()
    this.pool = Array.from({ length: 160 }, () => {
      const sprite = new Sprite(new SpriteMaterial({ map, transparent: true, depthWrite: false }))
      sprite.visible = false
      this.group.add(sprite)
      return { sprite, velocity: new Vector3(), age: 0, life: 0, gravity: 0, size: [0, 0], opacity: 0 }
    })
    const glow = { transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, toneMapped: false }
    const jet = new MeshBasicMaterial({ map: flameMap(false), ...glow })
    for (const turn of [0, Math.PI / 2]) this.flame.add(new Mesh(new PlaneGeometry(0.42, 0.16).translate(0.2, 0, 0).rotateY(-Math.PI / 2).rotateZ(turn), jet))
    this.flame.add(new Mesh(new PlaneGeometry(0.34, 0.34).translate(0, 0, 0.03), new MeshBasicMaterial({ map: flameMap(true), ...glow })))
    this.flame.visible = false
    this.group.add(this.flame)
    const thin = new CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5)
    this.traces = Array.from({ length: 10 }, () => {
      const line = new Mesh(thin, new MeshBasicMaterial({ color: '#ffe3a1', transparent: true, depthWrite: false, toneMapped: false }))
      line.visible = false
      this.group.add(line)
      return { line, left: 0 }
    })
  }

  private emit(at: Vector3, color: string, values: Omit<Particle, 'sprite' | 'age'>) {
    const p = this.pool[this.next++ % this.pool.length]
    Object.assign(p, values, { age: 0 })
    p.sprite.position.copy(at)
    p.sprite.material.color.set(color)
    p.sprite.visible = true
  }

  smoke(muzzle: Vector3, aim: Vector3) {
    for (let i = 0; i < 7; i++) {
      const velocity = aim.clone().multiplyScalar(randFloat(0.2, 1.1)).add(jitter(0.25)).add(new Vector3(0, 0.25, 0))
      this.emit(muzzle, '#e9ebee', { velocity, life: randFloat(0.8, 1.6), gravity: -0.3, size: [0.05, randFloat(0.25, 0.45)], opacity: 0.5 })
    }
  }

  /** The burning gas in front of a rifle. `big` is 1 for the light ones. */
  muzzle(at: Vector3, aim: Vector3, big: number) {
    this.flame.position.copy(at)
    this.flame.lookAt(at.clone().add(aim))
    this.flame.rotateZ(Math.random() * 6)
    this.flame.scale.setScalar(big * randFloat(0.8, 1.2))
    this.flame.visible = true
    this.burns = 0.04
  }

  /** The way of a bullet, as a streak that is as wide as the glow around it. */
  trace(from: Vector3, to: Vector3, width: number) {
    const trace = this.traces.reduce((a, b) => (b.left < a.left ? b : a))
    trace.left = TRACE
    trace.line.visible = true
    trace.line.position.copy(from)
    trace.line.lookAt(to)
    trace.line.scale.set(width, width, from.distanceTo(to))
  }

  sparks(hit: Vector3, normal: Vector3) {
    for (let i = 0; i < 24; i++) {
      const velocity = normal.clone().multiplyScalar(randFloat(0.8, 3)).add(jitter(4))
      // Keep every spark on the near side of the wall.
      velocity.addScaledVector(normal, Math.max(0, 0.3 - velocity.dot(normal)))
      this.emit(hit, i % 3 ? '#ff7a00' : '#ffd21f', { velocity, life: randFloat(0.35, 0.8), gravity: 9.8, size: [randFloat(0.09, 0.16), 0.03], opacity: 1 })
    }
    this.emit(hit.clone().addScaledVector(normal, 0.05), '#fff3c4', { velocity: new Vector3(), life: 0.12, gravity: 0, size: [0.5, 0.2], opacity: 1 })
  }

  blood(hit: Vector3) {
    for (let i = 0; i < 12; i++) {
      this.emit(hit, '#8e1414', { velocity: jitter(2), life: randFloat(0.3, 0.6), gravity: 9.8, size: [randFloat(0.06, 0.12), 0.03], opacity: 0.9 })
    }
  }

  update(dt: number) {
    this.burns -= dt
    if (this.burns <= 0) this.flame.visible = false
    for (const trace of this.traces) {
      if (!trace.line.visible) continue
      trace.left -= dt
      trace.line.visible = trace.left > 0
      trace.line.material.opacity = 0.6 * Math.max(0, trace.left / TRACE)
    }
    for (const p of this.pool) {
      if (!p.sprite.visible) continue
      p.age += dt
      const t = p.age / p.life
      if (t >= 1) {
        p.sprite.visible = false
        continue
      }
      p.velocity.y -= p.gravity * dt
      p.sprite.position.addScaledVector(p.velocity, dt)
      p.sprite.scale.setScalar(lerp(p.size[0], p.size[1], t))
      p.sprite.material.opacity = p.opacity * (1 - t * t)
    }
  }
}
