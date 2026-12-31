import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Cloth } from './cloth.ts'

test('a flag stays at its pole, moves, and neither tears nor stretches', () => {
  const cloth = new Cloth(1.8, 1.2)
  const { position } = cloth.geometry.attributes
  const tip = position.count - 1
  const seen = new Set<string>()
  for (let i = 0; i < 1800; i++) {
    cloth.update(1 / 60)
    seen.add(position.getZ(tip).toFixed(2))
    for (let k = 0; k < position.count; k++) {
      const far = Math.hypot(position.getX(k), position.getY(k), position.getZ(k))
      assert.ok(far < 2.3, `${far} m away from the pole`)
    }
    assert.ok(Math.abs(position.getX(0)) < 1e-6)
  }
  assert.ok(seen.size > 20, 'hangs still')
})
