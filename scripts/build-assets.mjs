// Rebuilds public/models and public/maps from the original assets, which are only read.
// Usage: npm run assets -- /path/to/Released
//
// The Mixamo motions are authored on a T-pose skeleton, but the police character's rest pose is an
// A-pose. Copying local bone rotations across (what police-animated.glb contains) leaves the arms
// wrong, so each motion is retargeted here in world space from its original FBX.
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as THREE from 'three'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, flatten, join as joinMeshes, prune, simplify, simplifyPrimitive, textureCompress, weld, weldPrimitive } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import { MAPS } from '../src/maps.ts'
import { loosenCloth } from './cloth.mjs'
import { detailDesert } from './desert.mjs'
import { paintFlash, paintGrenade, paintSmoke } from './grenade.mjs'
import { paintGun } from './guns.mjs'
import { gripWeapon, replaceHands, twistArms } from './hands.mjs'
import { smallMap } from './small-map.ts'

globalThis.window = globalThis // FBXLoader expects a browser global
const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js')

const src = process.argv[2]
if (!src) throw new Error('Usage: npm run assets -- /path/to/Released')
const out = new URL('../public/models/', import.meta.url).pathname
mkdirSync(out, { recursive: true })

const CLIPS = [
  'dying',
  'grenade-throw',
  'pistol-idle',
  'pistol-idle-kneeling',
  'pistol-jump',
  'pistol-jump-2',
  'pistol-run',
  'pistol-run-backward',
  'rifle-crouch-running',
  'rifle-idle-aiming',
  'rifle-idle-kneeling',
  'rifle-run-backwards',
  'rifle-run-forward-left',
  'rifle-run-forward-right',
]
const FPS = 30
const TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI) // Mixamo faces +Z, police -Z
const clean = (name) => name.replace(':', '')
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
await MeshoptSimplifier.ready

const worldPos = (m) => new THREE.Vector3().setFromMatrixPosition(m)
const worldQuat = (m) => {
  const q = new THREE.Quaternion()
  m.decompose(new THREE.Vector3(), q, new THREE.Vector3())
  return q
}

function readRest(doc) {
  const rest = new Map()
  for (const joint of doc.getRoot().listSkins()[0].listJoints()) {
    const m = new THREE.Matrix4().fromArray(joint.getWorldMatrix())
    const parent = new THREE.Matrix4().fromArray(joint.getParentNode().getWorldMatrix())
    rest.set(clean(joint.getName()), {
      joint,
      parent: clean(joint.getParentNode().getName()),
      parentMatrix: parent,
      pos: worldPos(m),
      quat: worldQuat(m),
    })
  }
  return rest
}

function retarget(doc, rest, name) {
  const bytes = readFileSync(join(src, 'characters/fps/motion', `${name}.fbx`))
  const fbx = new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')
  fbx.updateMatrixWorld(true)
  const bones = new Map()
  fbx.traverse((o) => {
    if (o.isBone) bones.set(o.name, { bone: o, pos: worldPos(o.matrixWorld), quat: worldQuat(o.matrixWorld) })
  })

  // Rest orientation of each police bone after swinging it onto the matching Mixamo T-pose direction.
  const aligned = new Map()
  const swings = new Map()
  for (const [bone, t] of rest) {
    if (bone.includes('Index') || bone.endsWith('_End')) continue // the mesh already has gripping fingers
    const child = [...rest].find(([c, v]) => v.parent === bone && bones.has(c) && (bone !== 'mixamorigHips' || c.endsWith('Spine')) && (bone !== 'mixamorigSpine2' || c.endsWith('Neck')))?.[0]
    const swing = child
      ? new THREE.Quaternion().setFromUnitVectors(
          rest.get(child).pos.clone().sub(t.pos).normalize(),
          bones.get(child).pos.clone().sub(bones.get(bone).pos).applyQuaternion(TURN).normalize(),
        )
      : swings.get(t.parent)
    swings.set(bone, swing)
    aligned.set(bone, swing.clone().multiply(t.quat))
  }

  const clip = fbx.animations.reduce((a, b) => (b.duration > a.duration ? b : a))
  const mixer = new THREE.AnimationMixer(fbx)
  const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1)
  action.clampWhenFinished = true
  action.play()
  const targetHip = rest.get('mixamorigHips')
  const legs = (m) => m.get('mixamorigHips').pos.y - m.get('mixamorigLeftFoot').pos.y
  const ratio = legs(rest) / legs(bones) // the FBX rest pose does not stand on the floor, so compare leg lengths
  const frames = Math.round(clip.duration * FPS)
  const times = Array.from({ length: frames + 1 }, (_, i) => (i / frames) * clip.duration)
  const hips = []
  const quats = new Map([...aligned.keys()].map((b) => [b, []]))
  for (const time of times) {
    mixer.setTime(time)
    fbx.updateMatrixWorld(true)
    hips.push(worldPos(bones.get('mixamorigHips').bone.matrixWorld).applyQuaternion(TURN).multiplyScalar(ratio))
    const world = new Map()
    for (const bone of [...aligned.keys()].sort((a, b) => depth(rest, a) - depth(rest, b))) {
      const s = bones.get(bone)
      const delta = worldQuat(s.bone.matrixWorld).multiply(s.quat.clone().invert())
      const q = TURN.clone().multiply(delta).multiply(TURN.clone().invert()).multiply(aligned.get(bone))
      world.set(bone, q)
      const t = rest.get(bone)
      const parentQ = world.get(t.parent) ?? worldQuat(t.parentMatrix)
      const local = parentQ.clone().invert().multiply(q).normalize()
      const list = quats.get(bone)
      const prev = list.at(-1)
      if (prev && prev.dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w)
      list.push(local)
    }
  }
  // Take out root motion: the app moves the character at the speed the clip was authored for.
  // Someone dying goes nowhere, so that clip keeps its sway.
  const drift = hips.at(-1).clone().sub(hips[0]).setY(0).multiplyScalar(name === 'dying' ? 0 : 1)
  const toLocal = targetHip.parentMatrix.clone().invert()
  hips.forEach((p, i) => p.addScaledVector(drift, -i / frames).applyMatrix4(toLocal))

  const buffer = doc.getRoot().listBuffers()[0]
  const input = doc.createAccessor().setType('SCALAR').setArray(new Float32Array(times)).setBuffer(buffer)
  const anim = doc.createAnimation(name)
  const add = (node, path, type, values) => {
    const output = doc.createAccessor().setType(type).setArray(new Float32Array(values.flatMap((v) => v.toArray()))).setBuffer(buffer)
    const sampler = doc.createAnimationSampler().setInput(input).setOutput(output)
    anim.addSampler(sampler).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(path).setSampler(sampler))
  }
  add(targetHip.joint, 'translation', 'VEC3', hips)
  for (const [bone, list] of quats) add(rest.get(bone).joint, 'rotation', 'VEC4', list)
  console.log(name, 'hips y', hips[0].toArray().map((x) => +x.toFixed(3)), `${clip.duration.toFixed(2)}s`, 'drift/s', drift.multiplyScalar(1 / clip.duration).toArray().map((x) => +x.toFixed(3)))
}

function depth(rest, bone) {
  let n = 0
  for (let b = rest.get(bone); b; b = rest.get(b.parent)) n++
  return n
}

// The source normal map has scar-like streaks on the bare arms, which fill the first-person view.
// Flatten it there; the mesh itself is detailed enough to shade the skin.
async function cleanArmNormals(doc) {
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0]
  const texture = prim.getMaterial().getNormalTexture()
  const { data, info } = await sharp(texture.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const size = info.width
  const [uv, joints, weights, index] = [prim.getAttribute('TEXCOORD_0'), prim.getAttribute('JOINTS_0'), prim.getAttribute('WEIGHTS_0'), prim.getIndices()]
  const isArm = doc.getRoot().listSkins()[0].listJoints().map((j) => /(ForeArm|Hand|(Left|Right)Arm)/.test(j.getName()))
  const onArm = (i) => {
    const w = weights.getElement(i, [])
    return joints.getElement(i, []).reduce((sum, j, k) => sum + (isArm[j] ? w[k] : 0), 0) > 0.5
  }
  for (let t = 0; t < index.getCount(); t += 3) {
    const corners = [0, 1, 2].map((k) => index.getScalar(t + k))
    if (!corners.every(onArm)) continue
    // Triangles here are about a pixel wide, so their padded bounding box is close enough.
    const points = corners.map((i) => uv.getElement(i, []).map((x) => x * size))
    const range = (k) => [Math.max(0, Math.floor(Math.min(...points.map((p) => p[k])) - 1)), Math.min(size - 1, Math.ceil(Math.max(...points.map((p) => p[k])) + 1))]
    const [x0, x1] = range(0)
    const [y0, y1] = range(1)
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data.set([128, 128, 255], (y * size + x) * 3)
  }
  texture.setImage(await sharp(data, { raw: info }).png().toBuffer()).setMimeType('image/png')
}

/** Disposing only the animation would leave its keyframes in the file. */
function drop(anim) {
  for (const sampler of anim.listSamplers()) sampler.dispose()
  anim.dispose()
}

/** Colours at full size, the other textures at half: they take the same memory but show far less. */
const compress = (size) => [
  textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /^baseColorTexture$/, resize: [size, size], quality: 88 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /^(?!baseColorTexture)/, resize: [size / 2, size / 2], quality: 88 }),
]

async function shrink(doc, ratio, size) {
  await doc.transform(
    dedup(),
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.002 }),
    ...compress(size),
    prune({ keepLeaves: true }),
  )
}

/** Adds a coarse copy of the body on the same skeleton, for characters that are far away. */
function addLowDetail(doc) {
  const [body, hands] = doc.getRoot().listNodes().filter((n) => n.getMesh())
  body.setName('high').getMesh().setName('high')
  // Keeps every wrinkle that shows, in half of the triangles.
  simplifyPrimitive(hands.getMesh().listPrimitives()[0], { simplifier: MeshoptSimplifier, ratio: 0.5, error: 0.0005 })
  for (const [node, name, ratio] of [[body, 'low', 0.12], [hands, 'low-hands', 0.15]]) {
    const prim = node.getMesh().listPrimitives()[0].clone()
    // A clone shares the hand shapes, and simplifying would then cut those of the full body as well.
    for (const target of prim.listTargets()) prim.removeTarget(target).addTarget(target.clone())
    const low = doc.createMesh(name).addPrimitive(simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: 0.02 }))
    node.getParentNode().addChild(doc.createNode(name).setMesh(low).setSkin(node.getSkin()))
  }
}

const pistol = await io.read(join(src, 'items/weapons/9mm-pistol.glb'))
await shrink(pistol, 0.05, 1024)
await io.write(join(out, '9mm-pistol.glb'), pistol)

// These and the rifles are in the order of the hands' shapes in the models, which the game counts on.
const grenades = {}
for (const [kind, paint] of Object.entries({ hand: paintGrenade, smoke: paintSmoke, flash: paintFlash })) {
  const grenade = (grenades[kind] = await io.read(join(src, `items/weapons/${kind}-grenade.glb`)))
  await grenade.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.02, error: 0.003 }))
  await paint(grenade)
  await grenade.transform(prune())
  await io.write(join(out, `${kind}-grenade.glb`), grenade)
}

const rifles = {}
for (const [kind, name] of Object.entries({
  us: '556-us-rifle',
  ru: '762-ru-rifle',
  sniper: '338-at-sniper-rifle',
  'ru-bullpup': '762-ru-bullpup',
  'at-bullpup': '556-at-bullpup',
  'ru-sniper': '762-ru-sniper-rifle',
  'uk-sniper': '338-uk-sniper-rifle',
})) {
  const gun = (rifles[kind] = await io.read(join(src, `items/weapons/${name}.glb`)))
  await gun.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: kind === 'ru-sniper' ? 0.12 : 0.05, error: 0.001 }))
  await paintGun(gun, kind)
  await gun.transform(prune())
  await io.write(join(out, `${kind}-rifle.glb`), gun)
}

const hands = await gripWeapon(io, pistol, grenades, rifles)

// The characters with the faces and clothes of the reference pictures. Their picture is a quarter higher than wide: the face has its own place under the rest.
const PAINTED = 2560
const police = await io.read(join(src, 'characters/painted/police-animated.glb'))
const rest = readRest(police)
for (const a of police.getRoot().listAnimations()) drop(a)
for (const name of CLIPS) retarget(police, rest, name)
// The source material is alpha-blended and fully metallic: the body sorts wrongly and reads see-through.
for (const m of police.getRoot().listMaterials()) m.setAlphaMode('OPAQUE').setMetallicFactor(0).setRoughnessFactor(0.85)
await cleanArmNormals(police)
const addHands = await replaceHands(police, hands, { scale: 1.8 / 0.896, turn: 0, sleeves: { Left: { at: -0.113, short: true }, Right: { at: -0.113, short: true } } })
await shrink(police, 0.12, PAINTED)
await addHands()
twistArms(police)
addLowDetail(police)
await io.write(join(out, 'police.glb'), police)

// These come rigged with the motions already on their own bones. `sleeve`: metres past the wrist bone where it ends, or past the elbow if it is `short`.
const RIGGED = {
  rioter: { height: 0.888, sleeve: 0.007 },
  'nl-police': { height: 0.897, sleeve: -0.005 },
  'za-police': { height: 0.897, sleeve: -0.058, short: true, tone: 'dark' },
  'jp-police': { height: 0.898, sleeve: -0.08, short: true },
  'jo-police': { height: 0.897, sleeve: 0.006 },
  'rioter-2': { height: 0.894, sleeve: 0.008 },
  'rioter-3': { height: 0.895, sleeve: 0.008 },
  'rioter-4': { height: 0.892, sleeve: 0.006 },
  'rioter-5': { height: 0.895, sleeve: 0.007 },
}
for (const [name, { height, sleeve, short, tone }] of Object.entries(RIGGED)) {
  const character = await io.read(join(src, `characters/painted/${name}-animated.glb`))
  for (const a of character.getRoot().listAnimations()) if (!CLIPS.includes(a.getName())) drop(a)
  const addHands = await replaceHands(character, hands, { scale: 1.8 / height, turn: Math.PI, sleeves: { Left: { at: sleeve, short }, Right: { at: sleeve, short } }, tone })
  await shrink(character, 0.09, PAINTED)
  await addHands()
  twistArms(character)
  addLowDetail(character)
  await io.write(join(out, `${name}.glb`), character)
}

const WALKABLE = /^(ground|path|floor|stairs|roof|steppingstone)/
const SOFT = /^(soft|bush|deadbush|reeds|grass|laundry)/
const KINDS = Object.entries({ ground: WALKABLE, soft: SOFT, deck: /^deck/, rail: /^railing/, net: /^netting/, glass: /^glass/, water: /^water_pond/, ledge: /^parapet/, trim: /^trim/ })
// Light enough for a hand grenade to throw around. A second part of the same thing has the same name with _1 behind it.
const LOOSE = /^((?:crate|drum|barrier|bench|generator)_\d+)/
const maps = new URL('../public/maps/', import.meta.url).pathname
mkdirSync(maps, { recursive: true })
// All maps share the sky that came with the first one.
writeFileSync(join(maps, 'clear_sky.jpg'), readFileSync(join(src, 'maps/tg_garden1_sky.jpg')))
for (const name of MAPS) {
  const map = await io.read(join(src, 'maps', `${name}.glb`))
  // No cars until there is a proper model of one.
  for (const node of map.getRoot().listNodes()) if (/^truck/.test(node.getName())) node.dispose()
  // Only the ground has many triangles. The walls are left as they are.
  const ground = map.getRoot().listMeshes().find((m) => m.getName() === 'ground_terrain')
  for (const prim of ground.listPrimitives()) {
    weldPrimitive(prim)
    if (name.startsWith('tg_')) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: 0.1, error: 0.0003 })
  }
  if (name.startsWith('wz_desert')) await detailDesert(map)
  loosenCloth(map)
  // One mesh per material draws far faster than hundreds of crates and drums. The game only needs to know
  // what blocks the way (`wall`), what one walks on (`ground`), what one walks through (`soft`, `water`) and so on, so each gets materials of its own.
  const twins = new Map()
  const loose = (node) => LOOSE.exec(node.getName())?.[1]
  // Crates and drums of one kind share their mesh, so each mesh is handled only once.
  for (const [mesh, part] of new Map(map.getRoot().listNodes().filter((n) => n.getMesh() && !loose(n)).map((n) => [n.getMesh(), n.getName()]))) {
    const kind = KINDS.find(([, names]) => names.test(part))?.[0] ?? 'wall'
    for (const prim of mesh.listPrimitives()) {
      const name = `${kind}_${part === 'soft_flag' ? 'flag' : prim.getMaterial().getName()}` // the game puts simulated cloth in place of a flag
      if (!twins.has(name)) twins.set(name, prim.getMaterial().clone().setName(name))
      prim.setMaterial(twins.get(name))
    }
  }
  await map.transform(dedup({ propertyTypes: ['Accessor', 'Texture'] }), flatten({ cleanup: false }), joinMeshes({ keepNamed: false, cleanup: false, filter: (node) => !loose(node) }), ...compress(2048), prune({ keepLeaves: true }))
  // Several materials share a mesh after joining; three.js then names the parts after the mesh.
  for (const node of map.getRoot().listNodes()) {
    if (!node.getMesh()) {
      if (!/^(Spawn|Stairs)/.test(node.getName())) node.dispose() // left empty by joining
      continue
    }
    if (loose(node)) {
      node.getMesh().setName('loose')
      node.setName(`loose_${loose(node)}`)
      continue
    }
    const kinds = new Set(node.getMesh().listPrimitives().map((p) => p.getMaterial().getName().split('_')[0]))
    if (kinds.size > 1) throw new Error(`${name}: ${node.getName()} mixes ${[...kinds].join(' and ')}`)
    node.setName([...kinds][0])
    node.getMesh().setName([...kinds][0])
  }
  for (const spawn of ['SpawnA', 'SpawnB']) if (!map.getRoot().listNodes().some((n) => n.getName() === spawn)) throw new Error(`${name} has lost ${spawn}`)
  const glb = await io.writeBinary(map)
  writeFileSync(join(maps, `${name}.glb`), glb.length < 25e6 ? glb : await smallMap(glb)) // no map may be larger than 25 MB
  // Those of the desert maps are pictures of the finished map, because the originals show cars.
  if (!name.startsWith('wz_desert')) await sharp(join(src, 'maps', `${name}_top.png`)).resize(800).webp().toFile(join(maps, `${name}_top.webp`))
  // The other eye-level previews are pictures taken in the game.
  const eye = join(src, 'maps', `${name}_eye_sky.png`)
  if (existsSync(eye)) await sharp(eye).resize(1000).webp().toFile(join(maps, `${name}_eye.webp`))
}
