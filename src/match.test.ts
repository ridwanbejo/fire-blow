import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LOOKS, type Settings, type Standing, TRAINING, another, decided, money, rank, roster, winningTeam } from './match.ts'
import { GUNS, speedWith } from './weapons.ts'

const settings = (change: Partial<Settings>): Settings => ({ ...TRAINING, ...change })
const fighter = (name: string, team: number, health: number, score: number, killed: number): Standing => ({ name, character: 'police', team, health, score, killed, headshots: 0, respawnIn: 0, funds: 0, spent: 0 })

test('a team of N is the player and N-1 teammates against N opponents', () => {
  const list = roster(settings({ mode: 'team', count: 12, character: 'rioter' }))
  assert.equal(list.length, 24)
  assert.equal(list.filter((f) => f.team === 0 && f.character === 'rioter').length, 12)
  assert.equal(list.filter((f) => f.team === 1 && f.character === 'police').length, 12)
  assert.equal(new Set(list.map((f) => f.name)).size, 24)
})

test('the player is who they picked, the computers are mixed and of their own side', () => {
  const [you, ...others] = roster(settings({ mode: 'team', count: 12, character: 'rioter', look: 'rioter-2' }))
  assert.equal(you.look, 'rioter-2')
  for (const who of others) assert.ok((LOOKS[who.character] as readonly string[]).includes(who.look))
  assert.ok(new Set(others.map((f) => f.look)).size > 2)
})

test('in solo everyone is on their own', () => {
  const list = roster(settings({ count: 5 }))
  assert.equal(list.length, 6)
  assert.equal(new Set(list.map((f) => f.team)).size, 6)
})

test('ranking goes by score, a deathmatch puts survivors first', () => {
  const list = [fighter('a', 0, 0, 3, 1), fighter('b', 1, 40, 1, 0), fighter('c', 2, 0, 3, 2)]
  assert.deepEqual(rank(list, 'ranking').map((f) => f.name), ['a', 'c', 'b'])
  assert.deepEqual(rank(list, 'deathmatch').map((f) => f.name), ['b', 'a', 'c'])
})

test('the winning team and the early end', () => {
  const list = [fighter('a', 0, 0, 3, 1), fighter('b', 1, 40, 1, 0)]
  assert.equal(winningTeam(list, 'ranking'), 0)
  assert.equal(winningTeam(list, 'deathmatch'), 1)
  assert.equal(winningTeam([fighter('a', 0, 0, 1, 0), fighter('b', 1, 0, 1, 0)], 'ranking'), null)
  assert.equal(decided(list, 'deathmatch'), true)
  assert.equal(decided(list, 'ranking'), false)
})

test('a headshot earns 200 USD and a kill 400', () => {
  const list = fighter('a', 0, 100, 2, 0)
  assert.equal(money(list), 800)
  assert.equal(money({ ...list, score: 1, headshots: 1 }), 600)
  assert.equal(money({ ...list, spent: 200 }), 600)
  assert.equal(money({ ...list, funds: 500, spent: 200 }), 1100)
})

test('heavier weapons slow the character down', () => {
  assert.equal(speedWith(GUNS.pistol), 1)
  assert.ok(speedWith({ ...GUNS.pistol, weight: 6 }) < speedWith({ ...GUNS.pistol, weight: 3.5 }))
  assert.equal(speedWith({ ...GUNS.pistol, weight: 50 }), 0.5)
})

test('the dead can watch anyone standing, and another one each time', () => {
  const [you, a, b, c] = [fighter('You', 0, 0, 0, 1), fighter('a', 0, 50, 0, 0), fighter('b', 1, 100, 0, 0), fighter('c', 1, 0, 0, 1)]
  const seen = new Set(Array.from({ length: 50 }, () => another([you, a, b, c])))
  assert.deepEqual(seen, new Set([a, b]))
  assert.equal(another([you, a, b, c], a), b)
  assert.equal(another([you, b], b), b) // nobody else left
  assert.equal(another([you, c]), undefined)
})
