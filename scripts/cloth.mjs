// Gets the cloth of the maps ready for the wind of `src/wind.ts`: cuts it fine enough to bend, and notes at every corner
// which way and how far it can move.
import { weldPrimitive } from '@gltf-transform/functions'
import * as THREE from 'three'

const V = THREE.Vector3
const FINE = 0.22 // metres between the corners of cloth that hangs
const COARSE = 0.8 // and of cloth that is held all around
const key = (p) => p.toArray().map((x) => Math.round(x * 1000)).join()

/** Triangles of which each long edge is halved until none is left. Both triangles at an edge cut it at the same place, so no gaps open. */
function cut(triangles, longest) {
  const done = []
  while (triangles.length) {
    const corners = triangles.pop()
    const middle = corners.map((a, i) => {
      const b = corners[(i + 1) % 3]
      return a[0].distanceTo(b[0]) > longest(a[0], b[0]) * 1.001 ? a.map((v, k) => v.clone().lerp(b[k], 0.5)) : undefined
    })
    const i = middle.findIndex(Boolean)
    if (i < 0) {
      done.push(corners)
      continue
    }
    const [a, b, c] = [0, 1, 2].map((k) => corners[(i + k) % 3])
    const [ab, bc, ca] = [0, 1, 2].map((k) => middle[(i + k) % 3])
    if (bc && ca) triangles.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca])
    else if (bc) triangles.push([ab, b, bc], [a, ab, bc], [a, bc, c])
    else if (ca) triangles.push([a, ab, ca], [ab, b, c], [ab, c, ca])
    else triangles.push([a, ab, c], [ab, b, c])
  }
  return done
}

/** Pieces of cloth that hang together. */
function pieces(triangles) {
  const parent = new Map()
  const root = (k) => {
    while (parent.get(k) !== k) k = parent.get(k)
    return k
  }
  for (const corners of triangles) {
    const keys = corners.map(([p]) => key(p))
    for (const k of keys) if (!parent.has(k)) parent.set(k, k)
    for (const k of keys) parent.set(root(k), root(keys[0]))
  }
  return Object.values(Object.groupBy(triangles, ([[p]]) => root(key(p))))
}

/** Cuts one piece. Every corner gets a fifth value: the way it moves, as long as the cloth it hangs from, or as far as held cloth can bulge. */
function loosen(piece) {
  const box = new THREE.Box3().setFromPoints(piece.flatMap((corners) => corners.map(([p]) => p)))
  const [size, centre] = [box.getSize(new V()), box.getCenter(new V())]
  const face = ([[a], [b], [c]]) => b.clone().sub(a).cross(c.clone().sub(a))
  const sloping = piece.filter((corners) => Math.abs(face(corners).normalize().y) > 0.05)
  // What lies aslant is held at its upper and lower edge, what is below that edge hangs.
  const held = sloping.length ? Math.min(...sloping.flatMap((corners) => corners.map(([p]) => p.y))) : box.max.y
  const tent = held === box.min.y && sloping.length > 0 // on four posts, its edges are loose between them
  const thin = Math.max(size.x, size.y, size.z) > 0 && piece.some(([[a], [b], [c]]) => Math.min(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) < 0.03) // a rope
  const fine = thin ? piece : cut([...piece], (a, b) => (Math.min(a.y, b.y) < held - 0.001 ? FINE : COARSE))
  // Out of the cloth, the same for both of its sides.
  const out = new Map()
  for (const corners of fine) {
    const normal = face(corners).setY(0)
    for (const [p] of corners) {
      if (p.y > held - 0.001 || thin) continue
      const aside = normal.dot(p.clone().sub(centre)) / normal.length()
      const sign = Math.abs(aside) > 0.1 ? aside : normal.x || normal.z
      out.set(key(p), (out.get(key(p)) ?? new V()).addScaledVector(normal, Math.sign(sign)))
    }
  }
  return fine.map((corners) => corners.map((corner) => {
    const [p] = corner
    const sway = new V()
    if (thin) return [...corner, sway]
    if (out.has(key(p))) sway.copy(out.get(key(p))).setLength(held - p.y)
    else if (tent) sway.y = 0.16 * Math.abs(((p.x - centre.x) / (size.x / 2)) ** 2 - ((p.z - centre.z) / (size.z / 2)) ** 2)
    else if (sloping.length) {
      const up = (p.y - held) / (box.max.y - held)
      sway.y = 0.07 * 4 * up * (1 - up)
    }
    return [...corner, sway]
  }))
}

/** Hands the cloth of a map over to the wind. */
export function loosenCloth(doc) {
  const buffer = doc.getRoot().listBuffers()[0]
  for (const node of doc.getRoot().listNodes()) {
    if (!/^(laundry_cloth|awning_\d|soft_laundry|soft_awnings)/.test(node.getName())) continue
    if (!new THREE.Matrix4().fromArray(node.getWorldMatrix()).equals(new THREE.Matrix4())) throw new Error(`${node.getName()} is turned or moved`)
    for (const prim of node.getMesh().listPrimitives()) {
      if (prim.getMaterial().getName() === 'timber') continue // the ribs of a parasol
      const names = ['POSITION', ...prim.listSemantics().filter((name) => name !== 'POSITION')]
      const from = names.map((name) => prim.getAttribute(name))
      const corners = [...prim.getIndices().getArray()].map((i) => from.map((accessor) => new [0, 0, THREE.Vector2, V, THREE.Vector4][accessor.getElementSize()](...accessor.getElement(i, []))))
      const triangles = Array.from({ length: corners.length / 3 }, (_, t) => corners.slice(t * 3, t * 3 + 3))
      const loose = pieces(triangles).flatMap(loosen).flat()
      ;[...names, '_SWAY'].forEach((name, k) => {
        if (name === 'NORMAL') for (const corner of loose) corner[k].normalize()
        const values = new Float32Array(loose.flatMap((corner) => corner[k].toArray()))
        prim.setAttribute(name, doc.createAccessor().setType(`VEC${values.length / loose.length}`).setArray(values).setBuffer(buffer))
      })
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from(loose.keys())).setBuffer(buffer))
      weldPrimitive(prim)
    }
  }
}
