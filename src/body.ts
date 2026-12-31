import { type Object3D, type Ray, Vector3 } from 'three'

export type Zone = 'head' | 'body' | 'limb'
const WORST: Zone[] = ['limb', 'body', 'head']

export interface Part {
  /** Bones at both ends, without the mixamorig prefix. */
  from: string
  to: string
  zone: Zone
  radius: number
}

const arm = (side: 'Left' | 'Right'): Part[] => [
  { from: `${side}Arm`, to: `${side}ForeArm`, zone: 'limb', radius: 0.06 },
  { from: `${side}ForeArm`, to: `${side}HandIndex1`, zone: 'limb', radius: 0.05 },
]
const leg = (side: 'Left' | 'Right'): Part[] => [
  { from: `${side}UpLeg`, to: `${side}Leg`, zone: 'limb', radius: 0.085 },
  { from: `${side}Leg`, to: `${side}ToeBase`, zone: 'limb', radius: 0.065 },
]

/** The body as capsules between bones, used for hits. */
export const PARTS: Part[] = [
  { from: 'Hips', to: 'Spine1', zone: 'body', radius: 0.15 },
  { from: 'Spine1', to: 'Neck', zone: 'body', radius: 0.17 },
  { from: 'Neck', to: 'HeadTop_End', zone: 'head', radius: 0.11 },
  ...arm('Left'),
  ...arm('Right'),
  ...leg('Left'),
  ...leg('Right'),
]

export const findBone = (root: Object3D, name: string) => {
  const bone = root.getObjectByName(`mixamorig${name}`)
  if (!bone) throw new Error(`Bone ${name} is missing from the character model`)
  return bone
}

export interface Hit {
  part: Part
  point: Vector3
}

/** The part a bullet hits. It goes through an arm held in front, so the most vital part counts, then the closest. */
export function hitBody(bone: (name: string) => Object3D, ray: Ray): Hit | null {
  let best: Hit | null = null
  let bestMiss = Infinity
  for (const part of PARTS) {
    const point = new Vector3()
    const [a, b] = [part.from, part.to].map((name) => bone(name).getWorldPosition(new Vector3()))
    const miss = Math.sqrt(ray.distanceSqToSegment(a, b, point)) / part.radius
    if (miss > 1) continue
    const more = WORST.indexOf(part.zone) - (best ? WORST.indexOf(best.part.zone) : 0)
    if (more < 0 || (more === 0 && miss > bestMiss)) continue
    best = { part, point }
    bestMiss = miss
  }
  return best
}
