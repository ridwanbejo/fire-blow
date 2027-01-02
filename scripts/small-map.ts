import { type Document, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { weld } from '@gltf-transform/functions'
import { STEPS, compact } from './compact.ts'

/** The shade at the corners in steps of 1/255. It is blended between corners, so no steps show on a wall. */
function roundShade(doc: Document) {
  for (const prim of doc.getRoot().listMeshes().flatMap((mesh) => mesh.listPrimitives())) {
    const shade = prim.getAttribute('COLOR_0')
    if (!shade || shade.getArray() instanceof Uint8Array) continue
    const scale = shade.getArray() instanceof Uint16Array ? 255 / 65535 : 255
    shade.setArray(Uint8Array.from(shade.getArray()!, (v) => Math.round(Math.min(v * scale, 255)))).setNormalized(true)
  }
}

/** Directions to a fifth of a degree, places on a picture to an eighth of its pixels. */
const MAP_STEPS = { ...STEPS, NORMAL: -8, TEXCOORD_0: -13 }

/** Packs a large map for `public/maps`. Pictures, names and the number of triangles stay as they are. `npm run build` then copies it unchanged. */
export async function smallMap(glb: Uint8Array) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  const doc = await io.readBinary(glb)
  roundShade(doc)
  await doc.transform(weld())
  return compact(await io.writeBinary(doc), MAP_STEPS)
}
