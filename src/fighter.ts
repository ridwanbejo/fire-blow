import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { MathUtils, type Object3D, Vector3 } from 'three'
import type { Arena } from './arena.ts'
import type { Hit } from './body.ts'
import { CharacterRig } from './CharacterRig.ts'
import type { Flag } from './flags.ts'
import { Life } from './life.ts'
import { type Character, type Entrant, type Standing, money } from './match.ts'
import type { Spot } from './nav.ts'
import { Materialize } from './teleport.ts'
import { AMMO, type AmmoKind, GRENADES, GUNS, GUN_KINDS, type GrenadeKind, type GunKind, MEDKIT, type Weapon } from './weapons.ts'

const UP = new Vector3(0, 1, 0)
const RIGHT = new Vector3(1, 0, 0)

/** Of everything one can hold. */
const copies = <K extends string>(models: Record<K, GLTF>) => Object.fromEntries(Object.entries<GLTF>(models).map(([kind, { scene }]) => [kind, scene.clone()])) as unknown as Record<K, Object3D>

const STEP_DOWN = 0.5 // metres; more is a fall

/** A gun that lies around, with the rounds in it and those that came with it. */
export interface Dropped {
  kind: GunKind
  loaded: number
  reserve: number
}

/** A character in the match, moved by the player or the computer. */
export class Fighter implements Standing {
  readonly name: string
  readonly character: Character
  readonly team: number
  readonly rig: CharacterRig
  readonly life: Life
  /** Those one carries, at most one of each. */
  guns: GunKind[] = ['pistol']
  /** The one in the hands. */
  gun: GunKind = 'pistol'
  /** Rounds in each gun, and those besides. */
  loaded: Record<GunKind, number> = Object.fromEntries(GUN_KINDS.map((gun) => [gun, 0])) as Record<GunKind, number>
  reserves: Record<AmmoKind, number> = { pistol: 0, rifle: 0, sniper: 0 }
  /** Which of the ways to shoot is chosen. */
  mode = 0
  /** Seconds until the next shot can go off. */
  private wait = 0
  /** Shots that the last pull of the trigger still gives. */
  private burst = 0
  /** Seconds that a flash grenade still blinds this one. */
  blind = 0
  /** In body space: x right, z backwards. */
  readonly velocity = new Vector3()
  yaw = 0
  pitch = 0
  crouching = false
  /** The camera looks out of these eyes. */
  firstPerson = false
  private body: Materialize
  /** Grenades in the bag. */
  grenades: Record<GrenadeKind, number> = { hand: 0, smoke: 0, flash: 0 }
  medkits = 0
  /** The one in the hand, ready to be thrown. */
  inHand?: GrenadeKind
  /** Where the computer throws it. */
  throwAt?: Vector3
  score = 0
  headshots = 0
  killed = 0
  funds: number
  spent = 0
  /** Where the computer is taking this character, so that teammates can go elsewhere. */
  heading?: Spot
  /** Whom the computer is after with this character, and whether it has them in sight, for teammates to join in. */
  hunting?: Fighter
  engaged = false
  /** The flag the computer wants with this character, so that teammates can take others. */
  flag?: Flag
  /** Metres per second downwards. */
  private falls = 0
  private respawns: boolean
  private unlimited: boolean
  private arena: Arena

  constructor(who: Entrant, model: GLTF, guns: Record<GunKind, GLTF>, grenades: Record<GrenadeKind, GLTF>, arena: Arena, rules: { respawns: boolean; respawn: number; unlimited: boolean }) {
    this.name = who.name
    this.character = who.character
    this.team = who.team
    this.funds = who.funds
    this.arena = arena
    this.respawns = rules.respawns
    this.life = new Life(rules.respawn)
    this.unlimited = rules.unlimited
    if (rules.unlimited) this.grenades = { hand: Infinity, smoke: Infinity, flash: Infinity }
    // Loaded models are cached and shared, so every fighter works on a copy.
    this.rig = new CharacterRig(clone(model.scene), model.animations, copies(guns), copies(grenades), who.look)
    this.body = new Materialize(who.character)
    this.rig.paint((material) => this.body.skin(material))
  }

  get health() {
    return this.life.health
  }

  get respawnIn() {
    return this.respawns ? Math.ceil(this.life.respawnIn) : 0
  }

  get weapon() {
    return GUNS[this.gun]
  }

  /** Rounds in the gun in the hands. */
  get magazine() {
    return this.loaded[this.gun]
  }

  /** Rounds for it besides those. */
  get reserve() {
    return this.reserves[this.weapon.ammo]
  }

  /** How many more rounds of a kind fit. */
  room(ammo: AmmoKind) {
    return this.guns.reduce((left, gun) => left - (GUNS[gun].ammo === ammo ? this.loaded[gun] : 0), AMMO[ammo].capacity - this.reserves[ammo])
  }

  addAmmo(ammo: AmmoKind, rounds = AMMO[ammo].rounds) {
    this.reserves[ammo] += Math.min(rounds, Math.max(0, this.room(ammo)))
  }

  /** Buys a pack of ammo if there is money and room for it, and returns whether it did. */
  buyAmmo(ammo: AmmoKind) {
    if (this.life.dead || money(this) < AMMO[ammo].price || this.room(ammo) <= 0) return false
    this.spent += AMMO[ammo].price
    this.addAmmo(ammo)
    return true
  }

  /** Buys a gun, loaded and with some rounds, if there is money and one has none of these. */
  buyGun(kind: GunKind) {
    const { price, magazine, reserve } = GUNS[kind]
    if (this.life.dead || money(this) < price || this.guns.includes(kind)) return false
    this.spent += price
    this.take({ kind, loaded: magazine, reserve })
    return true
  }

  /** Whether something that lies around is of any use. */
  wants({ ammo, gun }: { ammo?: AmmoKind; gun?: Dropped }) {
    if (!gun) return this.room(ammo!) > 0
    const { kind, loaded, reserve } = gun
    return !this.guns.includes(kind) || (loaded + reserve > 0 && this.room(GUNS[kind].ammo) > 0)
  }

  /** Takes a gun into the hands, or only its rounds if one has such a gun already. */
  take({ kind, loaded, reserve }: Dropped) {
    const { ammo } = GUNS[kind]
    if (this.guns.includes(kind)) {
      this.addAmmo(ammo, loaded + reserve)
      return
    }
    this.guns.push(kind)
    this.loaded[kind] = loaded
    this.addAmmo(ammo, reserve)
    this.equip(kind)
  }

  /** Changes to another gun that one has. */
  equip(kind: GunKind) {
    if (kind === this.gun || !this.guns.includes(kind) || this.life.dead || this.rig.throwing) return false
    this.gun = kind
    this.mode = this.burst = 0
    this.wait = 0
    this.rig.equip(kind)
    return true
  }

  /** The guns that fall to the ground with the dead, all but the pistol. The rounds for them go along. */
  dropGuns(): Dropped[] {
    if (this.unlimited) return []
    const dropped = this.guns
      .filter((kind) => kind !== 'pistol')
      .map((kind) => {
        const { ammo } = GUNS[kind]
        const reserve = this.reserves[ammo]
        this.reserves[ammo] = 0
        return { kind, loaded: this.loaded[kind], reserve }
      })
    this.guns = ['pistol']
    this.gun = 'pistol'
    this.rig.equip('pistol', true)
    return dropped
  }

  pullTrigger() {
    if (this.wait <= 0) this.burst = this.weapon.modes[this.mode]
  }

  releaseTrigger() {
    if (this.burst === Infinity) this.burst = 0
  }

  /** Whether a shot goes off now. It takes a round. */
  fires() {
    if (this.burst === 0 || this.wait > 0) return false
    if (this.magazine === 0 || this.rig.busy || this.life.dead) {
      this.burst = 0
      return false
    }
    this.burst--
    this.wait += this.weapon.cycle
    this.loaded[this.gun]--
    this.rig.shoot(this.weapon.cycle)
    return true
  }

  /** Buys a grenade if there is money and room for it, and returns whether it did. */
  buyGrenade(kind: GrenadeKind) {
    const { price, max } = GRENADES[kind]
    if (this.life.dead || money(this) < price || this.grenades[kind] >= max) return false
    this.spent += price
    this.grenades[kind]++
    return true
  }

  /** Buys a medical kit if there is money and room for it, and returns whether it did. */
  buyMedkit() {
    if (this.life.dead || money(this) < MEDKIT.price || this.medkits >= MEDKIT.max) return false
    this.spent += MEDKIT.price
    this.medkits++
    return true
  }

  /** Uses up a medical kit, unless there is none or nothing to heal. */
  useMedkit() {
    if (this.life.dead || this.medkits === 0 || this.health === 100) return false
    this.medkits--
    this.life.heal(MEDKIT.health)
    return true
  }

  /** Pulls the pin and holds the grenade ready until `throwGrenade`. */
  readyGrenade(kind: GrenadeKind) {
    if (this.life.dead || this.grenades[kind] === 0 || this.rig.busy) return false
    this.grenades[kind]--
    this.inHand = kind
    this.rig.readyGrenade(kind)
    return true
  }

  throwGrenade() {
    this.rig.ready = false
  }

  get position() {
    return this.rig.root.position
  }

  get aim() {
    return new Vector3(0, 0, -1).applyAxisAngle(RIGHT, this.pitch).applyAxisAngle(UP, this.yaw)
  }

  /** In front, within 60 degrees of the aim, and not behind a wall or smoke. */
  sees(other: Fighter) {
    const { eye } = this.rig
    if (this.blind > 0) return false
    return other.rig.eye.clone().sub(eye).angleTo(this.aim) < Math.PI / 3 && this.arena.sees(eye, other.rig.eye)
  }

  enter(spot: Spot) {
    this.position.set(spot.x, this.arena.ground(spot), spot.z)
    this.yaw = Math.atan2(spot.x, spot.z) // face the middle of the map
    this.pitch = 0
    this.velocity.set(0, 0, 0)
    this.falls = 0
    this.rig.falling = false
    this.wait = this.burst = this.blind = 0
    for (const gun of this.guns) {
      const { magazine, reserve, ammo } = GUNS[gun]
      if (this.unlimited || gun === 'pistol') [this.loaded[gun], this.reserves[ammo]] = [magazine, this.unlimited ? Infinity : reserve]
    }
    this.rig.root.rotation.y = this.yaw
  }

  reload() {
    if (this.magazine < this.weapon.magazine && this.reserve > 0 && !this.rig.busy) this.rig.reload(this.weapon.reload)
  }

  /** Takes a hit and returns whether it killed. */
  hit(hit: Hit, direction: Vector3, { damage }: Weapon) {
    return this.hurt(damage[hit.part.zone], direction)
  }

  hurt(damage: number, direction: Vector3) {
    if (this.life.dead) return false
    this.life.hurt(damage)
    if (!this.life.dead) {
      this.rig.flinch(direction, damage)
      return false
    }
    this.killed++
    this.blind = 0
    this.engaged = false
    this.body.end()
    this.rig.showGun(true)
    this.rig.die()
    return true
  }

  /** Counts down to the respawn and returns true when it is time to enter again. */
  returns(dt: number) {
    if (!this.life.dead) return false
    if (!this.respawns || !this.life.tick(dt)) {
      if (dt > 0) {
        this.drop(dt)
        if (!this.rig.down) this.rig.fall(dt) // the body stays where it died
      }
      return false
    }
    this.rig.revive()
    this.body.begin()
    return true
  }

  move(dt: number, wish: Vector3) {
    if (!this.rig.jumping && !this.rig.falling) this.velocity.lerp(wish, 1 - Math.exp(-10 * dt)) // a jump keeps its take-off speed
    this.rig.root.rotation.y = this.yaw
    if (dt === 0) return
    this.arena.move(this.position, this.velocity.clone().applyAxisAngle(UP, this.yaw).multiplyScalar(dt), this.rig.jumping || this.rig.falling)
    this.drop(dt)
  }

  /** Stays on the ground, or falls to it from a roof. */
  private drop(dt: number) {
    const { position, rig } = this
    const ground = this.arena.ground(position)
    rig.falling ||= position.y > ground + STEP_DOWN
    if (!rig.falling) {
      position.y = MathUtils.damp(position.y, ground, 15, dt) // smooths the steps of stairs
      return
    }
    this.falls += 9.81 * dt
    const before = position.y
    position.y = Math.max(ground, before - this.falls * dt)
    rig.eye.y += position.y - before
    this.arena.clear(position, 4 * dt)
    if (position.y > ground) return
    this.falls = 0
    rig.falling = false
  }

  animate(dt: number) {
    this.rig.showGun(this.body.update(dt, this.position.y) > 0.7)
    this.wait = Math.max(-dt, this.wait - dt)
    this.blind = Math.max(0, this.blind - dt)
    const reloading = this.rig.reloadLeft > 0
    this.rig.update({ dt, velocity: this.velocity, crouching: this.crouching, pitch: this.pitch, firstPerson: this.firstPerson })
    if (reloading && this.rig.reloadLeft === 0) {
      const rounds = MathUtils.clamp(this.weapon.magazine - this.magazine, 0, this.reserve)
      this.loaded[this.gun] += rounds
      this.reserves[this.weapon.ammo] -= rounds
    }
  }
}
