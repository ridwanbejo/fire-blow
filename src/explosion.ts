import { Color, CustomBlending, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, PointLight, ShaderMaterial, Vector3 } from 'three'
import { picture } from './scenery.ts'

const { randFloat, clamp } = MathUtils

const PUFFS = 420 // room for about four explosions at once
const SCORCHES = 12
const GLOW = 0.5 // seconds
const SHAKE = { reach: 32, seconds: 1.1 } // metres, seconds
// As the shaders know them.
const SMOKE = 0
const FIRE = 1
const DUST = 2
const SPARK = 3
const GLARE = 4

const vertexShader = /* glsl */ `
attribute vec3 start;
attribute vec3 speed;
attribute vec4 life; // birth, length, kind, seed
attribute vec3 size; // from, to, drag
uniform float time;
varying vec2 at;
varying float age;
varying float kind;
varying float seed;
varying vec3 sun;

void main() {
  float seconds = time - life.x;
  age = seconds / life.y;
  kind = life.z;
  seed = life.w;
  at = position.xy * 2.0;
  if (age < 0.0 || age >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  bool spark = kind > 2.5 && kind < 3.5;
  // Air slows it down, heat lifts it, and sparks fall.
  vec3 centre = start + speed * (1.0 - exp(-size.z * seconds)) / size.z;
  centre.y += spark ? -4.0 * seconds * seconds : kind > 1.5 ? 0.12 * seconds : 0.55 * seconds;
  vec4 view = viewMatrix * vec4(centre, 1.0);
  float grown = mix(size.x, size.y, 1.0 - pow(1.0 - age, 3.0));
  if (spark) {
    vec3 now = speed * exp(-size.z * seconds) - vec3(0.0, 8.0 * seconds, 0.0);
    vec2 way = (viewMatrix * vec4(now, 0.0)).xy;
    float fast = length(way);
    way = fast > 0.001 ? way / fast : vec2(0.0, 1.0);
    view.xy += way * position.y * (0.05 + fast * 0.035) + vec2(way.y, -way.x) * position.x * grown;
  } else {
    float turn = seed * 6.28 + (seed - 0.5) * 1.6 * seconds;
    view.xy += mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * grown;
    view.z += 0.3 * grown; // in front of the ground it touches
  }
  sun = normalize((viewMatrix * vec4(6.0, 12.0, 5.0, 0.0)).xyz);
  float c = cos(seed * 6.28 + (seed - 0.5) * 1.6 * seconds), s = sin(seed * 6.28 + (seed - 0.5) * 1.6 * seconds);
  sun.xy = mat2(c, -s, s, c) * sun.xy;
  gl_Position = projectionMatrix * view;
  // Glare is in the eye: once one sees the light, nothing cuts it off.
  if (kind > 3.5 && size.z > 1.5) gl_Position.z = -0.99 * gl_Position.w;
}`

const fragmentShader = /* glsl */ `
uniform vec3 dust;
varying vec2 at;
varying float age;
varying float kind;
varying float seed;
varying vec3 sun;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float clouds(vec2 p) {
  float sum = 0.0, part = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += part * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    part *= 0.5;
  }
  return sum;
}
// Colours of glowing soot, from dark red to nearly white.
vec3 glow(float heat) {
  return vec3(3.2, 0.42, 0.05) * smoothstep(0.0, 0.45, heat) + vec3(2.2, 1.7, 0.25) * smoothstep(0.35, 0.8, heat) + vec3(2.0, 2.0, 1.6) * smoothstep(0.75, 1.0, heat);
}

void main() {
  if (kind > 3.5) {
    // Burning magnesium: a core too bright to look at, a halo and a few rays.
    float from = length(at);
    float angle = atan(at.y, at.x);
    float rays = pow(abs(sin(angle * 3.0 + seed * 6.28)), 24.0) + 0.6 * pow(abs(sin(angle * 5.0 + seed * 17.0)), 40.0);
    float bright = 14.0 * exp(-60.0 * from * from) + 1.6 * exp(-6.0 * from) + 1.2 * rays * exp(-4.5 * from);
    gl_FragColor = vec4(vec3(1.0, 0.97, 0.88) * bright * smoothstep(1.0, 0.6, from) * pow(1.0 - age, 2.0), 0.0);
  } else if (kind > 2.5) {
    float line = (1.0 - abs(at.x)) * (1.0 - abs(at.y));
    gl_FragColor = vec4(1.6 * glow(0.62 - 0.45 * age) * line * (1.0 - age * age), 0.0);
  } else {
    float from = length(at);
    if (from > 1.0) discard;
    vec2 where = at * 1.7 + seed * 91.0;
    // The noise is bent by more noise, which curls it like smoke, and it boils outwards.
    vec2 bend = vec2(clouds(where + age * 1.5), clouds(where + 7.3 - age * 1.5));
    float cloud = clouds(where + 1.9 * bend);
    float ball = 1.0 - from * from;
    float body = ball * 1.1 + (cloud - 0.5) * 2.0 - 0.18;
    float worn = age * age * 0.75; // holes open as it thins out
    float thick = smoothstep(worn, worn + 0.42, body);
    vec3 normal = normalize(vec3(at + (bend - 0.45) * 1.5, sqrt(ball) + 0.25));
    float light = 0.42 + 0.6 * max(0.0, dot(normal, sun));
    if (kind > 1.5) {
      float alpha = thick * 0.55 * (1.0 - age);
      gl_FragColor = vec4(dust * light * alpha, alpha);
    } else {
      bool fire = kind > 0.5;
      float alpha = thick * (fire ? 0.95 : 0.8) * (1.0 - smoothstep(0.45, 1.0, age)) * smoothstep(0.0, fire ? 0.01 : 0.12, age);
      vec3 soot = mix(vec3(0.045, 0.04, 0.037), vec3(0.32, 0.31, 0.3), fire ? age * 0.4 : age) * (0.6 + cloud) * light;
      // Hot in the gaps of the cloud and in its middle, and it cools quickly.
      float heat = fire ? clamp(1.25 - 2.1 * age + (0.55 - cloud) * 1.9 - from * 0.35, 0.0, 1.0) : clamp(0.5 - 5.0 * age + (0.5 - cloud), 0.0, 1.0) * 0.6;
      gl_FragColor = vec4((soot + glow(heat)) * alpha, alpha);
    }
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

/** Fire that turns into smoke, dust, sparks, a scorch mark, light, and how much the camera shakes. All puffs are one draw call and
 * fly on the graphics card. */
export class Explosions {
  readonly group = new Group()
  private time = 0
  private next = 0
  private last = 0 // drawn in the first seconds too, so that the first explosion need not wait for its shader
  private puffs: Mesh<InstancedBufferGeometry, ShaderMaterial>
  /** Always there, dark or not: another number of lights would compile every material again. */
  private light = new PointLight('#ffa04d', 0, 26, 1.6)
  private flash = 0
  private bright = 0
  private shaking = 0
  private scorches: Mesh[] = []
  private ground = new PlaneGeometry(4.6, 4.6).rotateX(-Math.PI / 2)
  private soot = new MeshBasicMaterial({
    map: picture(256, 256, (ctx) => {
      ctx.translate(128, 128)
      const blot = (x: number, y: number, r: number, alpha: number) => {
        const fade = ctx.createRadialGradient(x, y, 0, x, y, r)
        fade.addColorStop(0, `rgba(12, 10, 8, ${alpha})`)
        fade.addColorStop(1, 'rgba(12, 10, 8, 0)')
        ctx.fillStyle = fade
        ctx.fillRect(x - r, y - r, 2 * r, 2 * r)
      }
      blot(0, 0, 80, 0.85)
      for (let i = 0; i < 90; i++) {
        const angle = Math.random() * 2 * Math.PI
        const away = 20 + 80 * Math.random() ** 1.5
        blot(Math.cos(angle) * away, Math.sin(angle) * away, 6 + 22 * Math.random(), 0.3)
      }
    }),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  })

  constructor() {
    const geometry = new InstancedBufferGeometry()
    const quad = new PlaneGeometry(1, 1)
    geometry.setIndex(quad.index)
    geometry.setAttribute('position', quad.attributes.position)
    for (const [name, size] of [['start', 3], ['speed', 3], ['life', 4], ['size', 3]] as const) geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(PUFFS * size).fill(name === 'life' ? -1 : 0), size))
    geometry.instanceCount = PUFFS
    const material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { time: { value: 0 }, dust: { value: new Color('#a08c6c') } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: CustomBlending, // fire adds light, smoke covers
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      premultipliedAlpha: true,
    })
    this.puffs = new Mesh(geometry, material)
    this.puffs.frustumCulled = false
    this.puffs.renderOrder = 5
    this.group.add(this.puffs, this.light)
  }

  private puff(kind: number, start: Vector3, speed: Vector3, length: number, size: [from: number, to: number, drag: number], delay = 0) {
    const i = this.next
    this.next = (i + 1) % PUFFS
    const { attributes } = this.puffs.geometry
    attributes.start.setXYZ(i, ...start.toArray())
    attributes.speed.setXYZ(i, ...speed.toArray())
    attributes.life.setXYZW(i, this.time + delay, length, kind, Math.random())
    attributes.size.setXYZ(i, ...size)
  }

  /** `floor` is the height of the ground below. */
  add(at: Vector3, floor: number, viewer: Vector3) {
    const out = (up = 0) => new Vector3().randomDirection().add(new Vector3(0, up, 0))
    const near = (r: number) => at.clone().addScaledVector(out(), r * Math.random())
    // Drawn in this order, so what glows comes last.
    for (let i = 0; i < 22; i++) {
      const angle = (i / 22) * 2 * Math.PI + Math.random() * 0.3
      const way = new Vector3(Math.cos(angle), 0.06, Math.sin(angle))
      this.puff(DUST, new Vector3(at.x, floor + 0.25, at.z).addScaledVector(way, 0.6), way.multiplyScalar(randFloat(9, 15)), randFloat(1.2, 2.4), [0.5, randFloat(2, 3.4), 3.4], 0.03)
    }
    for (let i = 0; i < 20; i++) this.puff(SMOKE, near(0.8), out(0.7).multiplyScalar(randFloat(1.5, 4.5)), randFloat(2.2, 4.2), [1, randFloat(2.8, 4.6), 1.9], randFloat(0.05, 0.3))
    for (let i = 0; i < 26; i++) this.puff(FIRE, near(0.35), out(0.25).multiplyScalar(randFloat(3, 12)), randFloat(0.5, 1.15), [0.5, randFloat(1.7, 3.2), 5])
    for (let i = 0; i < 34; i++) this.puff(SPARK, at, out(0.35).multiplyScalar(randFloat(9, 26)), randFloat(0.35, 1.1), [0.045, 0.02, 1.6])
    for (const name of ['start', 'speed', 'life', 'size']) this.puffs.geometry.attributes[name].needsUpdate = true
    this.last = this.time

    this.shine(at, '#ffa04d', 420)
    this.scorch(at, floor)
    this.shaking = Math.max(this.shaking, clamp(1.15 - at.distanceTo(viewer) / SHAKE.reach, 0, 1))
  }

  /** A flash grenade: all light, a ring of sparks and next to no fire. */
  dazzle(at: Vector3, viewer: Vector3, seen: boolean) {
    this.puff(GLARE, at, new Vector3(), 0.45, [5, 9, seen ? 2 : 1])
    this.puff(GLARE, at, new Vector3(), 0.16, [12, 16, seen ? 2 : 1])
    for (let i = 0; i < 40; i++) this.puff(SPARK, at, new Vector3().randomDirection().add(new Vector3(0, 0.3, 0)).multiplyScalar(randFloat(8, 24)), randFloat(0.25, 0.8), [0.04, 0.02, 2])
    for (const name of ['start', 'speed', 'life', 'size']) this.puffs.geometry.attributes[name].needsUpdate = true
    this.last = this.time
    this.shine(at, '#f4f8ff', 2600)
    this.shaking = Math.max(this.shaking, clamp(0.6 - at.distanceTo(viewer) / SHAKE.reach, 0, 1))
  }

  /** Light for half a second. */
  shine(at: Vector3, color: string, bright: number) {
    this.light.position.copy(at)
    this.light.color.set(color)
    this.bright = bright
    this.flash = GLOW
  }

  private scorch(at: Vector3, floor: number) {
    let mark = this.scorches[SCORCHES - 1]
    if (mark) this.scorches.pop()
    else {
      mark = new Mesh(this.ground, this.soot)
      this.group.add(mark)
    }
    this.scorches.unshift(mark)
    mark.position.set(at.x, floor + 0.015 + 0.001 * Math.random(), at.z)
    mark.rotation.y = Math.random() * 6
  }

  update(dt: number) {
    this.time += dt
    this.puffs.visible = this.time - this.last < 5
    this.puffs.material.uniforms.time.value = this.time
    this.flash = Math.max(0, this.flash - dt)
    this.light.intensity = this.bright * (this.flash / GLOW) ** 2 * (0.8 + 0.2 * Math.sin(70 * this.time))
    this.shaking = Math.max(0, this.shaking - dt / SHAKE.seconds)
  }

  /** Moves a camera that has just been placed. */
  shake(camera: { position: Vector3; rotateX(a: number): unknown; rotateY(a: number): unknown; rotateZ(a: number): unknown }) {
    if (!this.shaking) return
    const much = this.shaking ** 2
    const wave = (speed: number, shift: number) => (Math.sin(speed * this.time + shift) + Math.sin(1.7 * speed * this.time + 2 * shift)) / 2
    camera.rotateX(0.05 * much * wave(43, 1))
    camera.rotateY(0.035 * much * wave(37, 2))
    camera.rotateZ(0.06 * much * wave(31, 3))
    camera.position.y += 0.05 * much * wave(47, 4)
  }
}
