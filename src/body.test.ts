import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Group, Object3D, Ray, Vector3 } from 'three'
import { findBone, hitBody } from './body.ts'
import { GUNS, GUN_KINDS, type GunKind } from './weapons.ts'

// Facing -Z with both hands held out in front of the face.
const BONES: Record<string, [number, number, number]> = {
  Hips: [0, 0.95, 0], Spine1: [0, 1.15, 0], Neck: [0, 1.5, 0], HeadTop_End: [0, 1.8, 0],
  LeftArm: [-0.18, 1.42, 0], LeftForeArm: [-0.2, 1.4, -0.28], LeftHandIndex1: [0, 1.6, -0.55],
  RightArm: [0.18, 1.42, 0], RightForeArm: [0.2, 1.4, -0.28], RightHandIndex1: [0, 1.6, -0.55],
  LeftUpLeg: [-0.1, 0.9, 0], LeftLeg: [-0.12, 0.5, 0], LeftToeBase: [-0.12, 0.05, -0.1],
  RightUpLeg: [0.1, 0.9, 0], RightLeg: [0.12, 0.5, 0], RightToeBase: [0.12, 0.05, -0.1],
}
const root = new Group()
for (const [name, at] of Object.entries(BONES)) {
  const bone = new Object3D()
  bone.name = `mixamorig${name}`
  bone.position.set(...at)
  root.add(bone)
}
const damageAt = (x: number, y: number, gun: GunKind = 'pistol') => {
  const hit = hitBody((name) => findBone(root, name), new Ray(new Vector3(x, y, -5), new Vector3(0, 0, 1)))
  return hit && GUNS[gun].damage[hit.part.zone]
}

test('the pistol takes 75 at the head, 25 at the body, 10 at arms and legs, and a miss nothing', () => {
  assert.equal(damageAt(0, 1.6), 75) // through the hands in front of the face
  assert.equal(damageAt(0, 1.25), 25)
  assert.equal(damageAt(0.2, 1.4), 10)
  assert.equal(damageAt(-0.12, 0.3), 10)
  assert.equal(damageAt(0.6, 1.3), null)
})

test('what each rifle and sniper rifle takes at the head, the body and the limbs', () => {
  const most = { us: [40, 40, 15], ru: [50, 50, 20], sniper: [100, 100, 85], 'ru-bullpup': [22, 22, 22], 'at-bullpup': [25, 25, 25], 'ru-sniper': [100, 50, 30], 'uk-sniper': [100, 100, 80] }
  for (const gun of GUN_KINDS.slice(1) as (keyof typeof most)[]) {
    assert.deepEqual([damageAt(0, 1.6, gun), damageAt(0, 1.25, gun), damageAt(-0.12, 0.3, gun)], most[gun])
  }
})
