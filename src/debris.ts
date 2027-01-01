import { Color, CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, MathUtils, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { Arena } from './arena.ts'
import type { GunKind } from './weapons.ts'

const { randFloat, randFloatSpread } = MathUtils
const SHELLS = 80
const SPARKS = 60
const ROLL = 2.5 // seconds until a cartridge stays where it lies

/** Length and radius of the empty cartridges in metres. */
const CARTRIDGE: Record<GunKind, [long: number, wide: number]> = { pistol: [0.019, 0.0049], us: [0.045, 0.0048], ru: [0.039, 0.0056], sniper: [0.051, 0.006], 'ru-bullpup': [0.045, 0.0048], 'at-bullpup': [0.045, 0.0048], 'ru-sniper': [0.054, 0.0062], 'uk-sniper': [0.07, 0.0074] }

interface Bit {
  body?: ReturnType<Arena['toss']>
  age: number
  life: number
  scale: Vector3
}

/** Small things that the physics engine throws about: empty cartridges, and the burning sparks of a flash grenade. */
export class Debris {
  readonly group = new Group()
  private arena: Arena
  private shells: InstancedMesh
  private sparks: InstancedMesh
  private bits = new Map<InstancedMesh, { next: number; list: Bit[] }>()

  constructor(arena: Arena) {
    this.arena = arena
    const shell = new CylinderGeometry(1, 1.04, 1, 9)
    this.shells = new InstancedMesh(shell, new MeshStandardMaterial({ color: '#c9953f', roughness: 0.3, metalness: 0.85, emissive: '#2a1a05' }), SHELLS)
    this.sparks = new InstancedMesh(new IcosahedronGeometry(1, 0), new MeshBasicMaterial({ toneMapped: false }), SPARKS)
    for (const mesh of [this.shells, this.sparks]) {
      mesh.frustumCulled = false
      mesh.instanceMatrix.array.fill(0) // nothing to see yet
      this.bits.set(mesh, { next: 0, list: [] })
      this.group.add(mesh)
    }
    this.sparks.setColorAt(0, new Color()) // makes room for the colours
  }

  private add(mesh: InstancedMesh, bit: Bit) {
    const pool = this.bits.get(mesh)!
    const old = pool.list[pool.next]
    if (old?.body) this.arena.remove(old.body)
    pool.list[pool.next] = bit
    pool.next = (pool.next + 1) % mesh.count
  }

  shell(gun: GunKind, at: Vector3, velocity: Vector3) {
    const [long, wide] = CARTRIDGE[gun]
    const body = this.arena.toss(at, velocity, 'shell')
    body.setAngvel({ x: randFloatSpread(40), y: randFloatSpread(40), z: randFloatSpread(40) }, true)
    this.add(this.shells, { body, age: 0, life: ROLL, scale: new Vector3(wide, long, wide) })
  }

  /** White-hot bits of metal that bounce off the ground and burn out. */
  burst(at: Vector3) {
    for (let i = 0; i < SPARKS / 2; i++) {
      const way = new Vector3().randomDirection()
      way.y = Math.abs(way.y) * 0.9 + 0.1
      this.add(this.sparks, { body: this.arena.toss(at, way.multiplyScalar(randFloat(3, 11)), 'spark'), age: 0, life: randFloat(0.6, 1.9), scale: new Vector3().setScalar(randFloat(0.008, 0.02)) })
    }
  }

  update(dt: number) {
    const color = new Color()
    for (const [mesh, { list }] of this.bits) {
      list.forEach((bit, i) => {
        if (!bit.body) return
        bit.age += dt
        const done = bit.age >= bit.life
        const left = mesh === this.sparks ? Math.max(0, 1 - bit.age / bit.life) : 1
        const fast = mesh === this.sparks ? 1 + new Vector3().copy(bit.body.linvel() as Vector3).length() * 0.5 : 1
        const turn = new Quaternion().copy(bit.body.rotation() as Quaternion)
        // Sparks are streaks along their way.
        if (fast > 1.2) turn.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3().copy(bit.body.linvel() as Vector3).normalize())
        mesh.setMatrixAt(i, new Matrix4().compose(new Vector3().copy(bit.body.translation() as Vector3), turn, bit.scale.clone().multiplyScalar(left).multiply(new Vector3(1, fast, 1))))
        mesh.instanceMatrix.needsUpdate = true
        if (mesh === this.sparks) {
          mesh.setColorAt(i, color.setRGB(3, 0.6 + 2.6 * left, 0.1 + 2.6 * left ** 2.5))
          mesh.instanceColor!.needsUpdate = true
        }
        if (!done) return
        this.arena.remove(bit.body)
        bit.body = undefined
      })
    }
  }
}
