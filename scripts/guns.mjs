// Cleans up the rifles: metres, barrel along -Z with the grip at the origin, new paint, nothing written on them.
import * as THREE from 'three'
import sharp from 'sharp'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { SIZE, dress, eachPixel } from './grenade.mjs'
import { BOLT } from '../src/grip.ts'

/**
 * `way` is where the barrel points along X in the source and `barrel` between which X there is nothing but barrel.
 * `bends` is where along the gun, in metres, its middle may change direction.
 * `grip` is the middle of the pistol grip in the source, `length` the length in metres.
 * `spine`, instead of `bends`: where along the gun its middle is measured, and which points, in gun space, count. A scope or bolt at the side would pull it there.
 * `shear` brings a scope that leans aside back over the barrel.
 * `level` is for one whose barrel is level in the source already, and too short to measure.
 */
const SOURCE = {
  us: { way: 1, barrel: [0.36, 0.46], grip: [-0.21, -0.04], length: 1 },
  ru: { way: -1, barrel: [-0.45, -0.38], grip: [0.183, -0.023], length: 0.88 },
  // The stock of this one is bent sideways.
  sniper: { bends: [0, 0.06, 0.12], way: 1, barrel: [0.2, 0.42], grip: [-0.232, -0.026], length: 1.09 },
  'at-bullpup': { way: -1, barrel: [-0.3, 0.3], level: true, grip: [0.058, -0.07], length: 0.76 },
  'ru-bullpup': { spine: [[0.3, 0.1, 0.03, -0.1, -0.25, -0.3], ({ y }) => y > 0.05 && y < 0.09], way: -1, barrel: [-0.3, 0.3], level: true, grip: [0.019, -0.03], length: 0.68 },
  'ru-sniper': { spine: [[0.19, 0, -0.08, -0.28, -0.5, -0.85], ({ x, y }) => y < 0.05 && Math.abs(x) < 0.04], way: 1, barrel: [0.12, 0.24], grip: [-0.273, -0.014], length: 1.23 },
  'uk-sniper': { spine: [[0.24, 0.19, 0.03, -0.14, -0.25, -0.43, -0.51, -0.8], ({ y, z }) => y > 0.02 && y < (z > 0.1 ? 0.09 : 0.08)], shear: 0.24, way: 1, barrel: [0.25, 0.4], grip: [-0.174, -0.072], length: 1.2 },
}

/** How far to the side the middle of a gun is at a height and a place along it: the plane, folded at `bends`, that fits its points best. */
function midline(points, bends) {
  const terms = (y, z) => [1, z, ...bends.map((k) => Math.max(0, z - k))].flatMap((t) => [t, t * y])
  const n = terms(0, 0).length
  const rows = Array.from({ length: n }, () => Array(n + 1).fill(0))
  for (const { x, y, z } of points) {
    const t = [...terms(y, z), x]
    for (let i = 0; i < n; i++) for (let j = 0; j <= n; j++) rows[i][j] += t[i] * t[j]
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < n; k++) {
      if (k === i) continue
      const share = rows[k][i] / rows[i][i]
      for (let j = i; j <= n; j++) rows[k][j] -= share * rows[i][j]
    }
  }
  const factors = rows.map((row, i) => row[n] / row[i])
  return (y, z) => terms(y, z).reduce((sum, t, i) => sum + t * factors[i], 0)
}

/** The same from the middles of slices at `stops` along the gun. */
function along(points, stops, counts) {
  const middles = stops.map((z) => [z, new THREE.Box3().setFromPoints(points.filter((p) => Math.abs(p.z - z) < 0.008 && counts(p))).getCenter(new THREE.Vector3()).x])
  return (_, z) => {
    const k = Math.max(1, Math.min(middles.length - 1, middles.findIndex(([at]) => at <= z) >>> 0))
    const [[a, x], [b, to]] = [middles[k - 1], middles[k]]
    return THREE.MathUtils.lerp(x, to, (z - a) / (b - a))
  }
}

/** The bullpup from Austria came with two front grips side by side and a loose rod. One grip stays, moved under the barrel. */
function oneGrip(prim, points) {
  const grip = (p) => p.x > -0.29 && p.x < -0.2 && p.y < -0.002
  const extra = points.map((p) => p.z > -0.0635 || (p.z > -0.1 && p.x > -0.216) || (grip(p) && p.z < -0.135))
  const index = [...prim.getIndices().getArray()]
  prim.getIndices().setArray(new Uint32Array(index.filter((_, i) => index.slice(i - (i % 3), i - (i % 3) + 3).every((v) => !extra[v]))))
  for (const p of points) if (grip(p) && p.z > -0.135) p.z -= 0.047
  return points.filter((_, i) => !extra[i])
}

/** Turns a model into gun space. */
function place(doc, kind) {
  const { way, barrel, grip, length, level, spine, shear = 0, bends = [] } = SOURCE[kind]
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0]
  const position = prim.getAttribute('POSITION')
  const points = Array.from({ length: position.getCount() }, (_, i) => new THREE.Vector3().fromArray(position.getElement(i, [])))
  // What shows of it, to measure. `points` keeps all, as the triangles count on them.
  const seen = kind === 'at-bullpup' ? oneGrip(prim, points) : points
  // The sides mirror each other, so the direction in which the points spread least is sideways.
  const middle = seen.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(seen.length)
  const spread = new THREE.Matrix3()
  const e = spread.elements.fill(0)
  for (const p of seen) {
    const d = p.clone().sub(middle).toArray()
    for (let i = 0; i < 9; i++) e[i] += d[i % 3] * d[Math.floor(i / 3)]
  }
  const least = spread.invert()
  const side = new THREE.Vector3(0, 0, 1)
  for (let i = 0; i < 50; i++) side.applyMatrix3(least).normalize()
  // A line through the middles of slices of the barrel.
  const slice = (x) => new THREE.Box3().setFromPoints(seen.filter((p) => Math.abs(p.x - x) < 0.006)).getCenter(new THREE.Vector3())
  const [from, to] = barrel.map(slice)
  const back = from.clone().sub(to).multiplyScalar(way)
  if (level) back.setY(0)
  back.addScaledVector(side, -back.dot(side)).normalize()
  const up = new THREE.Vector3().crossVectors(back, side).normalize()
  if (up.y < 0) up.negate()
  const right = new THREE.Vector3().crossVectors(up, back)
  const turn = new THREE.Matrix4().makeBasis(right, up, back).transpose()
  const origin = slice(grip[0]).setX(grip[0]).setY(grip[1])
  for (const p of points) p.sub(origin).applyMatrix4(turn)
  const box = new THREE.Box3().setFromPoints(seen)
  for (const p of points) p.multiplyScalar(length / (box.max.z - box.min.z))
  const lean = spine ? along(seen, ...spine) : midline(seen, bends)
  const normal = prim.getAttribute('NORMAL')
  points.forEach((p, i) => {
    const n = new THREE.Vector3().fromArray(normal.getElement(i, [])).transformDirection(turn)
    const at = lean(p.y, p.z)
    n.y += ((lean(p.y + 0.001, p.z) - at) / 0.001) * n.x
    n.z += ((lean(p.y, p.z + 0.001) - at) / 0.001) * n.x
    normal.setElement(i, n.normalize().toArray())
    p.x -= at - shear * Math.max(0, p.y - 0.06)
    position.setElement(i, p.toArray())
  })
  prim.setAttribute('TANGENT', null)
  return { prim, points }
}

/** Colour, metalness, roughness, and how much of the light and dark of the old picture shows. */
const GREY = [[118, 122, 127], 0.95, 0.36, 0.5]
const BLACK = [[38, 39, 42], 0.75, 0.42, 0.3]
const POLYMER = [[24, 25, 27], 0.25, 0.55, 0.35]
const RIBS = [[24, 25, 27], 0.25, 0.55, 1]
const YELLOW = [[196, 142, 14], 0.5, 0.38, 0]
const GREEN = [[58, 84, 44], 0.4, 0.42, 0]
const RUBBER = [[20, 20, 21], 0, 0.85, 0]
/** Grey metal without what was written or drawn on it. */
const PLAIN = [[108, 112, 118], 0.95, 0.34, 0.3]
const DARK = [[62, 64, 69], 0.9, 0.38, 0.35]
const JET = [[25, 26, 28], 0.45, 0.48, 0.35]
const WOOD = [[112, 66, 36], 0, 0.5, 0.75]
const HOLE = [[8, 8, 9], 0, 1, 0]
const GLASS = [[14, 22, 48], 0.6, 0.06, 0]

/** What each part of a gun is made of, by its place in gun space and by the colour it had. */
const PARTS = {
  us: ({ y, z }) => {
    if (z > 0.017 || (y < 0.036 && z > -0.04) || (z < -0.198 && z > -0.497)) return z < 0 ? RIBS : POLYMER
    return z < -0.52 ? BLACK : GREY
  },
  ru: ({ y, z }, [r, , b]) => {
    if (z > 0.262) return RUBBER
    if (z > 0.041 || (y < 0.047 && z > -0.049)) return YELLOW
    if (z < -0.232 && z > -0.402 && y > 0.03 && r > 1.3 * b) return YELLOW
    return (y < 0.036 && z < -0.115) || z < -0.4 ? BLACK : GREY
  },
  sniper: ({ y, z }, [r, g, b]) => {
    const light = (r + g + b) / 3
    if (z > 0.186) return RUBBER
    if (y > 0.08 && light > 120 && (z < -0.3 || z > -0.03)) return GLASS
    const trigger = y < 0.021 && z > -0.135 && z < -0.066
    if (y < (z < -0.1 ? 0.066 : 0.056) && z > -0.482 && !trigger) return GREEN
    return y > 0.09 && light < 120 ? BLACK : GREY
  },
  'at-bullpup': ({ y, z }) => {
    if (z > 0.318) return RUBBER
    if (MAGAZINE['at-bullpup']({ y, z })) return DARK
    if ((z < -0.19 && y < 0.055) || (z < -0.215 && y < 0.11)) return BLACK
    if (y > 0.118 && (z > 0.048 || z < -0.155 || y > 0.168)) return BLACK
    return y > 0.118 ? [...DARK.slice(0, 3), 0.1] : PLAIN
  },
  'ru-bullpup': ({ y, z }, [r, g, b]) => {
    if (z > 0.3) return RUBBER
    if (r + g + b > 330 && !(z > 0.085 && z < 0.16 && y > 0.08)) return DARK
    return z > 0.05 && y > 0.05 ? [...JET.slice(0, 3), 0] : JET
  },
  'ru-sniper': ({ x, y, z }, [r, g, b]) => {
    if (Math.hypot(x, y - 0.106) < 0.0125 && (z > -0.068 || z < -0.234)) return GLASS
    if (y > 0.074) return BLACK
    if (r > 1.3 * b) return WOOD
    return y < -0.003 && z < -0.085 && z > -0.135 && r + g + b > 540 ? HOLE : DARK
  },
  'uk-sniper': ({ x, y, z }) => {
    if (z > 0.178) return RUBBER
    if (Math.hypot(x, y - 0.15) < 0.015 && z > 0.01) return GLASS
    if (Math.hypot(x, y - 0.135) < 0.021 && z < -0.402 && z > -0.42) return GLASS
    if (y > 0.097 || z < -0.475 || (y < 0.004 && z < -0.1) || (y > 0.076 && z > -0.2 && z < 0.03)) return BLACK
    return PLAIN
  },
}

/** The magazine, which comes out while reloading. Two of the sniper rifles have it hidden inside. */
const MAGAZINE = {
  us: ({ y, z }) => y < 0.025 && z < -0.098 && z > -0.19,
  ru: ({ y, z }) => y < 0.035 && z < -0.117 && z > -0.27,
  'at-bullpup': ({ y, z }) => z > 0.05 && z < 0.158 && y < 0.019 - 0.2 * (z - 0.085),
  'ru-bullpup': ({ y, z }) => z > 0.055 && z < 0.172 && y < 0.046,
  'uk-sniper': ({ y, z }) => z < -0.1 && z > -0.2 && y < 0.008,
}

/** What gets a better part below: the bolt handles, and a muzzle that has melted. */
const WORN = {
  'ru-sniper': ({ x, z }) => x > 0.036 && z < -0.15 && z > -0.185,
  'uk-sniper': ({ x, y, z }) => z < -0.82 || (z > -0.006 && z < 0.032 && (y > 0.1 || x > 0.036) && y > 0.06 && y < 0.126),
}

/** Takes away what floats loose around a gun: pieces smaller than 3 cm with few triangles. */
function dropCrumbs(prim, points) {
  const index = [...prim.getIndices().getArray()]
  const same = new Map() // vertices that differ only in their texture place
  const root = points.map((p, i) => {
    const key = p.toArray().map((x) => Math.round(x * 2e4)).join()
    if (!same.has(key)) same.set(key, i)
    return same.get(key)
  })
  const find = (v) => {
    while (root[v] !== v) v = root[v] = root[root[v]]
    return v
  }
  for (let i = 0; i < index.length; i += 3) for (const k of [1, 2]) root[find(index[i + k])] = find(index[i])
  const pieces = new Map()
  for (const v of index) {
    const piece = pieces.get(find(v)) ?? { box: new THREE.Box3(), corners: 0 }
    piece.box.expandByPoint(points[v])
    piece.corners++
    pieces.set(find(v), piece)
  }
  const crumb = (v) => {
    const { box, corners } = pieces.get(find(v))
    return corners < index.length / 500 && box.getSize(new THREE.Vector3()).length() < 0.03
  }
  prim.getIndices().setArray(new Uint32Array(index.filter((_, i) => !crumb(index[i - (i % 3)]))))
}

/** Paints a gun and takes its magazine off, as a part of its own. */
export async function paintGun(doc, kind) {
  const { prim, points } = place(doc, kind)
  if (kind === 'ru') {
    // Half a sling ring has melted into both sides of the stock.
    points.forEach((p, i) => {
      if (p.z < 0.048 || p.z > 0.098 || p.y < 0.05 || p.y > 0.092) return
      const most = 0.0134 + 0.06 * Math.max(0, p.z - 0.06)
      if (Math.abs(p.x) < 0.009) return
      prim.getAttribute('POSITION').setElement(i, p.setX(Math.min(most, Math.abs(p.x)) * Math.sign(p.x)).toArray())
      prim.getAttribute('NORMAL').setElement(i, [Math.sign(p.x), 0, 0])
    })
  }
  if (WORN[kind]) {
    const index = [...prim.getIndices().getArray()]
    prim.getIndices().setArray(new Uint32Array(index.filter((_, i) => !index.slice(i - (i % 3), i - (i % 3) + 3).some((v) => WORN[kind](points[v])))))
  }
  dropCrumbs(prim, points)
  const material = prim.getMaterial()
  const old = await sharp(material.getBaseColorTexture().getImage()).resize(SIZE, SIZE).removeAlpha().raw().toBuffer()
  const around = await sharp(old, { raw: { width: SIZE, height: SIZE, channels: 3 } }).blur(12).raw().toBuffer()
  const paint = Buffer.alloc(SIZE * SIZE * 3, 40)
  const surface = Buffer.alloc(SIZE * SIZE * 3, 128)
  const at = new THREE.Vector3()
  eachPixel(prim, points, (pixel, corners, shares) => {
    at.set(0, 0, 0)
    corners.forEach((corner, k) => at.addScaledVector(corner, shares[k]))
    const i = pixel * 3
    const [colour, metal, rough, detail] = PARTS[kind](at, old.subarray(i, i + 3))
    const light = (picture) => picture[i] + picture[i + 1] + picture[i + 2] + 30
    const worn = 0.95 + 0.1 * Math.random()
    const shade = worn * THREE.MathUtils.lerp(1, THREE.MathUtils.clamp(light(old) / light(around), 0.5, 1.6), detail)
    paint.set(colour.map((c) => Math.min(255, c * shade)), i)
    surface.set([255, 255 * rough * worn, 255 * metal], i) // -, roughness, metalness
  })
  await dress(material, paint, surface)

  const node = doc.getRoot().listNodes().find((n) => n.getMesh())
  node.setName('gun')
  if (BOLT[kind]) addBolt(doc, BOLT[kind])
  if (kind === 'uk-sniper') {
    const ring = (radius, long, z) => new THREE.CylinderGeometry(radius, radius, long, 24).rotateX(Math.PI / 2).translate(0, 0.058, z)
    addPart(doc, 'muzzle', [38, 39, 42], 0.75, 0.42, [ring(0.0125, 0.1, -0.86), ring(0.021, 0.016, -0.836), ...[0, 1, 2].map((k) => ring(0.021, 0.013, -0.861 - 0.023 * k))])
  }
  const loose = MAGAZINE[kind]
  if (!loose) return
  const index = [...prim.getIndices().getArray()]
  const part = (magazine) => index.filter((_, i) => index.slice(i - (i % 3), i - (i % 3) + 3).every((v) => loose(points[v])) === magazine)
  const taken = prim.clone().setIndices(prim.getIndices().clone().setArray(new Uint32Array(part(true))))
  prim.getIndices().setArray(new Uint32Array(part(false)))
  doc.getRoot().listScenes()[0].addChild(doc.createNode('magazine').setMesh(doc.createMesh('magazine').addPrimitive(taken)))
  // One would look through the gun where the magazine was.
  const top = Math.max(...points.filter(loose).map((p) => p.y))
  const hole = new THREE.Box3().setFromPoints(points.filter((p) => loose(p) && p.y > Math.min(0.015, top - 0.01)))
  const [size, middle] = [hole.getSize(new THREE.Vector3()), hole.getCenter(new THREE.Vector3())]
  addPart(doc, 'well', [24, 24, 26], 0.2, 0.8, [new THREE.BoxGeometry(size.x * 0.5, 0.012, size.z * 0.85).translate(middle.x, hole.max.y + 0.007, middle.z)])
}

function addPart(doc, name, rgb, metal, rough, shapes) {
  const { attributes, index } = mergeGeometries(shapes)
  const buffer = doc.getRoot().listBuffers()[0]
  const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
  const colour = [...new THREE.Color().setRGB(...rgb.map((c) => c / 255), THREE.SRGBColorSpace).toArray(), 1]
  const prim = doc
    .createPrimitive()
    .setMaterial(doc.createMaterial(name).setBaseColorFactor(colour).setMetallicFactor(metal).setRoughnessFactor(rough))
    .setAttribute('POSITION', accessor('VEC3', attributes.position.array))
    .setAttribute('NORMAL', accessor('VEC3', attributes.normal.array))
    .setIndices(accessor('SCALAR', index.array))
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim))
  doc.getRoot().listScenes()[0].addChild(node)
  return node
}

/** The bolt of a sniper rifle, which is only a lump in the source. It turns about the origin of its node. */
function addBolt(doc, { at, handle }) {
  const rod = new THREE.CylinderGeometry(0.0085, 0.0085, 0.11, 16).rotateX(Math.PI / 2).translate(0, 0, -0.03)
  const long = handle.length()
  const arm = new THREE.CylinderGeometry(0.0042, 0.0052, long, 12).translate(0, long / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), handle.clone().normalize()))
  const knob = new THREE.SphereGeometry(0.0098, 18, 14).translate(...handle.toArray())
  addPart(doc, 'bolt', [150, 153, 158], 0.95, 0.28, [rod, arm, knob]).setTranslation(at.toArray())
}
