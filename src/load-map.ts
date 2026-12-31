import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, Object3D } from 'three'

/** Reads the shapes of a built map without a browser, for the tests. */
export async function loadMap(name: string) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
  const doc = await io.read(new URL(`../public/maps/${name}.glb`, import.meta.url).pathname)
  const map = new Group()
  for (const node of doc.getRoot().listNodes()) {
    const parts = node.getMesh()?.listPrimitives().map((prim) => {
      const position = prim.getAttribute('POSITION')!
      const points = new Float32Array(position.getCount() * 3)
      for (let i = 0; i < position.getCount(); i++) points.set(position.getElement(i, []), i * 3)
      return new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(points, 3)).setIndex([...prim.getIndices()!.getArray()!]))
    }) ?? [new Object3D()]
    for (const part of parts) {
      part.name = node.getName()
      part.applyMatrix4(new Matrix4().fromArray(node.getWorldMatrix()))
      map.add(part)
    }
  }
  return map
}
