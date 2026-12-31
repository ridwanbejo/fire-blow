import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Life } from './life.ts'

test('a killed character comes back with full health after the set time', () => {
  const life = new Life(5)
  life.hurt(75)
  assert.equal(life.dead, false)
  life.hurt(50)
  assert.equal(life.health, 0)
  assert.equal(life.tick(4.9), false)
  life.hurt(25) // hitting a body must not restart the countdown
  assert.equal(life.tick(0.2), true)
  assert.equal(life.health, 100)
  assert.equal(life.tick(1), false)
})
