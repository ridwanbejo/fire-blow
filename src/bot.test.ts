import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { Arena, physicsReady } from './arena.ts'
import { Bot, SKILLS, type World } from './bot.ts'
import { Fighter } from './fighter.ts'
import { loadMap } from './load-map.ts'
import { GRENADE, GUNS } from './weapons.ts'

const fighter = (team: number, x: number, z: number, more: Partial<Fighter> = {}) => {
  const position = new Vector3(x, 0, z)
  const rig = { eye: new Vector3(x, 1.6, z), jumping: false, reloadLeft: 0 }
  const nothing = () => {}
  const rules = { grenades: { hand: 0, smoke: 0, flash: 0 }, readyGrenade: () => true, throwGrenade: nothing, buyGrenade: () => false, buyAmmo: () => false, buyGun: () => false, equip: () => false, releaseTrigger: nothing, pullTrigger: nothing, fires: () => false }
  return { ...rules, team, position, rig, health: 100, killed: 0, yaw: 0, magazine: 17, reserve: 34, weapon: GUNS.pistol, gun: 'pistol', guns: ['pistol'], loaded: { pistol: 17 }, reserves: { pistol: 34 }, blind: 0, velocity: new Vector3(), aim: new Vector3(0, 0, 1), move: nothing, animate: nothing, reload: nothing, ...more } as unknown as Fighter
}

test('only smart teammates come to help, from another side', () => {
  for (const level of ['medium', 'hard', 'expert'] as const) {
    for (let i = 0; i < 50; i++) {
      const foe = fighter(1, 0, 0)
      const mate = fighter(0, 0, 15, { hunting: foe, engaged: true })
      const me = fighter(0, 25, 25)
      const other = fighter(1, 60, 60)
      const nav = { free: () => true, random: () => ({ x: 60, z: 60 }), next: (_: unknown, to: unknown) => to }
      const arena = { nav, sees: () => false, sight: () => 9 } as unknown as Arena
      const bot = new Bot(me, SKILLS[level])
      bot.update(0.4, { arena, fighters: [me, mate, foe, other], finds: [], flashes: [], grenades: [], shoot: () => {} } as World)
      if (!SKILLS[level].smart) {
        assert.equal(bot['flanking'], false)
        continue
      }
      assert.equal(me.hunting, foe)
      if (!bot['flanking']) continue // picked the same enemy without the call
      const { x, z } = bot['via']!
      assert.ok(Math.abs(Math.atan2(x, z)) > Math.PI / 8, 'came from the same side')
    }
  }
})

test('throws a hand grenade only when no teammate is near the enemy, and runs from one', () => {
  const nav = { free: () => true, random: () => ({ x: 60, z: 60 }), next: (_: unknown, to: unknown) => to, clear: () => true }
  const arena = { nav, sees: () => true, sight: () => 9 } as unknown as Arena
  const play = (mateAt: number, grenades: Vector3[] = []) => {
    const me = fighter(0, 0, 0, { grenades: { hand: 1, smoke: 0, flash: 0 } })
    const bot = new Bot(me, { ...SKILLS.expert, evasive: 1 })
    bot['bomb'] = bot['lives'] = 0
    bot.update(0.1, { arena, fighters: [me, fighter(0, 0, mateAt), fighter(1, 0, 15)], finds: [], flashes: [], grenades, shoot: () => {} })
    return { me, bot }
  }
  assert.ok(play(-20).me.throwAt!.distanceTo(new Vector3(0, 0, 13.5)) < 1)
  assert.equal(play(10).me.throwAt, undefined)
  const at = new Vector3(1, 0, 0)
  const { bot } = play(-20, [at])
  assert.ok(Math.hypot(bot['cover']!.x - at.x, bot['cover']!.z - at.z) > GRENADE.outer - 1)
})

test('takes the rifle for the middle distance, the sniper rifle for far away, and looks away from a flash grenade', () => {
  const nav = { free: () => true, random: () => ({ x: 60, z: 60 }), next: (_: unknown, to: unknown) => to, clear: () => true }
  const arena = { nav, sees: () => true, sight: () => 9, ground: () => 0 } as unknown as Arena
  const play = (away: number, rounds: number, flashes: Vector3[] = []) => {
    let taken = 'pistol'
    const me = fighter(0, 0, 0, { guns: ['pistol', 'ru', 'sniper'], loaded: { ...fighter(0, 0, 0).loaded, pistol: 17, ru: rounds, sniper: rounds }, reserves: { pistol: 34, rifle: 0, sniper: 0 }, equip: (gun) => !!(taken = gun) })
    const bot = new Bot(me, { ...SKILLS.expert, evasive: 1 })
    for (let i = 0; i < 9; i++) bot.update(0.1, { arena, fighters: [me, fighter(1, 0, away)], finds: [], flashes, grenades: [], shoot: () => {} })
    return { taken, aim: new Vector3(-Math.sin(me.yaw), 0, -Math.cos(me.yaw)) }
  }
  assert.equal(play(12, 5).taken, 'ru')
  assert.equal(play(40, 5).taken, 'sniper')
  assert.equal(play(40, 0).taken, 'pistol')
  assert.ok(play(12, 5).aim.z > 0.9)
  assert.ok(play(12, 5, [new Vector3(0, 0, 5)]).aim.z < -0.9)
})

test('throws smoke between itself and the enemy when badly hurt', () => {
  const nav = { free: () => true, random: () => ({ x: 60, z: 60 }), next: (_: unknown, to: unknown) => to, clear: () => true }
  const arena = { nav, sees: () => true, sight: () => 9, ground: () => 0 } as unknown as Arena
  const play = (health: number) => {
    const me = fighter(0, 0, 0, { grenades: { hand: 0, smoke: 1, flash: 0 }, health })
    const bot = new Bot(me, SKILLS.medium)
    bot['veil'] = 0
    bot.update(0.1, { arena, fighters: [me, fighter(1, 0, 14)], finds: [], flashes: [], grenades: [], shoot: () => {} })
    return me.throwAt
  }
  assert.deepEqual(play(50)?.toArray(), [0, 0, 7])
  assert.equal(play(100), undefined)
})

test('finds the way from the tracks onto every bridge and gallery of wz_train1, and through the train', async () => {
  await physicsReady
  const { nav } = new Arena(await loadMap('wz_train1'))
  const from = nav.nearest({ x: -10, z: -2, y: 0 })
  // Both bridges, both galleries, the two coaches and the engine room.
  for (const goal of [{ x: 2, y: 4.9, z: 14 }, { x: -4, y: 4.9, z: -24 }, { x: 27, y: 4.9, z: -6 }, { x: -27, y: 4.9, z: 4 }, { x: -5, y: 1.05, z: -24 }, { x: -1, y: 1.05, z: -3 }, { x: 3, y: 1.05, z: 14 }]) {
    const way = nav['path'](from, nav['closest'](goal))
    assert.ok(way.length && Math.hypot(way.at(-1)!.x - goal.x, way.at(-1)!.z - goal.z) < 2, `no way to ${Object.values(goal)}`)
  }
})

for (const [map, floors] of [['wz_simpang-lima1', 4], ['wz_italy1', 8]] as const)
  test(`finds the way from both starts of ${map} to the top of every staircase and back, and jumps through no wall`, async () => {
    await physicsReady
    const arena = new Arena(await loadMap(map))
    const { nav } = arena
    assert.equal(nav['stairs'].length, floors)
    for (const start of arena.starts) {
      for (const stairs of nav['stairs']) {
        const room = stairs.at(-1)!
        for (const [from, goal] of [[start, room], [room, start]]) {
          const way = nav['path'](from, nav['closest'](goal))
          assert.ok(way.length && Math.hypot(way.at(-1)!.x - goal.x, way.at(-1)!.z - goal.z) < 2, `no way from ${[from.x, from.z]} to ${[goal.x, goal.z]}`)
        }
      }
    }
    const jumps = [...nav['links']].flatMap(([i, links]) => links.filter(({ over }) => over.jump).map(({ to }) => [nav['spot'](i), nav['spot'](to)]))
    assert.ok(jumps.length > 8)
    for (const [a, b] of jumps) assert.ok(arena.open(new Vector3(a.x, a.y + 0.7, a.z), new Vector3(b.x, a.y + 0.7, b.z)), `a wall between ${[a.x, a.z]} and ${[b.x, b.z]}`)
  })

test('climbs every staircase to an enemy on the roof, and jumps off to one on the ground', async () => {
  await physicsReady
  for (const map of ['wz_desert1', 'wz_desert2'] as const) {
    const arena = new Arena(await loadMap(map))
    arena.sees = () => false
    const stairs = arena.nav['stairs']
    assert.equal(stairs.length, map === 'wz_desert1' ? 7 : 4)
    for (const [foot, , roof] of stairs) {
      const foe = fighter(1, 0, 0)
      const me = fighter(0, foot.x, foot.z)
      const { position } = me
      const rig = me.rig as { eye: Vector3; jumping: boolean }
      let jumps = 0
      Object.assign(rig, { root: { position, rotation: { y: 0 } }, falling: false, jump: () => void (rig.jumping ||= ++jumps > 0) })
      Object.assign(me, { arena, falls: 0, move: Fighter.prototype.move, drop: Fighter.prototype['drop'], animate: () => {} })
      position.y = arena.ground(position)
      const bot = new Bot(me, { ...SKILLS.expert, evasive: 0, smart: false })
      bot['newWay'] = () => {} // no detours
      const chase = (to: { x: number; z: number }) => {
        foe.position.set(to.x, arena.ground(to), to.z)
        for (let t = 0, air = 0; t < 40; t += 1 / 60) {
          air = rig.jumping ? air + 1 / 60 : 0
          if (air > 0.6) rig.jumping = false
          bot.update(1 / 60, { arena, fighters: [me, foe], finds: [], flashes: [], grenades: [], shoot: () => {} })
          if (position.distanceTo(foe.position) < 2) return true
        }
        return false
      }
      assert.ok(chase(roof), `${map}: stairs at ${foot.x}, ${foot.z}: ${position.toArray()}`)
      // The landing place furthest from the stairs.
      const far = (p: { x: number; z: number }) => Math.hypot(p.x - foot.x, p.z - foot.z)
      const landings = [...arena.nav['links'].values()].flat().filter(({ over }) => over.jump && Math.hypot(over.points[0].x - roof.x, over.points[0].z - roof.z) < 18)
      const [landing] = landings.map(({ over }) => over.points[0]).sort((a, b) => far(b) - far(a))
      assert.ok(chase(landing) && jumps > 0, `${map}: down from ${roof.x}, ${roof.z}: ${position.toArray()}, ${jumps} jumps`)
    }
  }
})
