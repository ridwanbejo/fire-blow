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
 */
const SOURCE = {
  us: { way: 1, barrel: [0.36, 0.46], grip: [-0.21, -0.04], length: 1 },
  ru: { way: -1, barrel: [-0.45, -0.38], grip: [0.183, -0.023], length: 0.88 },
  // The stock of this one is bent sideways.
  sniper: { bends: [0, 0.06, 0.12], way: 1, barrel: [0.2, 0.42], grip: [-0.232, -0.026], length: 1.09 },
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

/** Turns a model into gun space. */
function place(doc, kind) {
  const { way, barrel, grip, length, bends = [] } = SOURCE[kind]
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0]
  const position = prim.getAttribute('POSITION')
  const points = Array.from({ length: position.getCount() }, (_, i) => new THREE.Vector3().fromArray(position.getElement(i, [])))
  // The sides mirror each other, so the direction in which the points spread least is sideways.
  const middle = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(points.length)
  const spread = new THREE.Matrix3()
  const e = spread.elements.fill(0)
  for (const p of points) {
    const d = p.clone().sub(middle).toArray()
    for (let i = 0; i < 9; i++) e[i] += d[i % 3] * d[Math.floor(i / 3)]
  }
  const least = spread.invert()
  const side = new THREE.Vector3(0, 0, 1)
  for (let i = 0; i < 50; i++) side.applyMatrix3(least).normalize()
  // A line through the middles of slices of the barrel.
  const slice = (x) => new THREE.Box3().setFromPoints(points.filter((p) => Math.abs(p.x - x) < 0.006)).getCenter(new THREE.Vector3())
  const [from, to] = barrel.map(slice)
  const back = from.clone().sub(to).multiplyScalar(way)
  back.addScaledVector(side, -back.dot(side)).normalize()
  const up = new THREE.Vector3().crossVectors(back, side).normalize()
  if (up.y < 0) up.negate()
  const right = new THREE.Vector3().crossVectors(up, back)
  const turn = new THREE.Matrix4().makeBasis(right, up, back).transpose()
  const origin = slice(grip[0]).setX(grip[0]).setY(grip[1])
  for (const p of points) p.sub(origin).applyMatrix4(turn)
  const box = new THREE.Box3().setFromPoints(points)
  for (const p of points) p.multiplyScalar(length / (box.max.z - box.min.z))
  const lean = midline(points, bends)
  const normal = prim.getAttribute('NORMAL')
  points.forEach((p, i) => {
    const n = new THREE.Vector3().fromArray(normal.getElement(i, [])).transformDirection(turn)
    const at = lean(p.y, p.z)
    n.y += ((lean(p.y + 0.001, p.z) - at) / 0.001) * n.x
    n.z += ((lean(p.y, p.z + 0.001) - at) / 0.001) * n.x
    normal.setElement(i, n.normalize().toArray())
    p.x -= at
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
}

/** The magazine, which comes out while reloading. The sniper rifle has it hidden inside. */
const MAGAZINE = {
  us: ({ y, z }) => y < 0.025 && z < -0.098 && z > -0.19,
  ru: ({ y, z }) => y < 0.035 && z < -0.117 && z > -0.27,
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
  if (kind === 'sniper') addBolt(doc)
  const loose = MAGAZINE[kind]
  if (!loose) return
  const index = [...prim.getIndices().getArray()]
  const part = (magazine) => index.filter((_, i) => index.slice(i - (i % 3), i - (i % 3) + 3).every((v) => loose(points[v])) === magazine)
  const taken = prim.clone().setIndices(prim.getIndices().clone().setArray(new Uint32Array(part(true))))
  prim.getIndices().setArray(new Uint32Array(part(false)))
  doc.getRoot().listScenes()[0].addChild(doc.createNode('magazine').setMesh(doc.createMesh('magazine').addPrimitive(taken)))
  // One would look through the gun where the magazine was.
  const hole = new THREE.Box3().setFromPoints(points.filter((p) => loose(p) && p.y > 0.015))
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

/** The bolt of the sniper rifle, which is only a lump in the source. It turns about the origin of its node. */
function addBolt(doc) {
  const { at, handle } = BOLT
  const rod = new THREE.CylinderGeometry(0.0085, 0.0085, 0.11, 16).rotateX(Math.PI / 2).translate(0, 0, -0.03)
  const long = handle.length()
  const arm = new THREE.CylinderGeometry(0.0042, 0.0052, long, 12).translate(0, long / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), handle.clone().normalize()))
  const knob = new THREE.SphereGeometry(0.0098, 18, 14).translate(...handle.toArray())
  addPart(doc, 'bolt', [150, 153, 158], 0.95, 0.28, [rod, arm, knob]).setTranslation(at.toArray())
}
