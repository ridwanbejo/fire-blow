import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { Arena, TRAINING_SIZE, greyMap, physicsReady } from './arena.ts'
import { Smoke } from './smoke.ts'

test('smoke fills its ball, stays behind walls, hides what is behind it, and goes', async () => {
  await physicsReady
  const arena = new Arena(greyMap())
  const smoke = new Smoke(arena)
  const wall = TRAINING_SIZE / 2
  smoke.open(new Vector3(wall - 1, 0.03, 0))
  const pass = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) {
      smoke.blow(1 / 60)
      arena.step(1 / 60)
    }
  }
  pass(3)
  const places = smoke.clouds[0].puffs.map(({ body }) => body.translation())
  assert.ok(places.every(({ x, y }) => (x < wall || y > 2.5) && y > 0), 'its walls are 2.5 m high')
  assert.ok(Math.min(...places.map(({ x }) => x)) < wall - 3.5)
  const eye = (x: number, z: number) => new Vector3(x, 1.6, z)
  assert.ok(!arena.sees(eye(wall - 2, -8), eye(wall - 2, 8)))
  assert.ok(arena.sees(eye(wall - 2, -0.5), eye(wall - 2, 0.5)), 'close enough')
  assert.ok(arena.sees(eye(wall - 7, -8), eye(wall - 7, 8)), 'past the smoke')
  pass(16)
  assert.equal(smoke.clouds.length, 0)
  assert.ok(arena.sees(eye(wall - 2, -8), eye(wall - 2, 8)))
})
