import { MathUtils, Vector3 } from 'three'
import type { Zone } from './body.ts'

/** Every weapon takes one of these, whatever its model. */
export type AmmoKind = 'pistol' | 'rifle' | 'sniper'
export type GunKind = 'pistol' | 'us' | 'ru' | 'sniper' | 'ru-bullpup' | 'at-bullpup' | 'ru-sniper' | 'uk-sniper'

export interface Weapon {
  name: string
  ammo: AmmoKind
  /** USD. The pistol is always there. */
  price: number
  /** Health out of 100 that one shot takes. */
  damage: Record<Zone, number>
  /** Loaded, in kilograms. Heavier weapons slow the character down. */
  weight: number
  magazine: number
  /** Rounds that come with it besides the loaded magazine. */
  reserve: number
  /** Metres. Whoever is further away cannot be hit. */
  range: number
  /** Diameter of a bullet in metres, and of the mark it leaves. */
  bullet: number
  /** Seconds from one shot to the next. */
  cycle: number
  /** Shots per click, to choose from. Infinity fires as long as the button is held. */
  modes: number[]
  /** Seconds. */
  reload: number
  /** Radians per second that a shot kicks the aim up, and at most to either side. */
  kick: [up: number, side: number]
  /** Degrees seen through the scope at each of its steps. Without it one sees 60. */
  zoom: number[]
}

export const GUNS: Record<GunKind, Weapon> = {
  pistol: { name: '9mm Pistol', ammo: 'pistol', price: 0, damage: { head: 75, body: 25, limb: 10 }, weight: 0.9, magazine: 17, reserve: 34, range: 25, bullet: 0.009, cycle: 0, modes: [1], reload: 2.2, kick: [0, 0], zoom: [] },
  us: { name: 'US-556A2', ammo: 'rifle', price: 1500, damage: { head: 40, body: 40, limb: 15 }, weight: 4, magazine: 30, reserve: 60, range: 550, bullet: 0.0056, cycle: 60 / 800, modes: [3, 1], reload: 2.4, kick: [0.35, 0.1], zoom: [] },
  ru: { name: 'Type-47', ammo: 'rifle', price: 1700, damage: { head: 50, body: 50, limb: 20 }, weight: 4.3, magazine: 30, reserve: 60, range: 400, bullet: 0.0076, cycle: 0.1, modes: [Infinity, 1], reload: 2.6, kick: [0.62, 0.4], zoom: [] },
  sniper: { name: 'Scout .308', ammo: 'sniper', price: 3000, damage: { head: 100, body: 100, limb: 85 }, weight: 4.6, magazine: 5, reserve: 20, range: 800, bullet: 0.0078, cycle: 1.1, modes: [1], reload: 2.2, kick: [1.9, 0.3], zoom: [14, 5] },
  'ru-bullpup': { name: 'Vektor-91', ammo: 'rifle', price: 2000, damage: { head: 22, body: 22, limb: 22 }, weight: 3.4, magazine: 30, reserve: 60, range: 400, bullet: 0.0056, cycle: 60 / 700, modes: [Infinity, 1], reload: 2.7, kick: [0.42, 0.22], zoom: [26] },
  'at-bullpup': { name: 'Alpen-556', ammo: 'rifle', price: 2200, damage: { head: 25, body: 25, limb: 25 }, weight: 4.1, magazine: 30, reserve: 60, range: 500, bullet: 0.0056, cycle: 60 / 715, modes: [Infinity, 1], reload: 2.6, kick: [0.33, 0.12], zoom: [22] },
  'ru-sniper': { name: 'Volga-30', ammo: 'sniper', price: 2500, damage: { head: 100, body: 50, limb: 30 }, weight: 4.3, magazine: 5, reserve: 20, range: 800, bullet: 0.0079, cycle: 1.3, modes: [1], reload: 2.8, kick: [2, 0.35], zoom: [17, 8.5] },
  'uk-sniper': { name: 'Tundra-SR', ammo: 'sniper', price: 4000, damage: { head: 100, body: 100, limb: 80 }, weight: 6.9, magazine: 5, reserve: 20, range: 1500, bullet: 0.0086, cycle: 1.4, modes: [1], reload: 2.6, kick: [2.3, 0.35], zoom: [14, 7, 3.5] },
}
export const GUN_KINDS = Object.keys(GUNS) as GunKind[]

/** What the shop sells, and what lies in a dropped crate. `capacity` is the most rounds one can carry, loaded ones included. */
export const AMMO: Record<AmmoKind, { name: string; rounds: number; price: number; capacity: number }> = {
  pistol: { name: 'Pistol ammo', rounds: 34, price: 100, capacity: 200 },
  rifle: { name: 'Rifle ammo', rounds: 60, price: 300, capacity: 240 },
  sniper: { name: 'Sniper ammo', rounds: 10, price: 400, capacity: 40 },
}

export type GrenadeKind = 'hand' | 'smoke' | 'flash'

export const GRENADE = {
  price: 250,
  /** Most one can carry. */
  max: 2,
  /** Seconds after letting go of it. */
  fuse: 3.5,
  /** It jumps up before it goes off: seconds, and metres. */
  hop: { time: 0.15, height: 1.8 },
  /** Metres. Everyone up to `inner` loses `most`, from there it falls to `least` at `outer`, and nobody beyond is hurt. */
  inner: 3,
  outer: 8.5,
  most: 50,
  least: 10,
  /** Metres per second when it leaves the hand. */
  speed: 16,
}

export const SMOKE = {
  price: 250,
  max: 2,
  /** It opens this many seconds after letting go of it, or once it has been lying still for `rest` seconds. */
  fuse: 2.5,
  rest: 1.5,
  /** Metres per second that still count as lying still. */
  still: 0.2,
  /** Seconds in which the smoke grows from `from` to `radius` metres. */
  bloom: 1.5,
  from: 0.5,
  radius: 4.5,
  /** Seconds from opening until all is gone, the last `fade` of them getting thinner. */
  lasts: 18,
  fade: 3,
  /** People this close see each other in the smoke, in metres. */
  near: 1.5,
}

export const FLASH = {
  price: 300,
  max: 2,
  /** Seconds after letting go of it. */
  fuse: 1.5,
  /** Metres. Nobody further away is blinded. */
  radius: 14,
  /** Most seconds one can be blinded. */
  most: 3.5,
  /** Behind a wall, but closer than so many metres, the ears still ring for so many seconds. */
  ears: { near: 4, seconds: 0.3 },
}

/** `max`: most one can carry. `health`: how much it gives back. */
export const MEDKIT = { price: 1000, max: 1, health: 50 }

/** What the shop and the limits need to know of all three. */
export const GRENADES = { hand: GRENADE, smoke: SMOKE, flash: FLASH }

/** Seconds that a flash in plain view blinds someone. `facing` is 1 when looking straight at it and -1 when looking away. */
export function flashSeconds(distance: number, facing: number) {
  const turned = facing > 0.5 ? 1 : facing >= -0.2 ? 0.5 : 0.15
  return FLASH.most * Math.max(0, 1 - distance / FLASH.radius) * turned
}

/** How thick the smoke still is after so many seconds, 0 to 1. */
export const smokeDensity = (age: number) => MathUtils.clamp((SMOKE.lasts - age) / SMOKE.fade, 0, 1)

/** The ball that nobody sees through, in metres. One can see through the smoke again when half of it is gone. */
export function smokeRadius(age: number) {
  if (smokeDensity(age) < 0.5) return 0
  return MathUtils.lerp(SMOKE.from, SMOKE.radius, Math.min(1, age / SMOKE.bloom))
}

/** Health lost at a distance from the explosion, without cover. */
export function blastDamage(distance: number) {
  const { inner, outer, most, least } = GRENADE
  if (distance > outer) return 0
  return Math.round(least + (most - least) * (1 - Math.max(0, distance - inner) / (outer - inner)) ** 1.5)
}

/** How to throw something so that it comes down at a point, `steep` radians up. */
export function lob(from: Vector3, to: Vector3, steep = 0.6) {
  const way = to.clone().sub(from).setY(0)
  const far = way.length()
  const speed = far * Math.sqrt(9.81 / (2 * Math.cos(steep) ** 2 * Math.max(0.5, far * Math.tan(steep) + from.y - to.y)))
  return way.setLength(speed * Math.cos(steep)).setY(speed * Math.sin(steep))
}

/** Share of the normal speed left while carrying a weapon: full up to 1 kg, then 6% less per kilogram. */
export const speedWith = ({ weight }: Weapon) => Math.max(0.5, 1 - 0.06 * Math.max(0, weight - 1))
