// Takes the flat look off the houses of the desert maps: plaster that is not even, corners that lie in shade, patches of
// bare brick, windows with frames and shutters, beams under the roofs, and relief on every picture. It also moves the stairs,
// whose last steps lay under the platform at the top.
import RAPIER from '@dimforge/rapier3d-compat'
import { compactPrimitive } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import * as THREE from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { buildTanks } from './tank.mjs'

const V = THREE.Vector3
const { lerp, smoothstep, clamp } = THREE.MathUtils
const UP = new V(0, 1, 0)
const PLASTER = /^(house_\d|wall_\d|wall_cap|parapet|lowwall|house_base)/
const BARE = /^(bush|deadbush|reeds|grass|laundry|water_pond|palm|solar|crate|drum|barrier|bench|generator|Spawn)/ // no shade of their own
const RAYS = 20
const REACH = 2.6 // metres: what is further away casts no soft shadow

/** The same number for the same place, 0 to 1. */
const hash = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return s - Math.floor(s)
}
const noise = ({ x, y, z }, size, seed = 0) => {
  const [a, b, c] = [x / size + seed, y / size, z / size]
  const [i, j, k] = [a, b, c].map(Math.floor)
  const [u, v, w] = [a - i, b - j, c - k].map((t) => t * t * (3 - 2 * t))
  const at = (dx, dy, dz) => hash(i + dx, j + dy, k + dz)
  const plane = (dz) => lerp(lerp(at(0, 0, dz), at(1, 0, dz), u), lerp(at(0, 1, dz), at(1, 1, dz), u), v)
  return lerp(plane(0), plane(1), w)
}
/** How far the plaster stands out or in at a place, in metres. It only depends on the place, so walls stay closed. */
const bump = (p) => new V(noise(p, 2.6) - 0.5, 0, noise(p, 2.6, 40) - 0.5).multiplyScalar(0.055).add(new V(noise(p, 1.3, 9) - 0.5, 0, noise(p, 1.3, 77) - 0.5).multiplyScalar(0.016))

/** Triangles in map space: three corners each, with where they look, their place on the picture and their colour. */
class Shape {
  corners = [] // { at, normal, uv, color }

  static of(node) {
    const shape = new Shape()
    const world = new THREE.Matrix4().fromArray(node.getWorldMatrix())
    const turn = new THREE.Matrix3().getNormalMatrix(world)
    for (const prim of node.getMesh().listPrimitives()) {
      const [position, normal, uv, color] = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0'].map((name) => prim.getAttribute(name))
      for (const i of prim.getIndices().getArray())
        shape.corners.push({
          at: new V(...position.getElement(i, [])).applyMatrix4(world),
          normal: new V(...normal.getElement(i, [])).applyMatrix3(turn).normalize(),
          uv: new THREE.Vector2(...uv.getElement(i, [])),
          color: color ? new V(...color.getElement(i, [])) : new V(1, 1, 1),
        })
    }
    return shape
  }

  quad(a, b, c, d, size) {
    const normal = b.clone().sub(a).cross(d.clone().sub(a)).normalize()
    const across = Math.abs(normal.y) > 0.7 ? new V(1, 0, 0) : new V().crossVectors(UP, normal).normalize()
    const up = new V().crossVectors(normal, across)
    for (const at of [a, b, c, a, c, d]) this.corners.push({ at: at.clone(), normal, uv: new THREE.Vector2(at.dot(across) / size, at.dot(up) / size), color: new V(1, 1, 1) })
  }

  /** A box around `centre`, `half` as wide along each of three directions. The picture is `size` metres wide. */
  box(centre, half, size, axes = [new V(1, 0, 0), UP, new V(0, 0, 1)]) {
    const at = (x, y, z) => centre.clone().addScaledVector(axes[0], x * half.x).addScaledVector(axes[1], y * half.y).addScaledVector(axes[2], z * half.z)
    for (const s of [-1, 1]) {
      this.quad(...[at(s, -1, s), at(s, -1, -s), at(s, 1, -s), at(s, 1, s)], size)
      this.quad(...[at(-s, -1, s), at(s, -1, s), at(s, 1, s), at(-s, 1, s)], size)
      this.quad(...[at(-1, s, s), at(1, s, s), at(1, s, -s), at(-1, s, -s)], size)
    }
    return this
  }

  /** A round beam. */
  beam(from, to, radius, size) {
    const way = to.clone().sub(from).normalize()
    const side = new V().crossVectors(way, Math.abs(way.y) > 0.99 ? new V(1, 0, 0) : UP).normalize()
    const rim = (k) => side.clone().applyAxisAngle(way, (k * Math.PI) / 4).multiplyScalar(radius)
    for (let k = 0; k < 8; k++) {
      const [a, b] = [rim(k), rim(k + 1)]
      this.quad(from.clone().add(b), from.clone().add(a), to.clone().add(a), to.clone().add(b), size)
      const normal = way.clone()
      for (const at of [to, to.clone().add(b), to.clone().add(a)].reverse()) this.corners.push({ at: at.clone(), normal, uv: new THREE.Vector2(at.dot(side) / size, at.y / size), color: new V(1, 1, 1) })
    }
    return this
  }

  /** Halves edges that are longer than `most(middle)` until none is left. Neighbours halve a shared edge the same way. */
  split(most) {
    const between = (a, b) => ({ at: a.at.clone().lerp(b.at, 0.5), normal: a.normal.clone().add(b.normal).normalize(), uv: a.uv.clone().lerp(b.uv, 0.5), color: a.color.clone().lerp(b.color, 0.5) })
    const done = []
    const open = []
    for (let i = 0; i < this.corners.length; i += 3) {
      const t = this.corners.slice(i, i + 3)
      if (t[1].at.clone().sub(t[0].at).cross(t[2].at.clone().sub(t[0].at)).length() > 1e-5) open.push(t) // the simplifier leaves some that are only a line
    }
    while (open.length) {
      const t = open.pop()
      const sides = [0, 1, 2].map((k) => [t[k].at.distanceTo(t[(k + 1) % 3].at), k])
      const long = sides.filter(([length, k]) => length > most(t[k].at.clone().lerp(t[(k + 1) % 3].at, 0.5)) + 1e-6).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0]
      if (!long) {
        done.push(...t)
        continue
      }
      const k = long[1]
      const [a, b, c] = [t[k], t[(k + 1) % 3], t[(k + 2) % 3]]
      const m = between(a, b)
      open.push([a, m, c], [m, b, c])
    }
    this.corners = done
    return this
  }

  /** Moves every corner and works out where the surface looks now, smooth within what was flat before. */
  warp(move) {
    const key = ({ at, normal }) => [at.x, at.y, at.z].map((v) => Math.round(v * 500)).join() + [normal.x, normal.y, normal.z].map((v) => Math.round(v * 4)).join()
    const keys = this.corners.map(key)
    const sums = new Map()
    for (const c of this.corners) c.at.add(move(c.at))
    for (let i = 0; i < this.corners.length; i += 3) {
      const [a, b, c] = this.corners.slice(i, i + 3).map((v) => v.at)
      const face = b.clone().sub(a).cross(c.clone().sub(a))
      for (let k = i; k < i + 3; k++) sums.set(keys[k], (sums.get(keys[k]) ?? new V()).add(face))
    }
    this.corners.forEach((c, i) => (c.normal = sums.get(keys[i]).clone().normalize()))
    return this
  }

  get bounds() {
    return new THREE.Box3().setFromPoints(this.corners.map(({ at }) => at))
  }

  /** Writes it to a node, in place of what the node showed. */
  write(doc, node, material) {
    const flat = (name, size) => new THREE.Float32BufferAttribute(this.corners.flatMap((c) => c[name].toArray()), size)
    const all = new THREE.BufferGeometry()
    all.setAttribute('position', flat('at', 3)).setAttribute('normal', flat('normal', 3)).setAttribute('uv', flat('uv', 2)).setAttribute('color', flat('color', 3))
    const geometry = mergeVertices(all, 1e-4)
    const buffer = doc.getRoot().listBuffers()[0]
    const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
    // Triangles that show nothing by now: neither shape nor shade changes by a centimetre or a tenth without them.
    const { position, normal, color } = geometry.attributes
    const looks = new Float32Array(position.count * 6)
    for (let i = 0; i < position.count; i++) looks.set([normal.getX(i), normal.getY(i), normal.getZ(i), color.getX(i), color.getY(i), color.getZ(i)], i * 6)
    const [index] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(geometry.index.array), position.array, 3, looks, 6, [0.1, 0.1, 0.1, 0.1, 0.1, 0.1], null, 0, 0.01, ['ErrorAbsolute'])
    const prim = doc.createPrimitive().setMaterial(material).setIndices(accessor('SCALAR', index))
    for (const [name, type, to] of [['position', 'VEC3', 'POSITION'], ['normal', 'VEC3', 'NORMAL'], ['uv', 'VEC2', 'TEXCOORD_0']]) prim.setAttribute(to, accessor(type, new Float32Array(geometry.attributes[name].array)))
    prim.setAttribute('COLOR_0', accessor('VEC3', Uint8Array.from(geometry.attributes.color.array, (v) => Math.round(255 * clamp(v, 0, 1)))).setNormalized(true))
    compactPrimitive(prim)
    for (const old of node.getMesh()?.listPrimitives() ?? []) old.dispose()
    node.setMesh(doc.createMesh(node.getName()).addPrimitive(prim)).setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1])
    // A node that hung below another one would move with it.
    doc.getRoot().listScenes()[0].addChild(node)
  }
}

/** Relief from the light and dark of each picture. */
async function relief(doc) {
  const known = new Map()
  for (const material of doc.getRoot().listMaterials()) {
    const picture = material.getBaseColorTexture()
    if (!picture || material.getNormalTexture()) continue
    if (!known.has(picture)) {
      const size = 512
      const grey = await sharp(picture.getImage()).resize(size, size).greyscale().blur(0.8).raw().toBuffer()
      const soft = await sharp(picture.getImage()).resize(size, size).greyscale().blur(6).raw().toBuffer()
      const at = (x, y) => {
        const i = ((y + size) % size) * size + ((x + size) % size)
        return (grey[i] * 0.7 + soft[i] * 0.6) / 255
      }
      const out = Buffer.alloc(size * size * 3)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const n = new V((at(x - 1, y) - at(x + 1, y)) * 4, (at(x, y + 1) - at(x, y - 1)) * 4, 1).normalize()
          out.set([n.x, n.y, n.z].map((v) => Math.round(127.5 + 127.5 * v)), (y * size + x) * 3)
        }
      const image = await sharp(out, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 90 }).toBuffer()
      known.set(picture, doc.createTexture(`${picture.getName()}_relief`).setImage(image).setMimeType('image/webp'))
    }
    material.setNormalTexture(known.get(picture))
  }
}

/** Moves each flight of stairs back until it ends where its platform begins, and gives the platform a solid base.
 * Marks a place before the first step and the platform, for the computer players to find their way up. */
function mendStairs(shapes, mark) {
  for (const [name, platform] of shapes) {
    const number = /^stairs_landing_(\d+)/.exec(name)?.[1]
    if (!number) continue
    const stairs = shapes.get(`stairs_${number}`)
    const box = stairs.bounds
    const top = new THREE.Box3().setFromPoints(stairs.corners.filter(({ at }) => at.y > box.max.y - 0.05).map(({ at }) => at))
    const way = top.getCenter(new V()).sub(box.getCenter(new V())).setY(0)
    const axis = Math.abs(way.x) > Math.abs(way.z) ? 'x' : 'z'
    const { min, max } = platform.bounds
    const over = way[axis] > 0 ? min[axis] - box.max[axis] : max[axis] - box.min[axis]
    for (const { at } of stairs.corners) at[axis] += over
    min.y = -0.1
    platform.corners = []
    platform.box(min.clone().lerp(max, 0.5), max.clone().sub(min).divideScalar(2), 1.5)
    const flight = stairs.bounds
    const foot = flight.getCenter(new V()).setY(0)
    foot[axis] = way[axis] > 0 ? flight.min[axis] - 1 : flight.max[axis] + 1
    mark(`Stairs_${number}_foot`, foot)
    const above = min.clone().lerp(max, 0.5).setY(max.y)
    const across = axis === 'x' ? 'z' : 'x'
    above[across] = foot[across] // the platform can be wider than the steps
    mark(`Stairs_${number}_top`, above)
  }
}

/** The flat upright faces of a shape that is made of boxes: where they look, and how far they go. */
function faces(shape) {
  const found = new Map()
  for (let i = 0; i < shape.corners.length; i += 3) {
    const { normal } = shape.corners[i]
    if (Math.abs(normal.y) > 0.1 || Math.max(Math.abs(normal.x), Math.abs(normal.z)) < 0.999) continue
    const axis = Math.abs(normal.x) > 0.5 ? 'x' : 'z'
    const along = axis === 'x' ? 'z' : 'x'
    const sign = Math.sign(normal[axis])
    const points = shape.corners.slice(i, i + 3).map((c) => c.at)
    const key = [axis, sign, points[0][axis].toFixed(2)].join()
    const spans = found.get(key) ?? { axis, along, sign, plane: points[0][axis], normal: new V().setComponent(axis === 'x' ? 0 : 2, sign), spans: [] }
    spans.spans.push([Math.min(...points.map((p) => p[along])), Math.max(...points.map((p) => p[along]))])
    found.set(key, spans)
  }
  return [...found.values()].flatMap(({ spans, ...face }) => {
    const joined = []
    for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
      const last = joined.at(-1)
      if (last && from < last[1] + 0.02) last[1] = Math.max(last[1], to)
      else joined.push([from, to])
    }
    return joined.map(([from, to]) => ({ ...face, from, to, at: (t, y, out = 0) => new V()[face.axis === 'x' ? 'set' : 'set'](...(face.axis === 'x' ? [face.plane + face.sign * out, y, t] : [t, y, face.plane + face.sign * out])) }))
  })
}

/** Everything that is built onto the houses and walls, by material. */
function furnish(shapes) {
  const trim = new Map()
  const of = (material) => trim.get(material) ?? trim.set(material, new Shape()).get(material)
  const named = (pattern) => [...shapes].filter(([name]) => pattern.test(name))
  // Nothing is built where something else stands already.
  const taken = named(/^(stairs|door|window|awning|house_\d|wall_\d|ladder|tank|rock)/).map(([name, shape]) => ({ name, box: shape.bounds }))
  const free = (centre, half, but = '') => {
    const box = new THREE.Box3(centre.clone().sub(half), centre.clone().add(half))
    return !taken.some((t) => t.name !== but && t.box.intersectsBox(box)) || inYard(box, but)
  }
  // The box around a house with a yard in its corner covers the yard too, so look at its walls.
  const walls = named(/^(house_\d|wall_\d)/).map(([name, shape]) => [name, faces(shape)])
  const inYard = (box, but) => {
    const hits = taken.filter((t) => t.name !== but && t.box.intersectsBox(box))
    return hits.every(({ name }) => walls.find(([n]) => n === name)?.[1].every((f) => box.min[f.axis] > f.plane || box.max[f.axis] < f.plane || box.min[f.along] > f.to || box.max[f.along] < f.from))
  }
  const windows = named(/^window_\d/)

  for (const [name, shape] of windows) {
    const { min, max } = shape.bounds
    const centre = min.clone().lerp(max, 0.5)
    const sill = shapes.get(name.replace('window_', 'window_sill_')).bounds
    const axis = max.x - min.x < max.z - min.z ? 'x' : 'z'
    const sign = Math.sign(sill.getCenter(new V())[axis] - centre[axis])
    const out = new V().setComponent(axis === 'x' ? 0 : 2, sign)
    const side = new V().crossVectors(UP, out)
    const wall = centre.clone()
    wall[axis] = sign > 0 ? min[axis] : max[axis]
    const [w, h] = [(axis === 'x' ? max.z - min.z : max.x - min.x) / 2, (max.y - min.y) / 2]
    const put = (material, x, y, z, hx, hy, hz, axes = [side, UP, out]) => of(material).box(wall.clone().addScaledVector(side, x).addScaledVector(UP, y).addScaledVector(out, z), new V(hx, hy, hz), 1, axes)
    // The pane goes back into the wall, behind a frame that stands out.
    for (const { at } of shape.corners) at[axis] = wall[axis] + (Math.abs(at[axis] - wall[axis]) > 0.05 ? sign * 0.065 : 0)
    put('house-stucco', 0, h + 0.09, 0.08, w + 0.18, 0.09, 0.1)
    for (const s of [-1, 1]) put('house-stucco', s * (w + 0.09), 0, 0.07, 0.09, h, 0.09)
    put('timber', 0, 0, 0.075, 0.025, h, 0.025)
    put('timber', 0, h * 0.25, 0.075, w, 0.022, 0.025)
    for (const s of [-1, 1]) put('timber', s * (w - 0.025), 0, 0.075, 0.025, h, 0.03)
    put('timber', 0, h - 0.025, 0.075, w, 0.025, 0.03)
    const crowded = windows.some(([other, { bounds }]) => other !== name && bounds.distanceToPoint(centre) < 2 * w + 0.5)
    const kind = hash(centre.x, 0, centre.z)
    if (crowded || kind < 0.35) {
      for (let k = -2; k <= 2; k++) put('dark', (k * w) / 2.6, 0, 0.13, 0.011, h, 0.011)
      put('dark', 0, h * 0.45, 0.13, w, 0.014, 0.008)
      put('dark', 0, -h * 0.45, 0.13, w, 0.014, 0.008)
    } else {
      const paint = kind < 0.6 ? 'paint-blue' : kind < 0.8 ? 'paint-green' : 'teak'
      for (const s of [-1, 1]) {
        // Open against the wall, but not quite.
        const lean = 0.16 + 0.3 * hash(centre.z, s, centre.x)
        const leaf = side.clone().multiplyScalar(s * Math.cos(lean)).addScaledVector(out, Math.sin(lean))
        const face = new V().crossVectors(leaf, UP)
        const axes = [leaf, UP, face]
        const hinge = wall.clone().addScaledVector(side, s * (w + 0.18)).addScaledVector(out, 0.08)
        const board = (material, along, y, z, hx, hy, hz) => of(material).box(hinge.clone().addScaledVector(leaf, along).addScaledVector(UP, y).addScaledVector(face, z), new V(hx, hy, hz), 1, axes)
        for (const k of [0, 1, 2]) board(paint, (w * (2 * k + 1)) / 6, 0, 0, w / 6 - 0.006, h, 0.014)
        for (const y of [-0.6, 0.6]) for (const z of [-0.022, 0.022]) board(paint, w / 2, y * h, z, w / 2 - 0.02, 0.04, 0.01)
      }
    }
  }

  for (const [name, list] of walls) {
    const house = name.startsWith('house')
    for (const face of list) {
      const long = face.to - face.from
      if (house && long > 2) {
        // The beams of the roof come out of the wall, as in houses of clay.
        const n = Math.floor((long - 0.8) / 1.15)
        for (let k = 0; k <= n; k++) {
          const t = (face.from + face.to) / 2 + (k - n / 2) * 1.15 + 0.12 * (hash(face.plane, k, face.from) - 0.5)
          const reach = 0.26 + 0.1 * hash(k, face.plane, face.to)
          const box = face.at(t, 3.3, 0.25)
          if (free(box, new V(0.2, 0.12, 0.2), name)) of('timber').beam(face.at(t, 3.3, -0.05), face.at(t, 3.28, reach), 0.065 + 0.015 * hash(t, 1, 2), 1)
        }
      }
      if (!house && long > 3) {
        const n = Math.floor(long / 3.6)
        for (let k = 0; k < n; k++) {
          const t = face.from + ((k + 0.5) * long) / n
          if (!free(face.at(t, 1.2, 0.12), new V(0.35, 1, 0.08), name)) continue
          of(name).box(face.at(t, 1.2, 0.03), face.axis === 'x' ? new V(0.1, 1.3, 0.26) : new V(0.26, 1.3, 0.1), 2.5)
          of(name).box(face.at(t, 0.35, 0.05), face.axis === 'x' ? new V(0.16, 0.45, 0.33) : new V(0.33, 0.45, 0.16), 2.5)
        }
      }
      // Here and there the plaster is gone.
      if (long < 3) continue
      for (let k = 0; k < long / 7; k++) {
        if (hash(face.plane, k, 5) < 0.35) continue
        const t = lerp(face.from + 1, face.to - 1, hash(face.from, k, face.plane))
        const y = house ? lerp(1.3, 2.7, hash(k, t, 3)) : lerp(0.6, 2, hash(k, t, 3))
        const size = lerp(0.3, 0.75, hash(t, y, 1))
        if (free(face.at(t, y, 0.1), new V(size, size * 0.7, size), name)) patch(of('clay-brick'), of(house ? 'house-stucco' : 'roof-stucco'), face, t, y, size)
      }
    }
  }

  // A rim along the top of the low walls around the roofs.
  for (const [, shape] of named(/^parapet/)) {
    const tops = []
    for (let i = 0; i < shape.corners.length; i += 3) if (shape.corners[i].normal.y > 0.9) tops.push(new THREE.Box3().setFromPoints(shape.corners.slice(i, i + 3).map((c) => c.at)))
    const seen = new Set()
    for (const { min, max } of tops) {
      const key = [min.x, min.z, max.x, max.z].map((v) => v.toFixed(2)).join()
      if (seen.has(key)) continue
      seen.add(key)
      of('roof-stucco').box(new V((min.x + max.x) / 2, max.y + 0.025, (min.z + max.z) / 2), new V((max.x - min.x) / 2 + 0.05, 0.035, (max.z - min.z) / 2 + 0.05), 2)
    }
  }
  return trim
}

/** Bare bricks with a broken rim of plaster around them. */
function patch(bricks, plaster, face, t, y, size) {
  const n = 18
  const rim = (k, grow, out) => {
    const a = (k / n) * 2 * Math.PI
    const r = size * (0.55 + 0.45 * hash(k % n, t, y)) * grow
    const p = face.at(t + Math.cos(a) * r, y + Math.sin(a) * r * 0.7, 0)
    return p.add(bump(p)).addScaledVector(face.normal, out)
  }
  const centre = face.at(t, y, 0)
  centre.add(bump(centre)).addScaledVector(face.normal, 0.022)
  const add = (shape, a, b, c, size) => {
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    const points = normal.dot(face.normal) < -0.2 ? [a, c, b] : [a, b, c]
    for (const at of points) shape.corners.push({ at: at.clone(), normal: face.normal.clone(), uv: new THREE.Vector2(at[face.along] / size, at.y / size), color: new V(0.8, 0.78, 0.76) })
  }
  for (let k = 0; k < n; k++) {
    const [a, b, a2, b2] = [rim(k, 0.55, 0.022), rim(k + 1, 0.55, 0.022), rim(k, 1, 0.022), rim(k + 1, 1, 0.022)]
    add(bricks, centre, a, b, 2)
    add(bricks, a, a2, b2, 2)
    add(bricks, a, b2, b, 2)
    // The rim stands higher than the bricks and slopes back to the wall.
    const [c, d, e, f] = [rim(k, 1, 0.045), rim(k + 1, 1, 0.045), rim(k, 1.09, 0), rim(k + 1, 1.09, 0)]
    const out = c.clone().add(d).multiplyScalar(0.5).sub(centre).normalize().addScaledVector(face.normal, 0.6).normalize()
    for (const [three, normal] of [[[a2, d, c], out.clone().negate().addScaledVector(face.normal, 1.4).normalize()], [[a2, b2, d], out.clone().negate().addScaledVector(face.normal, 1.4).normalize()], [[c, d, f], out], [[c, f, e], out]]) {
      const [p, q, r] = three
      const turned = q.clone().sub(p).cross(r.clone().sub(p)).dot(normal) < 0
      for (const at of turned ? [p, r, q] : [p, q, r]) plaster.corners.push({ at: at.clone(), normal: normal.clone(), uv: new THREE.Vector2(at[face.along] / 2, at.y / 2), color: new V(1, 1, 1) })
    }
  }
}

/** Darkens what lies in corners, under roofs and close to the ground, by looking around from every corner of every triangle. */
function shade(shapes, ground) {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 })
  const [position, normals, colors] = ['POSITION', 'NORMAL', 'COLOR_0'].map((name) => ground.getAttribute(name))
  world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(position.getArray()), new Uint32Array(ground.getIndices().getArray())))
  for (const { corners } of shapes.values()) world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(corners.flatMap(({ at }) => at.toArray())), Uint32Array.from(corners, (_, i) => i)))
  world.step()
  const ways = Array.from({ length: RAYS }, (_, i) => {
    const up = Math.sqrt(1 - (i + 0.5) / RAYS)
    const a = i * 2.39996
    return new V(Math.cos(a) * Math.sqrt(1 - up * up), up, Math.sin(a) * Math.sqrt(1 - up * up))
  })
  const known = new Map()
  const open = ({ at, normal }) => {
    const key = [...at.toArray().map((v) => Math.round(v * 100)), ...normal.toArray().map((v) => Math.round(v * 5))].join()
    if (known.has(key)) return known.get(key)
    const turn = new THREE.Quaternion().setFromUnitVectors(UP, normal)
    // From a little further out, or the bumps of a wall would put shade on it.
    const from = at.clone().addScaledVector(normal, 0.1)
    let sum = 0
    for (const way of ways) {
      const hit = world.castRay(new RAPIER.Ray(from, way.clone().applyQuaternion(turn)), REACH, true)
      sum += hit ? (hit.timeOfImpact / REACH) ** 0.8 : 1
    }
    known.set(key, sum / RAYS)
    return sum / RAYS
  }
  for (const shape of shapes.values()) for (const c of shape.corners) c.color.multiplyScalar(lerp(0.42, 1, open(c)))
  const color = new Float32Array(position.getCount() * 3)
  for (let i = 0; i < position.getCount(); i++) {
    const light = lerp(0.42, 1, open({ at: new V(...position.getElement(i, [])), normal: new V(...normals.getElement(i, [])) }))
    new V(...(colors?.getElement(i, []) ?? [1, 1, 1])).multiplyScalar(light).toArray(color, i * 3)
  }
  // Most of the ground needs few triangles, but the edges of the shade must stay.
  const [index] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(ground.getIndices().getArray()), new Float32Array(position.getArray()), 3, color, 3, [0.6, 0.6, 0.6], null, 3 * 30000, 0.002)
  ground.setIndices(ground.getIndices().clone().setArray(index))
  ground.setAttribute('COLOR_0', position.clone().setType('VEC3').setArray(Uint8Array.from(color, (v) => Math.round(255 * clamp(v, 0, 1)))).setNormalized(true))
  compactPrimitive(ground)
  world.free()
}

/** Sun-bleached and dirty places. */
function weather(corners) {
  for (const { at, color, normal } of corners) {
    const spots = noise(at, 2.3, 3) * 0.6 + noise(at, 0.8, 31) * 0.4
    color.multiplyScalar(lerp(0.8, 1.06, spots))
    if (Math.abs(normal.y) > 0.5) continue
    // Sand and damp from below, dust washed down from the roof.
    const low = 1 - smoothstep(at.y, 0.2, 0.7 + 0.9 * noise(at, 1.1, 60))
    const high = smoothstep(at.y, 3.1, 4) * noise(new V(at.x, 0, at.z), 0.5, 12)
    color.multiply(new V(1, 0.93, 0.84).lerp(new V(1, 1, 1), 1 - low)).multiplyScalar(1 - 0.22 * low - 0.28 * high)
  }
}

export async function detailDesert(doc) {
  await RAPIER.init()
  const root = doc.getRoot()
  const nodes = root.listNodes().filter((n) => n.getMesh())
  const materials = new Map(root.listMaterials().map((m) => [m.getName(), m]))
  const shapes = new Map()
  const owners = new Map()
  let ground
  for (const node of nodes) {
    const name = node.getName()
    if (name === 'ground_terrain') ground = node.getMesh().listPrimitives()[0]
    else if (!BARE.test(name)) {
      shapes.set(name, Shape.of(node))
      owners.set(name, { node, material: node.getMesh().listPrimitives()[0].getMaterial() })
    }
  }
  mendStairs(shapes, (name, at) => root.listScenes()[0].addChild(doc.createNode(name).setTranslation(at.toArray())))
  const trim = furnish(shapes)
  const tanks = new Map()
  materials.set('zinc', await buildTanks(doc, shapes, owners, (name) => tanks.get(name) ?? tanks.set(name, new Shape()).get(name)))
  // One node of each material: joining would merge them anyway.
  for (const [name, shape] of tanks) trim.set(name, trim.get(name) ?? new Shape()).get(name).corners.push(...shape.corners)
  for (const [name, shape] of trim) {
    const material = materials.get(name) ?? owners.get(name)?.material
    if (!material) throw new Error(`No material ${name}`)
    if (!shape.corners.length) continue
    shapes.set(`trim_${name}`, shape)
    owners.set(`trim_${name}`, { node: doc.createNode(`trim_${name}`), material })
  }
  for (const [name, shape] of shapes) {
    if (PLASTER.test(name)) {
      // Nobody sees the top of a house below its roof, or its underside.
      const flat = []
      if (name.startsWith('house')) {
        for (let i = 0; i < shape.corners.length; i += 3) if (Math.abs(shape.corners[i].normal.y) > 0.9) flat.push(...shape.corners.splice(i, 3)) && (i -= 3)
      }
      shape.split(() => (/^(house_\d|wall_\d)/.test(name) ? 0.8 : 1.2)).warp(bump)
      if (name.startsWith('house_base')) shape.corners.push(...flat.filter(({ normal }) => normal.y > 0))
      weather(shape.corners)
    } else if (/^(roof|stairs|rock)/.test(name)) shape.split(() => 1.3)
  }
  shade(shapes, ground)
  for (const [name, shape] of shapes) shape.write(doc, owners.get(name).node, owners.get(name).material)
  await relief(doc)
}
