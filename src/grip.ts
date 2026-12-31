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
  // The left hand lies under the handguard with the palm up.
  us: {
    Right: { at: new Vector3(0.0319, 0.0006, 0.1089), turn: new Euler(0.045, -0.0779, 0.0267) },
    Left: { at: new Vector3(-0.034, 0.0296, -0.2527), turn: new Euler(0.1251, -0.5849, 1.5916) },
  },
  ru: {
    Right: { at: new Vector3(0.0327, -0.0086, 0.0972), turn: new Euler(0.1502, -0.0395, 0.3051) },
    Left: { at: new Vector3(-0.0481, 0.0066, -0.2548), turn: new Euler(0.1031, -0.7179, 1.6486) },
  },
  sniper: {
    Right: { at: new Vector3(0.0976, -0.0259, 0.0625), turn: new Euler(0.059, 0.501, -0.2067) },
    Left: { at: new Vector3(-0.0555, -0.0012, -0.2183), turn: new Euler(0.0353, -0.8479, 1.4521) },
  },
}
/** Middle of the grenades in gun space: they take the place of the pistol in the right hand. */
export const GRENADE_AT: Record<GrenadeKind, Vector3> = { hand: new Vector3(-0.0055, -0.012, -0.012), smoke: new Vector3(-0.018, 0, -0.018), flash: new Vector3(-0.0125, 0, -0.014) }
/** Direction of a hand in gun space. In the rest pose fingers hang down; here they point down the barrel, thumbs on top. */
export const handTurn = (gun: GunKind, side: 'Left' | 'Right') =>
  new Quaternion().setFromEuler(HOLD[gun][side].turn).multiply(new Quaternion().setFromAxisAngle(RIGHT, Math.PI / 2))

/** The bolt of the sniper rifle: its axis and the knob, from there. */
export const BOLT = { at: new Vector3(0, 0.068, -0.075), handle: new Vector3(0.05, -0.022, -0.012) }
