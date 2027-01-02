import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })

for (const name of ['wz_desert1', 'wz_desert2', 'wz_italy1']) {
  test(`the cloth of ${name} is held somewhere, hangs somewhere and has no gaps in the wind`, async () => {
    const doc = await io.read(new URL(`../public/maps/${name}.glb`, import.meta.url).pathname)
    const cloth = doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives()).filter((prim) => prim.getAttribute('_SWAY'))
    assert.ok(cloth.length)
    const ways = new Map<string, number[]>()
    let [held, hanging] = [0, 0]
    for (const prim of cloth) {
      const [position, sway] = ['POSITION', '_SWAY'].map((semantic) => prim.getAttribute(semantic)!)
      for (let i = 0; i < position.getCount(); i++) {
        const way = sway.getElement(i, [] as number[])
        const far = Math.hypot(...way)
        assert.ok(far < 1.2, `${far} m of loose cloth`) // also fails for NaN
        if (far === 0) held++
        if (far > 0 && way[1] === 0) hanging++
        // Corners at one place, such as those of the two sides, must move as one.
        const at = position.getElement(i, [] as number[]).map((x) => x.toFixed(3)).join()
        const other = ways.get(at) ?? way
        assert.ok(way.every((x, k) => Math.abs(x - other[k]) < 0.005), `torn at ${at}`)
        ways.set(at, way)
      }
    }
    assert.ok(held && hanging)
  })
}
