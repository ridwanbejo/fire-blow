import { MathUtils, Vector3 } from 'three'
import type { Arena } from './arena.ts'
import type { Dropped, Fighter } from './fighter.ts'
import { type Flag, REACH, safe } from './flags.ts'
import type { Difficulty } from './match.ts'
import { RUN, WALK } from './locomotion.ts'
import type { Spot, Step } from './nav.ts'
import { type AmmoKind, FLASH, GRENADE, GRENADES, GUNS, GUN_KINDS, type GrenadeKind, type GunKind, MEDKIT, SMOKE, speedWith } from './weapons.ts'

const { randFloat, randFloatSpread } = MathUtils
const UP = new Vector3(0, 1, 0)
const EYES = 55 // metres
const APART = 12 // metres that teammates try to keep between them
const TURN = 8 // how fast a bot turns to its aim
const CALL = 50 // metres within which a smart teammate comes to help
const ROOF = { chance: 0.4, near: 40 } // how often the way leads over a roof, and how many metres away that can be
/** How the computer uses each gun: how far away it opens fire, how close it likes to be, both in metres, and how much steadier it aims. */
const USE: Record<GunKind, { reach: number; near: number; spread: number }> = {
  pistol: { reach: GUNS.pistol.range, near: 1, spread: 1 },
  us: { reach: 45, near: 1.5, spread: 0.8 },
  ru: { reach: 38, near: 1.4, spread: 1 },
  sniper: { reach: EYES, near: 2.5, spread: 0.45 },
  'ru-bullpup': { reach: 42, near: 1.3, spread: 0.9 },
  'at-bullpup': { reach: 45, near: 1.4, spread: 0.8 },
  'ru-sniper': { reach: EYES, near: 2.5, spread: 0.5 },
  'uk-sniper': { reach: EYES, near: 2.5, spread: 0.4 },
}
const WISHES: (GrenadeKind | GunKind)[] = ['hand', 'smoke', 'flash', ...GUN_KINDS.slice(1)]
const isGun = (wish: GrenadeKind | GunKind): wish is GunKind => wish in GUNS
const stock = (me: Fighter, gun: GunKind) => me.loaded[gun] + me.reserves[GUNS[gun].ammo]
const HUNTERS = 3 // of one team after the same enemy, at most

interface Skill {
  /** Share of the player's running speed. */
  speed: number
  /** Seconds before the first shot at someone who just came into view. */
  reaction: number
  /** Seconds between shots. */
  pause: [number, number]
  /** Radians a shot can be off. */
  spread: number
  /** How likely to dodge when aimed at or shot at, and to hide when hurt, out of rounds or on the way. */
  evasive: number
  /** Fights with a plan: picks the best target, comes when a teammate sees someone, from another side, runs from side to side in a
   * fight, aims ahead of a runner, and buys ammo. */
  smart: boolean
}
export const SKILLS: Record<Difficulty, Skill> = {
  easy: { speed: 0.7, reaction: 1.3, pause: [1.5, 2.6], spread: 0.09, evasive: 0, smart: false },
  medium: { speed: 0.85, reaction: 0.7, pause: [0.9, 1.6], spread: 0.045, evasive: 0.5, smart: false },
  hard: { speed: 0.95, reaction: 0.4, pause: [0.55, 1], spread: 0.03, evasive: 0.7, smart: true },
  expert: { speed: 1, reaction: 0.15, pause: [0.3, 0.6], spread: 0.018, evasive: 0.9, smart: true },
}
const distance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z)
/** Not only above or below it. */
const at = (me: Fighter, spot: Spot, within: number) => distance(me.position, spot) < within && Math.abs(me.position.y - (spot.y ?? me.position.y)) < 2

export interface World {
  arena: Arena
  fighters: Fighter[]
  /** Ammo and guns that lie around. */
  finds: { at: Vector3; ammo?: AmmoKind; gun?: Dropped }[]
  /** Hand grenades that lie around or fly. */
  grenades: Vector3[]
  /** Flash grenades that are about to go off. */
  flashes: Vector3[]
  /** Only in capture the flag. */
  flags?: Flag[]
  shoot: (shooter: Fighter, origin: Vector3, direction: Vector3) => void
}

/** Plays a fighter for the computer: looks for an enemy on a way of its own, gets into range and shoots, dodges and hides. */
export class Bot {
  private me: Fighter
  private skill: Skill
  private target?: Fighter
  private sees = false
  /** Below the target's eye: the chest, or the head when a crate or barrier covers the rest. */
  private aimDown = 0.35
  private waypoint?: Spot
  /** Stairs to climb or a roof to jump off, which nothing else interrupts, the height it began at and the seconds left for it. */
  private over?: Step['over'] & { from: number; left: number }
  private wander?: Spot
  private range = randFloat(7, 16)
  private strafe = 1
  private wait = 1
  private look = Math.random() * 0.3 // everyone thinks at another moment
  private plan = 0
  /** Where it was when it last chose where to walk. */
  private was = new Vector3()
  private turn = 0
  private via?: Spot
  /** Whether `via` is a spot beside the target instead of a stop on the way. */
  private flanking = false
  /** Where this bot hides, and for how many more seconds once there. */
  private cover?: Spot
  private hideFor = 0
  private scared = false
  /** Seconds left of a sidestep; below zero it counts how long ago that was. */
  private evading = 0
  private lives = -1
  /** Seconds until this bot thinks of a hand or flash grenade again, and of a smoke grenade. */
  private bomb = randFloat(2, 6)
  private veil = randFloat(2, 6)
  /** What it buys next. */
  private saving: GrenadeKind | GunKind
  /** A flash grenade it looks away from. */
  private glare?: Vector3
  /** Seconds that it keeps the trigger pulled. */
  private holds = 0
  /** Hand grenades it has seen, whether it cared or not. */
  private known = new WeakSet<Vector3>()

  constructor(me: Fighter, skill: Skill) {
    this.me = me
    this.skill = skill
    this.saving = this.wish()
  }

  /** What to buy next: one rifle and one sniper rifle are enough. The smart ones rather save for a gun. */
  private wish() {
    const wishes = WISHES.filter((w) => !isGun(w) || !this.me.guns.some((gun) => GUNS[gun].ammo === GUNS[w].ammo))
    const guns = wishes.filter(isGun)
    const from = this.skill.smart && guns.length && Math.random() < 0.5 ? guns : wishes
    return from[Math.floor(Math.random() * from.length)]
  }

  /** The rifle at most distances, the sniper rifle far away, the pistol when there is nothing else to shoot with. */
  private chooseGun() {
    const { me, target } = this
    if (me.rig.busy) return
    const away = target ? distance(target.position, me.position) : 30
    const far = GUNS[me.gun].ammo === 'sniper' ? 16 : 24 // so that it does not keep changing
    const first = away > far ? 'sniper' : 'rifle'
    // The one in hand before others of its kind.
    const rate = (gun: GunKind) => (gun === 'pistol' ? 0 : 1) + 2 * Number(GUNS[gun].ammo === first) + 0.5 * Number(gun === me.gun)
    const best = me.guns.filter((gun) => stock(me, gun) > 0).sort((a, b) => rate(b) - rate(a))[0] ?? 'pistol'
    if (best !== me.gun) me.equip(best)
  }

  private lookAround(world: World) {
    const { fighters, arena } = world
    const { me } = this
    const { target } = this
    const foes = fighters.filter((f) => f.team !== me.team && f.health > 0).sort((a, b) => distance(a.position, me.position) - distance(b.position, me.position))
    const mates = fighters.filter((f) => f !== me && f.team === me.team && f.health > 0)
    const inSight = (f: Fighter) => distance(f.position, me.position) < EYES && arena.sees(me.rig.eye, f.rig.eye)
    const aimsHere = (f: Fighter) => f.aim.angleTo(me.rig.eye.clone().sub(f.rig.eye)) < 0.08
    const near = me.blind > 0 ? [] : foes.slice(0, 5)
    const visible = this.skill.smart ? near.filter(inSight) : []
    // Close, badly hurt, aiming this way or already under fire from a teammate: first. A little loyalty keeps the aim from jumping about.
    const urgency = (f: Fighter) =>
      distance(f.position, me.position) + f.health / 5 - (aimsHere(f) ? 15 : 0) - (f === target ? 5 : 0) - (mates.some((m) => m.engaged && m.hunting === f) ? 10 : 0)
    const seen = this.skill.smart ? visible.sort((a, b) => urgency(a) - urgency(b))[0] : near.find(inSight)
    if (seen && !this.sees) this.wait = Math.max(this.wait, this.skill.reaction)
    const lost = this.sees && !seen
    this.sees = seen !== undefined
    if (seen) this.aimDown = arena.sees(me.rig.eye, seen.rig.eye.clone().setY(seen.rig.eye.y - 0.35)) ? 0.35 : 0
    // Stay on whoever was seen last; otherwise pick anyone, so that a team does not hunt the same enemy.
    this.target = seen ?? (target?.health ? target : foes[Math.floor(Math.random() * foes.length)])
    if (lost && mates.some((f) => distance(f.position, me.position) < APART)) {
      // Leave the chase to the teammate and look elsewhere.
      this.target = foes[Math.floor(Math.random() * foes.length)]
      if (this.target && !world.flags) this.newWay(world, this.target.position)
    }
    if (seen && aimsHere(seen)) this.dodge()
    if (this.skill.smart) {
      if (!seen && !lost && !world.flags) this.answerCall(world, mates)
      for (const gun of me.guns) if (stock(me, gun) < GUNS[gun].magazine) me.buyAmmo(GUNS[gun].ammo)
    }
    if (stock(me, 'pistol') >= GUNS.pistol.magazine || me.gun !== 'pistol') {
      const { saving } = this
      const done = isGun(saving) ? me.buyGun(saving) || me.guns.includes(saving) : me.buyGrenade(saving) || me.grenades[saving] >= GRENADES[saving].max
      if (done) this.saving = this.wish()
    }
    if (!seen && me.health <= 100 - MEDKIT.health) {
      me.buyMedkit()
      me.useMedkit()
    }
    this.chooseGun()
    me.hunting = this.target
    me.engaged = seen !== undefined
  }

  /** Goes for the closest enemy that a teammate has in sight, unless enough of the team already do. */
  private answerCall(world: World, mates: Fighter[]) {
    const { me } = this
    const called = mates
      .filter((f) => f.engaged && f.hunting?.health && distance(f.hunting.position, me.position) < CALL)
      .map((f) => f.hunting!)
      .sort((a, b) => distance(a.position, me.position) - distance(b.position, me.position))
      .find((foe) => foe !== this.target && mates.filter((f) => f.hunting === foe).length < HUNTERS)
    if (!called || (this.flanking && this.target?.health)) return
    this.target = called
    this.cover = undefined
    // Come from the side that the others leave open.
    const bearing = (s: Spot) => Math.atan2(s.x - called.position.x, s.z - called.position.z)
    const taken = mates.filter((f) => f.hunting === called).map((f) => bearing(f.position))
    let most = -Infinity
    for (let i = 0; i < 12; i++) {
      const angle = Math.random() * 2 * Math.PI
      const away = randFloat(10, 18)
      const spot = { x: called.position.x + Math.sin(angle) * away, z: called.position.z + Math.cos(angle) * away }
      if (!world.arena.nav.free(spot)) continue
      const gap = Math.min(...taken.map((t) => Math.abs(Math.atan2(Math.sin(angle - t), Math.cos(angle - t)))))
      const score = Math.min(gap, Math.PI / 2) - distance(spot, me.position) / 40
      if (score > most) [this.via, this.flanking, most] = [spot, true, score]
    }
  }

  /** Someone aims or shoots at this bot: step aside, now and then with a jump. */
  dodge() {
    if (this.over || this.evading > -0.5 || Math.random() > this.skill.evasive) return
    this.evading = randFloat(0.35, 0.7)
    this.strafe = Math.random() < 0.5 ? -1 : 1
    if (Math.random() < 0.25) this.me.rig.jump(true)
  }

  /** The best nearby spot that the target cannot see: close to walls and away from teammates. */
  private shelter({ arena, fighters }: World): Spot | undefined {
    const { me, target } = this
    if (!target) return
    let best: Spot | undefined
    let most = -Infinity
    for (let i = 0; i < 24; i++) {
      const spot = { x: me.position.x + randFloatSpread(40), y: me.position.y, z: me.position.z + randFloatSpread(40) }
      if (!arena.nav.free(spot)) continue
      const eye = new Vector3(spot.x, me.position.y + 1.1, spot.z)
      if (arena.sees(eye, target.rig.eye)) continue
      const walls = [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => arena.sight(eye, new Vector3(1, 0, 0).applyAxisAngle(UP, (k * Math.PI) / 4), 4) < 4).length
      const crowd = fighters.filter((f) => f !== me && f.team === me.team && f.health > 0 && distance(f.position, spot) < APART).length
      const score = walls - distance(spot, me.position) / 6 - 3 * crowd
      if (score > most) [best, most] = [spot, score]
    }
    return best
  }

  /** The next stop on the way to a far target: of a few random spots, the one furthest from where teammates are or go. */
  private newWay({ arena, fighters }: World, target: Spot) {
    const { me } = this
    this.via = undefined
    this.flanking = false
    const left = distance(me.position, target)
    // A close roof is as good as any: whoever sees an enemy before getting there never goes up.
    const roofs = Array.from({ length: 10 }, () => arena.nav.random(true)).filter((s) => (s.y ?? 0) > 2 && distance(s, me.position) < (me.flag ? ROOF.near / 2 : ROOF.near))
    if (roofs.length && Math.random() < ROOF.chance) {
      this.via = roofs.sort((a, b) => distance(a, me.position) - distance(b, me.position))[0]
      return
    }
    if (left < 30) return
    const taken = fighters.filter((f) => f !== me && f.team === me.team && f.health > 0).flatMap((f) => (f.heading ? [f.position, f.heading] : [f.position]))
    let most = -1
    for (let i = 0; i < 20; i++) {
      const spot = arena.nav.random()
      if (distance(spot, target) > left || distance(spot, me.position) < 15) continue // not a step ahead
      if (me.flag && distance(spot, target) + distance(spot, me.position) > 1.3 * left) continue // flags do not wait
      const room = Math.min(50, ...taken.map((t) => distance(t, spot)))
      if (room > most) [this.via, most] = [spot, room]
    }
  }

  /** Runs from hand grenades close by and looks away from flash grenades, if quick enough to see them. */
  private escape({ arena, grenades, flashes }: World) {
    const { me } = this
    if (this.glare && !flashes.includes(this.glare)) this.glare = undefined
    for (const at of flashes) {
      if (this.known.has(at) || distance(at, me.position) > FLASH.radius) continue
      this.known.add(at)
      if (Math.random() < this.skill.evasive) this.glare = at
    }
    for (const at of grenades) {
      if (this.known.has(at) || distance(at, me.position) > GRENADE.outer) continue
      this.known.add(at)
      if (Math.random() > this.skill.evasive) continue
      const cost = (s: Spot) => distance(s, me.position) - 2 * Math.min(distance(s, at), GRENADE.outer + 1)
      const spots = Array.from({ length: 24 }, () => ({ x: me.position.x + randFloatSpread(24), y: me.position.y, z: me.position.z + randFloatSpread(24) })).filter((s) => arena.nav.free(s))
      this.cover = spots.sort((a, b) => cost(a) - cost(b))[0]
      this.hideFor = 1.5
      this.plan = 0
    }
  }

  /** Throws a hand or flash grenade at whoever is in sight, neither too close nor next to a teammate. */
  private bombard(dt: number, world: World) {
    const { me, target } = this
    this.bomb -= dt
    const kind = me.grenades.hand ? 'hand' : 'flash'
    if (this.bomb > 0 || !me.grenades[kind] || me.rig.busy || !target || !this.sees) return
    const away = distance(target.position, me.position)
    if (away < GRENADE.outer + 1 || away > 24) return
    this.bomb = randFloat(1, 3)
    if (world.fighters.some((f) => f.team === me.team && f.health > 0 && distance(f.position, target.position) < GRENADE.outer)) return
    if (!me.readyGrenade(kind)) return
    me.throwGrenade()
    this.bomb = randFloat(8, 16)
    const off = 20 * this.skill.spread
    me.throwAt = target.position.clone().add(new Vector3(randFloatSpread(2 * off), 0, randFloatSpread(2 * off))).lerp(me.position, 1.5 / away) // it rolls on
  }

  /** Throws smoke between itself and whoever is in sight, when badly hurt or when too far away to shoot back. */
  private hide(dt: number, { arena }: World) {
    const { me, target } = this
    this.veil -= dt
    if (this.veil > 0 || !me.grenades.smoke || me.rig.busy || !target || !this.sees) return
    const away = distance(target.position, me.position)
    if (away < 2 * SMOKE.radius || (me.health > 50 && away < USE[me.gun].reach)) return
    if (!me.readyGrenade('smoke')) return
    me.throwGrenade()
    this.veil = randFloat(SMOKE.lasts, 2 * SMOKE.lasts)
    me.throwAt = me.position.clone().lerp(target.position, Math.min(0.5, 8 / away))
    me.throwAt.y = arena.ground(me.throwAt)
  }

  /** Perhaps lies in wait for a while instead of walking on. */
  private lurk(world: World, chance: number) {
    if (Math.random() < chance && (this.cover = this.shelter(world))) this.hideFor = randFloat(6, 14)
  }

  private get hidden() {
    return this.cover !== undefined && at(this.me, this.cover, 1)
  }

  /** The closest flag that the team still has to take or is losing, away from where teammates go. */
  private pickFlag({ flags = [], fighters }: World) {
    const { me } = this
    if (me.flag && !safe(me.flag, me.team)) return
    const mates = fighters.filter((f) => f !== me && f.team === me.team && f.health > 0)
    const cost = (f: Flag) => distance(f.at, me.position) + 40 * mates.filter((m) => m.flag === f).length
    me.flag = flags.filter((f) => !safe(f, me.team)).sort((a, b) => cost(a) - cost(b))[0]
    this.via = undefined
  }

  /** Where to go, or nothing to hold the position. */
  private goal(world: World): Spot | undefined {
    const { me, target } = this
    const far = (s: Spot) => distance(s, me.position)
    const rounds = Math.max(...me.guns.map((gun) => stock(me, gun)))
    const useful = world.finds.filter(({ ammo, gun }) => (gun ? !me.guns.includes(gun.kind) : me.guns.some((g) => GUNS[g].ammo === ammo))).sort((a, b) => far(a.at) - far(b.at))
    const find = useful[0] && (rounds === 0 || (me.reserve === 0 && far(useful[0].at) < 30)) ? useful[0] : useful.find((f) => f.gun && !this.sees && far(f.at) < 20)
    if (find) return find.at
    if (rounds === 0 && !world.flags) {
      // Nothing to shoot with and no ammo around: keep moving.
      if (!this.wander || distance(this.wander, me.position) < 2) this.wander = world.arena.nav.random()
      return this.wander
    }
    if (this.lives !== me.killed) me.flag = undefined
    if (world.flags) this.pickFlag(world)
    const { flag } = me
    const end = flag?.at ?? target?.position
    if (!end) return
    if (this.lives !== me.killed) {
      this.lives = me.killed
      this.scared = false
      this.cover = undefined
      this.newWay(world, end)
    }
    if (this.scared) {
      this.scared = false
      this.cover = this.shelter(world)
      this.hideFor = randFloat(2, 4)
    }
    if (this.cover) {
      if (this.hideFor > 0) return this.hidden ? undefined : this.cover
      this.cover = undefined
      if (!this.sees) this.newWay(world, end)
    }
    const fighting = target !== undefined && this.sees && distance(target.position, me.position) < USE[me.gun].reach
    if (this.via && fighting) this.via = undefined
    if (this.via && at(me, this.via, 4)) {
      const { flanking, via } = this
      this.newWay(world, end)
      if (me.position.y > 2 && !flag) [this.cover, this.hideFor] = [via, randFloat(4, 9)] // a good place to look around from
      else if (!flanking && !flag) this.lurk(world, this.skill.evasive)
    } else if (!this.via && !this.sees && !flag) {
      this.lurk(world, 0.15 * this.skill.evasive)
      if (!this.cover && Math.random() < 0.1) this.newWay(world, end)
    }
    if (this.cover ?? this.via) return this.cover ?? this.via
    if (flag) return at(me, flag.at, REACH - 1) || (fighting && distance(target.position, me.position) < this.range * USE[me.gun].near) ? undefined : flag.at
    return !(this.sees && distance(target!.position, me.position) < this.range * USE[me.gun].near) ? target!.position : undefined
  }

  /** Climbs stairs or jumps off a roof, once begun. */
  private cross(dt: number, { arena }: World) {
    const { me, over } = this
    if (!over) return
    const [to] = over.points
    over.left -= dt
    const landed = over.jump && me.position.y < over.from - 2 && !me.rig.falling
    if (!over.jump && at(me, to, 0.4)) over.points = over.points.slice(1)
    if (landed || !over.points.length || over.left < 0) {
      this.over = this.waypoint = undefined
      this.plan = 0
      return
    }
    this.waypoint = over.points[0]
    if (!over.jump || me.rig.jumping || me.rig.falling) return
    const ahead = new Vector3(to.x - me.position.x, 0, to.z - me.position.z).setLength(0.9).add(me.position)
    if (Math.abs(arena.ground(ahead) - me.position.y) > 0.3) me.rig.jump(true)
  }

  update(dt: number, world: World) {
    const { me } = this
    if (this.lives !== me.killed) this.over = undefined
    this.cross(dt, world)
    this.look -= dt
    if (this.look <= 0 || !this.target?.health) {
      this.look = 0.3
      this.lookAround(world)
    }
    if (me.blind > 0) this.sees = false
    this.escape(world)
    this.bombard(dt, world)
    this.hide(dt, world)
    const { target } = this
    this.plan -= dt
    if (!this.over && (this.plan <= 0 || (this.waypoint && distance(this.waypoint, me.position) < 0.7))) {
      this.plan = randFloat(0.8, 1.2)
      const goal = this.goal(world)
      me.heading = goal
      const next: Step | undefined = goal && world.arena.nav.next(me.position, goal)
      this.waypoint = next && { x: next.x, z: next.z }
      // Wedged between two walls: try any direction for a moment.
      if (next && me.position.distanceTo(this.was) < 0.1) {
        const angle = Math.random() * 2 * Math.PI
        this.waypoint = { x: me.position.x + 6 * Math.cos(angle), z: me.position.z + 6 * Math.sin(angle) }
      } else if (next?.over) {
        const { points } = next.over
        const far = points.reduce((sum, p, i) => sum + distance(p, points[i - 1] ?? me.position), 0)
        this.over = { ...next.over, from: me.position.y, left: 2 + (1.5 * far) / (this.skill.speed * RUN) }
        this.waypoint = points[0]
      }
      this.was.copy(me.position)
    }

    if (this.hidden) this.hideFor -= dt
    me.crouching = this.hidden && !me.rig.jumping && !this.over

    // Spread out from teammates close by.
    const apart = new Vector3()
    for (const f of world.fighters) {
      const gap = distance(f.position, me.position)
      if (f === me || f.team !== me.team || f.health === 0 || gap > APART || gap === 0) continue
      apart.add(me.position.clone().sub(f.position).setY(0).multiplyScalar((1 - gap / APART) / gap))
    }

    const wish = new Vector3()
    if (this.waypoint) wish.set(this.waypoint.x - me.position.x, 0, this.waypoint.z - me.position.z).normalize().add(this.over ? new Vector3() : apart).normalize().multiplyScalar(this.skill.speed * RUN)
    let yaw = this.waypoint ? Math.atan2(-wish.x, -wish.z) : me.yaw
    if (this.hidden && target) yaw = Math.atan2(me.position.x - target.position.x, me.position.z - target.position.z)
    let pitch = 0
    let onTarget = true
    if (target && this.sees) {
      const to = target.position.clone().sub(me.position)
      yaw = Math.atan2(-to.x, -to.z)
      if (this.skill.smart) {
        onTarget = Math.abs(Math.sin(yaw - me.yaw)) * distance(target.position, me.position) < 0.4
        // Turning lags behind when either of the two runs, so aim ahead by as much.
        const run = (f: Fighter) => f.velocity.clone().applyAxisAngle(UP, f.yaw)
        const ahead = to.clone().addScaledVector(run(target).sub(run(me)), 1 / TURN)
        yaw = Math.atan2(-ahead.x, -ahead.z)
      }
      pitch = Math.atan2(target.rig.eye.y - this.aimDown - me.rig.eye.y, Math.hypot(to.x, to.z))
      if (!this.waypoint && !this.hidden) {
        this.turn -= dt
        if (this.turn <= 0) {
          this.turn = randFloat(0.8, 2.2)
          this.strafe = Math.random() < this.skill.evasive ? -(this.strafe || 1) : [-1, 0, 1][Math.floor(Math.random() * 3)]
        }
        wish.set(-to.z, 0, to.x).normalize().multiplyScalar(this.strafe).add(apart).clampLength(0, 1).multiplyScalar(this.skill.smart ? this.skill.speed * RUN : WALK)
      }
    }
    if (this.glare) yaw = Math.atan2(this.glare.x - me.position.x, this.glare.z - me.position.z)
    this.evading -= dt
    if (this.evading > 0 && !this.over) wish.set(Math.cos(me.yaw), 0, -Math.sin(me.yaw)).multiplyScalar(this.strafe * this.skill.speed * RUN)
    me.yaw += Math.atan2(Math.sin(yaw - me.yaw), Math.cos(yaw - me.yaw)) * (1 - Math.exp(-TURN * dt))
    me.pitch = pitch
    me.move(dt, wish.multiplyScalar(speedWith(me.weapon)).applyAxisAngle(UP, -me.yaw))
    me.animate(dt)

    if (me.magazine === 0 && this.sees && me.rig.reloadLeft === 0) this.panic()
    if (me.magazine === 0 || (!this.sees && me.magazine < me.weapon.magazine / 2)) me.reload()
    this.wait -= dt
    this.holds -= dt
    const { reach, spread } = USE[me.gun]
    if (!target || !this.sees || this.glare || this.holds <= 0) me.releaseTrigger()
    if (!target || !this.sees || this.glare) return
    if (this.wait <= 0 && onTarget && me.magazine > 0 && !me.rig.busy && distance(target.position, me.position) < reach) {
      this.holds = randFloat(0.15, 0.45)
      this.wait = randFloat(...this.skill.pause) + Math.max(this.holds, me.weapon.cycle)
      me.pullTrigger()
    }
    if (!me.fires()) return
    const off = 2 * this.skill.spread * spread
    const aim = me.aim.applyAxisAngle(UP, randFloatSpread(off))
    aim.y += randFloatSpread(off)
    world.shoot(me, me.rig.eye.clone(), aim.normalize())
  }

  /** Off to cover, if this bot is that clever. */
  private panic() {
    if (this.cover || Math.random() > this.skill.evasive) return
    this.scared = true
    this.plan = 0
  }

  /** A hit spoils the next shot. */
  stagger() {
    this.wait = Math.max(this.wait, 0.6)
    this.panic()
  }
}
