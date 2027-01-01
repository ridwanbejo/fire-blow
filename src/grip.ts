import { Euler, Quaternion, Vector3 } from 'three'
import type { GrenadeKind, GunKind } from './weapons.ts'

// How a weapon is held. The game places the hands with this, and scripts/hands.mjs closes the fingers
// around the weapon with it. Gun space: metres, barrel -Z, origin at the middle of the grip.
const RIGHT = new Vector3(1, 0, 0)

// 9mm Pistol mesh: barrel along -X, 0.94 units long, leaning about its barrel.
export const GUN_SCALE = 0.204 / 0.94
const GRIP = new Vector3(0.2, 0.02, -0.06)
/** Barrel to -Z, then undo the lean. */
export const GUN_TURN = new Quaternion().setFromEuler(new Euler(0, -Math.PI / 2, 0)).multiply(new Quaternion().setFromAxisAngle(RIGHT, 0.14))
/** From the pistol mesh to gun space. */
export const toGun = (p: Vector3) => p.clone().sub(GRIP).multiplyScalar(GUN_SCALE).applyQuaternion(GUN_TURN)

/** `at` puts the wrist in gun space and `turn` tilts the hand. */
type Hold = Record<'Left' | 'Right', { at: Vector3; turn: Euler }>
export const HOLD: Record<GunKind, Hold> = {
  pistol: {
    Right: { at: new Vector3(0.0374, -0.0211, 0.0994), turn: new Euler(0.005, -0.051, 0.066) },
    Left: { at: new Vector3(-0.0635, -0.0411, 0.0505), turn: new Euler(0.09, -0.23, -0.059) },
  },
  // The left hand lies under the handguard, or around the front grip, with the thumb up its left side.
  us: {
    Right: { at: new Vector3(0.0283, 0.0061, 0.1121), turn: new Euler(0.026, -0.103, 0.13) },
    Left: { at: new Vector3(-0.0516, 0.032, -0.3105), turn: new Euler(0.092, -0.86, 1.639) },
  },
  ru: {
    Right: { at: new Vector3(0.0363, -0.0017, 0.092), turn: new Euler(0.023, -0.034, 0.107) },
    Left: { at: new Vector3(-0.0557, 0.0084, -0.3031), turn: new Euler(0.049, -0.829, 1.599) },
  },
  sniper: {
    Right: { at: new Vector3(0.0966, -0.0258, 0.0576), turn: new Euler(-0.006, 0.513, -0.302) },
    Left: { at: new Vector3(-0.0592, -0.0032, -0.3036), turn: new Euler(0.083, -0.962, 1.576) },
  },
  'at-bullpup': {
    Right: { at: new Vector3(0.053, -0.0176, 0.0465), turn: new Euler(0.126, 0.093, 0.039) },
    Left: { at: new Vector3(-0.0545, -0.0431, -0.1665), turn: new Euler(0.269, -0.218, -0.061) },
  },
  'ru-bullpup': {
    Right: { at: new Vector3(0.0634, -0.0095, 0.0738), turn: new Euler(0.178, 0.084, 0.083) },
    Left: { at: new Vector3(-0.0523, 0.0013, -0.1549), turn: new Euler(-0.051, -0.831, 1.5) },
  },
  'ru-sniper': {
    Right: { at: new Vector3(0.0639, -0.014, 0.071), turn: new Euler(-0.222, 0.174, -0.158) },
    Left: { at: new Vector3(-0.0613, -0.0143, -0.3536), turn: new Euler(0.014, -0.748, 1.427) },
  },
  'uk-sniper': {
    Right: { at: new Vector3(0.0857, -0.0004, 0.0645), turn: new Euler(-0.322, 0.254, 0.219) },
    Left: { at: new Vector3(-0.0636, -0.0124, -0.2685), turn: new Euler(-0.045, -0.867, 1.562) },
  },
}
/** Middle of the grenades in gun space: they take the place of the pistol in the right hand. */
export const GRENADE_AT: Record<GrenadeKind, Vector3> = { hand: new Vector3(-0.0113, -0.0076, 0.0085), smoke: new Vector3(-0.0171, -0.0072, -0.0061), flash: new Vector3(-0.0085, -0.0128, 0.0006) }
/** Direction of a hand in gun space. In the rest pose fingers hang down; here they point down the barrel, thumbs on top. */
export const handTurn = (gun: GunKind, side: 'Left' | 'Right') =>
  new Quaternion().setFromEuler(HOLD[gun][side].turn).multiply(new Quaternion().setFromAxisAngle(RIGHT, Math.PI / 2))

/** The bolts of the sniper rifles: their axis and the knob, from there. */
export interface Bolt {
  at: Vector3
  handle: Vector3
}
export const BOLT: Partial<Record<GunKind, Bolt>> = {
  sniper: { at: new Vector3(0, 0.068, -0.075), handle: new Vector3(0.05, -0.022, -0.012) },
  'ru-sniper': { at: new Vector3(0, 0.056, -0.155), handle: new Vector3(0.052, -0.044, -0.01) },
  'uk-sniper': { at: new Vector3(0, 0.088, 0.02), handle: new Vector3(0.056, -0.018, -0.006) },
}
