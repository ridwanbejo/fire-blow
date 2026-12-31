import assert from 'node:assert/strict'
import test from 'node:test'
import { FOOTFALLS, gait, legsFor, passed } from './locomotion.ts'

const CLIP_ANGLE = {
  'pistol-run': 0,
  'pistol-run-backward': Math.PI,
  'rifle-run-forward-left': Math.PI / 4,
  'rifle-run-forward-right': -Math.PI / 4,
}

test('clip direction plus hip turn equals the travel direction for all eight key combinations', () => {
  for (let deg = -180; deg <= 180; deg += 45) {
    const angle = (deg * Math.PI) / 180
    const { clip, hipYaw } = legsFor(angle)
    const diff = CLIP_ANGLE[clip] + hipYaw - angle
    assert.ok(Math.abs(Math.sin(diff)) < 1e-9 && Math.cos(diff) > 0, `${deg} -> ${clip}`)
    assert.ok(Math.abs(hipYaw) <= Math.PI / 4 + 1e-9, `${deg} twists the hips too far`)
  }
})

test('stride times rate always gives the requested speed', () => {
  for (const speed of [1.2, 1.5, 3.2]) {
    const { stride, rate } = gait(speed, 3.15)
    assert.ok(Math.abs(stride * rate * 3.15 - speed) < 1e-9)
  }
})

test('each foot lands exactly once per cycle, whatever the frame rate', () => {
  for (const frame of [0.013, 0.07, 0.31]) {
    let phase = 0
    let steps = 0
    const cycles = 50
    for (let travelled = 0; travelled < cycles; travelled += frame) {
      const next = (phase + frame) % 1
      steps += FOOTFALLS.filter((mark) => passed(mark, phase, next)).length
      phase = next
    }
    assert.ok(Math.abs(steps - cycles * 2) <= 2, `${steps} steps at ${frame}`)
  }
})
