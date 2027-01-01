// Gives a character hands that hold the pistol. The characters came with fingers frozen in a resting
// pose and without finger bones, so those hands, and the arms up to the sleeves, are cut off and replaced.
// The new ones are MakeHuman's (CC0, see hands/LICENSE).
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js'
import sharp from 'sharp'
import { TUBE } from './grenade.mjs'
import { GRENADE_AT, HOLD, handTurn, toGun } from '../src/grip.ts'

const { smoothstep } = THREE.MathUtils
const FINGERS = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger', 'thumb']
const JOINTS = ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']
const BLEND = 0.035 // metres below the sleeve over which the arm takes its own place and shape
const LINING = 0.025 // metres that one can look up into a sleeve
const GAP = 0.004 // metres between sleeve and arm
const PRESS = 0.0005 // metres the skin gives way
const MOST = 0.003 // metres, more would show
const THICK = 0.03 // metres; nothing held is thicker, so deeper points are outside of a shape with a hole in it
const STEPS = 60

/** Every finger from nearly straight to a fist. */
const closing = () =>
  Object.fromEntries([
    ['thumb-phalanx-proximal', [[0], [40]]],
    ['thumb-phalanx-distal', [[0], [50]]],
    ...['index', 'middle', 'ring', 'pinky'].flatMap((finger) => [['proximal', [[0], [60]]], ['intermediate', [[5], [85]]], ['distal', [[5], [60]]]].map(([joint, angles]) => [`${finger}-finger-phalanx-${joint}`, angles])),
  ])

/**
 * Degrees each joint bends, turns and tilts: from open to as far as it would close on nothing.
 * Each joint stops on the way as soon as its part of the finger touches the weapon or the other hand.
 */
const GRIP = {
  /** The right hand on the grip of a gun, the first finger along the trigger. */
  RifleRight: {
    ...closing(),
    'thumb-metacarpal': [[13, 18, 61], [13, 18, 61]],
    'index-finger-phalanx-proximal': [[0, 4], [30, 4]],
    'index-finger-phalanx-intermediate': [[5], [60]],
    'index-finger-phalanx-distal': [[5], [45]],
  },
  /** The stock of the sniper rifle leaves no room for the thumb on the other side. */
  SniperRight: {
    ...closing(),
    'thumb-metacarpal': [[0, 0, 15], [0, 0, 15]],
    'index-finger-phalanx-proximal': [[0, 4], [30, 4]],
    'index-finger-phalanx-intermediate': [[5], [60]],
    'index-finger-phalanx-distal': [[5], [45]],
  },
  /** The guard of this rifle goes all around the fingers, so they must start bent to get behind it. The first one lies along the outside. */
  Guarded: {
    ...closing(),
    'thumb-metacarpal': [[13, 18, 61], [13, 18, 61]],
    ...Object.fromEntries(['middle', 'ring', 'pinky'].flatMap((finger, i) => [
      [`${finger}-finger-phalanx-proximal`, [[[35, 40, 40][i], [2, 0, -4][i]], [80, [2, 0, -4][i]]]],
      [`${finger}-finger-phalanx-intermediate`, [[65], [100]]],
      [`${finger}-finger-phalanx-distal`, [[15], [60]]],
    ])),
  },
  /** The right hand again, around a grenade. */
  Grenade: { 'thumb-metacarpal': [[0, 18, 61], [0, 18, 61]], ...closing() },
}

/**
 * The left hand on each gun, fitted after photos: around the right hand on the pistol, around the front part of the rifles.
 * Degrees: the base of the thumb (bend, turn, tilt), its two joints, then for each finger from the first one: base, sideways, middle and last joint.
 */
const LEFT = {
  pistol: [[13, 18, -6], [5, -8], [46, 2, 41, 7], [52, 2, 43, 16], [54, 0, 41, 21], [54, -1, 36, 24]],
  us: [[13, -12, -43], [-8, 17], [10, 0, 33, 14], [31, 0, 43, 23], [39, 0, 45, 23], [38, -1, 42, 18]],
  ru: [[14, -18, -38], [23, 2], [19, 2, 51, 20], [36, 0, 55, 31], [42, 0, 53, 26], [45, 0, 49, 25]],
  sniper: [[16, -12, -38], [-5, 15], [16, 2, 52, 23], [37, 0, 55, 36], [44, -2, 50, 18], [46, -1, 42, 15]],
  'at-bullpup': [[10, -4, -59], [56, -8], [41, 0, 63, 28], [48, 0, 68, 38], [46, 1, 58, 33], [39, 2, 47, 15]],
  'ru-bullpup': [[12, -14, -39], [2, 12], [19, 3, 40, 20], [31, 1, 50, 28], [36, 2, 52, 23], [38, 1, 50, 19]],
  'ru-sniper': [[20, -10, -37], [7, 6], [9, 4, 26, 11], [22, 1, 35, 24], [34, 0, 47, 31], [34, 0, 46, 30]],
  'uk-sniper': [[20, -22, -42], [-8, 30], [1, 3, 25, 11], [20, 0, 38, 26], [28, 0, 44, 24], [29, 0, 45, 28]],
}

/** How the base of the right thumb bends, turns and tilts on the guns (src/grip.ts has the rest of the fit). */
const THUMBS = {
  pistol: [17, 26, 80],
  us: [14, 10, 65],
  ru: [15, 14, 78],
  sniper: [4, 8, 12],
  'at-bullpup': [9, 37, 90],
  'ru-bullpup': [19, 33, 63],
  'ru-sniper': [11, -3, 2],
  'uk-sniper': [2, 25, 60],
}
const SHAPE = { sniper: 'SniperRight', 'ru-sniper': 'SniperRight', 'at-bullpup': 'Guarded' }
const gripOf = (kind, side) => {
  const fixed = (angles) => [angles, angles]
  if (side === 'Right') return { ...GRIP[SHAPE[kind] ?? 'RifleRight'], 'thumb-metacarpal': fixed(THUMBS[kind]) }
  const [base, [proximal, distal], ...fingers] = LEFT[kind]
  return Object.fromEntries([
    ['thumb-metacarpal', fixed(base)],
    ['thumb-phalanx-proximal', fixed([proximal])],
    ['thumb-phalanx-distal', fixed([distal])],
    ...fingers.flatMap(([bend, aside, middle, last], i) => [['proximal', [bend, aside]], ['intermediate', [middle]], ['distal', [last]]].map(([joint, angles]) => [`${FINGERS[i]}-phalanx-${joint}`, fixed(angles)])),
  ])
}

/** Solid things in gun space; `depth` tells how deep a point is inside one of them (negative outside). */
export class Solids {
  world = new RAPIER.World({ x: 0, y: 0, z: 0 })
  colliders = []

  add(points, index) {
    const { ORIENTED, MERGE_DUPLICATE_VERTICES, DELETE_DEGENERATE_TRIANGLES } = RAPIER.TriMeshFlags
    const shape = RAPIER.ColliderDesc.trimesh(new Float32Array(points.flatMap((p) => p.toArray())), new Uint32Array(index), ORIENTED | MERGE_DUPLICATE_VERTICES | DELETE_DEGENERATE_TRIANGLES)
    this.colliders.push(this.world.createCollider(shape))
    this.world.step()
  }

  depth(p) {
    return Math.max(
      ...this.colliders.map((c) => {
        const { point, isInside } = c.projectPoint(p, false)
        const far = p.distanceTo(point)
        return isInside && far < THICK ? far : -far
      }),
    )
  }
}

/**
 * Both hands of the free hand model closed around the pistol, and in `others` around each of the grenades (right hand only) and rifles.
 * Whatever is held must be in gun space, except the pistol and the grenades.
 */
export async function gripWeapon(io, pistol, grenades, rifles) {
  await RAPIER.init()
  const solids = new Solids()
  addWeapon(solids, pistol)
  const hands = { others: {} }
  for (const side of ['Right', 'Left']) hands[side] = await grippingHand(io, 'pistol', side, solids, gripOf('pistol', side))
  for (const [kind, grenade] of Object.entries(grenades)) {
    const other = new Solids()
    // The shells of these are open, which has no inside. The flash grenade is held by its tube, not by what sticks out.
    addWeapon(other, grenade, (p) => p.add(GRENADE_AT[kind]), kind !== 'hand', kind === 'flash' ? TUBE : Infinity)
    hands.others[kind] = { Right: await grippingHand(io, 'pistol', 'Right', other, GRIP.Grenade) }
  }
  for (const [kind, rifle] of Object.entries(rifles)) {
    const other = new Solids()
    addWeapon(other, rifle, (p) => p)
    hands.others[kind] = {}
    for (const side of ['Right', 'Left']) hands.others[kind][side] = await grippingHand(io, kind, side, other, gripOf(kind, side))
  }
  return hands
}

export function addWeapon(solids, weapon, place = toGun, hull = false, within = Infinity) {
  const all = []
  for (const node of weapon.getRoot().listNodes()) {
    const world = new THREE.Matrix4().fromArray(node.getWorldMatrix())
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const position = prim.getAttribute('POSITION')
      const source = Array.from({ length: position.getCount() }, (_, i) => new THREE.Vector3().fromArray(position.getElement(i, [])).applyMatrix4(world))
      const points = source.map((p) => place(p.clone()))
      all.push(...points.filter((_, i) => Math.hypot(source[i].x, source[i].z) < within))
      if (!hull) solids.add(points, prim.getIndices().getArray())
    }
  }
  if (!hull) return
  // As triangles, because depths inside of a hull shape come out millimetres wrong.
  const shell = new ConvexGeometry(all).getAttribute('position')
  solids.add(Array.from({ length: shell.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(shell, i)), Array.from({ length: shell.count }, (_, i) => i))
}

/** The free hand model in metres: wrist at the origin, fingers down, thumb to -Z. */
export async function loadHand(io, side) {
  const doc = await io.read(new URL(`./hands/${side.toLowerCase()}.glb`, import.meta.url).pathname)
  const skin = doc.getRoot().listSkins()[0]
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0]
  const names = skin.listJoints().map((j) => j.getName())
  const rest = new Map(skin.listJoints().map((j) => [j.getName(), new THREE.Matrix4().fromArray(j.getWorldMatrix())]))
  const inverse = names.map((_, i) => new THREE.Matrix4().fromArray(skin.getInverseBindMatrices().getElement(i, [])))
  const wrist = new THREE.Vector3().setFromMatrixPosition(rest.get('wrist'))
  const [position, normal, uv, joints, weights] = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'].map((name) => prim.getAttribute(name))
  const source = Array.from({ length: position.getCount() }, (_, i) => {
    const w = weights.getElement(i, [])
    const bones = joints.getElement(i, []).flatMap((j, k) => (w[k] ? [[j, w[k]]] : []))
    /** The bone that moves this vertex most. */
    const main = names[bones.reduce((a, b) => (b[1] > a[1] ? b : a))[0]]
    /** How much of it each part of the character's arm moves. */
    const parts = { Hand: 0, ForeArm: 0, Arm: 0 }
    for (const [j, weight] of bones) parts[names[j] === 'forearm' ? 'ForeArm' : names[j] === 'upperarm' ? 'Arm' : 'Hand'] += weight
    return { at: new THREE.Vector3().fromArray(position.getElement(i, [])), normal: new THREE.Vector3().fromArray(normal.getElement(i, [])), uv: uv.getElement(i, []), bones, main, parts: Object.entries(parts).filter(([, w]) => w) }
  })
  const chains = Object.fromEntries(FINGERS.map((finger) => [finger, JOINTS.map((joint) => `${finger}-${joint}`).filter((name) => rest.has(name))]))
  /** Skinning matrices for `angles(joint)`: degrees of bend, turn and tilt. */
  const pose = (angles, fingers = FINGERS) => {
    const posed = new Map(rest)
    for (const finger of fingers) {
      let parent = 'wrist'
      for (const name of chains[finger]) {
        const [bend = 0, turn = 0, tilt = 0] = angles(name).map(THREE.MathUtils.degToRad)
        const local = rest.get(parent).clone().invert().multiply(rest.get(name))
        posed.set(name, posed.get(parent).clone().multiply(local).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-bend, turn, tilt, 'YXZ'))))
        parent = name
      }
    }
    return names.map((name, i) => posed.get(name).clone().multiply(inverse[i]))
  }
  const place = (v, skinning) => v.bones.reduce((at, [j, w]) => at.addScaledVector(v.at.clone().applyMatrix4(skinning[j]), w), new THREE.Vector3()).sub(wrist)
  /** How high above the wrist the elbow and the shoulder are. */
  const [bend, top] = ['forearm', 'upperarm'].map((name) => rest.get(name).elements[13] - wrist.y)
  return { source, chains, pose, place, arm: { bend, top }, index: Array.from(prim.getIndices().getArray()) }
}

/** Closes a hand around what is in `solids`, and adds it to them. */
async function grippingHand(io, gun, side, solids, grip) {
  const { source, chains, pose, place, arm, index } = await loadHand(io, side)
  const closed = {} // how far each joint has closed, 0 to 1
  const angles = (name) => {
    const [open, shut] = grip[name] ?? [[], []]
    return open.map((from, k) => THREE.MathUtils.lerp(from, shut[k], closed[name] ?? 0))
  }
  const turn = handTurn(gun, side)
  const inGun = (at) => at.clone().applyQuaternion(turn).add(HOLD[gun][side].at)

  for (const [finger, chain] of Object.entries(chains)) {
    const depth = (name) => {
      const skinning = pose(angles, [finger])
      return Math.max(...source.filter((v) => chain.indexOf(v.main) >= chain.indexOf(name)).map((v) => solids.depth(inGun(place(v, skinning)))))
    }
    const free = new Set(chain.filter((name) => grip[name]?.[0].some((from, k) => from !== grip[name][1][k])))
    while (free.size) {
      for (const name of [...free]) {
        const before = closed[name] ?? 0
        const old = depth(name)
        closed[name] = Math.min(1, before + 1 / STEPS)
        const now = depth(name)
        if (now > PRESS && now > old) closed[name] = before
        if (closed[name] === before || closed[name] === 1) free.delete(name)
      }
    }
  }

  const skinning = pose(angles)
  const vertices = source.map((v) => {
    const normal = v.bones.reduce((n, [j, w]) => n.addScaledVector(v.normal.clone().transformDirection(skinning[j]), w), new THREE.Vector3())
    return { at: place(v, skinning), normal: normal.normalize(), uv: v.uv, parts: v.parts }
  })
  const points = vertices.map((v) => inGun(v.at))
  const touching = points.filter((_, i) => !/arm$/.test(source[i].main))
  console.log(`${side} hand: at most ${(1000 * Math.max(...touching.map((p) => solids.depth(p)))).toFixed(1)} mm inside what it holds`)
  if (touching.some((p) => solids.depth(p) > MOST)) throw new Error(`The ${side} hand goes through the weapon. Move it in src/grip.ts, or open it in GRIP.`)
  solids.add(points, index)
  return { vertices, arm, index }
}

/** Where a sleeve ends: `at` metres along the forearm past the wrist bone, or, for a short sleeve, along the upper arm past the elbow. */
function hem(joint, scale, side, { at, short }) {
  const [from, to] = short ? [joint(`${side}Arm`), joint(`${side}ForeArm`)] : [joint(`${side}ForeArm`), joint(`${side}Hand`)]
  const down = to.clone().sub(from).normalize()
  const middle = to.clone().addScaledVector(down, at / scale)
  return { down, below: (p) => p.clone().sub(middle).dot(down) * scale }
}

/**
 * Replaces both hands of a character by `hands`, and all of the arm that shows, for one of `scale` metres per unit that is turned by `turn` in the game.
 * `sleeves` tells where each sleeve ends, `tone` which skin picture comes closest; it then gets the colour of the old hands.
 * The result adds the hands. Call it once the body has its final shape, as the hands keep all their detail.
 */
export async function replaceHands(doc, hands, { scale, turn, sleeves, tone = 'light' }) {
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0]
  const skin = doc.getRoot().listSkins()[0]
  const names = skin.listJoints().map((j) => j.getName().replace(':', '').replace('mixamorig', ''))
  const joint = (name) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(skin.getInverseBindMatrices().getElement(names.indexOf(name), [])).invert())
  const get = (name) => prim.getAttribute(name)
  const texture = await sharp(prim.getMaterial().getBaseColorTexture().getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const colour = (uv) => {
    const [x, y] = [texture.info.width, texture.info.height].map((size, i) => Math.min(Math.floor(uv[i] * size), size - 1))
    return [...texture.data.subarray((y * texture.info.width + x) * 3, (y * texture.info.width + x) * 3 + 3)]
  }
  const body = Array.from({ length: get('POSITION').getCount() }, (_, i) => ({
    at: new THREE.Vector3().fromArray(get('POSITION').getElement(i, [])),
    normal: new THREE.Vector3().fromArray(get('NORMAL').getElement(i, [])),
    uv: get('TEXCOORD_0').getElement(i, []),
    bones: get('JOINTS_0').getElement(i, []).map((j, k) => [j, get('WEIGHTS_0').getElement(i, [])[k]]),
  }))
  const facing = new THREE.Matrix4().makeRotationY(-turn)
  const source = prim.getIndices().getArray()
  const old = body.length
  let index = Array.from(source)
  const added = { vertices: [], index: [] }
  const tones = []

  for (const side of ['Right', 'Left']) {
    const { down, below } = hem(joint, scale, side, sleeves[side])
    const limb = new Set(names.flatMap((name, j) => (new RegExp(`^${side}(Arm|ForeArm|Hand)`).test(name) ? [j] : [])))
    // Cloth at the neck that the rig gave to the arm would be dragged along by it.
    const top = joint(`${side}Arm`)
    for (const v of body) {
      if (v.at.y < top.y || (v.at.x / top.x > 0.6 && v.at.y < top.y + 0.12 / scale)) continue
      const held = v.bones.reduce((sum, [j, w]) => sum + (limb.has(j) ? w : 0), 0)
      if (held) v.bones = [...v.bones.filter(([j]) => !limb.has(j) && names[j] !== `${side}Shoulder`), [names.indexOf(`${side}Shoulder`), held + (v.bones.find(([j]) => names[j] === `${side}Shoulder`)?.[1] ?? 0)]]
    }
    const onArm = body.map((v) => v.bones.reduce((sum, [j, w]) => sum + (limb.has(j) ? w : 0), 0) > 0.5)
    const past = body.map((v, i) => (onArm[i] ? below(v.at) : -1))
    for (let i = 0; i < old; i++) if (past[i] > 0.02) tones.push(colour(body[i].uv))

    // Cut the sleeve along its plane. `rim` gets the edges of the cut.
    const cuts = new Map()
    const cut = (a, b) => {
      const key = a < b ? `${a} ${b}` : `${b} ${a}`
      if (!cuts.has(key)) cuts.set(key, body.push(between(body[a], body[b], past[a] / (past[a] - past[b]))) - 1)
      return cuts.get(key)
    }
    const kept = []
    const rim = []
    for (let i = 0; i < index.length; i += 3) {
      const corners = index.slice(i, i + 3)
      const out = corners.map((v) => past[v] > 0)
      const n = out.filter(Boolean).length
      if (n === 3) continue
      if (!n) kept.push(...corners)
      else {
        const lone = out.indexOf(n === 1)
        const [a, b, c] = [0, 1, 2].map((k) => corners[(lone + k) % 3])
        const [ab, ac] = [cut(a, b), cut(a, c)]
        if (n === 1) kept.push(ab, b, c, ab, c, ac)
        else kept.push(a, ab, ac)
        rim.push(n === 1 ? [ac, ab] : [ab, ac])
      }
    }
    index = kept

    // The hem has a thickness, and a lining that goes up into the sleeve and closes it around the arm.
    const all = [...new Set(rim.flat())].map((v) => body[v])
    const centre = new THREE.Box3().setFromPoints(all.map((v) => v.at)).getCenter(new THREE.Vector3())
    const polar = (p) => {
      const out = p.clone().sub(centre)
      out.addScaledVector(down, -out.dot(down))
      return { way: out.clone().normalize(), far: out.length() }
    }
    const round = all.map((v) => ({ v, ...polar(v.at) }))
    const outside = (way) => round.filter((r) => r.way.dot(way) > 0.97).reduce((most, r) => (r.far > most.far ? r : most), { far: 0 })
    // Some of the scans have the old arm inside of the sleeve as well.
    const inside = (p) => {
      const { way, far } = polar(p)
      return far < outside(way).far - 0.016 / scale
    }
    const sleeve = round.filter((r) => !inside(r.v.at))
    const buried = body.map((v, i) => (onArm[i] ?? true) && below(v.at) > -LINING - 0.01 && below(v.at) < 0.001 && inside(v.at))
    index = index.filter((_, i) => !index.slice(i - (i % 3), i - (i % 3) + 3).every((v) => buried[v]))
    const cloth = body.filter((v, i) => onArm[i] && past[i] > -0.06 && past[i] < -0.006 && !buried[i])
    const nearest = (p) => cloth.reduce((best, v) => (v.at.distanceToSquared(p) < best.at.distanceToSquared(p) ? v : best))
    // One colour for all of the lining, as a stray dark spot of the picture would become a long stripe.
    const light = (v) => colour(v.uv).reduce((sum, c) => sum + c, 0)
    const { uv } = cloth.toSorted((a, b) => light(a) - light(b))[cloth.length >> 1]
    const rings = new Map()
    const lining = (i) => {
      if (rings.has(i)) return rings.get(i)
      const { at } = body[i]
      const inward = centre.clone().sub(at).normalize()
      const point = (into, up, normal) => {
        const p = at.clone().addScaledVector(down, -up / scale)
        // Higher up the sleeve may be narrower.
        if (up) p.addScaledVector(inward, Math.max(0, nearest(p).at.clone().sub(p).dot(inward)))
        p.addScaledVector(inward, into)
        return body.push({ at: p, normal: normal.clone(), uv, bones: nearest(p).bones }) - 1
      }
      const wide = 0.7 * centre.distanceTo(at)
      const made = [point(0, 0, down), point(0.0025 / scale, 0, down), point(0.0025 / scale, 0, inward), point(0.01 / scale, LINING, inward), point(0.01 / scale, LINING, down), point(wide, LINING, down)]
      rings.set(i, made)
      return made
    }
    for (const [a, b] of rim) {
      if (buried[a] || buried[b]) continue
      const [p, q] = [lining(a), lining(b)]
      for (const k of [0, 2, 4]) index.push(p[k], q[k], q[k + 1], p[k], q[k + 1], p[k + 1])
    }

    // The new arm, laid along the bones of the old one.
    const [hand, elbow, shoulder] = ['Hand', 'ForeArm', 'Arm'].map((part) => joint(`${side}${part}`))
    const { bend, top: end } = hands[side].arm
    const along = (from, to) => new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())).multiply(facing)
    const stretched = (from, to, low, high) => (v) => v.at.clone().setY(v.at.y - low).multiply(new THREE.Vector3(1 / scale, from.distanceTo(to) / (high - low), 1 / scale))
    const parts = {
      Hand: [(v) => v.at.clone().divideScalar(scale), facing, hand],
      ForeArm: [stretched(hand, elbow, 0, bend), along(hand, elbow), hand],
      Arm: [stretched(elbow, shoulder, bend, end), along(elbow, shoulder), elbow],
    }
    const fresh = hands[side].vertices.map((v, i) => {
      const at = new THREE.Vector3()
      const normal = new THREE.Vector3()
      for (const [part, w] of v.parts) {
        const [local, rotate, origin] = parts[part]
        at.addScaledVector(local(v).applyMatrix4(rotate).add(origin), w)
        normal.addScaledVector(v.normal.clone().applyMatrix4(rotate), w)
      }
      return {
        at,
        normal: normal.normalize(),
        uv: v.uv,
        bones: v.parts.map(([part, w]) => [names.indexOf(`${side}${part}`), w]),
        // The ways from the hand around the pistol to the hand around each of the others.
        others: Object.values(hands.others).map((shape) => {
          const to = (shape[side] ?? hands[side]).vertices[i]
          return [to.at.clone().sub(v.at).divideScalar(scale), to.normal.clone().sub(v.normal)].map((d) => d.applyMatrix4(facing))
        }),
      }
    })
    // At the hem the arm is in the middle of the sleeve, inside of it, and moves along with it.
    const section = fresh.filter((v) => Math.abs(below(v.at)) < 0.008)
    const off = new THREE.Box3().setFromPoints(section.map((v) => v.at)).getCenter(new THREE.Vector3()).sub(centre)
    for (const v of fresh) {
      const keep = 1 - smoothstep(below(v.at), 0, BLEND)
      if (!keep) continue
      v.at.addScaledVector(off, -keep)
      const { way, far } = polar(v.at)
      const near = sleeve.reduce((best, r) => (r.way.dot(way) > best.way.dot(way) ? r : best))
      // It gets thinner out of sight, so that a bent wrist does not push it through the cloth.
      const room = near.far - GAP / scale + 0.5 * Math.min(0, below(v.at) / scale)
      if (far > room) v.at.addScaledVector(way, (room - far) * keep)
      const mixed = new Map(v.bones.map(([j, w]) => [j, w * (1 - keep)]))
      // Only with the arm bones: under the arm the cloth also follows the side of the body, which would tear the skin.
      const around = (below(v.at) < -0.006 ? nearest(v.at) : near.v).bones.filter(([j]) => limb.has(j))
      const sum = around.reduce((total, [, w]) => total + w, 0)
      for (const [j, w] of around) mixed.set(j, (mixed.get(j) ?? 0) + (w / sum) * keep)
      v.bones = [...mixed]
    }
    const hidden = fresh.map((v) => below(v.at) < -LINING - 0.008)
    const places = new Map()
    for (let i = 0; i < hands[side].index.length; i += 3) {
      const corners = hands[side].index.slice(i, i + 3)
      if (corners.some((v) => hidden[v])) continue
      for (const v of corners) {
        if (!places.has(v)) places.set(v, added.vertices.push(fresh[v]) - 1)
        added.index.push(places.get(v))
      }
    }
  }

  const fill = (accessor, values) => accessor.setArray(new (accessor.getArray().constructor)(values))
  for (const [name, value] of Object.entries(FIELDS)) fill(get(name), body.flatMap(value))
  for (const name of prim.listSemantics()) if (!FIELDS[name]) prim.setAttribute(name, null)
  prim.getIndices().setArray(new Uint32Array(index))

  const lit = tones.filter(([r, , b]) => r > 1.25 * b).sort((a, b) => b[0] - a[0])
  const wanted = [0, 1, 2].map((k) => lit.slice(0, lit.length >> 1).map((c) => c[k]).sort((a, b) => a - b)[lit.length >> 2])

  return async () => {
    const buffer = doc.getRoot().listBuffers()[0]
    const accessor = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer)
    const picture = (name) => sharp(new URL(`./hands/${name}.webp`, import.meta.url).pathname)
    // The back of the hand in the picture.
    const { channels } = await picture(tone).extract({ left: 440, top: 420, width: 220, height: 220 }).stats()
    const tint = wanted.map((c, k) => THREE.MathUtils.clamp(c / channels[k].mean, 0.5, 1.5))
    console.log('skin', wanted, tint.map((x) => x.toFixed(2)).join(' '))
    const image = async (name, pipeline) => doc.createTexture(name).setMimeType('image/webp').setImage(await pipeline.webp({ quality: 90 }).toBuffer())
    const material = doc.createMaterial('skin').setMetallicFactor(0).setRoughnessFactor(0.62).setNormalScale(0.8)
    material.setBaseColorTexture(await image('skin', picture(tone).linear(tint, [0, 0, 0]))).setNormalTexture(await image('skin-normal', picture('normal')))
    const made = doc.createPrimitive().setMaterial(material).setIndices(accessor('SCALAR', new Uint16Array(added.index)))
    const kinds = { POSITION: ['VEC3', Float32Array], NORMAL: ['VEC3', Float32Array], TEXCOORD_0: ['VEC2', Float32Array], JOINTS_0: ['VEC4', Uint8Array], WEIGHTS_0: ['VEC4', Float32Array] }
    for (const [name, [type, List]] of Object.entries(kinds)) made.setAttribute(name, accessor(type, new List(added.vertices.flatMap(FIELDS[name]))))
    Object.keys(hands.others).forEach((kind, g) => {
      const target = doc.createPrimitiveTarget(kind)
      for (const [k, name] of ['POSITION', 'NORMAL'].entries()) target.setAttribute(name, accessor('VEC3', new Float32Array(added.vertices.flatMap((v) => v.others[g][k].toArray()))).setSparse(true))
      made.addTarget(target)
    })
    const node = doc.getRoot().listNodes().find((n) => n.getMesh())
    node.getParentNode().addChild(doc.createNode('high-hands').setMesh(doc.createMesh('high-hands').addPrimitive(made)).setSkin(skin))
  }
}

const four = (list) => {
  const most = [...list].sort((a, b) => b[1] - a[1]).slice(0, 4)
  while (most.length < 4) most.push([0, 0])
  const total = most.reduce((sum, [, w]) => sum + w, 0)
  return most.map(([j, w]) => [w ? j : 0, w / total])
}
const FIELDS = {
  POSITION: (v) => v.at.toArray(),
  NORMAL: (v) => v.normal.toArray(),
  TEXCOORD_0: (v) => v.uv,
  JOINTS_0: (v) => four(v.bones).map(([j]) => j),
  WEIGHTS_0: (v) => four(v.bones).map(([, w]) => w),
}

/** The vertex `t` of the way from `a` to `b`. */
function between(a, b, t) {
  const bones = new Map(a.bones.map(([j, w]) => [j, 0]))
  for (const [v, share] of [[a, 1 - t], [b, t]]) for (const [j, w] of v.bones) bones.set(j, (bones.get(j) ?? 0) + w * share)
  return { at: a.at.clone().lerp(b.at, t), normal: a.normal.clone().lerp(b.normal, t).normalize(), uv: a.uv.map((x, k) => x + (b.uv[k] - x) * t), bones: [...bones] }
}

/**
 * Gives each forearm two more bones, which the game turns by half of the twist of the hand and by all of it.
 * The skin follows them bit by bit from the elbow to the wrist, so that it does not wring at one place.
 */
export function twistArms(doc) {
  const skin = doc.getRoot().listSkins()[0]
  const skins = doc.getRoot().listMeshes().map((mesh) => ['POSITION', 'JOINTS_0', 'WEIGHTS_0'].map((name) => mesh.listPrimitives()[0].getAttribute(name)))
  const bind = skin.getInverseBindMatrices()
  const matrices = skin.listJoints().map((_, i) => bind.getElement(i, []))
  const origin = (bone) => new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(matrices[bone]).invert())
  for (const side of ['Left', 'Right']) {
    const names = skin.listJoints().map((j) => j.getName().replace(':', ''))
    const [arm, hand] = ['ForeArm', 'Hand'].map((part) => names.indexOf(`mixamorig${side}${part}`))
    const [elbow, way] = [origin(arm), origin(hand).sub(origin(arm))]
    const twisters = ['Half', 'Full'].map((part) => {
      const joint = doc.createNode(`mixamorig:${side}ForeArm${part}`)
      skin.listJoints()[arm].addChild(joint)
      skin.addJoint(joint)
      return matrices.push(matrices[arm]) - 1
    })
    for (const [position, joints, weights] of skins) for (let i = 0; i < position.getCount(); i++) {
      const bones = new Map()
      joints.getElement(i, []).forEach((j, k) => bones.set(j, (bones.get(j) ?? 0) + weights.getElement(i, [])[k]))
      const weight = bones.get(arm)
      if (!weight) continue
      const along = new THREE.Vector3().fromArray(position.getElement(i, [])).sub(elbow).dot(way) / way.lengthSq()
      const twist = 2 * THREE.MathUtils.clamp((along - 0.1) / 0.8, 0, 1)
      bones.set(arm, weight * Math.max(0, 1 - twist))
      bones.set(twisters[0], weight * (1 - Math.abs(1 - twist)))
      bones.set(twisters[1], weight * Math.max(0, twist - 1))
      const most = [...bones].sort((a, b) => b[1] - a[1]).slice(0, 4)
      while (most.length < 4) most.push([0, 0])
      const total = most.reduce((sum, [, w]) => sum + w, 0)
      joints.setElement(i, most.map(([j]) => j))
      weights.setElement(i, most.map(([, w]) => w / total))
    }
  }
  bind.setArray(new Float32Array(matrices.flat()))
}
