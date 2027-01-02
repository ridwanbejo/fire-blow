/**
 * Makes the models in the built game smaller. Pictures, motions and the number of triangles stay as they are.
 * Corners are rounded to steps nobody can see and packed with meshopt, which the browser unpacks while loading.
 * They come out as 32-bit floats again, so the game reads the same shapes as from `public`.
 */
import { Accessor, type Document, type GLTF, type Mesh, NodeIO, VertexLayout } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { reorder } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'

/** Exponents of two: corners are rounded to multiples of 2 to the power of this. Skin weights are made to add up to 1 again by three.js. */
export const STEPS: Record<string, number> = { NORMAL: -10, TEXCOORD_0: -15, WEIGHTS_0: -13, _SWAY: -12 }
const FINENESS = 17 // 1/131072 of the size of a mesh: about 0.01 mm on a character, at most 1 mm on the widest map

function positionStep(mesh: Mesh) {
  const size = Math.max(...mesh.listPrimitives().flatMap((prim) => {
    const min = prim.getAttribute('POSITION')!.getMin([])
    return prim.getAttribute('POSITION')!.getMax([]).map((max, i) => max - min[i])
  }))
  return Math.floor(Math.log2(size)) - FINENESS
}

/** One accessor can serve several shapes; the finest step wins. */
function rounding(doc: Document, exponents: Record<string, number>) {
  const steps = new Map<Accessor, number>()
  for (const mesh of doc.getRoot().listMeshes()) {
    const position = positionStep(mesh)
    for (const shape of mesh.listPrimitives().flatMap((prim) => [prim, ...prim.listTargets()])) {
      for (const semantic of shape.listSemantics()) {
        const step = semantic === 'POSITION' ? position : exponents[semantic]
        const accessor = shape.getAttribute(semantic)!
        if (step !== undefined && accessor.getArray() instanceof Float32Array) steps.set(accessor, Math.min(step, steps.get(accessor) ?? Infinity))
      }
    }
  }
  return steps
}

/** Whole numbers with their exponent, which the EXPONENTIAL filter of EXT_meshopt_compression turns back into floats. */
function withExponent(floats: Float32Array, step: number) {
  return Uint32Array.from(floats, (v) => {
    const whole = Math.round(v / 2 ** step)
    if (Math.abs(whole) >= 2 ** 23) throw new Error(`${v} is too large to pack in steps of 2^${step}`)
    return ((step & 0xff) << 24) | (whole & 0xffffff)
  })
}

const aligned = (size: number) => Math.ceil(size / 4) * 4

/** Packs every part of a .glb that holds corners, triangles or motions. */
function pack(glb: Buffer) {
  const jsonLength = glb.readUInt32LE(12)
  const json: GLTF.IGLTF = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength))
  const bin = glb.subarray(28 + jsonLength)
  const chunks: Uint8Array[] = []
  let length = 0
  let unpacked = 0
  const add = (bytes: Uint8Array) => {
    const at = length
    chunks.push(bytes, Buffer.alloc(aligned(bytes.length) - bytes.length))
    length += aligned(bytes.length)
    return { buffer: 0, byteOffset: at, byteLength: bytes.length }
  }
  const triangles = new Set(json.meshes!.flatMap((mesh) => mesh.primitives.filter((p) => (p.mode ?? 4) === 4).map((p) => p.indices)))
  const views: GLTF.IBufferView[] = []
  const usedBy = json.bufferViews!.map((_, i) => json.accessors!.flatMap((accessor, a) => (accessor.bufferView === i ? [a] : [])))
  json.bufferViews!.forEach((view, i) => {
    const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)
    if (!usedBy[i].length) return views.push({ ...view, ...add(bytes) }) // a picture
    for (const a of usedBy[i]) {
      const accessor = json.accessors![a]
      const size = Accessor.getElementSize(accessor.type) * Accessor.getComponentSize(accessor.componentType)
      const index = view.target === 34963
      const byteStride = index ? size : (view.byteStride ?? aligned(size))
      const start = accessor.byteOffset ?? 0
      let data = new Uint8Array(accessor.count * byteStride)
      data.set(bytes.subarray(start, Math.min(start + data.length, bytes.length)))
      const step = accessor.extras?.step as number | undefined
      if (step !== undefined) {
        delete accessor.extras
        data = new Uint8Array(withExponent(new Float32Array(data.buffer), step).buffer)
      }
      const mode = !index ? 'ATTRIBUTES' : triangles.has(a) ? 'TRIANGLES' : 'INDICES'
      const packed = add(MeshoptEncoder.encodeGltfBuffer(data, accessor.count, byteStride, mode, 0))
      accessor.bufferView = views.length
      delete accessor.byteOffset
      views.push({
        buffer: 1, byteOffset: unpacked, byteLength: data.length, target: view.target, byteStride: view.byteStride && byteStride,
        extensions: { EXT_meshopt_compression: { ...packed, byteStride, count: accessor.count, mode, filter: step === undefined ? undefined : 'EXPONENTIAL' } },
      })
      unpacked += aligned(data.length)
    }
  })
  json.bufferViews = views
  json.buffers = [{ byteLength: length }, { byteLength: unpacked, extensions: { EXT_meshopt_compression: { fallback: true } } }]
  for (const list of ['extensionsUsed', 'extensionsRequired'] as const) json[list] = [...(json[list] ?? []), 'EXT_meshopt_compression']
  const text = Buffer.from(JSON.stringify(json))
  const head = Buffer.alloc(20)
  const jsonSize = aligned(text.length)
  head.write('glTF')
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(28 + jsonSize + length, 8)
  head.writeUInt32LE(jsonSize, 12)
  head.write('JSON', 16)
  const binHead = Buffer.alloc(8)
  binHead.writeUInt32LE(length)
  binHead.write('BIN\0', 4)
  return Buffer.concat([head, text, Buffer.alloc(jsonSize - text.length, ' '), binHead, ...chunks])
}

export async function compact(glb: Uint8Array, exponents = STEPS) {
  await MeshoptEncoder.ready
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).setVertexLayout(VertexLayout.SEPARATE)
  const { json } = await io.binaryToJSON(glb)
  if (json.extensionsUsed?.includes('EXT_meshopt_compression')) return glb // a large map, packed by `small-map.ts`
  const doc = await io.readBinary(glb)
  // Zeros pack to nothing, a list of where they are not does not.
  for (const accessor of doc.getRoot().listAccessors()) accessor.setSparse(false)
  await doc.transform(reorder({ encoder: MeshoptEncoder }))
  for (const [accessor, step] of rounding(doc, exponents)) {
    accessor.setArray(accessor.getArray()!.map((v) => Math.round(v / 2 ** step) * 2 ** step)) // so that the writer notes the right bounds
    accessor.setExtras({ step }) // for `pack`, which finds the accessors in another order
  }
  return pack(Buffer.from(await io.writeBinary(doc)))
}
