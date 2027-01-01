// Gives a character hands that hold the pistol. The characters came with fingers frozen in a resting
// pose and without finger bones, so those hands are cut off at the wrist and replaced.
// The new hands are the MIT-licensed generic hands of @webxr-input-profiles/assets (see hands/LICENSE).
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import sharp from 'sharp'
import { TUBE } from './grenade.mjs'
import { GRENADE_AT, HOLD, handTurn, toGun } from '../src/grip.ts'

const { smoothstep } = THREE.MathUtils
const FINGERS = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger', 'thumb']
const JOINTS = ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']
const BLEND = 0.035 // metres over which the new hand takes over from the old wrist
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
  Right: {
    'thumb-metacarpal': [[13, 18, 61], [13, 18, 61]],
    'thumb-phalanx-proximal': [[35], [35]],
    'thumb-phalanx-distal': [[35], [35]],
    'index-finger-phalanx-proximal': [[0, 5], [0, 5]],
    'index-finger-phalanx-intermediate': [[33], [33]],
    'index-finger-phalanx-distal': [[55], [55]],
    'middle-finger-phalanx-proximal': [[10], [40]],
    'middle-finger-phalanx-intermediate': [[67], [97]],
    'middle-finger-phalanx-distal': [[35], [65]],
    'ring-finger-phalanx-proximal': [[12, -1], [42, -1]],
    'ring-finger-phalanx-intermediate': [[59], [89]],
    'ring-finger-phalanx-distal': [[35], [65]],
    'pinky-finger-phalanx-proximal': [[0, -4], [30, -4]],
    'pinky-finger-phalanx-intermediate': [[50], [80]],
    'pinky-finger-phalanx-distal': [[28], [58]],
  },
  Left: {
    'thumb-metacarpal': [[0, 15, -10], [0, 15, -10]],
    'thumb-phalanx-proximal': [[11], [11]],
    'thumb-phalanx-distal': [[40], [40]],
    'index-finger-phalanx-proximal': [[4], [34]],
    'index-finger-phalanx-intermediate': [[43], [73]],
    'index-finger-phalanx-distal': [[21], [51]],
    'middle-finger-phalanx-proximal': [[13], [43]],
    'middle-finger-phalanx-intermediate': [[48], [78]],
    'middle-finger-phalanx-distal': [[21], [51]],
    'ring-finger-phalanx-proximal': [[4, -2], [34, -2]],
    'ring-finger-phalanx-intermediate': [[49], [79]],
    'ring-finger-phalanx-distal': [[17], [47]],
    'pinky-finger-phalanx-proximal': [[10, 4], [40, 4]],
    'pinky-finger-phalanx-intermediate': [[38], [68]],
    'pinky-finger-phalanx-distal': [[-2], [28]],
  },
  /** The right hand on the grip of a rifle, the first finger along the trigger. */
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
  /** The left hand under the barrel. */
  RifleLeft: { ...closing(), 'thumb-metacarpal': [[0, 0, -45], [0, 0, -45]] },
  /** The guard of this rifle goes all around the fingers, so they must start bent to get behind it. */
  Guarded: {
    ...closing(),
    'thumb-metacarpal': [[13, 18, 61], [13, 18, 61]],
    ...Object.fromEntries(['index', 'middle', 'ring', 'pinky'].flatMap((finger, i) => [
      [`${finger}-finger-phalanx-proximal`, [[[25, 35, 40, 40][i], [4, 2, 0, -4][i]], [80, [4, 2, 0, -4][i]]]],
      [`${finger}-finger-phalanx-intermediate`, [[[40, 65, 65, 65][i]], [100]]],
      [`${finger}-finger-phalanx-distal`, [[15], [60]]],
    ])),
  },
  /** The left hand around an upright front grip. */
  Vertical: { ...closing(), 'thumb-metacarpal': [[13, -18, -61], [13, -18, -61]] },
  /** The right hand again, around a grenade. */
  Grenade: { 'thumb-metacarpal': [[0, 18, 61], [0, 18, 61]], ...closing() },
}

/** How the base of each thumb bends, turns and tilts on the guns (src/grip.ts has the rest of the fit). */
const THUMBS = {
  us: { Left: [2, 4, -45] },
  ru: { Left: [4, 2, -45] },
  sniper: { Left: [4, -2, -45] },
  'at-bullpup': { Right: [10, 33, 76], Left: [18, -20, -59] },
  'ru-bullpup': { Right: [17, 20, 57], Left: [1, -9, -47] },
  'ru-sniper': { Right: [10, -2, 11], Left: [1, 5, -37] },
  'uk-sniper': { Right: [4, 27, 62], Left: [-1, -9, -40] },
}
const SHAPE = { Left: { 'at-bullpup': 'Vertical' }, Right: { sniper: 'SniperRight', 'ru-sniper': 'SniperRight', 'at-bullpup': 'Guarded', 'uk-sniper': 'Guarded' } }
const gripOf = (kind, side) => {
  const thumb = THUMBS[kind][side]
  return { ...GRIP[SHAPE[side][kind] ?? `Rifle${side}`], ...(thumb && { 'thumb-metacarpal': [thumb, thumb] }) }
}

/** Solid things in gun space; `depth` tells how deep a point is inside one of them (negative outside). */
export class Solids {
  world = new RAPIER.World({ x: 0, y: 0, z: 0 })
  colliders = []

  add(points, index) {
    const { ORIENTED, MERGE_DUPLICATE_VERTICES, DELETE_DEGENERATE_TRIANGLES } = RAPIER.TriMeshFlags
    const shape = RAPIER.ColliderDesc.trimesh(new Float32Array(points.flatMap((p) => p.toArray())), new Uint32Array(index), ORIENTED | MERGE_DUPLICATE_VERTICES | DELETE_DEGENERATE_TRIANGLES)
    this.addShape(shape)
  }

  addShape(shape) {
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
  for (const side of ['Right', 'Left']) hands[side] = await grippingHand(io, 'pistol', side, solids, GRIP[side])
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
  if (hull) solids.addShape(RAPIER.ColliderDesc.convexHull(new Float32Array(all.flatMap((p) => p.toArray()))))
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
  const [position, normal, joints, weights] = ['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0'].map((name) => prim.getAttribute(name))
  const source = Array.from({ length: position.getCount() }, (_, i) => {
    const w = weights.getElement(i, [])
    const bones = joints.getElement(i, []).flatMap((j, k) => (w[k] ? [[j, w[k]]] : []))
    /** The bone that moves this vertex most. */
    const main = names[bones.reduce((a, b) => (b[1] > a[1] ? b : a))[0]]
    return { at: new THREE.Vector3().fromArray(position.getElement(i, [])), normal: new THREE.Vector3().fromArray(normal.getElement(i, [])), bones, main }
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
  return { source, chains, pose, place, index: Array.from(prim.getIndices().getArray()) }
}

/** Closes a hand around what is in `solids`, and adds it to them. */
async function grippingHand(io, gun, side, solids, grip) {
  const { source, chains, pose, place, index } = await loadHand(io, side)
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
    return { at: place(v, skinning), normal: normal.normalize() }
  })
  const points = vertices.map((v) => inGun(v.at))
  console.log(`${side} hand: at most ${(1000 * Math.max(...points.map((p) => solids.depth(p)))).toFixed(1)} mm inside what it holds`)
  if (points.some((p) => solids.depth(p) > MOST)) throw new Error(`The ${side} hand goes through the weapon. Move it in src/grip.ts, or open it in GRIP.`)
  solids.add(points, index)
  return { vertices, index }
}

/** Gives the dark brown pixels in a triangle of a texture the colour of the skin. */
function lighten({ data, info }, uvs, skin) {
  const [a, b, c] = uvs.map(([u, v]) => new THREE.Vector3(u * info.width, v * info.height, 0))
  const box = new THREE.Box3().setFromPoints([a, b, c]).expandByScalar(1)
  const bary = new THREE.Vector3()
  for (let y = Math.floor(box.min.y); y <= box.max.y; y++) {
    for (let x = Math.floor(box.min.x); x <= box.max.x; x++) {
      if (!THREE.Triangle.getBarycoord(new THREE.Vector3(x + 0.5, y + 0.5, 0), a, b, c, bary) || Math.min(...bary) < -0.2) continue
      const i = (y * info.width + x) * 3
      if (data[i] <= 1.3 * data[i + 2]) continue // the sleeve
      const share = 1 - smoothstep(data[i] / skin[0], 0.5, 0.85)
      for (let k = 0; k < 3; k++) data[i + k] += (skin[k] - data[i + k]) * share
    }
  }
}

/**
 * Replaces both hands of a character by `hands`, for one of `scale` metres per unit that is turned by `turn` in the game.
 * `cut` is how many metres below each wrist bone the old arm ends.
 * `shaded` is for a texture with a dark shadow on the skin inside the cuffs, which would look dirty in first person.
 */
export async function replaceHands(doc, hands, { scale, turn, cut, shaded }) {
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0]
  const skin = doc.getRoot().listSkins()[0]
  const names = skin.listJoints().map((j) => j.getName().replace(':', ''))
  const get = (name) => prim.getAttribute(name)
  const texture = await sharp(prim.getMaterial().getBaseColorTexture().getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const colour = (uv) => {
    const [x, y] = uv.map((v, i) => Math.min(Math.floor(v * [texture.info.width, texture.info.height][i]), texture.info.width - 1))
    return [...texture.data.subarray((y * texture.info.width + x) * 3, (y * texture.info.width + x) * 3 + 3)]
  }
  const count = get('POSITION').getCount()
  const old = Array.from({ length: count }, (_, i) => ({
    at: new THREE.Vector3().fromArray(get('POSITION').getElement(i, [])),
    normal: new THREE.Vector3().fromArray(get('NORMAL').getElement(i, [])),
    uv: get('TEXCOORD_0').getElement(i, []),
    bones: get('JOINTS_0').getElement(i, []).map((j, k) => [j, get('WEIGHTS_0').getElement(i, [])[k]]),
  }))
  const facing = new THREE.Matrix4().makeRotationY(-turn)
  let index = Array.from(prim.getIndices().getArray())
  const added = []
  let uv
  let skinColour

  for (const side of ['Right', 'Left']) {
    const bone = names.indexOf(`mixamorig${side}Hand`)
    const wrist = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(skin.getInverseBindMatrices().getElement(bone, [])).invert())
    const depth = (at) => (wrist.y - at.y) * scale
    const share = (v, part = 'Hand') => v.bones.reduce((sum, [j, w]) => sum + (names[j].startsWith(`mixamorig${side}${part}`) ? w : 0), 0)
    const arm = old.filter((v) => v.at.distanceTo(wrist) * scale < 0.09 && share(v) + share(v, 'ForeArm') > 0.5)
    const end = cut[side]
    index = index.filter((_, i) => !index.slice(i - (i % 3), i - (i % 3) + 3).every((v) => v < count && share(old[v]) > 0.5 && depth(old[v].at) > end))

    if (!uv) {
      // Both hands get the colour that most of the skin below the right wrist has.
      const ring = arm
        .filter((v) => depth(v.at) > end && depth(v.at) < end + 0.02)
        .map((v) => ({ uv: v.uv, rgb: colour(v.uv) }))
        .filter(({ rgb: [r, , b] }) => r > 110 && r > 1.3 * b) // no sleeve or glove
      const median = (skinColour = [0, 1, 2].map((k) => ring.map((v) => v.rgb[k]).sort((a, b) => a - b)[ring.length >> 1]))
      const off = (v) => Math.hypot(...v.rgb.map((x, k) => x - median[k]))
      uv = ring.reduce((a, b) => (off(b) < off(a) ? b : a)).uv
    }

    if (shaded) {
      const near = new Set(arm.filter((v) => depth(v.at) > 0))
      for (let i = 0; i < index.length; i += 3) {
        const corners = index.slice(i, i + 3).map((v) => old[v])
        if (corners.every((v) => near.has(v))) lighten(texture, corners.map((v) => v.uv), skinColour)
      }
    }

    const hand = hands[side]
    const first = count + added.length
    const fresh = hand.vertices.map(({ at, normal }, i) => ({
      at: at.clone().applyMatrix4(facing).divideScalar(scale).add(wrist),
      normal: normal.clone().applyMatrix4(facing),
      uv,
      bones: [[bone, 1]],
      // The ways from the hand around the pistol to the hand around each of the others.
      others: Object.values(hands.others).map((shape) => {
        const to = (shape[side] ?? hand).vertices[i]
        return [to.at.clone().sub(at).divideScalar(scale), to.normal.clone().sub(normal)].map((d) => d.applyMatrix4(facing))
      }),
    }))
    /** Vertices about as far down the arm as `at`, and the middle of them. */
    const slice = (list, at, height) => {
      const near = list.filter((v) => Math.abs(v.at.y - at.y) * scale < height)
      return { near, middle: new THREE.Box3().setFromPoints(near.map((v) => v.at)).getCenter(new THREE.Vector3()).setY(0) }
    }
    const wristOf = fresh.map((v) => {
      if (depth(v.at) > end + BLEND) return
      const outward = v.at.clone().setY(0).sub(slice(fresh, v.at, 0.006).middle).normalize()
      const { near, middle } = slice(arm, v.at, 0.002)
      const angle = (u) => u.at.clone().setY(0).sub(middle).normalize().dot(outward)
      return near.map((u) => [u, angle(u)]).reduce((a, b) => (b[1] > a[1] ? b : a))[0]
    })
    fresh.forEach((v, i) => {
      const near = wristOf[i]
      if (near) {
        const keep = 1 - smoothstep(depth(v.at), end, end + BLEND)
        // Follow the old skin, and tuck in below it where it is still there.
        const tuck = Math.max(0, end - depth(v.at)) * 0.3
        v.at.lerp(near.at.clone().addScaledVector(near.normal, -tuck / scale), keep)
        v.normal.lerp(near.normal, keep).normalize()
        for (const way of v.others.flat()) way.multiplyScalar(1 - keep)
        const mixed = new Map([[bone, 1 - keep]])
        for (const [j, w] of near.bones) mixed.set(j, (mixed.get(j) ?? 0) + w * keep)
        const top = [...mixed].sort((a, b) => b[1] - a[1]).slice(0, 4)
        const sum = top.reduce((s, [, w]) => s + w, 0)
        v.bones = top.map(([j, w]) => [j, w / sum])
      }
      added.push(v)
    })
    index.push(...hand.index.map((i) => i + first))
  }

  if (shaded) prim.getMaterial().getBaseColorTexture().setMimeType('image/png').setImage(await sharp(texture.data, { raw: texture.info }).png().toBuffer())

  const four = (list) => [0, 1, 2, 3].map((k) => list[k] ?? 0)
  const extend = (name, values) => {
    const accessor = get(name)
    const array = new (accessor.getArray().constructor)(accessor.getArray().length + values.length)
    array.set(accessor.getArray())
    array.set(values, accessor.getArray().length)
    accessor.setArray(array)
  }
  const extra = {
    POSITION: (v) => v.at.toArray(),
    NORMAL: (v) => v.normal.toArray(),
    TEXCOORD_0: (v) => v.uv,
    JOINTS_0: (v) => four(v.bones.map(([j]) => j)),
    WEIGHTS_0: (v) => four(v.bones.map(([, w]) => w)),
  }
  for (const name of prim.listSemantics()) extend(name, added.flatMap(extra[name]))
  prim.getIndices().setArray(new Uint32Array(index))

  Object.keys(hands.others).forEach((kind, g) => {
    const target = doc.createPrimitiveTarget(kind)
    for (const [k, name] of ['POSITION', 'NORMAL'].entries()) {
      const array = new Float32Array((count + added.length) * 3)
      added.forEach((v, i) => array.set(v.others[g][k].toArray(), (count + i) * 3))
      target.setAttribute(name, doc.createAccessor().setType('VEC3').setArray(array).setSparse(true).setBuffer(doc.getRoot().listBuffers()[0]))
    }
    prim.addTarget(target)
  })
}

/**
 * Gives each forearm two more bones, which the game turns by half of the twist of the hand and by all of it.
 * The skin follows them bit by bit from the elbow to the wrist, so that it does not wring at one place.
 */
export function twistArms(doc) {
  const skin = doc.getRoot().listSkins()[0]
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0]
  const [position, joints, weights] = ['POSITION', 'JOINTS_0', 'WEIGHTS_0'].map((name) => prim.getAttribute(name))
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
    for (let i = 0; i < position.getCount(); i++) {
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
