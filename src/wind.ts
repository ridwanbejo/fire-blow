import { Mesh, MeshDepthMaterial, type MeshStandardMaterial, type Object3D, type WebGLProgramParametersWithUniforms } from 'three'

/** One wind for all, so that every shader, also of the next match, reads the same seconds. */
const time = { value: 0 }

/**
 * `_sway` says which way a corner can move and how long the cloth is from there to where it is held (`scripts/cloth.mjs`).
 * It swings there like a pendulum, so cloth does not get longer. The wind blows along X, as for the flags, and a little along Z.
 */
const WIND = /* glsl */ `
  attribute vec3 _sway;
  uniform float windTime;
  /** How far cloth leans out of its place, -1 to 1: gusts that pass over the map, and ripples. */
  float lean(vec3 at, vec3 way) {
    float t = windTime;
    float gust = 0.5 + 0.3 * sin(0.8 * t - 0.35 * at.x - 0.2 * at.z) + 0.2 * sin(2.1 * t - 0.9 * at.x + 0.7 * at.z);
    float ripple = sin(5.3 * t - 4.5 * at.x + 2.5 * at.y) + 0.8 * sin(4.1 * t - 5.0 * at.z + 3.5 * at.y);
    return clamp((0.55 * way.x + 0.3 * way.z + max(way.y, 0.0)) * gust + 0.17 * ripple, -0.9, 0.9);
  }`

function blow(shader: WebGLProgramParametersWithUniforms) {
  shader.uniforms.windTime = time
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${WIND}`)
    .replace('#include <beginnormal_vertex>', /* glsl */ `#include <beginnormal_vertex>
      float slack = length(_sway);
      if (slack > 0.0) {
        vec3 way = _sway / slack;
        float here = lean(position, way);
        vec3 slope = vec3(lean(position + vec3(0.05, 0.0, 0.0), way), lean(position + vec3(0.0, 0.05, 0.0), way), lean(position + vec3(0.0, 0.0, 0.05), way)) - here;
        slope *= slack / 0.05;
        if (way.y == 0.0) slope.y -= here; // what hangs leans as a whole
        objectNormal = normalize(objectNormal - sign(dot(objectNormal, way)) * slope);
      }`)
    .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
      float reach = length(_sway);
      if (reach > 0.0) {
        float out_ = lean(position, _sway / reach);
        transformed += _sway * out_ + vec3(0.0, reach * (1.0 - sqrt(1.0 - out_ * out_)), 0.0);
      }`)
}

/** Lets the cloth of a map move, and its shadow with it. The graphics card does all of it. */
export function catchWind(map: Object3D) {
  map.traverse((o) => {
    if (!(o instanceof Mesh) || !o.geometry.attributes._sway) return
    o.material = (o.material as MeshStandardMaterial).clone() // things that stand still share it
    o.customDepthMaterial = new MeshDepthMaterial()
    for (const material of [o.material, o.customDepthMaterial]) {
      material.onBeforeCompile = blow
      material.customProgramCacheKey = () => 'wind'
    }
  })
}

export const passWind = (dt: number) => void (time.value += dt)
