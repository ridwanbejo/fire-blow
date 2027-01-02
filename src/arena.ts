import RAPIER from '@dimforge/rapier3d-compat'
import { Box3, BoxGeometry, type BufferGeometry, Group, InstancedMesh, Line3, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { NavGrid, type Spot, type Stairs } from './nav.ts'
import { GRENADE, SMOKE } from './weapons.ts'

/** Rapier is WebAssembly and has to load before the first Arena is made. */
export const physicsReady = RAPIER.init()

export const TRAINING_SIZE = 25

/** The plain grey map with a line every metre. */
export function greyMap() {
  const map = new Group()
  const half = TRAINING_SIZE / 2
  const floor = new Mesh(new PlaneGeometry(TRAINING_SIZE, TRAINING_SIZE).rotateX(-Math.PI / 2), new MeshStandardMaterial({ color: '#8d949c' }))
  floor.name = 'ground'
  map.add(floor)
  const wall = new MeshStandardMaterial({ color: '#b9bfc6' })
  const line = new MeshBasicMaterial({ color: '#6f767e' })
  for (const turn of [0, 1, 2, 3]) {
    const side = new Mesh(new BoxGeometry(TRAINING_SIZE + 0.4, 2.5, 0.2).translate(0, 1.25, -half - 0.1).rotateY((turn * Math.PI) / 2), wall)
    side.name = `wall_${turn}`
    map.add(side)
  }
  for (let i = 0; i <= TRAINING_SIZE; i++) {
    for (const turn of [0, Math.PI / 2]) map.add(new Mesh(new PlaneGeometry(TRAINING_SIZE, 0.02).rotateX(-Math.PI / 2).translate(0, 0.005, i - half).rotateY(turn), line))
  }
  return map
}

// Rapier interaction groups: what a collider is, and what a query looks for.
const GROUND = 1
const WALL = 2
const GRENADES = 4
const SHAPE = 16 // what bullets hit: the exact shape
const PUFF = 32 // smoke
const WATER = 64
const DECK = 128 // bridges, upper floors and the roofs of trains: ground for whoever is up there, a ceiling for those below
const NET = 256 // wire netting: stops people, but neither looks nor bullets
const QUERY = 1 << 15 // nothing in the world is this, so whatever meets only this touches nothing
const is = (what: number, meets = 0xffff) => ((what << 16) | meets) >>> 0
const only = (what: number) => ((0xffff << 16) | what) >>> 0

const BODY = { radius: 0.45, half: 0.4, centre: 1.1 } // room for the outstretched arms, clear of the ground
const STEP = 0.85 // metres one can step up
const LEAP = 0.4 // metres the body is higher while jumping: enough for the low walls around a roof
/** Speed in m/s that a hand grenade gives to things right next to it, by the name of the thing in the map. */
const KICK = { crate: 9, drum: 10, barrier: 6, bench: 8, generator: 5 }
/** What flies about besides loose things. The long side of a gun is along Z, that of the others along Y. */
const THROWN = {
  hand: { shape: () => RAPIER.ColliderDesc.ball(0.032), density: 3000, bounce: 0.35 },
  smoke: { shape: () => RAPIER.ColliderDesc.cylinder(0.07, 0.032), density: 1200, bounce: 0.35 },
  flash: { shape: () => RAPIER.ColliderDesc.cylinder(0.062, 0.02), density: 1500, bounce: 0.35 },
  gun: { shape: () => RAPIER.ColliderDesc.cuboid(0.022, 0.07, 0.4), density: 500, bounce: 0.1 },
  shell: { shape: () => RAPIER.ColliderDesc.capsule(0.018, 0.007), density: 3000, bounce: 0.45 },
  spark: { shape: () => RAPIER.ColliderDesc.ball(0.012), density: 1000, bounce: 0.55 },
}
const UPPER = 5.6 // from here one looks for decks
const DOWN = { x: 0, y: -1, z: 0 }

export interface Impact {
  point: Vector3
  normal: Vector3
  distance: number
  /** Whether it hit something that can be blown away. */
  loose: boolean
}

/** Something that stands around and flies when a hand grenade goes off. Its body has the axes of the map until it moves. */
export interface Loose {
  body: RAPIER.RigidBody
  kick: number
  /** Half its size when it stood in its first place. */
  half: Vector3
  /** The meshes that show it, and where they are on the body. */
  parts: { mesh: InstancedMesh; index: number; place: Matrix4 }[]
}

/** The corners of a mesh in the map, three numbers each. */
function corners({ geometry, matrixWorld }: Mesh) {
  const { position } = geometry.attributes // may be interleaved with the normals, so no `position.array`
  const vertices = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) new Vector3().fromBufferAttribute(position, i).applyMatrix4(matrixWorld).toArray(vertices, i * 3)
  return vertices
}

/** What the map is made of for everything that moves: walls, ground, and ways around. */
export class Arena {
  readonly world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
  readonly nav: NavGrid
  /** Whether the map has places one can walk both on and under. */
  private decks = false
  /** Team starts, from the SpawnA and SpawnB nodes of the map. */
  readonly starts: Vector3[]
  readonly loose: Loose[] = []
  /** Shows the loose things. The map keeps its own, hidden. */
  readonly group = new Group()
  /** Loose things that a hand grenade has moved, now or before. */
  private moved = new Set<Loose>()
  /** Those that can move now. All others are fixed, which costs nothing. */
  private moving = new Set<Loose>()
  private blasts: Vector3[] = []
  /** Seconds until everything is fixed again. */
  private settle = 0
  /** Grenades and puffs of smoke in the world. */
  private flying = 0
  /** Balls of smoke that nobody sees through. */
  clouds: readonly { at: Vector3; radius: number }[] = []
  private walker: RAPIER.Collider
  private controller = this.world.createCharacterController(0.02)

  constructor(map: Object3D) {
    map.updateMatrixWorld(true)
    const bounds = new Box3()
    const loose = new Map<string, Mesh[]>()
    map.traverse((o) => {
      if (!(o instanceof Mesh)) return
      // Something of two materials is a group of two meshes.
      const thing = /^loose_[a-z]+_\d+/.exec(o.name.startsWith('loose') && o.parent?.name.startsWith('loose') ? o.parent.name : o.name)?.[0]
      if (thing) {
        loose.set(thing, [...(loose.get(thing) ?? []), o])
        return
      }
      const wall = o.name.startsWith('wall')
      const ledge = o.name.startsWith('ledge') // low walls around roofs, on which one can also stand
      const water = o.name.startsWith('water')
      const trim = o.name.startsWith('trim') // beams, shutters and the like stop bullets, nobody else
      const soft = o.name.startsWith('soft') // plants and washing stop nothing
      const deck = o.name.startsWith('deck')
      const rail = o.name.startsWith('rail') // like a ledge, but along a deck
      const net = o.name.startsWith('net')
      o.receiveShadow = true
      o.castShadow = wall || soft || ledge || trim || deck || rail || net
      if (soft || o.name.startsWith('glass')) return
      this.decks ||= deck
      if (o.name.startsWith('ground')) bounds.expandByObject(o)
      const vertices = corners(o)
      const indices = new Uint32Array(o.geometry.index?.array ?? Array(vertices.length / 3).keys())
      this.world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES).setFriction(0.9).setCollisionGroups(is(wall ? WALL | SHAPE : ledge ? WALL | SHAPE | GROUND : water ? WATER : trim ? SHAPE : deck || rail ? WALL | SHAPE | DECK : net ? NET : GROUND, water || trim ? QUERY : undefined)))
    })
    this.addLoose(loose)
    this.walker = this.world.createCollider(RAPIER.ColliderDesc.capsule(BODY.half, BODY.radius).setSensor(true).setCollisionGroups(is(8)))
    this.world.step() // queries see colliders only after a step
    const probe = new RAPIER.Cuboid(0.75, 0.7, 0.75)
    const upright = { x: 0, y: 0, z: 0, w: 1 }
    const half = Math.min(bounds.max.x, bounds.max.z)
    // Narrow places such as the inside of a train need a finer grid.
    const cell = this.decks ? 1 : 1.5
    const room = this.decks ? 0.47 : 0.7
    if (this.decks) probe.halfExtents = { x: 0.5, y: 0.7, z: 0.5 }
    this.nav = new NavGrid(half, (x, z, upper) => {
      const spots = [-room, 0, room].flatMap((dx) => [-room, 0, room].map((dz) => ({ x: x + dx, z: z + dz })))
      const heights = spots.map((s) => (upper ? this.down(s, UPPER, DECK) : this.ground(s)))
      if (upper && heights.every((h) => h === -Infinity)) return undefined
      const [low, high] = [Math.min(...heights), Math.max(...heights)]
      return high - low > STEP || this.world.intersectionWithShape({ x, y: high + 1.05, z }, upright, probe, undefined, only(WALL | NET)) !== null ? null : heights[4]
    }, this.stairs(map), cell, this.decks, (a, b) => this.open(new Vector3(a.x, a.y! + 0.7, a.z), new Vector3(b.x, a.y! + 0.7, b.z))) // just above a railing
    this.starts = ['SpawnA', 'SpawnB'].flatMap((name) => map.getObjectByName(name)?.position.clone() ?? [])
  }

  /** The staircases that the map marks, each up to a place on the roof beside its platform. */
  private stairs(map: Object3D) {
    const found: Stairs[] = []
    map.traverse((o) => {
      const top = o.name.startsWith('Stairs') && o.name.endsWith('_foot') && map.getObjectByName(o.name.replace('foot', 'top'))?.position
      if (!top) return
      // The way onto the roof with the most room on both sides, four metres without a step or a gap.
      const flat = (at: Vector3) => Math.abs(this.ground(at) - top.y) < 0.2
      for (const room of [0.6, 0.5, 0.4, 0.3, 0.2]) {
        for (let k = 0; k < 32; k++) {
          const way = new Vector3(Math.cos((k * Math.PI) / 16), 0, Math.sin((k * Math.PI) / 16))
          const side = new Vector3(-way.z, 0, way.x).multiplyScalar(room)
          const at = (far: number) => top.clone().addScaledVector(way, far)
          if (Array.from({ length: 40 }, (_, i) => at((i + 1) / 10)).some((p) => !flat(p) || !flat(p.clone().add(side)) || !flat(p.clone().sub(side)))) continue
          // In narrow places the way must not run into a wall.
          const aside = new Vector3(-way.z, 0, way.x).multiplyScalar(0.5)
          if (this.decks && [-1, 0, 1].some((s) => this.sight(top.clone().setY(top.y + 1.05).addScaledVector(aside, s), way, 4) < 4)) continue
          found.push([o.position.clone(), top.clone(), at(3)])
          return
        }
      }
    })
    return found
  }

  private addLoose(things: Map<string, Mesh[]>) {
    const users = new Map<BufferGeometry, Mesh[]>()
    for (const mesh of [...things.values()].flat()) users.set(mesh.geometry, [...(users.get(mesh.geometry) ?? []), mesh])
    const shown = new Map<Mesh, { mesh: InstancedMesh; index: number }>()
    for (const [geometry, meshes] of users) {
      const mesh = new InstancedMesh(geometry, meshes[0].material, meshes.length)
      mesh.castShadow = mesh.receiveShadow = true
      mesh.frustumCulled = false // they are all over the map
      this.group.add(mesh)
      meshes.forEach((m, index) => {
        m.visible = false
        mesh.setMatrixAt(index, m.matrixWorld)
        shown.set(m, { mesh, index })
      })
    }
    for (const [name, meshes] of things) {
      const points = meshes.flatMap((m) => [...corners(m)])
      const box = new Box3().setFromArray(points)
      const middle = box.getCenter(new Vector3())
      const shape = RAPIER.ColliderDesc.convexHull(new Float32Array(points.map((v, i) => v - middle.getComponent(i % 3))))
      if (!shape) throw new Error(`${name} has no volume`)
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(middle.x, middle.y, middle.z).setCcdEnabled(true).setLinearDamping(0.2).setAngularDamping(1.5))
      this.world.createCollider(shape.setDensity(200).setFriction(0.7).setRestitution(0.15).setCollisionGroups(is(WALL)), body)
      // Bullets see the thing itself, not the simple shape that it falls and rolls with.
      for (const mesh of meshes) {
        const points = corners(mesh).map((v, i) => v - middle.getComponent(i % 3))
        const indices = new Uint32Array(mesh.geometry.index?.array ?? Array(points.length / 3).keys())
        this.world.createCollider(RAPIER.ColliderDesc.trimesh(points, indices).setDensity(0).setCollisionGroups(is(SHAPE, QUERY)), body)
      }
      const home = new Matrix4().makeTranslation(middle).invert()
      this.loose.push({
        body,
        kick: KICK[name.split('_')[1] as keyof typeof KICK],
        half: box.getSize(new Vector3()).divideScalar(2),
        parts: meshes.map((m) => ({ ...shown.get(m)!, place: home.clone().multiply(m.matrixWorld) })),
      })
    }
  }

  /** Lets go of something small. The caller removes the body from the world. */
  toss(at: Vector3, velocity: Vector3, kind: keyof typeof THROWN = 'hand') {
    const { shape, density, bounce } = THROWN[kind]
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setLinvel(velocity.x, velocity.y, velocity.z).setAngvel({ x: 9, y: 2, z: 5 }).setCcdEnabled(true).setAngularDamping(1.5),
    )
    this.world.createCollider(shape().setDensity(density).setFriction(0.9).setRestitution(bounce).setCollisionGroups(is(GRENADES, GROUND | WALL | NET)), body)
    this.flying++
    return body
  }

  /** A light ball that floats and that walls hold back. The caller moves it, and removes it from the world. */
  puff(at: Vector3, velocity: Vector3) {
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).setLinvel(velocity.x, velocity.y, velocity.z).setGravityScale(0).lockRotations())
    this.world.createCollider(RAPIER.ColliderDesc.ball(0.3).setDensity(0.01).setFriction(0).setCollisionGroups(is(PUFF, GROUND | WALL)), body)
    this.flying++
    return body
  }

  remove(body: RAPIER.RigidBody) {
    this.world.removeRigidBody(body)
    this.flying--
  }

  /** Throws the loose things around an explosion away from it, unless a wall is in between. */
  blast(at: Vector3) {
    for (const thing of this.loose) {
      const middle = new Vector3().copy(thing.body.translation() as Vector3)
      const way = middle.clone().sub(at)
      const far = way.length()
      if (far > GRENADE.outer + 4) continue
      // Things further out can still be hit, or lose what they stand on.
      thing.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true)
      this.moving.add(thing)
      if (far > GRENADE.outer) continue
      way.normalize()
      if (this.world.castRay(new RAPIER.Ray(at, way), far, true, undefined, only(WALL), undefined, undefined, (c) => !c.parent())) continue
      // The pressure gets under things on the ground, too.
      way.y = Math.abs(way.y) * 0.3 + 0.55
      const speed = thing.kick * (1 - far / (GRENADE.outer + 1)) * (0.85 + 0.3 * Math.random())
      const side = new Vector3(Math.random() - 0.5, Math.random() - 0.7, Math.random() - 0.5).multiply(thing.half)
      thing.body.applyImpulseAtPoint(way.setLength(speed * thing.body.mass()), middle.add(side), true)
    }
    this.blasts.push(at.clone())
    this.settle = 6
  }

  /** Moves whatever flies or rolls. Costs nothing while all is quiet. */
  step(dt: number) {
    if (dt === 0 || (!this.flying && !this.moving.size)) return
    const steps = Math.ceil(dt * 60 - 0.2)
    this.world.timestep = dt / steps
    for (let i = 0; i < steps; i++) this.world.step()
    for (const thing of this.moving) {
      if (thing.body.isSleeping()) continue
      this.moved.add(thing)
      const pose = new Matrix4().compose(new Vector3().copy(thing.body.translation() as Vector3), new Quaternion().copy(thing.body.rotation() as Quaternion), new Vector3(1, 1, 1))
      for (const { mesh, index, place } of thing.parts) {
        mesh.setMatrixAt(index, pose.clone().multiply(place))
        mesh.instanceMatrix.needsUpdate = true
      }
    }
    this.settle -= dt
    if (this.settle > 0 && [...this.moving].some(({ body }) => !body.isSleeping())) return
    for (const { body } of this.moving) body.setBodyType(RAPIER.RigidBodyType.Fixed, false)
    this.moving.clear()
    // The computer finds its ways around things in their new places.
    for (const at of this.blasts) this.nav.refresh(at, 20)
    this.blasts = []
  }

  /** Whether a character standing there would be inside a wall. */
  private inWall({ x, y, z }: Vector3) {
    return this.world.intersectionWithShape({ x, y: y + BODY.centre, z }, this.walker.rotation(), this.walker.shape, undefined, only(WALL | NET), undefined, undefined, (c) => !c.parent()) !== null
  }

  /** Gets whoever came down next to a wall out of it, up to `far` metres at once. */
  clear(position: Vector3, far: number) {
    if (!this.inWall(position)) return
    for (let away = 0.1; away < 1.2; away += 0.1) {
      for (let k = 0; k < 16; k++) {
        const way = new Vector3(Math.cos((k * Math.PI) / 8), 0, Math.sin((k * Math.PI) / 8))
        if (this.inWall(position.clone().addScaledVector(way, away)) || this.ground(position.clone().addScaledVector(way, away)) > position.y + 0.3) continue
        position.addScaledVector(way, Math.min(away, far))
        return
      }
    }
  }

  /** Whether the feet are in water. */
  wet({ x, y, z }: Vector3) {
    const hit = this.world.castRay(new RAPIER.Ray({ x, y: y + 2, z }, DOWN), 2, true, undefined, only(WATER))
    return hit !== null
  }

  /** Moves a character sideways, sliding along walls. Someone in the air gets over low ones. */
  move(position: Vector3, delta: Vector3, inAir = false) {
    this.walker.setTranslation({ x: position.x, y: position.y + BODY.centre + (inAir ? LEAP : 0), z: position.z })
    // Whoever got something thrown on them can walk out of it.
    const inside = new Set<number>()
    for (const { body, half } of this.moved) {
      const { x, y, z } = body.translation()
      const collider = body.collider(0)
      if (new Vector3(x, y, z).distanceTo(this.walker.translation() as Vector3) < half.length() + 1 && collider.intersectsShape(this.walker.shape, this.walker.translation(), this.walker.rotation())) inside.add(collider.handle)
    }
    this.controller.computeColliderMovement(this.walker, { x: delta.x, y: 0, z: delta.z }, undefined, only(WALL | NET), (c) => !inside.has(c.handle))
    const { x, z } = this.controller.computedMovement()
    // Nobody climbs the side of a staircase. Slide along it instead.
    for (const [dx, dz] of [[x, z], [x, 0], [0, z]]) {
      if (this.ground({ x: position.x + dx, y: position.y, z: position.z + dz }) > position.y + STEP) continue
      position.x += dx
      position.z += dz
      return
    }
  }

  /** The height of what lies below a place, seen from `top`. */
  private down({ x, z }: Spot, top: number, what: number) {
    // Two rays, because one that meets the edge between two triangles exactly goes through.
    const ray = (dx: number, dz: number) => top - (this.world.castRay(new RAPIER.Ray({ x: x + dx, y: top, z: z + dz }, DOWN), 10, true, undefined, only(what))?.timeOfImpact ?? Infinity)
    return Math.max(ray(0, 0), ray(0.004, 0.003))
  }

  /** What one stands on. Given a height, that can also be a deck which someone that high can reach. */
  ground(at: Spot) {
    const found = this.down(at, 5, GROUND)
    const ground = found === -Infinity ? 0 : found
    return this.decks && at.y !== undefined ? Math.max(ground, this.down(at, at.y + STEP, DECK)) : ground
  }

  /** Where a bullet meets the map. */
  impact(origin: Vector3, direction: Vector3): Impact | null {
    const hit = this.world.castRayAndGetNormal(new RAPIER.Ray(origin, direction), 300, true, undefined, only(GROUND | SHAPE))
    if (!hit) return null
    const normal = new Vector3().copy(hit.normal as Vector3)
    if (normal.dot(direction) > 0) normal.negate()
    return { point: origin.clone().addScaledVector(direction, hit.timeOfImpact), normal, distance: hit.timeOfImpact, loose: hit.collider.parent() !== null }
  }

  /** Where a round mark of this radius lies flat on what was hit, moved off the edge if need be. Nothing if there is no room for it. */
  settleMark({ point, normal, ...rest }: Impact, radius: number): Impact | null {
    const across = new Vector3(normal.y, normal.z, normal.x).cross(normal).normalize()
    const rim = Array.from({ length: 8 }, (_, i) => across.clone().applyAxisAngle(normal, (i * Math.PI) / 4).multiplyScalar(radius))
    const down = normal.clone().negate()
    const spot = point.clone()
    const lift = 0.02
    for (let i = 0; i < 6; i++) {
      const off = rim.filter((way) => {
        const from = spot.clone().add(way).addScaledVector(normal, lift)
        const hit = this.world.castRay(new RAPIER.Ray(from, down), 2 * lift, true, undefined, only(GROUND | SHAPE))
        return !hit || Math.abs(hit.timeOfImpact - lift) > 0.002
      })
      if (!off.length) return { point: spot, normal, ...rest }
      const back = off.reduce((sum, way) => sum.sub(way), new Vector3())
      if (back.length() < radius / 10) return null // edges on both sides
      spot.add(back.setLength(radius / 2))
    }
    return null
  }

  /** How far one can look from a point before a wall, up to `max`. */
  sight(from: Vector3, direction: Vector3, max: number) {
    return this.world.castRay(new RAPIER.Ray(from, direction), max, true, undefined, only(WALL))?.timeOfImpact ?? max
  }

  /** Whether there is no wall in between. */
  open(from: Vector3, to: Vector3) {
    const way = to.clone().sub(from)
    const distance = way.length()
    return this.sight(from, way.normalize(), distance) >= distance
  }

  /** Whether smoke hides one point from the other. */
  smoky(from: Vector3, to: Vector3) {
    if (from.distanceTo(to) < SMOKE.near) return false
    const line = new Line3(from, to)
    return this.clouds.some(({ at, radius }) => line.closestPointToPoint(at, true, new Vector3()).distanceTo(at) < radius)
  }

  sees(from: Vector3, to: Vector3) {
    return !this.smoky(from, to) && this.open(from, to)
  }

  /** Whether an explosion reaches a point: neither walls nor ground in between. */
  reaches(at: Vector3, point: Vector3) {
    const way = point.clone().sub(at)
    const far = way.length()
    return !this.world.castRay(new RAPIER.Ray(at, way.normalize()), far, true, undefined, only(GROUND | WALL))
  }

  /** A free spot at least `gap` metres from the others, or the best of forty tries. */
  spawn(others: Spot[], gap: number, around?: Spot): Spot {
    let best = around ?? this.nav.random()
    let room = -1
    for (let i = 0; i < 40 && room < gap; i++) {
      const spot = around ? { x: around.x + (Math.random() - 0.5) * 12, z: around.z + (Math.random() - 0.5) * 12, y: 0 } : this.nav.random()
      if (!this.nav.free(spot)) continue
      const nearest = Math.min(gap, ...others.map((o) => Math.hypot(o.x - spot.x, o.z - spot.z)))
      if (nearest > room) [best, room] = [spot, nearest]
    }
    return best
  }

  free() {
    this.world.free()
  }
}
