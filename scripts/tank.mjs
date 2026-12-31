// The water tanks on the roofs of the desert maps, in place of plain cylinders and boxes: corrugated steel with a domed lid, and
// tanks bolted together from pressed panels, both on a frame of beams, with pipes and valves, rust and lime.
import sharp from 'sharp'
import * as THREE from 'three'

const V = THREE.Vector3
const { lerp, clamp, smoothstep } = THREE.MathUtils
const UP = new V(0, 1, 0)

/** Galvanised steel: grey flakes, and stains that ran down. Repeats sideways. */
async function zinc(doc) {
  const [w, h] = [1024, 1024]
  const grid = (cells, seed) => {
    const values = Float32Array.from({ length: cells * cells }, (_, i) => Math.abs(Math.sin((i + 1) * 12.9898 + seed) * 43758.5453) % 1)
    return (x, y) => {
      const [a, b] = [(x / w) * cells, (y / h) * cells]
      const [i, j] = [Math.floor(a), Math.floor(b)]
      const [u, v] = [a - i, b - j].map((t) => t * t * (3 - 2 * t))
      const at = (di, dj) => values[((j + dj) % cells) * cells + ((i + di) % cells)]
      return lerp(lerp(at(0, 0), at(1, 0), u), lerp(at(0, 1), at(1, 1), u), v)
    }
  }
  const [flakes, small, broad, run, spots] = [grid(90, 1), grid(200, 2), grid(6, 3), grid(64, 4), grid(24, 5)]
  const data = Buffer.alloc(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const light = 0.84 + 0.12 * (Math.round(flakes(x, y) * 4) / 4) + 0.06 * small(x, y) - 0.12 * broad(x, y)
      // Streaks are long because they hardly change downwards.
      const streak = smoothstep(run(x, y * 0.035 + 300) * 0.7 + broad(x, y) * 0.5, 0.62, 0.95)
      const rust = clamp(streak * 0.55 + smoothstep(spots(x, y) * 0.7 + small(x, y) * 0.35, 0.72, 0.9), 0, 1)
      const steel = [172, 176, 174].map((c) => c * light)
      const brown = [124, 78, 46].map((c) => c * (0.75 + 0.5 * small(x, y)))
      data.set(steel.map((c, k) => clamp(lerp(c, brown[k], rust * 0.8), 0, 255)), (y * w + x) * 3)
    }
  const image = await sharp(data, { raw: { width: w, height: h, channels: 3 } }).webp({ quality: 90 }).toBuffer()
  const texture = doc.createTexture('zinc').setImage(image).setMimeType('image/webp')
  return doc.createMaterial('zinc').setBaseColorTexture(texture).setMetallicFactor(0.25).setRoughnessFactor(0.55)
}

const white = () => new V(1, 1, 1)
/** Rust below, lime where water ran over. */
const stain = (height, y, k) => {
  const low = 1 - smoothstep(y, 0, height * (0.18 + 0.1 * Math.sin(k * 2.3) + 0.05 * Math.sin(k * 7.1)))
  return white().lerp(new V(0.62, 0.42, 0.28), 0.75 * low)
}

/** Turns an outline [radius, height] around the upright axis, smooth. */
function lathe(shape, at, outline, { sides = 40, height = 1, wrap = 3 } = {}) {
  const normals = outline.map((_, i) => {
    const [a, b] = [outline[Math.max(0, i - 1)], outline[Math.min(outline.length - 1, i + 1)]]
    return new THREE.Vector2(b[1] - a[1], a[0] - b[0]).normalize()
  })
  const corner = (i, k) => {
    const a = (k / sides) * 2 * Math.PI
    const out = new V(Math.cos(a), 0, Math.sin(a))
    const [r, y] = outline[i]
    return { at: at.clone().addScaledVector(out, r).setY(at.y + y), normal: out.clone().multiplyScalar(normals[i].x).setY(normals[i].y), uv: new THREE.Vector2((k / sides) * wrap, y / 2.2), color: stain(height, y - outline[0][1], a) }
  }
  for (let i = 0; i + 1 < outline.length; i++)
    for (let k = 0; k < sides; k++) {
      const [a, b, c, d] = [corner(i, k), corner(i, k + 1), corner(i + 1, k + 1), corner(i + 1, k)]
      shape.corners.push(...(outline[i][0] > 1e-3 ? [a, c, b].map((v) => ({ ...v })) : []), ...(outline[i + 1][0] > 1e-3 ? [a, d, c].map((v) => ({ ...v })) : []))
    }
}

function pipe(shape, stops, radius) {
  const points = stops.map((p) => new V(...p))
  points.slice(1).forEach((to, i) => {
    shape.beam(points[i], to, radius, 1)
    const way = to.clone().sub(points[i]).normalize()
    if (i + 2 < points.length) shape.beam(to.clone().addScaledVector(way, -0.045), to.clone().addScaledVector(way, 0.04), radius * 1.3, 1) // the elbow
  })
}

/** A valve on a pipe along x, with its red lever. */
function valve(of, at, along) {
  const steel = of('dark')
  steel.beam(at.clone().addScaledVector(along, -0.07), at.clone().addScaledVector(along, 0.07), 0.05, 1)
  steel.beam(at.clone(), at.clone().addScaledVector(UP, 0.1), 0.014, 1)
  of('paint-red').box(at.clone().addScaledVector(UP, 0.105).addScaledVector(along, 0.07), new V(0.1, 0.008, 0.014), 1, [along, UP, new V().crossVectors(along, UP)])
}

function roundTank(of, body, stand, at) {
  const outline = [[0, 0.24], [1.0, 0.24], [1.03, 0.27]]
  // Corrugated: seven waves between flat bands at the seams.
  for (let i = 0; i <= 56; i++) {
    const t = i / 56
    const seam = Math.min(1, 14 * Math.min(Math.abs(t - 0.0), Math.abs(t - 0.5), Math.abs(t - 1)))
    outline.push([1.035 + 0.028 * Math.sin(t * 28 * Math.PI) * seam, 0.3 + 1.5 * t])
  }
  outline.push([1.06, 1.82], [1.075, 1.835], [1.06, 1.85], [1.02, 1.87], [0.85, 1.975], [0.6, 2.075], [0.36, 2.13], [0.35, 2.13])
  lathe(body, at, outline, { height: 1.6 })
  // The hatch: a rim, a lid that lies over it, a hinge and a handle.
  lathe(body, at, [[0.33, 2.1], [0.33, 2.19], [0.365, 2.19], [0.365, 2.225], [0.34, 2.24], [0.12, 2.27], [0, 2.275]], { sides: 28, height: 0.01 })
  const p = (x, y, z) => at.clone().add(new V(x, y, z))
  const line = (material, stops, radius) => pipe(of(material), stops.map((s) => p(...s).toArray()), radius)
  line('dark', [[-0.08, 2.27, 0], [-0.08, 2.33, 0], [0.08, 2.33, 0], [0.08, 2.27, 0]], 0.009)
  of('dark').box(p(0, 2.2, -0.38), new V(0.09, 0.03, 0.03), 1)
  for (const y of [0.325, 1.05, 1.8]) lathe(of('zinc'), at, [[1.05, y - 0.022], [1.078, y - 0.018], [1.078, y + 0.018], [1.05, y + 0.022]], { height: 0.01 })
  // Bolts where the sheets overlap.
  for (const a of [0.35, 2.45, 4.55]) for (let i = 0; i < 12; i++) of('zinc').box(p(Math.cos(a) * 1.066, 0.4 + i * 0.12, Math.sin(a) * 1.066), new V(0.011, 0.011, 0.011), 1)
  // Water in on top, water out below, and an overflow.
  line('zinc', [[-1.22, 0.03, 0.3], [-1.22, 1.98, 0.3], [-0.8, 1.98, 0.2], [-0.8, 1.86, 0.2]], 0.028)
  line('zinc', [[0.95, 0.42, 0.3], [1.32, 0.42, 0.3], [1.32, 0.04, 0.3], [1.32, 0.04, 1.1]], 0.036)
  valve(of, p(1.2, 0.42, 0.3), new V(1, 0, 0))
  line('zinc', [[0.3, 1.7, -0.95], [0.3, 1.7, -1.18], [0.3, 1.45, -1.18]], 0.025)
  for (const y of [0.7, 1.5]) of('dark').box(p(-1.15, y, 0.29), new V(0.09, 0.014, 0.045), 1)
  // A ladder of rungs.
  for (const s of [-0.17, 0.17]) line('dark', [[s, 0.01, 1.17], [s, 1.95, 1.17], [s, 1.95, 0.95]], 0.014)
  for (let i = 0; i < 6; i++) line('dark', [[-0.17, 0.45 + i * 0.27, 1.17], [0.17, 0.45 + i * 0.27, 1.17]], 0.011)
  frame(stand, at, 1.0, 1.0)
}

/** Two beams of steel on blocks, planks across. */
function frame(stand, at, x, z) {
  for (const s of [-0.62, 0, 0.62]) {
    const along = (y, hy, hz) => stand.box(at.clone().add(new V(0, y, s * z)), new V(x, hy, hz), 1)
    along(0.215, 0.01, 0.05)
    along(0.13, 0.08, 0.008)
    along(0.045, 0.01, 0.05)
    for (const e of [-0.85, 0.85]) stand.box(at.clone().add(new V(e * x, 0.02, s * z)), new V(0.12, 0.03, 0.1), 1)
  }
  for (const e of [-0.8, 0, 0.8]) stand.box(at.clone().add(new V(e * x, 0.13, 0)), new V(0.012, 0.06, 0.62 * z), 1)
}

function panelTank(of, body, stand, at) {
  const half = new V(1.06, 0.68, 1.45)
  const middle = at.clone().add(new V(0, 0.25 + half.y, 0))
  /** One side of pressed panels, each a flat rim around a low pyramid with a flat top. */
  const side = (out, across, up, wide, high, columns, rows) => {
    const face = middle.clone().addScaledVector(out, Math.abs(out.dot(half)))
    const at = (s, t, lift) => face.clone().addScaledVector(across, s * wide).addScaledVector(up, t * high).addScaledVector(out, lift)
    for (let i = 0; i < columns; i++)
      for (let j = 0; j < rows; j++) {
        const s = [0, 0.1, 0.36, 0.64, 0.9, 1].map((f) => ((i + f) / columns) * 2 - 1)
        const t = [0, 0.12, 0.38, 0.62, 0.88, 1].map((f) => ((j + f) / rows) * 2 - 1)
        for (const k of [0, 1]) {
          const [a, b, from, to] = [k, 5 - k, [0, 0][k], [0, 0.05][k]]
          const ring = (n, m, lift) => [at(s[n], t[n], lift), at(s[m], t[n], lift), at(s[m], t[m], lift), at(s[n], t[m], lift)]
          const [o, q] = [ring(a, b, from), ring(a + 1, b - 1, to)]
          for (let e = 0; e < 4; e++) body.quad(o[e], o[(e + 1) % 4], q[(e + 1) % 4], q[e], 2.2)
        }
        body.quad(at(s[2], t[2], 0.05), at(s[3], t[2], 0.05), at(s[3], t[3], 0.05), at(s[2], t[3], 0.05), 2.2)
      }
    // Flanges between the panels, with bolts.
    const bar = (s, t, hs, ht) => of('zinc').box(at(s, t, 0.02), new V(hs, ht, 0.028), 2, [across, up, out])
    for (let i = 0; i <= columns; i++) bar((i / columns) * 2 - 1, 0, 0.012, high)
    for (let j = 0; j <= rows; j++) bar(0, (j / rows) * 2 - 1, wide, 0.012)
    for (let i = 1; i < columns; i++) for (let n = 0; n < rows * 4; n++) of('dark').box(at((i / columns) * 2 - 1, ((n + 0.5) / rows / 4) * 2 - 1, 0.035), new V(0.024, 0.008, 0.008), 1, [across, up, out])
  }
  const [x, z] = [new V(1, 0, 0), new V(0, 0, 1)]
  side(x, z.clone().negate(), UP, half.z, half.y, 4, 2)
  side(x.clone().negate(), z, UP, half.z, half.y, 4, 2)
  side(z, x, UP, half.x, half.y, 3, 2)
  side(z.clone().negate(), x.clone().negate(), UP, half.x, half.y, 3, 2)
  const first = body.corners.length
  side(UP, x, z.clone().negate(), half.x, half.z, 3, 4)
  body.corners.forEach((c, i) => i < first && (c.color = stain(1.3, c.at.y - middle.y + half.y, c.at.x * 2 + c.at.z * 3)))
  const p = (x, y, z) => at.clone().add(new V(x, y, z))
  const line = (material, stops, radius) => pipe(of(material), stops.map((s) => p(...s).toArray()), radius)
  const top = 0.25 + 2 * half.y
  lathe(of('zinc'), at.clone().add(new V(0.45, 0, 0.8)), [[0.3, top], [0.3, top + 0.1], [0.33, top + 0.1], [0.33, top + 0.13], [0.3, top + 0.145], [0, top + 0.17]], { sides: 26, height: 0.01 })
  line('dark', [[0.37, top + 0.16, 0.8], [0.37, top + 0.21, 0.8], [0.53, top + 0.21, 0.8], [0.53, top + 0.16, 0.8]], 0.009)
  line('zinc', [[-0.5, 0.03, -1.6], [-0.5, top + 0.12, -1.6], [-0.5, top + 0.12, -1.1], [-0.5, top - 0.02, -1.1]], 0.028)
  line('zinc', [[1.02, 0.45, -0.5], [1.38, 0.45, -0.5], [1.38, 0.04, -0.5], [1.38, 0.04, 0.6]], 0.036)
  valve(of, p(1.25, 0.45, -0.5), x)
  frame(stand, at, 1.0, 1.9)
}

/** Replaces the shapes of all tanks. `of` gives the shape that collects what is built of one material. */
export async function buildTanks(doc, shapes, owners, of) {
  const material = await zinc(doc)
  for (const [name, body] of shapes) {
    const round = name.startsWith('watertank')
    const stand = shapes.get(`${name}_1`)
    if (!stand || !/^(watertank|tank_box)/.test(name)) continue
    const at = stand.bounds.getCenter(new V()).setY(stand.bounds.min.y)
    body.corners = []
    stand.corners = []
    ;(round ? roundTank : panelTank)(of, body, stand, at)
    owners.get(name).material = material
  }
  return material
}
