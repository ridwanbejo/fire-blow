import assert from 'node:assert/strict'
import { test } from 'node:test'
import { holdsAll, placeFlags, pull, safe } from './flags.ts'
import { decided, winningTeam } from './match.ts'

const place = () => placeFlags([{ x: -70, z: 0 }, { x: 70, z: 0 }], (s) => s)
const wait = (flag: ReturnType<typeof place>[0], near: number[], seconds: number) => {
  for (let t = 0; t < seconds; t += 0.05) pull(flag, new Set(near), 0.05)
}

test('nine flags: base 1 - 2 - 3 - 2 - 1 base, the upper one of each row first', () => {
  const flags = place()
  assert.deepEqual(flags.map((f) => f.at.x), [-70, -35, -35, 0, 0, 0, 35, 35, 70])
  assert.deepEqual(flags.map((f) => Math.sign(f.at.z)), [0, -1, 1, -1, 0, 1, -1, 1, 0])
  assert.deepEqual(flags.map((f) => f.owner), [0, 0, 0, null, null, null, 1, 1, 1])
  assert.equal(new Set(flags.map((f) => f.letter)).size, 9)
  wait(flags[4], [], 9)
  assert.equal(flags[4].owner, null)
})

test('a flag can be taken and reclaimed', () => {
  const flag = place()[0]
  wait(flag, [1], 3.1)
  assert.equal(flag.owner, null)
  wait(flag, [1], 3.1)
  assert.ok(safe(flag, 1))
  wait(flag, [0], 6.2)
  assert.ok(safe(flag, 0))
})

test('an unfinished try is undone, and nobody gets anywhere while both teams are there', () => {
  const flag = place()[0]
  wait(flag, [1], 2)
  assert.ok(!safe(flag, 0))
  const { hold } = flag
  wait(flag, [0, 1], 5)
  assert.equal(flag.hold, hold)
  wait(flag, [], 5)
  assert.ok(safe(flag, 0))
})

test('most flags win over the score, all flags end the match at once', () => {
  const flags = place()
  const fighters = [0, 1].map((team) => ({ name: '', character: 'police' as const, team, health: 100, respawnIn: 0, score: team * 5, headshots: 0, killed: 0, funds: 0, spent: 0 }))
  assert.equal(decided(fighters, 'flags', flags), false)
  assert.equal(winningTeam(fighters, 'flags', flags), 1) // as many flags each: the score counts
  assert.equal(winningTeam(fighters, 'flags', [{ owner: 0 }, { owner: 0 }, { owner: 1 }, { owner: null }]), 0)
  for (const flag of flags) wait(flag, [0], 7)
  assert.equal(holdsAll(flags), 0)
  assert.equal(decided(fighters, 'flags', flags), true)
  assert.equal(winningTeam(fighters, 'flags', flags), 0)
})
