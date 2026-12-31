import { DataTexture, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, RepeatWrapping, LinearFilter, LinearMipmapLinearFilter, ShaderMaterial, Vector3 } from 'three'
import type { Arena } from './arena.ts'
import { SMOKE, smokeDensity, smokeRadius } from './weapons.ts'

const { clamp, smoothstep, randFloat, randFloatSpread, seededRandom } = MathUtils

const PUFFS = 72 // per cloud
const CLOUDS = 12 // the oldest goes when there are more
const TILE = 128 // pixels; the picture has 2 x 2 of them
const LAYERS = 6 // of the haze around someone inside
const SUN = new Vector3(6, 12, 5).normalize()

/** Four different puffs: which way the surface looks (red, green), how light it is (blue), how thick it is (alpha). */
function puffPicture() {
  const size = 2 * TILE
  const lattice = Array.from({ length: 64 * 64 }, (_, i) => seededRandom(i + 1))
  const noise = (x: number, y: number) => {
    const [i, j] = [Math.floor(x), Math.floor(y)]
    const [u, v] = [smoothstep(x - i, 0, 1), smoothstep(y - j, 0, 1)]
    const at = (a: number, b: number) => lattice[((b & 63) << 6) | (a & 63)]
    return MathUtils.lerp(MathUtils.lerp(at(i, j), at(i + 1, j), u), MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), u), v)
  }
  // Noise bent by noise, which curls it like smoke.
  const layers = (x: number, y: number, fine: number) => {
    let sum = 0
    for (let k = 0, part = 0.5, f = 1; k < fine; k++, part *= 0.5, f *= 2.03) sum += part * noise(x * f + 17 * k, y * f + 9 * k)
    return sum
  }
  const billow = (x: number, y: number, fine: number) => layers(x + 1.6 * layers(x + 3.1, y + 1.7, 2), y + 1.6 * layers(x + 8.3, y + 5.2, 2), fine)
  const height = new Float32Array(size * size)
  const cloud = new Float32Array(size * size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const [u, v] = [((x % TILE) + 0.5) / (TILE / 2) - 1, ((y % TILE) + 0.5) / (TILE / 2) - 1]
      const shift = 13 * Math.floor(x / TILE) + 29 * Math.floor(y / TILE)
      const spot = [1.5 * u + shift + 8, 1.5 * v + shift + 8] as const
      const ball = Math.max(0, 1 - u * u - v * v)
      cloud[y * size + x] = billow(...spot, 5)
      height[y * size + x] = ball > 0 ? Math.sqrt(ball) * 0.6 + (billow(...spot, 2) - 0.4) * 1.1 : 0 // only the large lumps, or it looks like wool
    }
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const [u, v] = [((x % TILE) + 0.5) / (TILE / 2) - 1, ((y % TILE) + 0.5) / (TILE / 2) - 1]
      const slope = (step: number) => (height[Math.min(size * size - 1, i + step)] - height[Math.max(0, i - step)]) * (TILE / 4)
      const normal = new Vector3(-slope(1), -slope(size), 1.9).normalize()
      const ball = 1 - Math.hypot(u, v)
      const thick = smoothstep(ball * 1.25 + (cloud[i] - 0.5) * 1.6, 0, 0.85) * smoothstep(ball, 0, 0.3)
      data.set([128 + 127 * normal.x, 128 + 127 * normal.y, 255 * clamp((cloud[i] - 0.5) * 1.8 + 0.5, 0, 1), 255 * thick], 4 * i)
    }
  const texture = new DataTexture(data, size, size)
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}
const PICTURE = puffPicture() // shared by all matches

const COLOUR = /* glsl */ `
uniform sampler2D picture;
const vec3 sunlight = vec3(0.62, 0.59, 0.54);
const vec3 skylight = vec3(0.34, 0.37, 0.41);`

const puffs = {
  vertexShader: /* glsl */ `
attribute vec4 place; // centre, size
attribute vec4 look; // turn, tile, alpha, floor
attribute vec3 outward; // from the middle of the cloud
varying vec2 at;
varying float alpha;
varying float light;
varying float above;
varying vec3 sun;
void main() {
  float c = cos(look.x), s = sin(look.x);
  vec4 view = viewMatrix * vec4(place.xyz, 1.0);
  view.xy += mat2(c, s, -s, c) * position.xy * place.w;
  above = (inverse(viewMatrix) * view).y - look.w;
  sun = (viewMatrix * vec4(${SUN.x.toFixed(3)}, ${SUN.y.toFixed(3)}, ${SUN.z.toFixed(3)}, 0.0)).xyz;
  sun.xy = mat2(c, -s, s, c) * sun.xy;
  // The side of the cloud that faces the sun is bright, the other one lies in its shade.
  light = smoothstep(-0.7, 0.9, dot(outward, vec3(${SUN.x.toFixed(3)}, ${SUN.y.toFixed(3)}, ${SUN.z.toFixed(3)})));
  at = (position.xy + 0.5) * 0.496 + 0.002 + 0.5 * vec2(mod(look.y, 2.0), floor(look.y / 2.0));
  alpha = look.z;
  gl_Position = projectionMatrix * view;
}`,
  fragmentShader: /* glsl */ `
${COLOUR}
varying vec2 at;
varying float alpha;
varying float light;
varying float above;
varying vec3 sun;
void main() {
  vec4 puff = texture2D(picture, at);
  float cover = puff.a * alpha * smoothstep(-0.05, 0.45, above); // no hard line where it meets the ground
  if (cover < 0.004) discard;
  vec2 slope = puff.rg * 2.0 - 1.0;
  float lit = clamp(0.35 + 0.65 * dot(vec3(slope, sqrt(max(0.0, 1.0 - dot(slope, slope)))), sun), 0.0, 1.0);
  gl_FragColor = vec4((sunlight * lit * mix(0.12, 1.05, light) + skylight * mix(0.62, 1.0, light)) * mix(0.8, 1.08, puff.b), cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
}

const haze = {
  vertexShader: /* glsl */ `
attribute float layer; // 0 to 1
uniform float reach;
varying vec2 at;
varying float depth;
void main() {
  depth = layer;
  at = position.xy * (1.0 + layer) + layer * 5.3;
  vec4 clip = projectionMatrix * vec4(0.0, 0.0, -reach * mix(0.35, 1.0, layer), 1.0);
  gl_Position = vec4(position.xy * 2.0, clip.z / clip.w, 1.0);
}`,
  fragmentShader: /* glsl */ `
${COLOUR}
uniform float amount;
uniform float time;
varying vec2 at;
varying float depth;
void main() {
  vec2 p = at * 5.0;
  for (int i = 0; i < 4; i++) p += vec2(sin(1.7 * p.y + 0.31 * time + float(i)), cos(1.3 * p.x - 0.23 * time)) * 0.6;
  float cloud = 0.5 + 0.25 * sin(p.x) + 0.25 * sin(1.3 * p.y);
  gl_FragColor = vec4((sunlight * 0.55 + skylight) * mix(0.72, 1.05, cloud), amount * mix(0.38, 0.88, depth));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
}

interface Puff {
  body: ReturnType<Arena['puff']>
  /** Where it wants to be in a cloud of one metre. */
  home: Vector3
  size: number
  turn: number
  spin: number
  tile: number
}

export interface Cloud {
  /** Follows the grenade. */
  at: Vector3
  age: number
  /** Nobody sees through this ball. */
  radius: number
  floor: number
  puffs: Puff[]
}

/** Smoke of the smoke grenades. Every puff is a light ball in the physics engine: it shoots out of the grenade, is drawn to its
 * place in the cloud, swirls, and walls and things hold it back. */
export class Smoke {
  readonly group = new Group()
  readonly clouds: Cloud[] = []
  private arena: Arena
  private time = 0
  private mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private haze: Mesh<InstancedBufferGeometry, ShaderMaterial>

  constructor(arena: Arena) {
    this.arena = arena
    arena.clouds = this.clouds
    const quads = (shader: typeof puffs, uniforms: ShaderMaterial['uniforms'], attributes: [string, number][], count: number) => {
      const geometry = new InstancedBufferGeometry()
      const quad = new PlaneGeometry(1, 1)
      geometry.setIndex(quad.index)
      geometry.setAttribute('position', quad.attributes.position)
      for (const [name, size] of attributes) geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(DynamicDrawUsage))
      const mesh = new Mesh(geometry, new ShaderMaterial({ ...shader, uniforms: { picture: { value: PICTURE }, ...uniforms }, transparent: true, depthWrite: false }))
      mesh.frustumCulled = false
      mesh.renderOrder = 6
      this.group.add(mesh)
      return mesh
    }
    this.mesh = quads(puffs, {}, [['place', 4], ['look', 4], ['outward', 3]], CLOUDS * PUFFS)
    this.mesh.geometry.instanceCount = 0 // still compiled with the first picture, so that the first cloud need not wait
    this.haze = quads(haze, { reach: { value: 1 }, amount: { value: 0 }, time: { value: 0 } }, [['layer', 1]], LAYERS)
    this.haze.geometry.instanceCount = LAYERS
    for (let i = 0; i < LAYERS; i++) this.haze.geometry.attributes.layer.setX(i, i / (LAYERS - 1))
    this.haze.renderOrder = 7
  }

  /** Starts a cloud at a smoke grenade; `at` may still move. */
  open(at: Vector3) {
    if (this.clouds.length === CLOUDS) this.close(this.clouds[0])
    const cloud: Cloud = { at, age: 0, radius: 0, floor: this.arena.ground(at), puffs: [] }
    this.clouds.push(cloud)
    return cloud
  }

  private close(cloud: Cloud) {
    for (const { body } of cloud.puffs) this.arena.remove(body)
    this.clouds.splice(this.clouds.indexOf(cloud), 1)
  }

  private emit({ at, puffs }: Cloud) {
    // Spread evenly over the half ball, most of them near its surface.
    const i = puffs.length
    const up = ((i * 0.7549) % 1) * 0.95
    const angle = ((i * 0.5698) % 1) * 2 * Math.PI + randFloatSpread(0.5)
    const flat = Math.sqrt(1 - up * up)
    const home = new Vector3(Math.cos(angle) * flat, up, Math.sin(angle) * flat).multiplyScalar(i % 3 ? randFloat(0.62, 0.8) : randFloat(0.15, 0.55))
    const jet = new Vector3(randFloatSpread(5), randFloat(2, 5), randFloatSpread(5))
    puffs.push({ body: this.arena.puff(at.clone().setY(at.y + 0.3), jet), home, size: randFloat(2.6, 3.8), turn: randFloat(0, 2 * Math.PI), spin: randFloatSpread(0.3), tile: i % 4 })
  }

  /** Pushes the puffs. The arena then moves them. */
  blow(dt: number) {
    this.time += dt
    const t = this.time
    for (const cloud of [...this.clouds]) {
      cloud.age += dt
      cloud.radius = smokeRadius(cloud.age)
      if (cloud.age >= SMOKE.lasts) {
        this.close(cloud)
        continue
      }
      const due = Math.min(PUFFS, Math.ceil((PUFFS * cloud.age) / (0.8 * SMOKE.bloom)))
      while (cloud.puffs.length < due) this.emit(cloud)
      const wide = SMOKE.from + (SMOKE.radius - SMOKE.from) * Math.min(1, cloud.age / SMOKE.bloom)
      const thin = 1 - smokeDensity(cloud.age)
      const pull = 1 - Math.exp(-5 * dt)
      cloud.puffs.forEach(({ body, home }, i) => {
        const p = body.translation()
        const v = body.linvel()
        // Towards its place, on the air that turns between the puffs.
        const goal = [cloud.at.x + home.x * wide - p.x, cloud.floor + 0.35 + home.y * wide + 1.5 * thin - p.y, cloud.at.z + home.z * wide - p.z].map((d) => clamp(2.6 * d, -7, 7))
        goal[0] += 0.55 * Math.sin(0.9 * p.y + 0.7 * t + i) + 0.35 * Math.sin(1.7 * p.z - 1.1 * t)
        goal[1] += 0.4 * Math.sin(0.8 * p.x + 0.9 * t + 2 * i)
        goal[2] += 0.55 * Math.cos(0.9 * p.y - 0.8 * t + i) + 0.35 * Math.sin(1.7 * p.x + 1.3 * t)
        body.setLinvel({ x: v.x + (goal[0] - v.x) * pull, y: v.y + (goal[1] - v.y) * pull, z: v.z + (goal[2] - v.z) * pull }, true)
      })
    }
  }

  /** Shows the smoke to a camera, which sees `reach` metres when it is inside. */
  draw(camera: { position: Vector3 }, reach: number) {
    let inside = 0
    const all: { puff: Puff; cloud: Cloud; x: number; y: number; z: number; far: number }[] = []
    for (const cloud of this.clouds) {
      const deep = (cloud.radius - camera.position.distanceTo(cloud.at)) / 1.4 + 0.3
      inside = Math.max(inside, clamp(deep, 0, 1) * smokeDensity(cloud.age))
    }
    for (const cloud of this.clouds)
      for (const puff of cloud.puffs) {
        const { x, y, z } = puff.body.translation()
        const far = Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z)
        if (inside < 0.98 || far < reach) all.push({ puff, cloud, x, y, z, far })
      }
    all.sort((a, b) => b.far - a.far)
    const { place, look, outward } = this.mesh.geometry.attributes
    all.forEach(({ puff, cloud, x, y, z, far }, i) => {
      const density = smokeDensity(cloud.age)
      const young = Math.min(1, cloud.age / SMOKE.bloom)
      place.setXYZW(i, x, y, z, puff.size * (0.25 + 0.75 * young) * (1.25 - 0.25 * density))
      // Those right before the eyes give way to the haze, or they would flicker by.
      look.setXYZW(i, puff.turn + puff.spin * this.time, puff.tile, 0.9 * density * smoothstep(far, 0.5, 1.8), cloud.floor)
      const way = new Vector3(x - cloud.at.x, y - cloud.floor - 0.3 * SMOKE.radius, z - cloud.at.z).divideScalar(0.7 * SMOKE.radius)
      outward.setXYZ(i, way.x, way.y, way.z)
    })
    this.mesh.geometry.instanceCount = all.length
    for (const attribute of [place, look, outward]) if (all.length) attribute.needsUpdate = true
    const { uniforms } = this.haze.material
    uniforms.amount.value = inside
    uniforms.reach.value = reach
    uniforms.time.value = this.time
    this.haze.visible = inside > 0 || this.time === 0
  }
}
