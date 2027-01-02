import { AdditiveBlending, CircleGeometry, Color, CylinderGeometry, DoubleSide, Group, MathUtils, Mesh, type MeshStandardMaterial, ShaderMaterial, type Vector3 } from 'three'
import type { Character } from './match.ts'

/** Seconds: the body builds up from the feet to the head, and the light around it fades. */
export const ARRIVAL = { body: 0.9, light: 1.9 }
const AT_ONCE = 10 // arrivals that show; more replace the oldest
const TALL = 2.1 // metres, a little above the head
const COLORS: Record<Character, string> = { police: '#3f9dff', rioter: '#ff5a2a' }

const vertexShader = /* glsl */ `
varying vec2 at;
varying vec3 spot;
varying float facing;
varying float away;
void main() {
  at = uv;
  spot = position;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  away = length(view.xyz);
  facing = abs(dot(normalize(normalMatrix * normal), normalize(view.xyz)));
  gl_Position = projectionMatrix * view;
}`

const noise = /* glsl */ `
uniform vec3 color;
uniform float age; // seconds
uniform float seed;
varying vec2 at;
varying vec3 spot;
varying float facing;
varying float away;
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21) + seed);
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
const float LONG = ${ARRIVAL.light.toFixed(2)};
void emit(float bright, float white) {
  gl_FragColor = vec4(mix(color, vec3(1.0), clamp(white, 0.0, 1.0)) * bright, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** A curtain of light: rays that shoot up, sparks that rise between them, and a bright edge that climbs with the body. */
const curtain = /* glsl */ `${noise}
void main() {
  float in_ = smoothstep(0.0, 0.12, age);
  float out_ = 1.0 - smoothstep(0.35 * LONG, LONG, age);
  float column = floor(at.x * 72.0);
  float inside = 1.0 - abs(fract(at.x * 72.0) * 2.0 - 1.0);
  float own = hash(vec2(column, 3.0));
  float ray = pow(own, 3.0) * inside * (0.55 + 0.45 * sin(age * (6.0 + 9.0 * own) + own * 40.0));
  float top = mix(0.35, 1.0, own) * smoothstep(0.0, 0.3, age);
  ray *= smoothstep(top, 0.0, at.y);
  // Sparks: each column has its own, some faster than others.
  float way = at.y * 9.0 - age * (4.0 + 7.0 * hash(vec2(column, 9.0)));
  float cell = hash(vec2(column, floor(way)));
  float spark = step(0.86, cell) * inside * smoothstep(0.5, 0.0, abs(fract(way) - 0.5)) * (1.0 - at.y);
  float front = age / ${ARRIVAL.body.toFixed(2)} * ${TALL.toFixed(2)};
  float edge = exp(-pow((spot.y - front) * 16.0, 2.0)) * step(front, ${(TALL + 0.3).toFixed(2)});
  float base = exp(-spot.y * 2.2) * 0.16;
  float soft = smoothstep(0.0, 0.45, facing) * mix(0.45, 1.0, smoothstep(0.5, 2.0, away)); // no hard outline, and nobody is blinded from within
  emit((ray * 0.8 + spark * 1.7 + edge * 0.34 + base) * soft * in_ * out_, spark * 0.7 + edge * 0.25);
}`

/** On the ground: a wave that runs outwards, and rings of marks that turn against each other. */
const circle = /* glsl */ `${noise}
float ring(float from, float radius, float wide) { return smoothstep(wide, 0.0, abs(from - radius)); }
void main() {
  float from = length(spot.xz);
  float angle = atan(spot.z, spot.x) / 6.2832;
  float out_ = 1.0 - smoothstep(0.45 * LONG, LONG, age);
  float open_ = 1.0 - pow(1.0 - clamp(age / 0.35, 0.0, 1.0), 3.0);
  float dashes = step(0.35, fract((angle + age * 0.12) * 16.0));
  float marks = step(0.5, hash(vec2(floor((angle - age * 0.09) * 48.0), 5.0)));
  float seal = ring(from, 0.95 * open_, 0.03) + ring(from, 0.82 * open_, 0.05) * dashes * 0.8 + ring(from, 1.12 * open_, 0.06) * marks * 0.7;
  float run = clamp(age / 0.8, 0.0, 1.0);
  float wave = ring(from, 2.9 * (1.0 - pow(1.0 - run, 3.0)), 0.3 * (1.0 - run) + 0.02) * (1.0 - run);
  float pool = exp(-from * from * 2.2) * 0.55 * (0.8 + 0.2 * sin(age * 30.0));
  emit((seal * 0.9 + wave * 0.9 + pool * 0.7) * out_ * smoothstep(0.0, 0.06, age), wave * 0.4 + seal * 0.2);
}`

/** The light in which someone comes back. */
export class Teleports {
  readonly group = new Group()
  private next = 0
  private all: { shown: Group; uniforms: { color: { value: Color }; age: { value: number }; seed: { value: number } } }[]

  constructor() {
    const parts: [CylinderGeometry | CircleGeometry, string][] = [
      [new CylinderGeometry(0.72, 0.72, 4.5, 48, 1, true).translate(0, 2.25, 0), curtain],
      [new CylinderGeometry(0.5, 0.5, 3.4, 36, 1, true).translate(0, 1.7, 0), curtain],
      [new CircleGeometry(3, 64).rotateX(-Math.PI / 2).translate(0, 0.03, 0), circle],
    ]
    this.all = Array.from({ length: AT_ONCE }, (_, i) => {
      const uniforms = { color: { value: new Color() }, age: { value: 0 }, seed: { value: 0 } }
      const shown = new Group()
      shown.position.y = -50 // the first one waits out of sight, not in the middle of the map
      for (const [geometry, fragmentShader] of parts) {
        const mesh = new Mesh(geometry, new ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3 }))
        mesh.renderOrder = 4
        mesh.frustumCulled = i > 0 // the first is drawn once, dark, so that nobody waits for its shaders later
        shown.add(mesh)
      }
      shown.visible = i === 0
      this.group.add(shown)
      return { shown, uniforms }
    })
  }

  add(at: Vector3, side: Character) {
    const { shown, uniforms } = this.all[this.next++ % AT_ONCE]
    shown.position.copy(at)
    shown.visible = true
    uniforms.color.value.set(COLORS[side])
    uniforms.age.value = 0
    uniforms.seed.value = Math.random()
  }

  update(dt: number) {
    for (const { shown, uniforms } of this.all) {
      if (!shown.visible) continue
      uniforms.age.value += dt
      shown.visible = uniforms.age.value < ARRIVAL.light
    }
  }
}

/** Lets the body of one fighter appear from the feet up, behind a glowing edge. */
export class Materialize {
  /** Height in the world up to which the body is there. */
  private front = { value: 1e4 }
  private glow = { value: new Color() }
  private left = 0

  constructor(side: Character) {
    this.glow.value.set(COLORS[side])
  }

  /** Every fighter has its own copy of the material; they all share one shader. */
  skin(material: MeshStandardMaterial) {
    const own = material.clone()
    own.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { front: this.front, glow: this.glow })
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 inWorld;').replace('#include <project_vertex>', '#include <project_vertex>\ninWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 inWorld;\nuniform float front;\nuniform vec3 glow;')
        .replace('#include <clipping_planes_fragment>', /* glsl */ `#include <clipping_planes_fragment>
          vec3 cell = floor(inWorld * 38.0);
          float missing = inWorld.y - front + 0.22 * fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.5);
          if (missing > 0.0) discard;`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += (glow * 2.2 + 0.25) * smoothstep(-0.4, 0.0, missing);')
    }
    own.customProgramCacheKey = () => 'materialize'
    return own
  }

  begin() {
    this.left = ARRIVAL.body
  }

  /** All of it at once. */
  end() {
    this.left = 0
    this.front.value = 1e4
  }

  /** `floor` is the height of the feet. Returns how much of the body is there, 0 to 1. */
  update(dt: number, floor: number) {
    this.left = Math.max(0, this.left - dt)
    const share = 1 - this.left / ARRIVAL.body
    this.front.value = this.left ? MathUtils.lerp(floor, floor + TALL + 0.3, share) : 1e4
    return share
  }
}
