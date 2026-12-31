import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { GRENADE, SMOKE, blastDamage, lob, smokeRadius } from './weapons.ts'

test('a hand grenade takes half the health up close, a tenth at the edge and nothing beyond', () => {
  assert.equal(blastDamage(0), 50)
  assert.equal(blastDamage(GRENADE.inner), 50)
  assert.equal(blastDamage((GRENADE.inner + GRENADE.outer) / 2), 24)
  assert.equal(blastDamage(GRENADE.outer), 10)
  assert.equal(blastDamage(GRENADE.outer + 0.01), 0)
})

test('smoke opens in 1.5 seconds to 4.5 m and is gone after 18', () => {
  assert.equal(smokeRadius(0), 0.5)
  assert.equal(smokeRadius(0.75), 2.5)
  assert.equal(smokeRadius(1.5), 4.5)
  assert.equal(smokeRadius(SMOKE.lasts - SMOKE.fade), 4.5)
  assert.equal(smokeRadius(SMOKE.lasts), 0)
})

test('a lob comes down at its target', () => {
  const from = new Vector3(0, 1.8, 0)
  for (const to of [new Vector3(9, 0, -12), new Vector3(-20, 0, 3)]) {
    const velocity = lob(from, to)
    const time = Math.hypot(to.x, to.z) / Math.hypot(velocity.x, velocity.z)
    const end = from.clone().addScaledVector(velocity, time).add(new Vector3(0, -0.5 * 9.81 * time ** 2, 0))
    assert.ok(end.distanceTo(to) < 0.01, end.toArray().join())
  }
})
