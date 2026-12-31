// Cleans up the grenades: metres, upright, grey metal with stripes, and nothing written on them.
import * as THREE from 'three'
import sharp from 'sharp'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const SIZE = 1024
const METAL = [112, 116, 121]
const RED = [165, 18, 14]
const STEEL = [58, 60, 64]

/** Puts a leaning model upright and gives it its height in metres. `axis` is its own up, `centre` becomes the origin. */
function straighten(doc, axis, centre, height) {
  const [node] = doc.getRoot().listNodes().filter((n) => n.getMesh())
  const [prim] = node.getMesh().listPrimitives()
  const world = new THREE.Matrix4().fromArray(node.getWorldMatrix())
  const position = prim.getAttribute('POSITION')
  const points = Array.from({ length: position.getCount() }, (_, i) => new THREE.Vector3().fromArray(position.getElement(i, [])).applyMatrix4(world))
  const upright = new THREE.Quaternion().setFromUnitVectors(axis.normalize(), new THREE.Vector3(0, 1, 0))
  for (const p of points) p.sub(centre).applyQuaternion(upright)
  const box = new THREE.Box3().setFromPoints(points)
  const scale = height / (box.max.y - box.min.y)
  for (const p of points) p.multiplyScalar(scale)
  prim.setAttribute('TANGENT', null)
  const normal = prim.getAttribute('NORMAL')
  for (let i = 0; i < normal.getCount(); i++) normal.setElement(i, new THREE.Vector3().fromArray(normal.getElement(i, [])).applyQuaternion(upright).toArray())
  points.forEach((p, i) => position.setElement(i, p.toArray()))
  node.setMatrix(new THREE.Matrix4().toArray())
  return { prim, points }
}

/** Calls `visit` for every pixel of the texture that lies on the model, with the corners of its triangle and its share of each. */
export function eachPixel(prim, points, visit) {
  const uv = prim.getAttribute('TEXCOORD_0')
  const index = prim.getIndices()
  for (let t = 0; t < index.getCount(); t += 3) {
    const corners = [0, 1, 2].map((k) => index.getScalar(t + k))
    const at = corners.map((i) => uv.getElement(i, []).map((x) => x * SIZE))
    const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const whole = area(...at)
    const range = (k) => [Math.max(0, Math.floor(Math.min(...at.map((p) => p[k])) - 1)), Math.min(SIZE - 1, Math.ceil(Math.max(...at.map((p) => p[k])) + 1))]
    const [[x0, x1], [y0, y1]] = [range(0), range(1)]
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const p = [x + 0.5, y + 0.5]
        const shares = [area(p, at[1], at[2]), area(at[0], p, at[2]), area(at[0], at[1], p)].map((a) => a / whole)
        if (shares.every((s) => s > -0.3)) visit(y * SIZE + x, corners.map((i) => points[i]), shares)
      }
    }
  }
}

export async function dress(material, paint, surface) {
  const webp = (data) => sharp(data, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ quality: 88 }).toBuffer()
  material.getBaseColorTexture().setImage(await webp(paint)).setMimeType('image/webp')
  material.getMetallicRoughnessTexture().setImage(await webp(surface)).setMimeType('image/webp')
  // The bumps of the old markings go too; the shape itself has all the detail one sees.
  material.setNormalTexture(null).setOcclusionTexture(null).setEmissiveTexture(null).setMetallicFactor(1).setRoughnessFactor(1).setName('painted')
}

/** The hand grenade: red between the ribs. */
export async function paintGrenade(doc) {
  const { prim, points } = straighten(doc, new THREE.Vector3(0, 0.79, 0.255), new THREE.Vector3(0, -0.17, -0.078), 0.105)
  // The end of the lever lies against the body on its +x side.
  const onBody = (p) => p.y < 0.0225 && !(p.y > -0.004 && Math.abs(p.z) < 0.0085 && p.x > (p.y > 0.0125 ? 0.02 : 0.0256))
  const body = new Uint8Array(SIZE * SIZE)
  eachPixel(prim, points, (pixel, corners) => {
    if (corners.every(onBody)) body[pixel] = 1
  })

  const material = prim.getMaterial()
  const colour = await sharp(material.getBaseColorTexture().getImage()).resize(SIZE, SIZE).removeAlpha().raw().toBuffer()
  const paint = Buffer.alloc(SIZE * SIZE * 3)
  const surface = Buffer.alloc(SIZE * SIZE * 3)
  for (let i = 0; i < SIZE * SIZE; i++) {
    const [r, g, b] = colour.subarray(i * 3)
    const green = THREE.MathUtils.smoothstep(g - b, 4, 14) // the old olive paint; the ribs between it are black
    const from = body[i] ? RED : STEEL
    const worn = 0.93 + 0.14 * Math.random()
    const shade = body[i] ? worn : worn * THREE.MathUtils.clamp((r + g + b) / 190, 0.75, 1.3)
    for (let k = 0; k < 3; k++) paint[i * 3 + k] = Math.min(255, THREE.MathUtils.lerp(from[k], METAL[k], green) * shade)
    const metal = body[i] ? green : 1
    surface.set([255, THREE.MathUtils.lerp(105, 82, metal) * worn, 235 * metal], i * 3) // -, roughness, metalness
  }
  await dress(material, paint, surface)
}

const GREEN = [22, 122, 44]
const CAN = { from: -0.0545, to: 0.058, radius: 0.0322, z: -0.0012 }
/** The green bands of the smoke grenade: heights in metres, from and to. */
const BANDS = [[-0.049, -0.043], [-0.012, 0.012], [0.043, 0.049]]

/** The smoke grenade: a can with green bands. Its old text is pressed into the metal, so it gets a new side. */
export async function paintSmoke(doc) {
  const { prim, points } = straighten(doc, new THREE.Vector3(-0.04, 1, 0.456), new THREE.Vector3(0.012, -0.1, -0.041), 0.146)
  const side = (p) => p.y > CAN.from + 0.001 && p.y < CAN.to - 0.001 && Math.hypot(p.x, p.z - CAN.z) > 0.026
  const index = [...prim.getIndices().getArray()]
  prim.getIndices().setArray(new Uint32Array(index.filter((_, i) => !index.slice(i - (i % 3), i - (i % 3) + 3).every((v) => side(points[v])))))
  // What is left of the side straddles its ends, and hides behind the new one.
  points.forEach((p, i) => {
    if (!side(p)) return
    p.sub(new THREE.Vector3(0, 0, CAN.z)).multiply(new THREE.Vector3(0.975, 1, 0.975)).add(new THREE.Vector3(0, 0, CAN.z))
    prim.getAttribute('POSITION').setElement(i, p.toArray())
  })

  const old = prim.getMaterial()
  const paint = Buffer.alloc(SIZE * SIZE * 3)
  const surface = Buffer.alloc(SIZE * SIZE * 3)
  for (let i = 0; i < SIZE * SIZE; i++) {
    const worn = 0.93 + 0.14 * Math.random()
    paint.set(STEEL.map((c) => c * worn), i * 3)
    surface.set([255, 84 * worn, 235], i * 3) // -, roughness, metalness
  }
  await dress(old, paint, surface)

  const linear = (rgb) => [...new THREE.Color().setRGB(...rgb.map((c) => c / 255), THREE.SRGBColorSpace).toArray(), 1]
  const metal = doc.createMaterial('can').setBaseColorFactor(linear(METAL)).setMetallicFactor(0.6).setRoughnessFactor(0.34)
  const green = doc.createMaterial('band').setBaseColorFactor(linear(GREEN)).setMetallicFactor(0.15).setRoughnessFactor(0.42)
  const heights = [CAN.from, ...BANDS.flat(), CAN.to]
  for (const [k, material] of [metal, green].entries()) {
    const rings = heights.slice(0, -1).flatMap((from, i) => {
      const high = heights[i + 1] - from
      return i % 2 === k ? [new THREE.CylinderGeometry(CAN.radius, CAN.radius, high, 40, 1, true).translate(0, from + high / 2, CAN.z)] : []
    })
    const { attributes, index } = mergeGeometries(rings)
    const buffer = doc.getRoot().listBuffers()[0]
    const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
    doc.getRoot().listMeshes()[0].addPrimitive(
      doc.createPrimitive().setMaterial(material).setAttribute('POSITION', accessor('VEC3', attributes.position.array)).setAttribute('NORMAL', accessor('VEC3', attributes.normal.array)).setIndices(accessor('SCALAR', index.array)),
    )
  }
}

const YELLOW = [214, 158, 12]
/** Around the tube of the flash grenade, in metres. */
export const TUBE = 0.0235
const STRIPES = [[-0.032, -0.022], [-0.0125, -0.0025], [0.007, 0.017]]

/** The flash grenade: yellow bands around the tube with holes. Its text is only in the old paint. */
export async function paintFlash(doc) {
  const { prim, points } = straighten(doc, new THREE.Vector3(0.01, 0.775, 0.21), new THREE.Vector3(-0.02, -0.1, -0.012), 0.133)
  // The lever stands far off. Press it to the tube, as the hand that holds it does.
  points.forEach((p, i) => {
    if (p.x < 0.02) return
    p.x -= 0.0095 * (1 - THREE.MathUtils.smoothstep(p.y, 0.024, 0.046))
    prim.getAttribute('POSITION').setElement(i, p.toArray())
  })
  const paint = Buffer.alloc(SIZE * SIZE * 3)
  const surface = Buffer.alloc(SIZE * SIZE * 3)
  const at = new THREE.Vector3()
  eachPixel(prim, points, (pixel, corners, shares) => {
    at.set(0, 0, 0)
    corners.forEach((corner, k) => at.addScaledVector(corner, shares[k]))
    const out = Math.hypot(at.x, at.z)
    const band = STRIPES.some(([from, to]) => at.y > from && at.y < to) && out < 0.0205 && out > 0.0125
    const body = out < TUBE + 0.001 && at.y < 0.049
    const inside = out < 0.0125 && at.y > -0.04 && at.y < 0.024
    const worn = 0.93 + 0.14 * Math.random()
    paint.set((inside ? [26, 26, 28] : band ? YELLOW : body ? METAL : STEEL).map((c) => c * worn), pixel * 3)
    surface.set([255, (band ? 100 : 86) * worn, band ? 90 : 235], pixel * 3) // -, roughness, metalness
  })
  await dress(prim.getMaterial(), paint, surface)
}
