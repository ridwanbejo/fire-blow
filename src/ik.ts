import { type Object3D, Quaternion, Vector3 } from 'three'

const parentQ = new Quaternion()

/** Rotates a bone by a world-space rotation, about its own origin. */
export function rotateWorld(bone: Object3D, q: Quaternion) {
  bone.parent!.getWorldQuaternion(parentQ)
  bone.quaternion.premultiply(parentQ).premultiply(q).premultiply(parentQ.invert())
  bone.updateMatrixWorld(true)
}

export function setWorldQuaternion(bone: Object3D, q: Quaternion) {
  bone.parent!.getWorldQuaternion(parentQ)
  bone.quaternion.copy(parentQ.invert().multiply(q))
  bone.updateMatrixWorld(true)
}

const a = new Vector3()
const b = new Vector3()
const c = new Vector3()
const dir = new Vector3()
const bend = new Vector3()
const joint = new Vector3()
const swing = new Quaternion()

/** Two-bone IK: moves `end` to `target`, bending the middle joint the way it already bends plus `pole`. */
export function reach(root: Object3D, mid: Object3D, end: Object3D, target: Vector3, pole: Vector3) {
  root.getWorldPosition(a)
  mid.getWorldPosition(b)
  end.getWorldPosition(c)
  const upper = a.distanceTo(b)
  const lower = b.distanceTo(c)
  dir.subVectors(target, a)
  const dist = Math.min(Math.max(dir.length(), Math.abs(upper - lower) + 1e-3), upper + lower - 1e-3)
  dir.normalize()
  bend.subVectors(b, a).add(pole)
  bend.addScaledVector(dir, -bend.dot(dir)).normalize()
  const along = (upper * upper + dist * dist - lower * lower) / (2 * dist)
  const out = Math.sqrt(Math.max(0, upper * upper - along * along))
  joint.copy(a).addScaledVector(dir, along).addScaledVector(bend, out)
  rotateWorld(root, swing.setFromUnitVectors(b.sub(a).normalize(), joint.clone().sub(a).normalize()))
  mid.getWorldPosition(b)
  end.getWorldPosition(c)
  const goal = a.addScaledVector(dir, dist).sub(b).normalize()
  rotateWorld(mid, swing.setFromUnitVectors(c.sub(b).normalize(), goal))
}
