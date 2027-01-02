import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Object3D, Vector3 } from 'three'
import { Arena, TRAINING_SIZE, greyMap, physicsReady } from './arena.ts'
import { Fighter } from './fighter.ts'
import { placeFlags } from './flags.ts'
import { loadMap } from './load-map.ts'
import { MAPS } from './maps.ts'
import { GRENADE } from './weapons.ts'

test('a wall stops whoever walks into it', async () => {
  await physicsReady
  const arena = new Arena(greyMap())
  const position = new Vector3()
  for (let i = 0; i < 300; i++) arena.move(position, new Vector3(0.1, 0, 0))
  assert.ok(position.x > 11 && position.x < TRAINING_SIZE / 2, `${position.x}`)
})

test('every map is below 25 MB and has a start for both teams', () => {
  for (const map of MAPS) {
    const glb = readFileSync(new URL(`../public/maps/${map}.glb`, import.meta.url))
    assert.ok(glb.length < 25e6, `${map} has ${glb.length} bytes`)
    const { nodes } = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))) as { nodes: { name?: string }[] }
    for (const spawn of ['SpawnA', 'SpawnB']) assert.ok(nodes.some((n) => n.name === spawn), `${map} has no ${spawn}`)
  }
})

test('on every map the nine flags stand on the ground, apart from each other and close to where they belong', async () => {
  await physicsReady
  for (const map of MAPS) {
    const arena = new Arena(await loadMap(map))
    const flags = placeFlags(arena.starts, ({ x, z }) => {
      const at = arena.nav.nearest({ x, z, y: 0 })
      // In the middle of wz_italy1 stands a fountain.
      assert.ok(Math.hypot(at.x - x, at.z - z) < (x || z ? 3 : 5), `${map}: ${[x, z]} moved to ${[at.x, at.z]}`)
      return at
    })
    for (const { letter, at } of flags) {
      assert.ok(at.y! < 2, `${map}: ${letter} is on a roof`)
      for (const other of flags) assert.ok(other.letter === letter || Math.hypot(at.x - other.at.x, at.z - other.at.z) > 20, `${map}: ${letter} is next to ${other.letter}`)
    }
  }
})

/** Someone who walks or jumps off a map without a model to show. */
const walker = (arena: Arena, [x, z]: number[]) => {
  const root = new Object3D()
  const rig = { root, eye: new Vector3(), jumping: false, falling: false }
  const fighter: Pick<Fighter, 'move'> = Object.assign(Object.create(Fighter.prototype), { arena, rig, velocity: new Vector3(), yaw: 0, falls: 0 })
  root.position.set(x, arena.ground({ x, z }), z)
  const go = ([x, z]: number[], seconds = 7) => {
    for (let t = 0; t < seconds; t += 1 / 60) fighter.move(1 / 60, new Vector3(x - root.position.x, 0, z - root.position.z).setLength(Math.min(3, 60 * Math.hypot(x - root.position.x, z - root.position.z))))
    return root.position
  }
  return { rig, go }
}

// Foot of the stairs, their top, and a place on the roof.
const STAIRS = {
  wz_desert1: [
    [[-52.9, -25.9], [-60.7, -25.9], [-60.7, -22.9]],
    [[-25.3, -25.7], [-17.3, -25.7], [-14.3, -25.7]],
    [[44.3, -13.1], [44.3, -21.1], [47.3, -21.1]],
    [[27, -25.6], [19, -25.6], [16, -25.6]],
    [[-44.3, 29.4], [-44.3, 20.9], [-47.3, 20.9]],
    [[-26.8, 26], [-18.2, 25.8], [-17, 21]],
    [[51.5, 45.5], [51.5, 53.3], [51.5, 56.3]],
  ],
  wz_desert2: [
    [[-52.9, -25.9], [-60.7, -25.9], [-60.7, -22.9]],
    [[44.3, -13.1], [44.3, -21.1], [47.3, -21.1]],
    [[-44.3, 29.4], [-44.3, 20.9], [-47.3, 20.9]],
    [[51.5, 45.5], [51.5, 53.3], [51.5, 56.3]],
  ],
}

for (const [map, stairs] of Object.entries(STAIRS))
  test(`every staircase of ${map} leads onto a roof, and one can jump off every side of it`, async () => {
    await physicsReady
    const arena = new Arena(await loadMap(map))
    for (const [foot, top, roof] of stairs) {
      const { go } = walker(arena, foot)
      go(top)
      const { x, y, z } = go(roof)
      assert.ok(y > 3.5 && Math.hypot(x - roof[0], z - roof[1]) < 0.3, `stairs at ${foot}: ${[x, y, z]}`)
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        // A run-up of a metre and a half, and off just before the low wall at the edge.
        let edge = 0
        while (arena.ground({ x: x + dx * edge, z: z + dz * edge }) > 3.5 && arena.ground({ x: x + dx * edge, z: z + dz * edge }) < 4) edge += 0.1
        const { rig, go } = walker(arena, [x + dx * (edge - 2), z + dz * (edge - 2)])
        go([x + dx * (edge + 3), z + dz * (edge + 3)], 0.5)
        rig.jumping = true
        go([x + dx * (edge + 3), z + dz * (edge + 3)], 1.2)
        rig.jumping = false
        const down = go([x + dx * (edge + 3), z + dz * (edge + 3)], 1.5)
        assert.ok(down.y < 1.6 && Math.abs(down.y - arena.ground(down)) < 0.1 && !rig.falling, `roof at ${roof}, towards ${[dx, dz]}: ${down.toArray()}`)
      }
    }
    // Nobody climbs the side of a staircase.
    if (map === 'wz_desert2') assert.ok(walker(arena, [42, -20]).go([49, -20]).y < 1)
  })

test('on wz_train1 one walks under and over the bridges, into the train, and jumps off the railings', async () => {
  await physicsReady
  const arena = new Arena(await loadMap('wz_train1'))
  const stairs = arena.nav['stairs']
  assert.equal(stairs.length, 12)
  for (const [foot, top] of stairs) {
    const { y } = walker(arena, [foot.x, foot.z]).go([top.x, top.z])
    assert.ok(Math.abs(y - top.y!) < 0.3, `stairs at ${[foot.x, foot.z]}: ${y} instead of ${top.y}`)
  }
  // The middle of a bridge, with the track below it, and what lies beside the bridge.
  const [x, z] = [-1.1, 14.8]
  assert.ok(arena.ground({ x, z }) < 0.3 && Math.abs(arena.ground({ x, y: 4.9, z }) - 4.9) < 0.1)
  const { rig, go } = walker(arena, [x, z])
  rig.root.position.y = 4.9
  assert.ok(go([x + 1, z + 5], 1).y > 4.8, 'the railing stops a walker')
  rig.jumping = true
  go([x + 1, z + 5], 0.8)
  rig.jumping = false
  assert.ok(go([x + 1, z + 5], 1.5).y < 0.3, 'a jump gets over the railing')
})

test('on wz_simpang-lima1 four staircases lead to upper floors, and the street is free below the balconies', async () => {
  await physicsReady
  const arena = new Arena(await loadMap('wz_simpang-lima1'))
  const stairs = arena.nav['stairs']
  assert.equal(stairs.length, 4)
  for (const [foot, top] of stairs) {
    const { y } = walker(arena, [foot.x, foot.z]).go([top.x, top.z])
    assert.ok(Math.abs(y - top.y!) < 0.3, `stairs at ${[foot.x, foot.z]}: ${y} instead of ${top.y}`)
  }
  const [x, z] = [-2.5, -24.9]
  assert.ok(arena.ground({ x, z }) < 0.3 && Math.abs(arena.ground({ x, y: 3.9, z }) - 3.9) < 0.1)
})

test('on wz_italy1 eight staircases lead to the terraces, one walks under them, and crates, drums and barriers block the way until blown up', async () => {
  await physicsReady
  const arena = new Arena(await loadMap('wz_italy1'))
  const stairs = arena.nav['stairs']
  assert.equal(stairs.length, 8)
  for (const [foot, top] of stairs) {
    const { y } = walker(arena, [foot.x, foot.z]).go([top.x, top.z])
    assert.ok(Math.abs(y - top.y!) < 0.3, `stairs at ${[foot.x, foot.z]}: ${y} instead of ${top.y}`)
  }
  const [x, z] = [-16.4, -26.3]
  assert.ok(arena.ground({ x, z }) < 0.3 && Math.abs(arena.ground({ x, y: 3.5, z }) - 3.5) < 0.1)
  for (const [kind, kick] of Object.entries({ crate: 9, drum: 10, barrier: 6 })) {
    const { body } = arena.loose.find((thing) => thing.kick === kick && Math.hypot(thing.body.translation().x, thing.body.translation().z) > 50 === (kind === 'crate'))! // a crate near a gate, not one in a courtyard
    const at = new Vector3().copy(body.translation() as Vector3)
    for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const { x, z } = walker(arena, [at.x + dx, at.z + dz]).go([at.x, at.z], 2)
      assert.ok(Math.hypot(x - at.x, z - at.z) > 0.5, `one walks through the ${kind}`)
    }
    arena.blast(at.clone().setLength(at.length() - 1.3))
    for (let i = 0; i < 120; i++) arena.step(1 / 60)
    assert.ok(at.distanceTo(body.translation() as Vector3) > 0.5, `the ${kind} has not moved`)
  }
})

test('only the pond is wet', async () => {
  await physicsReady
  const arena = new Arena(await loadMap('wz_desert2'))
  let wet = 0
  for (let x = -60; x < 60; x++) for (let z = -60; z < 60; z++) if (arena.wet(new Vector3(x, arena.ground({ x, z }), z))) wet++
  assert.ok(wet > 10 && wet < 400, `${wet} square metres`)
})

test('an explosion blows away what stands nearby and nothing else, and nothing falls through the ground', async () => {
  await physicsReady
  const arena = new Arena(await loadMap('tg_garden2'))
  const places = arena.loose.map(({ body }) => new Vector3().copy(body.translation() as Vector3))
  const at = places[0].clone().add(new Vector3(1.6, 1, 0.5))
  arena.blast(at)
  for (let i = 0; i < 400; i++) arena.step(1 / 60)
  const ways = arena.loose.map(({ body }, i) => places[i].distanceTo(body.translation() as Vector3))
  assert.ok(ways[0] > 1, `${ways[0]}`)
  ways.forEach((way, i) => assert.ok(way === 0 || places[i].distanceTo(at) < GRENADE.outer + 4))
  for (const { body, half } of arena.loose) {
    const { x, y, z } = body.translation()
    assert.ok(y > arena.ground({ x, z }) - 0.1 && y < half.length() + 6, `${y}`)
  }
})

test('a thrown hand grenade bounces and stays on the ground', async () => {
  await physicsReady
  const arena = new Arena(greyMap())
  const grenade = arena.toss(new Vector3(0, 1.8, 0), new Vector3(16, 4, 0))
  for (let i = 0; i < 180; i++) arena.step(1 / 60)
  const { x, y } = grenade.translation()
  assert.ok(x > 3 && x < TRAINING_SIZE / 2 && Math.abs(y - 0.032) < 0.02, `${x}, ${y}`)
})

test('a bullet mark lies fully on what was hit, also next to an edge', async () => {
  await physicsReady
  const arena = new Arena(greyMap()) // its walls are 2.5 m high
  const radius = 0.0045
  const east = new Vector3(1, 0, 0)
  const near = arena.settleMark(arena.impact(new Vector3(0, 2.499, 0), east)!, radius)!
  assert.ok(near.point.y <= 2.5 - radius + 0.0005 && near.point.y > 2.49, `${near.point.y}`)
  const middle = arena.settleMark(arena.impact(new Vector3(0, 1, 0), east)!, radius)!
  assert.equal(middle.point.y, 1)
})
