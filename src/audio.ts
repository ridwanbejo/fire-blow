import { asset } from './assets.ts'
import type { GunKind } from './weapons.ts'

/** Two seconds of an explosion: a crack, then rumbling noise, over a thump that drops in pitch. There is no recording for it. */
function rumble(context: AudioContext) {
  const { sampleRate } = context
  const buffer = context.createBuffer(1, 2.6 * sampleRate, sampleRate)
  const wave = buffer.getChannelData(0)
  let low = 0
  let turn = 0
  for (let i = 0; i < wave.length; i++) {
    const t = i / sampleRate
    const noise = 2 * Math.random() - 1
    low += (noise - low) * (0.015 + 0.5 * Math.exp(-14 * t)) // the high part dies first
    turn += (2 * Math.PI * (32 + 70 * Math.exp(-9 * t))) / sampleRate
    const crackle = 1 + 0.6 * Math.sin(37 * t) * Math.sin(23 * t)
    wave[i] = Math.tanh(2.2 * noise * Math.exp(-45 * t) + 7 * low * crackle * Math.exp(-2.4 * t) + 1.6 * Math.sin(turn) * Math.exp(-5 * t)) * Math.min(1, (2.6 - t) * 4)
  }
  return buffer
}

/** Smoke pressed through a small hole: a pop, then a hiss that dies down. There is no recording for it either. */
function hiss(context: AudioContext) {
  const { sampleRate } = context
  const buffer = context.createBuffer(1, 9 * sampleRate, sampleRate)
  const wave = buffer.getChannelData(0)
  let low = 0
  let last = 0
  for (let i = 0; i < wave.length; i++) {
    const t = i / sampleRate
    const noise = 2 * Math.random() - 1
    low += (noise - low) * 0.45
    const air = low - last // no rumble in it
    last += (low - last) * 0.12
    wave[i] = 0.9 * Math.sin(2 * Math.PI * 170 * t) * Math.exp(-40 * t) + air * (0.7 * Math.exp(-1.6 * t) + 0.35) * Math.min(1, 20 * t) * Math.min(1, (9 - t) / 5) * (1 + 0.12 * Math.sin(31 * t) * Math.sin(13 * t))
  }
  return buffer
}

/** A shot of a rifle: a crack, the blast under it, and its echo. There is no recording of one. */
function report(context: AudioContext, { crack, thump, low, echo }: { crack: number; thump: number; low: number; echo: number }) {
  const { sampleRate } = context
  const long = 0.5 + 4 * echo
  const buffer = context.createBuffer(1, long * sampleRate, sampleRate)
  const wave = buffer.getChannelData(0)
  let [soft, far, turn] = [0, 0, 0]
  for (let i = 0; i < wave.length; i++) {
    const t = i / sampleRate
    const noise = 2 * Math.random() - 1
    soft += (noise - soft) * (0.06 + 0.5 * Math.exp(-60 * t))
    far += (noise - far) * 0.05
    turn += (2 * Math.PI * (low + 160 * Math.exp(-55 * t))) / sampleRate
    const back = echo * far * 5 * (Math.exp(-((t - 0.16) ** 2) * 160) + 0.6 * Math.exp(-((t - 0.36) ** 2) * 60) + 0.5 * Math.exp(-3 * t))
    wave[i] = 0.85 * Math.tanh(crack * noise * Math.exp(-150 * t) + 4.5 * soft * Math.exp(-17 * t) + thump * Math.sin(turn) * Math.exp(-20 * t) + back) * Math.min(1, (long - t) * 8)
  }
  return buffer
}

/** A dressing torn from its wrapping, in two pulls. There is no recording of one. */
function tear(context: AudioContext) {
  const { sampleRate } = context
  const buffer = context.createBuffer(1, 0.75 * sampleRate, sampleRate)
  const wave = buffer.getChannelData(0)
  let low = 0
  let grain = 0
  for (let i = 0; i < wave.length; i++) {
    const t = i / sampleRate
    const noise = 2 * Math.random() - 1
    low += (noise - low) * 0.35
    if (Math.random() < 260 / sampleRate) grain = 0.4 + 0.6 * Math.random() // threads that snap one by one
    grain *= 1 - 220 / sampleRate
    const pull = (from: number, long: number) => (t > from && t < from + long ? Math.sin((Math.PI * (t - from)) / long) : 0)
    wave[i] = (noise - low) * (0.12 + grain) * (0.7 * pull(0, 0.28) + pull(0.36, 0.38))
  }
  return buffer
}

const NAMES = ['jump-landing', 'pistol-reload', 'pistol-shot', 'running', 'walk', 'water-step'] as const
type Sound = (typeof NAMES)[number]

const context = new AudioContext()
const boom = rumble(context)
const leak = hiss(context)
const dressing = tear(context)
const shots = {
  us: report(context, { crack: 3, thump: 1.4, low: 75, echo: 0.12 }),
  ru: report(context, { crack: 2.2, thump: 2.6, low: 52, echo: 0.16 }),
  sniper: report(context, { crack: 3.4, thump: 3.4, low: 40, echo: 0.42 }),
  'ru-bullpup': report(context, { crack: 2.5, thump: 1.9, low: 62, echo: 0.14 }),
  'at-bullpup': report(context, { crack: 3.2, thump: 1.6, low: 80, echo: 0.1 }),
  'ru-sniper': report(context, { crack: 2.9, thump: 3.2, low: 46, echo: 0.36 }),
  'uk-sniper': report(context, { crack: 3.6, thump: 4.2, low: 33, echo: 0.55 }),
}
/** All sounds go through here. It goes dull after a flash grenade. */
const ears = context.createBiquadFilter()
ears.type = 'lowpass'
ears.frequency.value = 20000
ears.connect(context.destination)
const buffers = new Map<Sound, AudioBuffer>()
for (const name of NAMES) {
  fetch(asset(`sfx/${name}.mp3`))
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((data) => context.decodeAudioData(data))
    .then((buffer) => buffers.set(name, buffer))
    .catch((error) => console.warn(`Sound ${name} is not available:`, error))
}

/** Browsers keep audio off until the first click. */
export const unlockAudio = () => context.resume()

function play(name: Sound, volume: number, offset: number, duration?: number, side = 0) {
  const buffer = buffers.get(name)
  if (!buffer) return
  const source = context.createBufferSource()
  source.buffer = buffer
  const gain = context.createGain()
  gain.gain.value = volume
  source.connect(gain).connect(new StereoPannerNode(context, { pan: side })).connect(ears)
  source.start(0, offset, duration)
}

// Single footsteps inside the recordings: [start in seconds, peak level]. Playing them one at a
// time keeps the sound on the frame where the foot lands, whatever the speed.
const STEPS = {
  running: { length: 0.24, at: [[0.27, 0.47], [0.84, 0.48], [1.7, 0.59], [2.26, 0.72], [3.06, 0.66], [4.16, 0.6], [4.45, 0.59], [5.01, 0.93]] },
  walk: { length: 0.36, at: [[1.82, 0.5], [2.78, 0.33], [4.68, 0.65], [8.65, 0.47]] },
  'water-step': { length: 0.4, at: [[0.044, 0.67], [0.578, 0.86], [1.022, 0.57], [1.55, 0.35], [2.055, 0.43], [2.54, 0.44], [3.022, 0.66]] },
}
let step = 0

export const sfx = {
  /** Late and dull from far away. */
  explosion(distance: number) {
    const source = context.createBufferSource()
    source.buffer = boom
    source.playbackRate.value = 0.9 + 0.2 * Math.random()
    const air = context.createBiquadFilter()
    air.type = 'lowpass'
    air.frequency.value = 300 + 14000 / (1 + distance / 8)
    const gain = context.createGain()
    gain.gain.value = 1.1 / (1 + distance / 14)
    source.connect(air).connect(gain).connect(ears)
    source.start(context.currentTime + distance / 343)
  },
  smoke(distance: number) {
    const source = context.createBufferSource()
    source.buffer = leak
    const gain = context.createGain()
    gain.gain.value = 0.5 / (1 + (distance / 5) ** 2)
    source.connect(gain).connect(ears)
    source.start(context.currentTime + distance / 343)
  },
  /** `side` runs from -1, left, to 1, right. */
  step(kind: keyof typeof STEPS, volume: number, side = 0) {
    const { length, at } = STEPS[kind]
    const [start, peak] = at[step++ % at.length]
    play(kind, volume / peak, start, length, side)
  },
  // Offsets skip the silence at the start of each file.
  land: () => play('jump-landing', 0.7, 0.07),
  shot(gun: GunKind, loudness: number) {
    if (gun === 'pistol') return play('pistol-shot', 0.6 * loudness, 0.14)
    const source = context.createBufferSource()
    source.buffer = shots[gun]
    source.playbackRate.value = 0.97 + 0.06 * Math.random()
    const gain = context.createGain()
    gain.gain.value = 0.55 * loudness
    source.connect(gain).connect(ears)
    source.start()
  },
  /** A flash grenade: the same thunder, short and bright. */
  bang(distance: number) {
    const source = context.createBufferSource()
    source.buffer = shots.sniper
    source.playbackRate.value = 1.25
    const gain = context.createGain()
    gain.gain.value = 1.5 / (1 + distance / 12)
    source.connect(gain).connect(ears)
    source.start(context.currentTime + distance / 343)
  },
  /** Ears that ring, and hear little else, for some seconds. */
  ring(seconds: number) {
    const now = context.currentTime
    ears.frequency.cancelScheduledValues(now)
    ears.frequency.setValueAtTime(350, now)
    ears.frequency.setValueAtTime(350, now + seconds * 0.4)
    ears.frequency.exponentialRampToValueAtTime(20000, now + seconds)
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.03)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds)
    gain.connect(context.destination)
    for (const pitch of [3150, 4270]) {
      const tone = context.createOscillator()
      tone.frequency.value = pitch
      tone.connect(gain)
      tone.start(now)
      tone.stop(now + seconds)
    }
  },
  bandage() {
    const source = context.createBufferSource()
    source.buffer = dressing
    const gain = context.createGain()
    gain.gain.value = 0.5
    source.connect(gain).connect(ears)
    source.start()
  },
  // The reload recording holds two clicks: magazine out, then magazine in.
  magazineOut: () => play('pistol-reload', 1.2, 0.1, 0.17),
  magazineIn: () => play('pistol-reload', 1.2, 0.27),
  boltOpen: () => play('pistol-reload', 1.5, 0.1, 0.17),
  boltClose: () => play('pistol-reload', 1.5, 0.27),
}
