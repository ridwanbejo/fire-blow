import {
  AnimationClip,
  type AnimationAction,
  AnimationMixer,
  type Bone,
  BoxGeometry,
  Euler,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  QuaternionLinearInterpolant,
  SkinnedMesh,
  Sphere,
  Vector3,
} from 'three'
import { findBone } from './body.ts'
import { BOLT, type Bolt, GRENADE_AT, GUN_SCALE, GUN_TURN, HOLD, handTurn, toGun } from './grip.ts'
import type { Look } from './match.ts'
import { reach, rotateWorld, setWorldQuaternion } from './ik.ts'
import { CLIP_SPEED, FOOTFALLS, type LegClip, gait, legsFor, passed } from './locomotion.ts'
import { GUN_KINDS, type GrenadeKind, type GunKind } from './weapons.ts'

const { damp, lerp, smoothstep, clamp } = MathUtils
const UP = new Vector3(0, 1, 0)
const RIGHT = new Vector3(1, 0, 0)
const WALK_HIPS = 0.9
const CROUCH_HIPS = 0.64
const SWAP_TIME = 0.5
// The part of the throwing clip that is played, and when the grenade leaves the hand, in seconds of the clip.
const THROW = { clip: 'grenade-throw', from: 0.75, release: 2.05, to: 2.6, rate: 1.3 }
const THROW_TIME = (THROW.to - THROW.from) / THROW.rate
const THROW_HOLD = (THROW.release - THROW.from) / THROW.rate
const THROW_READY = 0.6 // seconds until the pin is out and the arm is back, where one can wait
const SQUARE = 0.5 // radians the chest turns to the target with a pistol
const FREE_REACH = 0.42 // metres between shoulder and wrist at which an arm still looks relaxed
const FALL_BLEND = 0.25 // seconds from the last pose into the dying clip

const STAND = 'pistol-idle'
const KNEEL = 'pistol-idle-kneeling'
// Running jump and standing jump. The clips carry the height; `from` skips the slow wind-up.
const JUMPS = {
  'pistol-jump': { from: 0, land: 0.64, to: 0.97, rate: 1 },
  'pistol-jump-2': { from: 0.2, land: 0.7, to: 0.95, rate: 1.3 },
}
type JumpClip = keyof typeof JUMPS
const MOVES = Object.keys(CLIP_SPEED) as LegClip[]
const ARMS = ['Left', 'Right'].flatMap((side) => [`${side}Arm`, `${side}ForeArm`, `${side}Hand`])
/** The rifle clip for the upper body that goes with each clip above. */
const RIFLE: Record<string, string> = {
  [STAND]: 'rifle-idle-aiming',
  [KNEEL]: 'rifle-idle-kneeling',
  'pistol-run': 'rifle-run-forward-right',
  'pistol-run-backward': 'rifle-run-backwards',
  'pistol-jump': 'rifle-idle-aiming',
  'pistol-jump-2': 'rifle-idle-aiming',
}
/** Clips of the upper body that go with the steps. */
const RUNS = { 'rifle-run-backwards': true, 'rifle-crouch-running': true }
const LEG_BONES = /(Hips|UpLeg|Leg|Foot|ToeBase)\./

/**
 * Points in gun space: the end of the barrel, where the left palm lies, and where it is with a magazine that is all the way in.
 * `view` is the gun as seen from the eye in first person. `kick` is how far a shot tips the gun up, in radians, and pushes it back, in metres.
 */
interface Handling {
  muzzle: Vector3
  palm: Vector3
  well: Vector3
  view: Vector3
  kick: [tip: number, push: number]
}
const HANDLING: Record<GunKind, Handling> = {
  pistol: { muzzle: toGun(new Vector3(-0.49, 0.22, -0.13)), palm: new Vector3(-0.02, -0.035, 0), well: toGun(new Vector3(0.33, -0.3, -0.03)), view: new Vector3(0.009, -0.109, -0.481), kick: [0.22, 0.05] },
  us: { muzzle: new Vector3(0, 0.089, -0.712), palm: new Vector3(0, 0.046, -0.355), well: new Vector3(0, -0.08, -0.16), view: new Vector3(0.09, -0.245, -0.33), kick: [0.035, 0.022] },
  ru: { muzzle: new Vector3(0, 0.035, -0.612), palm: new Vector3(0, 0.022, -0.319), well: new Vector3(0, -0.11, -0.22), view: new Vector3(0.09, -0.2, -0.29), kick: [0.06, 0.035] },
  sniper: { muzzle: new Vector3(0, 0.07, -0.858), palm: new Vector3(0, 0.008, -0.3), well: new Vector3(0, -0.005, -0.18), view: new Vector3(0.09, -0.2, -0.24), kick: [0.16, 0.07] },
  'ru-bullpup': { muzzle: new Vector3(0, 0.083, -0.336), palm: new Vector3(0, 0.02, -0.173), well: new Vector3(0, -0.09, 0.12), view: new Vector3(0.09, -0.25, -0.38), kick: [0.045, 0.026] },
  'at-bullpup': { muzzle: new Vector3(0, 0.085, -0.423), palm: new Vector3(0, -0.02, -0.235), well: new Vector3(0, -0.06, 0.1), view: new Vector3(0.14, -0.235, -0.44), kick: [0.035, 0.022] },
  'ru-sniper': { muzzle: new Vector3(0, 0.055, -1.01), palm: new Vector3(0, 0.003, -0.37), well: new Vector3(0, -0.005, -0.14), view: new Vector3(0.09, -0.19, -0.27), kick: [0.17, 0.07] },
  'uk-sniper': { muzzle: new Vector3(0, 0.058, -0.915), palm: new Vector3(0, 0.005, -0.317), well: new Vector3(0, -0.02, -0.15), view: new Vector3(0.09, -0.235, -0.31), kick: [0.2, 0.085] },
}
/** Order of the shapes of the hands in the models. */
const SHAPES = ['hand', 'smoke', 'flash', 'us', 'ru', 'sniper', 'ru-bullpup', 'at-bullpup', 'ru-sniper', 'uk-sniper'] as const

/** What differs between the character models. */
interface Build {
  scale: number // model units to metres, for a height of 1.8 m
  turn: number // rotation that makes the model face -Z
  ankle: number // ankle height of a planted foot, metres
}
const BUILDS: Record<Look, Build> = {
  police: { scale: 1.8 / 0.896, turn: 0, ankle: 0.136 },
  'nl-police': { scale: 1.8 / 0.897, turn: Math.PI, ankle: 0.123 },
  'za-police': { scale: 1.8 / 0.897, turn: Math.PI, ankle: 0.123 },
  'jp-police': { scale: 1.8 / 0.898, turn: Math.PI, ankle: 0.123 },
  'jo-police': { scale: 1.8 / 0.897, turn: Math.PI, ankle: 0.123 },
  rioter: { scale: 1.8 / 0.888, turn: Math.PI, ankle: 0.124 },
  'rioter-2': { scale: 1.8 / 0.894, turn: Math.PI, ankle: 0.124 },
  'rioter-3': { scale: 1.8 / 0.895, turn: Math.PI, ankle: 0.123 },
  'rioter-4': { scale: 1.8 / 0.892, turn: Math.PI, ankle: 0.124 },
  'rioter-5': { scale: 1.8 / 0.895, turn: Math.PI, ankle: 0.123 },
}

// Gun hand relative to the eye in first person, so hands and pistol stay in view.
const FIRST_PERSON_HAND = new Vector3(0.045, -0.13, -0.38)

// The throw as seen in first person, where the clip would swing the arm out of view: seconds, and the hand from the eye.
const FIRST_PERSON_THROW: [number, Vector3][] = [
  [0, FIRST_PERSON_HAND],
  [0.18, new Vector3(0.05, -0.1, -0.36)],
  [0.5, new Vector3(0.05, -0.1, -0.36)],
  [0.82, new Vector3(0.27, 0.06, -0.2)],
  [THROW_HOLD, new Vector3(0.1, 0.03, -0.5)],
  [1.18, new Vector3(0.02, -0.28, -0.42)],
  [THROW_TIME, FIRST_PERSON_HAND],
]

export interface RigInput {
  dt: number
  /** Velocity in body space: x right, z backwards. */
  velocity: Vector3
  crouching: boolean
  pitch: number
  firstPerson: boolean
}

export type RigEvent = 'step' | 'land' | 'magazineOut' | 'magazineIn' | 'boltOpen' | 'boltClose'

const SPLIT = new WeakMap<AnimationClip, [legs: AnimationClip, torso: AnimationClip]>()
/** Splits a clip into legs and torso so they can play independently. All fighters share the parts. */
function splitClip(clip: AnimationClip) {
  const known = SPLIT.get(clip)
  if (known) return known
  const tracks = clip.tracks.filter((t) => !t.name.endsWith('.scale'))
  const legs = new AnimationClip(clip.name, clip.duration, tracks.filter((t) => LEG_BONES.test(t.name)))
  const torso = new AnimationClip(clip.name, clip.duration, tracks.filter((t) => !LEG_BONES.test(t.name) && t.name.endsWith('.quaternion')))
  // Store the spine relative to the armature rather than the hips, so turning the hips never moves the aim.
  const hipTrack = tracks.find((t) => t.name === 'mixamorigHips.quaternion')!
  const hips = new QuaternionLinearInterpolant(hipTrack.times, hipTrack.values, 4)
  const i = torso.tracks.findIndex((t) => t.name === 'mixamorigSpine.quaternion')
  const spine = torso.tracks[i]
  const values: number[] = []
  spine.times.forEach((time, k) => {
    const q = new Quaternion().fromArray(hips.evaluate(time) as unknown as number[])
    values.push(...q.multiply(new Quaternion().fromArray(spine.values, k * 4)).toArray())
  })
  torso.tracks[i] = new QuaternionKeyframeTrack(spine.name, Array.from(spine.times), values)
  const parts: [AnimationClip, AnimationClip] = [legs, torso]
  SPLIT.set(clip, parts)
  return parts
}

const passes = (mark: number, before: number, after: number) => before < mark && after >= mark

/** A point on a way with a time for each stop. */
function between(stops: [number, Vector3][], t: number) {
  const k = Math.max(1, stops.findIndex(([at]) => at >= t))
  const [[from, start], [to, end]] = [stops[k - 1], stops[k]]
  return new Vector3().lerpVectors(start, end, smoothstep(t, from, to))
}

/** Shares of the time between two shots of the sniper rifle: hand on the bolt, turned up, pulled back, pushed in, turned down, hand off. */
const CYCLE = { grab: 0.2, open: 0.32, back: 0.52, shut: 0.72, close: 0.84 }
const BOLT_WAY = 0.085 // metres
const BOLT_TURN = 1.1 // radians

export class CharacterRig {
  readonly root = new Group()
  /** Flips the whole character for the left hand. The poses are always worked out for the right one. */
  private mirror = new Group()
  leftHanded = false
  readonly head: Object3D
  readonly eye = new Vector3(0, 1.6, 0)
  onEvent: (event: RigEvent) => void = () => {}
  readonly muzzle = new Group()
  /** Names of the leg and upper-body clips that currently dominate, for the HUD. */
  playing = ''
  reloadLeft = 0
  private reloadTime = 1
  /** Seconds left of changing guns, half of which the old one goes down and the new one comes up. */
  private swapLeft = 0
  private boltLeft = 0
  private boltTime = 1
  /** The gun one sees, and the one it changes to. */
  private held: GunKind = 'pistol'
  private next: GunKind = 'pistol'
  /** How far the body has a rifle clip instead of a pistol one. */
  private long = 0
  private throwLeft = 0
  /** Waits with the grenade in the hand instead of throwing it. */
  ready = false
  private kind: GrenadeKind = 'hand'
  /** How far the arms are in the throwing clip instead of on the pistol. */
  private thrown = 0
  private recoil = 0
  private pistolHand = new Vector3()
  private jolt = { axis: new Vector3(1, 0, 0), angle: 0, speed: 0 }
  /** The bones as the clips left them. The mixer skips unchanged values, so they are put back before each update. */
  private pose: { bone: Object3D; position: Vector3; quaternion: Quaternion }[]
  private build: Build
  private bones = new Map<string, Object3D>()
  private meshes: SkinnedMesh[] = []
  private jumpClip: JumpClip | null = null
  private jumpPhase: Record<JumpClip, number> = { 'pistol-jump': 0, 'pistol-jump-2': 0 }
  private air = 0
  /** Off the ground, on the way down from a roof. */
  falling = false
  private mixer: AnimationMixer
  private legs = new Map<string, AnimationAction>()
  private torso = new Map<string, AnimationAction>()
  private dying!: AnimationAction
  /** The bones at the moment of death. */
  private lastPose: { position: Vector3; quaternion: Quaternion }[] = []
  private weights = new Map<string, number>()
  private phase = 0
  private time = 0
  private crouch = 0
  private hipYaw = 0
  private stride = 1
  private gun = new Group()
  /** All of them hang in the right hand, one of them visible. */
  private guns: Record<GunKind, Object3D>
  /** One of each in the right hand, hidden or not. */
  private grenades: Record<GrenadeKind, Object3D>
  /** For the guns whose own magazine is hidden inside. */
  private box = new Mesh(new BoxGeometry(0.022, 0.1, 0.032), new MeshStandardMaterial({ color: '#15161a', roughness: 0.6 }))
  /** For each gun, where it sits in the right hand and where that puts the left one. */
  private grips!: Record<GunKind, { gun: Matrix4; left: Matrix4 }>
  private armature: Object3D
  private skin!: SkinnedMesh

  constructor(model: Object3D, clips: AnimationClip[], guns: Record<GunKind, Object3D>, grenades: Record<GrenadeKind, Object3D>, look: Look) {
    const build = (this.build = BUILDS[look])
    this.root.add(this.mirror.add(model))
    model.scale.setScalar(build.scale)
    model.rotation.y = build.turn
    model.traverse((o) => {
      o.castShadow = true
      if (o instanceof SkinnedMesh) this.meshes.push(o)
    })
    this.skin = this.meshes[0]
    this.root.updateMatrixWorld(true)
    // Off-screen characters are not drawn. The sphere has room for every pose and for a fall.
    for (const mesh of this.meshes) mesh.boundingSphere = new Sphere(new Vector3(0, 1, 0), 3).applyMatrix4(mesh.matrixWorld.clone().invert())
    this.showDetail(true)
    this.pose = this.skin.skeleton.bones.map((bone) => ({ bone, position: bone.position.clone(), quaternion: bone.quaternion.clone() }))
    this.armature = this.bone('Hips').parent!
    this.head = this.bone('Head')
    this.mixer = new AnimationMixer(model)
    for (const clip of clips) this.addClip(clip)

    // The other guns are built in gun space already.
    guns.pistol.scale.setScalar(GUN_SCALE)
    guns.pistol.quaternion.copy(GUN_TURN)
    guns.pistol.position.copy(toGun(new Vector3()))
    this.guns = guns
    this.grenades = grenades
    for (const kind of ['hand', 'smoke', 'flash'] as const) grenades[kind].position.copy(GRENADE_AT[kind])
    this.box.visible = false
    this.gun.add(...Object.values(guns), ...Object.values(grenades), this.box, this.muzzle)
    this.gun.traverse((o) => (o.castShadow = true))
    this.grips = Object.fromEntries(GUN_KINDS.map((kind) => [kind, { gun: this.hold(kind, 'Right').invert(), left: this.hold(kind, 'Left') }])) as typeof this.grips
    this.bone('RightHand').add(this.gun)
    this.showHand()
  }

  readonly bone = (name: string) => {
    let bone = this.bones.get(name)
    if (!bone) this.bones.set(name, (bone = findBone(this.root, name)))
    return bone
  }

  /** What is in the right hand, and the fingers of both around it. */
  private showHand() {
    // A grenade is held like the pistol.
    const kind = this.throwLeft > 0 ? 'pistol' : this.held
    for (const gun of GUN_KINDS) this.guns[gun].visible = this.throwLeft === 0 && gun === kind
    this.grips[kind].gun.decompose(this.gun.position, this.gun.quaternion, this.gun.scale)
    this.muzzle.position.copy(HANDLING[kind].muzzle)
    const around = Math.min(1, this.thrown * 2)
    SHAPES.forEach((shape, i) => {
      if (shape in this.grenades) this.grenades[shape as GrenadeKind].visible = this.holding && shape === this.kind
      const share = shape === this.kind ? around : shape === this.held ? 1 - around : 0
      for (const mesh of this.meshes) if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[i] = share
    })
  }

  /** Takes another gun, at once or by putting the old one away first. */
  equip(gun: GunKind, now = false) {
    this.next = gun
    this.reloadLeft = this.boltLeft = 0
    this.swapLeft = now ? 0 : SWAP_TIME
    if (now) this.held = gun
    this.showHand()
  }

  get swapping() {
    return this.swapLeft > 0
  }

  get throwing() {
    return this.throwLeft > 0
  }

  /** The grenade in the right hand. */
  get grenade() {
    return this.grenades[this.kind]
  }

  /** Where empty cartridges leave the gun, and which way. */
  ejection() {
    const behind = HANDLING[this.held].well.z // of the grip, in the two bullpups
    const [at, to] = [0, 1].map((x) => this.gun.localToWorld(new Vector3(0.02 + x, 0.07 + 0.7 * x, this.held === 'pistol' ? -0.04 : Math.max(-0.1, behind))))
    return { at, way: to.sub(at).normalize() }
  }

  /** The gun that shows, for one that falls out of the hands. */
  get weapon() {
    return this.guns[this.held]
  }

  /** Whether the grenade is still in the hand. */
  get holding() {
    return THROW_TIME - this.throwLeft < THROW_HOLD && this.throwLeft > 0
  }

  /** Both hands are needed for something else than shooting. */
  get busy() {
    return this.reloadLeft > 0 || this.throwLeft > 0 || this.swapLeft > 0
  }

  /** Pulls the pin and waits while `ready` is set. */
  readyGrenade(kind: GrenadeKind) {
    this.kind = kind
    this.ready = true
    this.throwLeft = THROW_TIME
    this.boltLeft = 0
  }

  private addClip(clip: AnimationClip) {
    if (clip.name === 'dying') {
      this.dying = this.mixer.clipAction(clip).setEffectiveWeight(0).play()
      return
    }
    const [legs, torso] = splitClip(clip)
    for (const [map, part] of [[this.legs, legs], [this.torso, torso]] as const) {
      const action = this.mixer.clipAction(part)
      action.play()
      action.setEffectiveWeight(0)
      map.set(clip.name, action)
    }
  }

  /** Where a hand bone sits relative to the gun while holding it. */
  private hold(gun: GunKind, side: 'Left' | 'Right') {
    const { scale, turn: facing } = this.build
    const { bones, boneInverses } = this.skin.skeleton
    const rest = boneInverses[bones.indexOf(this.bone(`${side}Hand`) as Bone)].clone().invert()
    return new Matrix4()
      .compose(HOLD[gun][side].at, handTurn(gun, side), new Vector3().setScalar(scale))
      .multiply(new Matrix4().makeRotationY(facing))
      .multiply(rest.setPosition(0, 0, 0))
  }

  /** Rolls the forearm until the elbow bends like a hinge. The motions roll it up to half a turn further, which would wring the skin there. */
  private turnElbow(side: 'Left' | 'Right') {
    const [shoulder, elbow, hand] = ['Arm', 'ForeArm', 'Hand'].map((part) => this.bone(side + part).getWorldPosition(new Vector3()))
    const along = hand.sub(elbow).normalize()
    const bend = elbow.sub(shoulder).normalize().cross(along) // as long as the sine of the angle
    const { bones, boneInverses } = this.skin.skeleton
    const forearm = this.bone(`${side}ForeArm`)
    const ahead = new Vector3(0, 0, -1).applyAxisAngle(UP, this.build.turn)
    // Both arms hang down in the rest pose, where the hinge points to the left.
    const hinge = new Vector3().crossVectors(new Vector3(0, -1, 0), ahead).transformDirection(boneInverses[bones.indexOf(forearm as Bone)]).applyQuaternion(forearm.getWorldQuaternion(new Quaternion()))
    hinge.addScaledVector(along, -hinge.dot(along))
    const off = Math.atan2(hinge.clone().cross(bend).dot(along), hinge.dot(bend))
    rotateWorld(forearm, new Quaternion().setFromAxisAngle(along, off * smoothstep(bend.length(), 0.1, 0.4)))
  }

  /** Sets the hand's direction. The skin of the forearm takes the twist bit by bit from the elbow to the wrist, as a real one does. */
  private turnHand(side: 'Left' | 'Right', quat: Quaternion) {
    const hand = this.bone(`${side}Hand`)
    this.turnElbow(side)
    setWorldQuaternion(hand, quat)
    const { y, w } = hand.quaternion
    const twist = new Quaternion(0, y, 0, w).normalize()
    this.bone(`${side}ForeArmHalf`).quaternion.identity().slerp(twist, 0.5)
    this.bone(`${side}ForeArmFull`).quaternion.copy(twist)
    this.bone(`${side}ForeArm`).updateMatrixWorld(true)
  }

  /** Turns the armature-relative spine value back into a local rotation and spreads the aim pitch over the spine. */
  private applyTorso(pitch: number) {
    this.root.updateMatrixWorld(true)
    const spine = this.bone('Spine')
    setWorldQuaternion(spine, this.armature.getWorldQuaternion(new Quaternion()).multiply(spine.quaternion))
    const right = RIGHT.clone().applyQuaternion(this.root.quaternion)
    const third = new Quaternion().setFromAxisAngle(right, pitch / 3)
    for (const name of ['Spine', 'Spine1', 'Spine2']) rotateWorld(this.bone(name), third)
    // The pistol clips stand sideways, which folds the left arm. Square to the target both arms reach forward; head and gun hand stay where they were.
    this.bone('RightHand').getWorldPosition(this.pistolHand)
    const square = new Quaternion().setFromAxisAngle(UP, (SQUARE / 3) * (1 - this.long) * (1 - this.thrown))
    for (const name of ['Spine', 'Spine1', 'Spine2']) rotateWorld(this.bone(name), square)
    const back = new Quaternion().setFromAxisAngle(UP, (-SQUARE / 2) * (1 - this.long) * (1 - this.thrown))
    for (const name of ['Neck', 'Head']) rotateWorld(this.bone(name), back)
    const jerk = new Quaternion().setFromAxisAngle(this.jolt.axis, this.jolt.angle)
    for (const name of ['Spine1', 'Neck']) rotateWorld(this.bone(name), jerk)
  }

  /** Knocks the upper body along the shot; it then springs back. */
  flinch(direction: Vector3, damage: number) {
    this.jolt.axis.crossVectors(UP, direction).normalize()
    this.jolt.speed = 2 + damage / 12
  }

  /** Gives the body other materials. */
  paint(change: (material: MeshStandardMaterial) => MeshStandardMaterial) {
    for (const mesh of this.meshes) mesh.material = change(mesh.material as MeshStandardMaterial)
  }

  /** With whatever is in the hands. */
  showGun(shown: boolean) {
    this.gun.visible = shown
  }

  /** Switches between the full mesh and the coarse one for a distance. */
  showDetail(near: boolean) {
    for (const mesh of this.meshes) mesh.visible = mesh.name.startsWith('high') === near
  }

  /** Stops what the character was doing and starts the dying clip. */
  die() {
    this.reloadLeft = this.throwLeft = this.thrown = this.swapLeft = this.boltLeft = 0
    this.ready = false
    this.box.visible = false
    this.held = this.next
    this.showHand()
    this.lastPose = this.pose.map(({ bone }) => ({ position: bone.position.clone(), quaternion: bone.quaternion.clone() }))
    for (const action of [...this.legs.values(), ...this.torso.values()]) action.setEffectiveWeight(0)
    this.dying.setEffectiveWeight(1).time = 0
  }

  /** True once the body lies still. */
  get down() {
    return this.dying.time === this.dying.getClip().duration
  }

  /** Plays on the dying clip. */
  fall(dt: number) {
    this.dying.time = Math.min(this.dying.time + dt, this.dying.getClip().duration)
    this.applyClips()
    const old = 1 - smoothstep(this.dying.time, 0, FALL_BLEND)
    if (old) {
      this.pose.forEach(({ bone }, i) => {
        bone.position.lerp(this.lastPose[i].position, old)
        bone.quaternion.slerp(this.lastPose[i].quaternion, old)
      })
    }
    this.root.updateMatrixWorld(true)
  }

  /** Back on their feet after dying. */
  revive() {
    this.dying.setEffectiveWeight(0)
    this.jumpClip = null
    this.weights.clear() // stand at once instead of rising from the floor
  }

  /** `cycle` is how many seconds the next shot takes. */
  shoot(cycle: number) {
    this.recoil = 1
    if (BOLT[this.held]) this.boltLeft = this.boltTime = cycle
  }

  get jumping() {
    return this.jumpClip !== null
  }

  jump(moving: boolean) {
    if (this.jumping) return
    this.jumpClip = moving ? 'pistol-jump' : 'pistol-jump-2'
    this.jumpPhase[this.jumpClip] = JUMPS[this.jumpClip].from
  }

  private advanceJump(dt: number) {
    if (this.falling && !this.jumpClip) this.jumpPhase[(this.jumpClip = 'pistol-jump')] = 0.4 // walked over an edge
    const clip = this.jumpClip
    if (!clip) return
    const { land, to, rate } = JUMPS[clip]
    const before = this.jumpPhase[clip]
    const after = Math.min(this.falling ? Math.max(before, land - 0.01) : to, before + (dt * rate) / this.legs.get(clip)!.getClip().duration)
    this.jumpPhase[clip] = after
    if (before < land && after >= land) this.onEvent('land')
    if (after === to) {
      this.jumpClip = null
      this.phase = 0.95 // the run frame closest to the end of the running jump
    }
  }

  reload(time: number) {
    this.reloadLeft = this.reloadTime = time
    this.boltLeft = 0
  }

  update({ dt, velocity: { x, z }, crouching, pitch, firstPerson }: RigInput) {
    this.mirror.scale.x = 1
    const velocity = new Vector3(this.leftHanded ? -x : x, 0, z)
    this.time += dt
    this.jolt.speed += (-150 * this.jolt.angle - 14 * this.jolt.speed) * dt
    this.jolt.angle += this.jolt.speed * dt
    const speed = velocity.length()
    const move = smoothstep(speed, 0.05, 1)
    this.crouch = damp(this.crouch, crouching ? 1 : 0, 9, dt)
    this.recoil = damp(this.recoil, 0, 14, dt)
    const reloadBefore = 1 - this.reloadLeft / this.reloadTime
    this.reloadLeft = Math.max(0, this.reloadLeft - dt)
    const reloadAfter = 1 - this.reloadLeft / this.reloadTime
    if (reloadBefore < 0.16 && reloadAfter >= 0.16) this.onEvent('magazineOut')
    if (reloadBefore < 0.76 && reloadAfter >= 0.76) this.onEvent('magazineIn')
    const cycled = 1 - this.boltLeft / this.boltTime
    this.boltLeft = Math.max(0, this.boltLeft - dt)
    if (passes(CYCLE.open, cycled, 1 - this.boltLeft / this.boltTime)) this.onEvent('boltOpen')
    if (passes(CYCLE.shut, cycled, 1 - this.boltLeft / this.boltTime)) this.onEvent('boltClose')
    this.swapLeft = Math.max(0, this.swapLeft - dt)
    if (this.swapLeft <= SWAP_TIME / 2) this.held = this.next
    this.long = damp(this.long, this.held === 'pistol' || this.throwLeft > 0 ? 0 : 1, 12, dt)
    this.advanceJump(dt)
    const threw = this.throwLeft > 0
    this.throwLeft = Math.max(this.ready ? THROW_TIME - THROW_READY : 0, this.throwLeft - dt)
    if (threw && this.throwLeft === 0 && this.held !== 'pistol') this.swapLeft = SWAP_TIME / 2 // the rifle comes back up
    this.thrown = smoothstep(THROW_TIME - this.throwLeft, 0, 0.25) * smoothstep(this.throwLeft, 0, 0.3)
    this.showHand()

    const { clip: moveClip, hipYaw } = legsFor(Math.atan2(-velocity.x, -velocity.z))
    if (speed > 0.05 && !this.jumping) {
      this.hipYaw = damp(this.hipYaw, hipYaw, 12, dt)
      const { stride, rate } = gait(speed, CLIP_SPEED[moveClip])
      this.stride = damp(this.stride, Math.min(stride, 1), 12, dt)
      const before = this.phase
      this.phase = (before + (dt * rate) / this.legs.get(moveClip)!.getClip().duration) % 1
      if (speed > 0.5 && FOOTFALLS.some((mark) => passed(mark, before, this.phase))) this.onEvent('step')
    } else {
      this.hipYaw = damp(this.hipYaw, 0, 12, dt)
    }

    this.blend(dt, move, moveClip)
    this.applyClips()
    this.root.updateMatrixWorld(true)
    this.placeLegs(move, velocity, speed)
    this.applyTorso(pitch)
    const head = this.head.getWorldPosition(new Vector3())
    this.eye.set(head.x, damp(this.eye.y, head.y + 0.08, 14 + 30 * this.air, dt), head.z)
    const arms = this.thrown > 0 ? ARMS.map((name) => this.bone(name)) : []
    const thrown = arms.map((bone) => bone.quaternion.clone())
    this.placeArms(pitch, firstPerson)
    if (!firstPerson) arms.forEach((bone, i) => bone.quaternion.slerp(thrown[i], this.thrown))
    if (arms.length) this.root.updateMatrixWorld(true)
    if (!this.leftHanded) return
    this.mirror.scale.x = -1
    this.root.updateMatrixWorld(true)
    const right = RIGHT.clone().applyQuaternion(this.root.quaternion)
    this.eye.addScaledVector(right, -2 * this.eye.clone().sub(this.root.position).dot(right))
  }

  private applyClips() {
    for (const { bone, position, quaternion } of this.pose) {
      bone.position.copy(position)
      bone.quaternion.copy(quaternion)
    }
    this.mixer.update(0)
    for (const { bone, position, quaternion } of this.pose) {
      position.copy(bone.position)
      quaternion.copy(bone.quaternion)
    }
  }

  private blend(dt: number, move: number, moveClip: LegClip) {
    const target = (name: string) =>
      this.jumpClip ? Number(name === this.jumpClip) : name === STAND ? (1 - move) * (1 - this.crouch) : name === KNEEL ? (1 - move) * this.crouch : name === moveClip ? move : 0
    const names = [STAND, KNEEL, ...MOVES, ...(Object.keys(JUMPS) as JumpClip[])]
    let total = 0
    for (const name of names) {
      const w = damp(this.weights.get(name) ?? (name === STAND ? 1 : 0), target(name), 14, dt)
      this.weights.set(name, w)
      total += w
    }
    for (const action of [...this.legs.values(), ...this.torso.values()]) action.setEffectiveWeight(0)
    this.air = (this.weights.get('pistol-jump')! + this.weights.get('pistol-jump-2')!) / total
    const torso = new Map<string, number>()
    const add = (clip: string, weight: number) => torso.set(clip, (torso.get(clip) ?? 0) + weight)
    const play = (action: AnimationAction, weight: number) => {
      const { name, duration } = action.getClip()
      action.time = name in JUMPS ? this.jumpPhase[name as JumpClip] * duration : name in CLIP_SPEED || name in RUNS ? this.phase * duration : this.time % duration
      action.setEffectiveWeight(weight)
    }
    for (const name of names) {
      const w = this.weights.get(name)! / total
      const still = name === STAND || name === KNEEL
      const rifle = RIFLE[name] ?? name
      play(this.legs.get(name)!, still ? w * (1 - this.long) : w)
      if (still) play(this.legs.get(rifle)!, w * this.long)
      // The strafe clips hold a rifle, so with a pistol the arms come from the pistol run instead.
      add(name.startsWith('rifle') ? 'pistol-run' : name, w * (1 - this.long))
      const low = still || name in JUMPS ? 0 : this.crouch
      add(rifle, w * this.long * (1 - low))
      add('rifle-crouch-running', w * this.long * low)
    }
    for (const [clip, weight] of torso) play(this.torso.get(clip)!, weight * (1 - this.thrown))
    if (this.thrown) {
      const action = this.torso.get(THROW.clip)!
      action.time = THROW.to - this.throwLeft * THROW.rate
      action.setEffectiveWeight(this.thrown)
    }
    const top = names.reduce((a, b) => (this.weights.get(b)! > this.weights.get(a)! ? b : a))
    this.playing = this.held !== 'pistol' ? `${top} (legs) + ${RIFLE[top] ?? top} (arms)` : top.startsWith('rifle') ? `${top} (legs) + pistol-run (arms)` : top
  }

  /** Turns the hips to the travel direction, then shortens the steps and lowers the body with leg IK. */
  private placeLegs(move: number, velocity: Vector3, speed: number) {
    const hips = this.bone('Hips')
    rotateWorld(hips, new Quaternion().setFromAxisAngle(UP, this.hipYaw))

    const sides = (['Left', 'Right'] as const).map((side) => {
      const foot = this.bone(`${side}Foot`)
      return { side, foot, pos: foot.getWorldPosition(new Vector3()), quat: foot.getWorldQuaternion(new Quaternion()) }
    })
    const floor = this.root.position.y
    const hipPos = hips.getWorldPosition(new Vector3())
    move *= 1 - this.air // the jump clips already place the feet
    const short = (1 - this.stride) * move
    const standing = lerp(hipPos.y - floor, WALK_HIPS, clamp(short * 1.6, 0, 1))
    hipPos.y = floor + lerp(standing, CROUCH_HIPS + (standing - WALK_HIPS) * 0.4, this.crouch * move)
    hips.position.copy(this.armature.worldToLocal(hipPos))
    hips.updateMatrixWorld(true)

    const travel = speed > 0.05 ? velocity.clone().divideScalar(speed).applyQuaternion(this.root.quaternion) : new Vector3()
    const knee = new Vector3(0, 0, -0.15).applyQuaternion(this.root.quaternion).applyAxisAngle(UP, this.hipYaw)
    for (const { side, foot, pos, quat } of sides) {
      const ahead = pos.clone().sub(this.root.position).dot(travel)
      pos.addScaledVector(travel, -ahead * short)
      const lift = pos.y - floor - this.build.ankle
      if (lift > 0) pos.y -= lift * short
      reach(this.bone(`${side}UpLeg`), this.bone(`${side}Leg`), foot, pos, knee)
      setWorldQuaternion(foot, quat)
    }
  }

  /** Guns are farther ahead in first person, beyond the reach of the arm. Its shoulder, out of view, then comes along. */
  private stretch(side: 'Left' | 'Right', target: Vector3) {
    const arm = this.bone(`${side}Arm`)
    const from = arm.getWorldPosition(new Vector3())
    from.y -= Math.min(0.12, 2 * Math.max(0, target.distanceTo(from) - FREE_REACH)) // and stays below the picture
    const short = target.distanceTo(from) - FREE_REACH
    if (short <= 0) return
    arm.position.copy(arm.parent!.worldToLocal(from.addScaledVector(target.clone().sub(from).normalize(), short)))
    arm.updateMatrixWorld(true)
  }

  /** Recoil and reload move the gun hand; the left hand then follows the gun, or the magazine. */
  private placeArms(pitch: number, firstPerson: boolean) {
    const t = this.reloadLeft > 0 ? 1 - this.reloadLeft / this.reloadTime : 0
    const lowered = smoothstep(t, 0, 0.18) - smoothstep(t, 0.8, 1)
    const away = smoothstep(1 - Math.abs((2 * this.swapLeft) / SWAP_TIME - 1), 0, 1)
    const { palm, well: wellAt, view, kick } = HANDLING[this.throwLeft > 0 ? 'pistol' : this.held]
    const { gun: mount, left: leftGrip } = this.grips[this.throwLeft > 0 ? 'pistol' : this.held]
    mount.decompose(this.gun.position, this.gun.quaternion, this.gun.scale)
    const chest = this.bone('Spine2')
    const aim = this.root.quaternion.clone()
    const hand = this.bone('RightHand')
    const look = aim.clone().multiply(new Quaternion().setFromAxisAngle(RIGHT, pitch))
    const sinceThrow = THROW_TIME - this.throwLeft
    const inView = firstPerson && this.throwLeft > 0 ? between(FIRST_PERSON_THROW, sinceThrow) : view.clone().add(HOLD[this.held].Right.at)
    const back = this.throwLeft > 0 && firstPerson ? smoothstep(sinceThrow, 0.5, 0.82) - 1.6 * smoothstep(sinceThrow, 0.82, 1.1) + 0.6 * smoothstep(sinceThrow, 1.1, THROW_TIME) : 0
    const gunHand = firstPerson ? inView.applyQuaternion(look).add(this.eye) : this.pistolHand.clone()
    // The run clips let the muzzle wander, so the hand is set to whatever keeps the gun on the crosshair.
    const gunTurn = look.multiply(this.gun.quaternion.clone().invert())
    const offset = new Vector3(-0.02 * lowered, (firstPerson ? lerp(0.05, -0.06, this.long) : -0.03) * lowered + 0.02 * this.recoil - 0.22 * away, lerp(0.12, -0.04, this.long) * lowered + kick[1] * this.recoil)
    gunHand.add(offset.applyQuaternion(aim))
    const tilt = new Quaternion().setFromEuler(new Euler(lerp(0.35, 0.22, this.long) * lowered + kick[0] * this.recoil + 0.9 * back - 0.7 * away, 0, -0.45 * lowered))
    gunTurn.premultiply(aim.clone().multiply(tilt).multiply(aim.clone().invert()))
    if (firstPerson) this.stretch('Right', gunHand)
    reach(this.bone('RightArm'), this.bone('RightForeArm'), hand, gunHand, new Vector3(0, -0.05, 0))
    this.turnHand('Right', gunTurn)

    const left = this.bone('LeftHand')
    const grip = new Matrix4().multiplyMatrices(this.gun.matrixWorld, leftGrip)
    const pos = new Vector3()
    const quat = new Quaternion()
    grip.decompose(pos, quat, new Vector3())
    const well = this.gun.localToWorld(wellAt.clone())
    const belt = chest.getWorldPosition(new Vector3()).add(new Vector3(-0.2, -0.36, -0.14).applyQuaternion(aim))
    const below = well.clone().add(new Vector3(0, -0.12, 0))
    // Support grip -> pull magazine -> belt -> new magazine -> support grip.
    const gripHand = pos.clone()
    const toHand = gripHand.clone().sub(this.gun.localToWorld(palm.clone())) // from the magazine in the palm to the wrist
    const stops: [number, Vector3][] = [
      [0, gripHand],
      [0.16, well.clone().add(toHand)],
      [0.26, below.clone().add(toHand)],
      [0.44, belt],
      [0.52, belt],
      [0.68, below.clone().add(toHand)],
      [0.76, well.clone().add(toHand)],
      [0.82, well.clone().add(toHand)],
      [1, gripHand],
    ]
    pos.copy(between(stops, t))
    if (firstPerson && this.throwLeft > 0) {
      // The left hand takes the ring, pulls it out and leaves.
      const ring = this.grenade.localToWorld(new Vector3(-0.02, 0.05, 0.02)).add(toHand).add(new Vector3(-0.03, 0, 0.02).applyQuaternion(aim))
      const pulled = belt.clone().add(new Vector3(-0.1, 0, 0))
      pos.lerp(ring, smoothstep(sinceThrow, 0, 0.18)).lerp(pulled, smoothstep(sinceThrow, 0.3, 0.6)).lerp(gripHand, smoothstep(sinceThrow, 1.1, THROW_TIME))
    }
    if (firstPerson) this.stretch('Left', pos)
    reach(this.bone('LeftArm'), this.bone('LeftForeArm'), left, pos, new Vector3(0, -0.1, 0))
    this.turnHand('Left', quat)

    const carried = (t > 0.16 && t < 0.4) || (t > 0.52 && t < 0.78)
    const own = this.guns[this.held].getObjectByName('magazine')
    this.box.visible = carried && !own
    if (carried) (own ?? this.box).position.copy(this.gun.worldToLocal(pos.sub(toHand))).sub(own ? wellAt : new Vector3())
    else own?.position.set(0, 0, 0)
    if (own) own.visible = carried || t < 0.3 || t > 0.6
    const bolt = BOLT[this.held]
    if (bolt) this.cycleBolt(bolt)
  }

  /** The right hand opens and shuts the bolt, while the left one holds the rifle. */
  private cycleBolt({ at, handle }: Bolt) {
    const bolt = this.guns[this.held].getObjectByName('bolt')!
    const p = this.boltLeft > 0 ? 1 - this.boltLeft / this.boltTime : 1
    bolt.rotation.z = BOLT_TURN * (smoothstep(p, CYCLE.grab, CYCLE.open) - smoothstep(p, CYCLE.shut, CYCLE.close))
    bolt.position.copy(at)
    bolt.position.z += BOLT_WAY * (smoothstep(p, CYCLE.open, CYCLE.back) - smoothstep(p, CYCLE.back, CYCLE.shut))
    if (p === 1) return
    const hand = this.bone('RightHand')
    const gun = this.gun.matrixWorld.clone()
    const from = hand.getWorldPosition(new Vector3())
    const turn = hand.getWorldQuaternion(new Quaternion())
    this.gun.updateMatrixWorld(true)
    // The knob lies in the bent fingers, a hand's length in front of the wrist.
    const knob = bolt.localToWorld(handle.clone())
    const to = this.gun.localToWorld(this.gun.worldToLocal(knob).add(new Vector3(0.035, -0.02, 0.1)))
    const there = smoothstep(p, 0, CYCLE.grab) - smoothstep(p, CYCLE.close, 1)
    reach(this.bone('RightArm'), this.bone('RightForeArm'), hand, from.lerp(to, there), new Vector3(0, -0.05, 0))
    this.turnHand('Right', turn)
    // The rifle stays where it was.
    hand.matrixWorld.clone().invert().multiply(gun).decompose(this.gun.position, this.gun.quaternion, this.gun.scale)
    this.gun.updateMatrixWorld(true)
  }
}
