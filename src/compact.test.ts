import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { type Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { compact } from '../scripts/compact.ts'

await MeshoptDecoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })

/** Every corner of every triangle: place, normal, picture, bones. Sorted, because packing puts triangles in another order. */
function corners(doc: Document) {
  return doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives()).map((prim) => {
    const index = prim.getIndices()!.getArray()!
    const sums = prim.listSemantics().concat(prim.listTargets().flatMap((_, t) => [`${t} POSITION`, `${t} NORMAL`])).sort().map((name) => {
      const [semantic, target] = name.split(' ').reverse()
      const accessor = (target ? prim.listTargets()[+target] : prim).getAttribute(semantic)!
      const columns = Array.from({ length: accessor.getElementSize() }, () => new Float64Array(index.length))
      index.forEach((v: number, i: number) => accessor.getElement(v, []).forEach((value, c) => void (columns[c][i] = value)))
      return { name, columns: columns.map((column) => column.sort()) }
    })
    return { count: index.length, sums }
  })
}

for (const file of ['models/rioter', 'models/uk-sniper-rifle', 'maps/tg_garden2', 'maps/wz_desert1']) {
  test(`packing ${file} changes nothing one could see`, async () => {
    const glb = readFileSync(new URL(`../public/${file}.glb`, import.meta.url))
    const small = await compact(glb)
    assert.ok(small.length < glb.length)
    const [a, b] = [await io.readBinary(glb), await io.readBinary(small)].map((doc) => ({
      shapes: corners(doc),
      pictures: doc.getRoot().listTextures().map((t) => Buffer.from(t.getImage()!).toString('base64')),
      motions: doc.getRoot().listAnimations().map((clip) => [clip.getName(), ...clip.listSamplers().flatMap((s) => [s.getInput()!.getArray(), s.getOutput()!.getArray()])]),
      nodes: doc.getRoot().listNodes().map((n) => [n.getName(), n.getWorldMatrix()]),
    }))
    assert.deepEqual(b.pictures, a.pictures)
    assert.deepEqual(b.motions, a.motions)
    assert.deepEqual(b.nodes, a.nodes)
    a.shapes.forEach((shape, i) => {
      assert.equal(b.shapes[i].count, shape.count)
      shape.sums.forEach(({ name, columns }, s) => columns.forEach((column, c) => {
        const off = column.reduce((most, v, k) => Math.max(most, Math.abs(v - b.shapes[i].sums[s].columns[c][k])), 0)
        assert.ok(off < 0.0005, `${name} is off by ${off}`)
      }))
    })
  })
}
