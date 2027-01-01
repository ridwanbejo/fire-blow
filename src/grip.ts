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
    Right: { at: new Vector3(0.0357, -0.0211, 0.1007), turn: new Euler(0.059, -0.017, 0.094) },
    Left: { at: new Vector3(-0.0771, -0.0255, 0.0702), turn: new Euler(-0.323, -0.389, 0.204) },
  },
  // The left hand lies under the handguard, or around the front grip, with the thumb up its left side.
  us: {
    Right: { at: new Vector3(0.0319, 0.0006, 0.1089), turn: new Euler(0.045, -0.0779, 0.0267) },
    Left: { at: new Vector3(-0.0901, 0.0426, -0.3123), turn: new Euler(-0.035, -1.006, 1.355) },
  },
  ru: {
    Right: { at: new Vector3(0.0327, -0.0086, 0.0972), turn: new Euler(0.1502, -0.0395, 0.3051) },
    Left: { at: new Vector3(-0.0844, 0.027, -0.2637), turn: new Euler(-0.176, -0.855, 1.243) },
  },
  sniper: {
    Right: { at: new Vector3(0.0976, -0.0259, 0.0625), turn: new Euler(0.059, 0.501, -0.2067) },
    Left: { at: new Vector3(-0.0789, 0.016, -0.237), turn: new Euler(-0.121, -0.72, 1.168) },
  },
  'at-bullpup': {
    Right: { at: new Vector3(0.0483, -0.0065, 0.0608), turn: new Euler(0.01, 0.013, 0.035) },
    Left: { at: new Vector3(-0.0564, -0.038, -0.1538), turn: new Euler(0.229, -0.203, -0.046) },
  },
  'ru-bullpup': {
    Right: { at: new Vector3(0.0668, -0.0143, 0.0781), turn: new Euler(0.219, 0.182, 0.082) },
    Left: { at: new Vector3(-0.0777, 0.002, -0.1258), turn: new Euler(0.027, -0.984, 1.427) },
  },
  'ru-sniper': {
    Right: { at: new Vector3(0.0696, -0.0125, 0.0756), turn: new Euler(-0.151, 0.21, -0.018) },
    Left: { at: new Vector3(-0.0905, -0.0143, -0.3278), turn: new Euler(-0.01, -1.059, 1.379) },
  },
  'uk-sniper': {
    Right: { at: new Vector3(0.0753, 0.0002, 0.0551), turn: new Euler(-0.225, 0.255, 0.219) },
    Left: { at: new Vector3(-0.0777, -0.0104, -0.268), turn: new Euler(-0.052, -0.96, 1.466) },
  },
}
/** Middle of the grenades in gun space: they take the place of the pistol in the right hand. */
export const GRENADE_AT: Record<GrenadeKind, Vector3> = { hand: new Vector3(-0.0055, -0.012, -0.012), smoke: new Vector3(-0.018, 0, -0.018), flash: new Vector3(-0.0125, 0, -0.014) }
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
