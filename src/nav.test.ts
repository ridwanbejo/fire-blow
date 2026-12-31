import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NavGrid } from './nav.ts'

// A wall along x = 0 with its only opening at z > 15.
const grid = new NavGrid(30, (x, z) => (Math.abs(x) < 2 && z < 15 ? null : 0))

test('walks straight when nothing is in the way', () => {
  assert.deepEqual(grid.next({ x: -10, z: -10 }, { x: -20, z: 5 }), { x: -20, z: 5 })
})

test('gets around a wall without crossing it', () => {
  const at = { x: -10, z: -10 }
  const goal = { x: 10, z: -10 }
  let walked = 0
  while (Math.hypot(goal.x - at.x, goal.z - at.z) > 0.5) {
    const to = grid.next(at, goal)
    const d = Math.hypot(to.x - at.x, to.z - at.z)
    at.x += ((to.x - at.x) / d) * Math.min(d, 0.4)
    at.z += ((to.z - at.z) / d) * Math.min(d, 0.4)
    assert.ok(!(Math.abs(at.x) < 1.5 && at.z < 14), `inside the wall at ${at.x}, ${at.z}`)
    walked += 0.4
    assert.ok(walked < 80, 'never arrives')
  }
})

test('never offers a spot inside a closed pocket', () => {
  const pocket = new NavGrid(15, (x, z) => Math.max(Math.abs(x), Math.abs(z)) > 4 && Math.max(Math.abs(x), Math.abs(z)) < 7 ? null : 0)
  assert.equal(pocket.free({ x: 0, z: 0 }), false)
  assert.equal(pocket.free({ x: 12, z: 12 }), true)
})
