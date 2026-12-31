import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Fighter } from './fighter.ts'
import { Life } from './life.ts'
import { FLASH, GUNS, flashSeconds } from './weapons.ts'

/** A fighter without a body. */
function armed(score = 0) {
  const rig = { busy: false, throwing: false, swapping: false, equip() {}, shoot() {} }
  const set = { guns: ['pistol'], gun: 'pistol', loaded: { pistol: 17, us: 0, ru: 0, sniper: 0 }, reserves: { pistol: 34, rifle: 0, sniper: 0 }, grenades: { hand: 0, smoke: 0, flash: 0 } }
  return Object.assign(Object.create(Fighter.prototype), set, { mode: 0, wait: 0, burst: 0, score, headshots: 0, funds: 0, spent: 0, life: { dead: false }, rig }) as Fighter
}
/** Shots in one second with the trigger held for `held` seconds. */
function shots(me: Fighter, held: number) {
  let n = 0
  me.pullTrigger()
  for (let t = 0; t < 1; t += 0.01) {
    if (t >= held) me.releaseTrigger()
    if (me.fires()) n++
    me['wait'] = Math.max(-0.01, me['wait'] - 0.01)
  }
  return n
}

test('one of each gun, paid for, with ammo that fits', () => {
  const me = armed(10) // $4000
  assert.ok(me.buyGun('us') && !me.buyGun('us') && me.buyGun('ru') && !me.buyGun('sniper'))
  assert.equal(me.spent, 3200)
  assert.equal(me.gun, 'ru')
  assert.deepEqual([me.loaded.us, me.loaded.ru, me.reserves.rifle], [30, 30, 120])
  assert.ok(me.buyAmmo('rifle'))
  assert.equal(me.reserves.rifle, 180) // both rifles share the 240
  assert.ok(!me.buyAmmo('rifle'))
})

test('the dead drop their guns with the rounds, and whoever takes them gets those', () => {
  const [dead, me] = [armed(10), armed()]
  dead.buyGun('sniper')
  dead.loaded.sniper = 2
  const [gun, ...none] = dead.dropGuns()
  assert.deepEqual([gun, none, dead.guns, dead.reserves.sniper], [{ kind: 'sniper', loaded: 2, reserve: 20 }, [], ['pistol'], 0])
  me.take(gun)
  assert.deepEqual([me.gun, me.magazine, me.reserve], ['sniper', 2, 20])
  me.take(gun) // the second one only gives its rounds
  assert.deepEqual([me.guns.length, me.reserve], [2, 38])
})

test('single shots, bursts and full auto', () => {
  const me = armed(10)
  assert.equal(shots(me, 1), 1)
  me.buyGun('us')
  assert.equal(shots(me, 0.01), 3)
  me.mode = 1
  assert.equal(shots(me, 1), 1)
  me.buyGun('ru')
  assert.ok(Math.abs(shots(me, 1) - 1 / GUNS.ru.cycle) <= 1)
  assert.ok(shots(me, 0.25) <= 3)
})

test('a flash blinds less from further away and from behind', () => {
  assert.equal(flashSeconds(0, 1), 3.5)
  assert.equal(flashSeconds(7, 1), 1.75)
  assert.equal(flashSeconds(7, 0), 0.875)
  assert.ok(Math.abs(flashSeconds(7, -1) - 0.2625) < 1e-9)
  assert.equal(flashSeconds(FLASH.radius, 1), 0)
})

test('one medical kit at a time, for 50 health at most up to 100', () => {
  const me = Object.assign(armed(5), { medkits: 0, life: new Life(5) }) // $2000
  assert.ok(me.buyMedkit() && !me.buyMedkit())
  assert.ok(!me.useMedkit()) // not wasted on the healthy
  me.life.hurt(80)
  assert.ok(me.useMedkit() && !me.useMedkit())
  assert.equal(me.health - 70, 0)
  assert.ok(me.buyMedkit() && me.useMedkit() && !me.buyMedkit()) // out of money
  assert.deepEqual([me.health, me.spent], [100, 2000])
  me.medkits = 1
  me.life.hurt(100)
  assert.ok(!me.useMedkit() && me.life.dead)
})
