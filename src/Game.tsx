import { useFrame, useLoader, useThree } from '@react-three/fiber'
import { type RefObject, use, useEffect, useMemo, useRef } from 'react'
import { type DirectionalLight, Group, InstancedMesh, MathUtils, Mesh, MeshBasicMaterial, type Object3D, type PerspectiveCamera, PlaneGeometry, type PointLight, Quaternion, Ray, Raycaster, SkinnedMesh, Sprite, SpriteMaterial, Texture, Vector2, Vector3 } from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { ammoBox } from './ammo-box.ts'
import { Arena, greyMap, type Impact, physicsReady } from './arena.ts'
import { asset, ModelLoader } from './assets.ts'
import { sfx } from './audio.ts'
import { type Hit, hitBody } from './body.ts'
import { Bot, SKILLS, type World } from './bot.ts'
import { Debris } from './debris.ts'
import { Effects } from './effects.ts'
import { Explosions } from './explosion.ts'
import { type Dropped, Fighter } from './fighter.ts'
import { type Flag, REACH, placeFlags, pull } from './flags.ts'
import { CROUCH, RUN, WALK } from './locomotion.ts'
import { Minimap } from './minimap.ts'
import { type Character, type Entrant, type Settings, type Standing, another, decided, rank } from './match.ts'
import { leaves } from './pause.ts'
import { type Cloud, Smoke } from './smoke.ts'
import { Flagpoles, graffiti, picture } from './scenery.ts'
import { Teleports } from './teleport.ts'
import { AMMO, type AmmoKind, FLASH, GRENADE, GUNS, GUN_KINDS, type GrenadeKind, type GunKind, SMOKE, blastDamage, flashSeconds, lob, speedWith } from './weapons.ts'
import { catchWind, passWind } from './wind.ts'

export const MODELS = ['9mm-pistol', 'hand-grenade', 'smoke-grenade', 'flash-grenade', ...GUN_KINDS.slice(1).map((kind) => `${kind}-rifle`)].map((name) => asset(`models/${name}.glb`))
const VIEW = 60 // degrees
const ARRIVING = { wide: 38, seconds: 0.7 } // how many degrees wider one sees on coming back, and for how long
const SIGN_RANGE = 15 // metres from which the name of a thing on the ground can be read
const ELBOW_ROOM = 0.6 // closest two characters can get
const SENSITIVITY = 0.0022
const HEARD = 25 // metres from which the steps of others can be heard
const DROP_EVERY = 60 // seconds
const MAX_CRATES = 12
const MAX_GUNS = 16 // that lie around
const COUNTDOWN = 3 // seconds
const ENDING = 3 // seconds
const LOG_LINES = 200 // the event log forgets older ones
const ARM_LENGTH = 1.8 // how close one must be to pick something up
const UP = new Vector3(0, 1, 0)
const SUN = new Vector3(6, 12, 5).multiplyScalar(2)
const GAME_KEYS = new Set(['Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyV', 'KeyE', 'KeyH', 'KeyG', 'KeyT', 'KeyF', 'KeyB', 'KeyQ', 'KeyC', ...Array.from({ length: 10 }, (_, i) => `Digit${i}`), 'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight'])

const THROWS: Record<string, GrenadeKind> = { KeyG: 'hand', KeyT: 'smoke', KeyF: 'flash' }
type Good = { ammo: AmmoKind } | { grenade: GrenadeKind } | { gun: GunKind } | { medkits: number }
/** The shop: the number keys choose a shelf, and then what is on it, in this order. `picture` stands for the shelf. */
export const SHELVES: { name: string; picture: string; goods: Good[] }[] = [
  { name: 'Ammo & Kit', picture: 'rifle-ammo', goods: [{ ammo: 'pistol' }, { ammo: 'rifle' }, { ammo: 'sniper' }, { medkits: 1 }] },
  { name: 'Grenades', picture: 'hand-grenade', goods: [{ grenade: 'hand' }, { grenade: 'smoke' }, { grenade: 'flash' }] },
  { name: 'Rifles', picture: 'us-rifle', goods: [{ gun: 'us' }, { gun: 'ru' }, { gun: 'ru-bullpup' }, { gun: 'at-bullpup' }] },
  { name: 'Snipers', picture: 'sniper-rifle', goods: [{ gun: 'sniper' }, { gun: 'ru-sniper' }, { gun: 'uk-sniper' }] },
]
const buy = (you: Fighter, good: Good) => ('ammo' in good ? you.buyAmmo(good.ammo) : 'gun' in good ? you.buyGun(good.gun) : 'medkits' in good ? you.buyMedkit() : you.buyGrenade(good.grenade))

/** A line of the event log: plain words, and words in the colour of a side. */
export interface Line {
  id: number
  words: { text: string; side?: Character }[]
}

/** What the screen shows about the match, refreshed a few times per second. */
export interface View {
  /** Whole seconds until the match starts, 0 while it runs. */
  countdown: number
  secondsLeft: number
  you: Standing
  /** The guns one has, the rounds in and for each. */
  guns: { kind: GunKind; magazine: number; reserve: number }[]
  /** The one in the hands. */
  gun: GunKind
  /** Shots per click. */
  shots: number
  /** How many more rounds of each kind fit. */
  room: Record<AmmoKind, number>
  grenades: Record<GrenadeKind, number>
  medkits: number
  scoped: boolean
  standings: Standing[]
  log: Line[]
  flags: Pick<Flag, 'letter' | 'owner' | 'hold'>[]
  /** The flag one stands at, and whether an enemy does too. */
  atFlag?: { letter: string; contested: boolean }
  /** What lies within reach. */
  canPick?: string
  shop: boolean
  /** The shelf of `SHELVES` one looks at, before that all of them. */
  shelf?: number
  /** Whose view one has while dead. */
  watching?: Pick<Standing, 'name' | 'character'>
  /** The ranking table is open. */
  board: boolean
  /** An enemy in range is under the crosshair. */
  onTarget: boolean
  /** The last seconds, in slow motion. */
  ending: boolean
  over: boolean
}

interface GameProps {
  settings: Settings
  /** Everyone in the match, the player first. */
  entrants: Entrant[]
  map: Object3D
  hud: RefObject<HTMLPreElement | null>
  minimap: RefObject<HTMLCanvasElement | null>
  /** Covers the view after a flash grenade. */
  glare: RefObject<HTMLCanvasElement | null>
  onView: (view: View) => void
}

/** Bullet marks as wide as the bullet: black in the middle, fading through grey to white. */
class Marks {
  readonly group = new Group()
  private next = 0
  private geometry = new PlaneGeometry(1, 1)
  private material = new MeshBasicMaterial({
    map: picture(64, 64, (ctx) => {
      const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
      for (const [at, color] of [[0, '#000'], [0.3, '#1c1c1c'], [0.55, '#666'], [0.75, '#a8a8a8b0'], [1, '#e8e8e800']] as const) fade.addColorStop(at, color)
      ctx.fillStyle = fade
      ctx.fillRect(0, 0, 64, 64)
    }),
    transparent: true,
    toneMapped: false,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
  })

  add({ point, normal, loose }: Impact, width: number) {
    let mark = this.group.children[this.next]
    if (!mark) this.group.add((mark = new Mesh(this.geometry, this.material)))
    this.next = (this.next + 1) % 150
    mark.visible = true
    mark.userData.loose = loose
    mark.position.copy(point).addScaledVector(normal, 0.001)
    mark.scale.setScalar(width)
    mark.lookAt(mark.position.clone().add(normal))
  }

  /** The marks on things that fly away go with them. */
  clear(at: Vector3) {
    for (const mark of this.group.children) if (mark.userData.loose && mark.position.distanceTo(at) < GRENADE.outer + 5) mark.visible = false
  }
}

/** Small spaced capitals on a thin line, after the item names in Syphon Filter. */
function sign(text: string, color: string) {
  const sign = picture(512, 256, () => {})
  const canvas = sign.image as HTMLCanvasElement
  const draw = () => {
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, 512, 256)
    ctx.font = '600 66px "Barlow Condensed", sans-serif'
    ctx.letterSpacing = '10px'
    ctx.textAlign = 'center'
    ctx.shadowColor = '#000'
    ctx.shadowBlur = 8
    ctx.fillStyle = color
    ctx.fillText(text, 261, 150)
    ctx.fillRect(254.5, 172, 3, 84)
    sign.needsUpdate = true
  }
  draw()
  void document.fonts.load('600 66px "Barlow Condensed"').then(draw)
  return new SpriteMaterial({ map: sign, toneMapped: false, sizeAttenuation: false, depthTest: false, transparent: true })
}

const SIGNS: Record<AmmoKind, [text: string, color: string]> = { pistol: ['AMMO', '#a6ff8f'], rifle: ['RIFLE AMMO', '#8fd0ff'], sniper: ['SNIPER AMMO', '#ffb08f'] }

/** Something to pick up: a box of ammo, or a gun with the rounds that came with it. */
export interface Find {
  at: Vector3
  ammo?: AmmoKind
  gun?: Dropped
}

/** All that can be picked up, with names that show through walls. */
class Finds {
  readonly group = new Group()
  readonly list: (Find & { color: string; shown: Group; body?: ReturnType<Arena['toss']>; age: number })[] = []
  private boxes = Object.fromEntries(Object.keys(AMMO).map((kind) => [kind, ammoBox(kind as AmmoKind)])) as Record<AmmoKind, Group>
  private signs = new Map<string, SpriteMaterial>()

  private show(find: Find, thing: Object3D, text: string, color = '#ece5d8'): (typeof this.list)[number] {
    if (!this.signs.has(text)) this.signs.set(text, sign(text, color))
    const marker = new Sprite(this.signs.get(text))
    marker.position.y = find.gun ? 0.2 : 0.55
    marker.center.set(0.5, 0) // stands on it
    marker.renderOrder = 10
    const shown = new Group().add(thing, marker)
    shown.position.copy(find.at)
    this.group.add(shown)
    const entry = { ...find, color, shown, age: 0 }
    this.list.push(entry)
    return entry
  }

  addAmmo(at: Vector3, ammo: AmmoKind) {
    const box = this.boxes[ammo].clone() // shares its shape and paint
    box.rotation.y = Math.random() * 2 * Math.PI
    this.show({ at, ammo }, box, ...SIGNS[ammo])
  }

  /** A gun that falls out of someone's hands. */
  drop(gun: Dropped, thing: Object3D, body: ReturnType<Arena['toss']>) {
    const guns = this.list.filter((f) => f.gun)
    const entry = this.show({ at: new Vector3().copy(body.translation() as Vector3), gun }, thing, GUNS[gun.kind].name.toUpperCase())
    entry.body = body
    return guns.length >= MAX_GUNS ? guns[0] : undefined
  }

  /** The names keep their size on the screen, also through the scope, and only show close by. */
  label(camera: PerspectiveCamera) {
    const size = 0.155 * Math.tan(MathUtils.degToRad(camera.fov / 2))
    for (const { at, shown } of this.list) {
      const marker = shown.children[1]
      marker.visible = at.distanceTo(camera.position) < SIGN_RANGE
      marker.scale.set(size, size / 2, 1)
    }
  }

  /** Guns lie still after a while, and then cost nothing. */
  update(dt: number, arena: Arena) {
    for (const find of this.list) {
      const { body, shown } = find
      if (!body) continue
      find.age += dt
      find.at.copy(body.translation() as Vector3)
      shown.position.copy(find.at)
      shown.children[0].quaternion.copy(body.rotation() as Quaternion)
      if (find.age < 5 && !body.isSleeping()) continue
      arena.remove(body)
      find.body = undefined
    }
  }

  remove(find: Find, arena: Arena) {
    const i = this.list.findIndex((f) => f.at === find.at)
    const [{ shown, body }] = this.list.splice(i, 1)
    if (body) arena.remove(body)
    this.group.remove(shown)
  }

  /** The closest within reach that this fighter has a use for. */
  near(fighter: Fighter) {
    const far = (f: Find) => f.at.distanceTo(fighter.position)
    return this.list.filter((f) => far(f) < ARM_LENGTH && fighter.wants(f)).sort((a, b) => far(a) - far(b))[0]
  }
}

/** Frees what the graphics card holds for an object. It is uploaded again if the object is shown again. */
function release(root: Object3D) {
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    o.geometry.dispose()
    if (o instanceof SkinnedMesh) o.skeleton.dispose()
    if (o instanceof InstancedMesh) o.dispose()
    for (const value of Object.values(o.material)) if (value instanceof Texture) value.dispose()
    o.material.dispose()
    o.customDepthMaterial?.dispose()
  })
}

export function TrainingGame(props: Omit<GameProps, 'map'>) {
  return <Game {...props} map={useMemo(greyMap, [])} />
}

export function MapGame(props: Omit<GameProps, 'map'>) {
  const url = asset(`maps/${props.settings.map}.glb`)
  const { scene } = useLoader(ModelLoader, url)
  useMemo(() => {
    // The graphics card has its own copy, so the decoded pictures can go.
    scene.traverse((o) => {
      if (!(o instanceof Mesh)) return
      for (const texture of Object.values(o.material)) if (texture instanceof Texture) texture.onUpdate = () => texture.source.data.close?.()
    })
    catchWind(scene)
  }, [scene])
  useEffect(() => () => useLoader.clear(ModelLoader, url), [url])
  return <Game {...props} map={scene} />
}

function Game({ settings, entrants, map, hud, minimap, glare, onView }: GameProps) {
  use(physicsReady)
  const models = useLoader(ModelLoader, MODELS)
  const [guns, grenades] = useMemo(() => {
    const [pistol, hand, smoke, flash, ...rest] = models
    return [Object.fromEntries(GUN_KINDS.map((kind, i) => [kind, i ? rest[i - 1] : pistol])) as unknown as Record<GunKind, GLTF>, { hand, smoke, flash }]
  }, [models])
  // Only the characters that take part are loaded, and they go after the match.
  const looks = useMemo(() => [...new Set(entrants.map((who) => who.look))], [entrants])
  const urls = useMemo(() => looks.map((look) => asset(`models/${look}.glb`)), [looks])
  const bodies = useLoader(ModelLoader, urls)
  useEffect(() => () => useLoader.clear(ModelLoader, urls), [urls])
  const { camera, gl, scene } = useThree()
  const flash = useRef<PointLight>(null)
  const sun = useRef<DirectionalLight>(null)
  const training = settings.minutes === Infinity

  const game = useMemo(() => {
    const arena = new Arena(map)
    const rules = { respawns: settings.match !== 'deathmatch', respawn: settings.respawn, unlimited: training }
    const fighters = entrants.map((who) => new Fighter(who, bodies[looks.indexOf(who.look)], guns, grenades, arena, rules))
    /** In team mode everyone enters in the area of their own team, elsewhere anywhere. */
    const area = (fighter: Fighter) => (settings.mode === 'team' ? arena.starts[fighter.team] : undefined)
    const placed: Vector3[] = []
    for (const fighter of fighters) {
      const start = area(fighter)
      fighter.enter(arena.spawn(placed, start ? 2 : 30, start))
      placed.push(fighter.position)
    }
    const [you, ...others] = fighters
    you.rig.leftHanded = settings.arm === 'left'
    if (training) {
      you.guns = [...GUN_KINDS]
      you.medkits = Infinity
      you.enter(you.position) // loads them
    }
    const flags = settings.match === 'flags' ? placeFlags(arena.starts, ({ x, z }) => arena.nav.nearest({ x, z, y: 0 })) : [] // y: 0 keeps them off the roofs
    return {
      arena,
      area,
      fighters,
      you,
      flags,
      /** The character of each team, in team mode. */
      teams: [you.character, others.at(-1)!.character],
      log: [] as Line[],
      lines: 0,
      bots: others.map((fighter) => ({ fighter, bot: new Bot(fighter, SKILLS[fighter.team === you.team && !SKILLS[settings.difficulty].smart ? 'medium' : settings.difficulty]) })),
      keys: new Set<string>(),
      firstPerson: false,
      trigger: false,
      /** The step of the scope, 0 without it. */
      scoped: 0,
      breath: 0,
      /** The aim after shots: how far it is off, and how fast that changes, up and to the side. */
      kick: { up: 0, side: 0, upSpeed: 0, sideSpeed: 0 },
      /** Seconds that the last flash grenade blinded the player. */
      dazzled: 1,
      flash: 0,
      shooter: you,
      countdown: training ? 0 : COUNTDOWN,
      secondsLeft: settings.minutes * 60,
      nextDrop: DROP_EVERY,
      drops: 0,
      nextView: 0,
      /** Grenades in the air or on the ground. `last` is the seconds of a hand grenade's jump, or those a smoke grenade has been lying still. */
      grenades: [] as { by: Fighter; kind: GrenadeKind; body: ReturnType<Arena['toss']>; mesh: Object3D; at: Vector3; fuse: number; last: number; cloud?: Cloud }[],
      smoke: new Smoke(arena),
      onMinimap: fighters,
      /** Seconds left of the slow motion that closes the match. */
      ending: ENDING,
      /** Whose view the player has while dead. */
      watched: undefined as Fighter | undefined,
      /** Seconds left of the wide view on coming back. */
      arriving: 0,
      shop: false,
      shelf: undefined as number | undefined,
      board: false,
      over: false,
    }
  }, [settings, entrants, map, looks, bodies, guns, grenades, training])
  useEffect(
    () => () => {
      game.arena.free()
      // The models stay loaded for the next match, and would keep this match's renderer alive with them.
      for (const root of [map, game.arena.group, game.smoke.group, ...game.fighters.map((f) => f.rig.root)]) release(root)
    },
    [game, map],
  )

  const overview = useMemo(() => new Minimap(map), [map])
  const effects = useMemo(() => new Effects(), [])
  const teleports = useMemo(() => new Teleports(), [])
  const marks = useMemo(() => new Marks(), [])
  const explosions = useMemo(() => new Explosions(), [])
  const finds = useMemo(() => new Finds(), [game])
  const debris = useMemo(() => new Debris(game.arena), [game])

  const flagpoles = useMemo(() => new Flagpoles(game.flags, game.arena, map), [game, map])
  const walls = useMemo(() => new Group(), [game])
  const thrown = useMemo(() => new Group(), [game])
  useEffect(() => {
    if (settings.mode === 'team') game.arena.starts.forEach((start, team) => void graffiti(game.arena, start, game.teams[team]).then((paint) => paint && walls.add(paint)))
  }, [settings, game, walls])

  const say = (...words: Line['words']) => {
    game.log = [...game.log, { id: game.lines++, words }].slice(-LOG_LINES)
  }
  const named = ({ name, character }: Fighter, more = '') => ({ text: name + more, side: character })

  const pickUp = (fighter: Fighter) => {
    const find = finds.near(fighter)
    if (!find) return
    finds.remove(find, game.arena)
    if (find.ammo) fighter.addAmmo(find.ammo)
    if (find.gun) fighter.take(find.gun)
  }

  /** An empty cartridge flies out, if anyone can see it. */
  const eject = (shooter: Fighter) => {
    if (camera.position.distanceTo(shooter.position) > 15) return
    const { at, way } = shooter.rig.ejection()
    debris.shell(shooter.gun, at, way.multiplyScalar(MathUtils.randFloat(1.8, 2.8)).add(new Vector3(0, 0.6, 0)))
  }
  useEffect(() => {
    for (const { fighter } of game.bots) fighter.rig.onEvent = (event) => event === 'boltOpen' && eject(fighter)
  })

  /** What a death brings: a line in the log, and the guns on the ground. */
  const fell = (fighter: Fighter, by: Fighter, how: string) => {
    say(named(by), { text: ' killed ' }, fighter === by ? { text: by === game.you ? 'yourself' : 'themselves' } : named(fighter), { text: ` with a ${how}` })
    if (settings.match !== 'deathmatch') say(named(fighter, ` respawning in ${fighter.respawnIn} seconds`))
    const { rig } = fighter
    const [at, turn] = [rig.weapon.getWorldPosition(new Vector3()), rig.weapon.getWorldQuaternion(new Quaternion())]
    const chest = rig.bone('Spine2').getWorldPosition(new Vector3())
    for (const gun of fighter.dropGuns()) {
      const thing = guns[gun.kind].scene.clone()
      const from = game.arena.open(chest, at) ? at : chest
      const body = game.arena.toss(from, new Vector3(MathUtils.randFloatSpread(1.5), 1, MathUtils.randFloatSpread(1.5)), 'gun')
      body.setRotation(turn, true)
      body.setAngvel({ x: MathUtils.randFloatSpread(4), y: MathUtils.randFloatSpread(4), z: MathUtils.randFloatSpread(6) }, true)
      const old = finds.drop(gun, thing, body)
      if (old) finds.remove(old, game.arena)
    }
  }

  useEffect(() => {
    const g = game
    const canvas = gl.domElement
    const locked = () => document.pointerLockElement === canvas
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Escape') document.exitPointerLock() // for browsers that leave it to the page
      if (!locked() || !GAME_KEYS.has(e.code)) return
      e.preventDefault() // Ctrl+S, Ctrl+D and friends while crouching
      g.keys.add(e.code)
      if (e.repeat) return
      if (e.code === 'Space' && g.you.life.dead) {
        g.watched = another(g.fighters, g.watched)
        g.nextView = 0
      }
      if (e.code === 'KeyV') g.firstPerson = !g.firstPerson
      if (e.code === 'KeyH' && !training) {
        g.shop = !g.shop
        g.shelf = undefined
        g.nextView = 0
      }
      if (e.code === 'Tab') {
        g.board = !g.board
        g.nextView = 0
      }
      const digit = e.code.startsWith('Digit') ? Number(e.code.at(-1)) - 1 : -1
      if (g.shop && g.shelf === undefined) {
        if (SHELVES[digit]) g.shelf = digit
        g.nextView = 0
      } else if (g.shop ? SHELVES[g.shelf!].goods[digit] && buy(g.you, SHELVES[g.shelf!].goods[digit]) : GUN_KINDS[digit] && g.you.equip(GUN_KINDS[digit])) {
        sfx.magazineIn()
        g.scoped = 0
        g.nextView = 0
      }
      if (g.you.life.dead || g.countdown > 0) return
      if (THROWS[e.code] && g.you.readyGrenade(THROWS[e.code])) {
        sfx.magazineOut() // the pin
        g.scoped = 0
      }
      if (e.code === 'KeyR') g.you.reload()
      if (e.code === 'KeyQ' && g.you.useMedkit()) {
        sfx.bandage()
        g.nextView = 0
      }
      if (e.code === 'KeyB' && g.you.weapon.modes.length > 1) {
        g.you.mode = (g.you.mode + 1) % g.you.weapon.modes.length
        sfx.magazineOut()
        g.nextView = 0
      }
      if (e.code === 'KeyE') pickUp(g.you)
      if (e.code === 'Space') g.you.rig.jump(g.you.velocity.length() > 0.5)
    }
    const up = (e: KeyboardEvent) => {
      g.keys.delete(e.code)
      // Paused with a grenade in the hand it stays there, until the key is pressed and let go again.
      if (locked() && THROWS[e.code] && THROWS[e.code] === g.you.inHand) g.you.throwGrenade()
    }
    const move = (e: MouseEvent) => {
      if (!locked() || g.you.life.dead) return
      const speed = (SENSITIVITY * (camera as PerspectiveCamera).fov) / VIEW // slower through the scope
      g.you.yaw -= e.movementX * speed
      g.you.pitch = MathUtils.clamp(g.you.pitch - e.movementY * speed, -1.1, 1.1)
    }
    const press = (e: MouseEvent) => {
      if (!locked()) return
      if (leaves(e)) document.exitPointerLock()
      else if (e.button === 0) g.trigger = true
      else if (e.button === 2 && g.you.weapon.zoom.length && !g.you.rig.busy && !g.you.life.dead) {
        g.scoped = (g.scoped + 1) % (g.you.weapon.zoom.length + 1)
        g.nextView = 0
      }
    }
    const loosen = () => g.you.releaseTrigger()
    const menu = (e: Event) => e.preventDefault()
    const release = () => {
      if (locked()) return
      g.keys.clear()
      g.you.releaseTrigger()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', release)
    document.addEventListener('pointerlockchange', release)
    document.addEventListener('mousemove', move)
    document.addEventListener('mousedown', press)
    document.addEventListener('mouseup', loosen)
    document.addEventListener('contextmenu', menu)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', release)
      document.removeEventListener('pointerlockchange', release)
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mousedown', press)
      document.removeEventListener('mouseup', loosen)
      document.removeEventListener('contextmenu', menu)
    }
  }, [game, gl, camera, finds])

  /** The first enemy in the line of fire and in range, and the wall or ground behind. */
  const aimedAt = (shooter: Fighter, origin: Vector3, direction: Vector3) => {
    const wall = game.arena.impact(origin, direction)
    let best: { fighter: Fighter; hit: Hit; along: number } | undefined
    for (const fighter of game.fighters) {
      if (fighter === shooter || fighter.team === shooter.team) continue // bullets pass teammates
      const to = fighter.position.clone().setY(fighter.position.y + 1).sub(origin)
      if (to.lengthSq() - to.dot(direction) ** 2 > 4) continue // not even close
      const hit = hitBody(fighter.rig.bone, new Ray(origin, direction))
      if (!hit || hit.point.distanceTo(shooter.rig.eye) > shooter.weapon.range) continue
      const along = hit.point.clone().sub(origin).dot(direction)
      // The third-person camera stands behind the player, so ignore a target behind the gun.
      if (hit.point.clone().sub(shooter.position).dot(direction) < 0 || along > (wall?.distance ?? Infinity)) continue
      if (!best || along < best.along) best = { fighter, hit, along }
    }
    return { best, wall }
  }

  const shoot = (shooter: Fighter, origin: Vector3, direction: Vector3) => {
    const { gun, weapon } = shooter
    game.flash = 0.05
    game.shooter = shooter
    const away = camera.position.distanceTo(shooter.position)
    sfx.shot(gun, shooter === game.you ? 1 : 1 / (1 + away / (gun === 'pistol' ? 6 : 12)))
    const muzzle = shooter.rig.muzzle.getWorldPosition(new Vector3())
    if (away < 40) effects.smoke(muzzle, direction)
    if (gun !== 'pistol') effects.muzzle(muzzle, direction, weapon.ammo === 'sniper' ? 1.7 : 1)
    if (weapon.ammo !== 'sniper') eject(shooter) // those keep it until the bolt opens
    if (shooter === game.you) {
      const [up, side] = weapon.kick
      game.kick.upSpeed += up
      game.kick.sideSpeed += MathUtils.randFloatSpread(2 * side)
    }

    const line = new Ray(origin, direction)
    for (const { fighter, bot } of game.bots) if (fighter.team !== shooter.team && line.distanceToPoint(fighter.rig.eye) < 1.5) bot.dodge()

    const { best, wall } = aimedAt(shooter, origin, direction)
    if (gun !== 'pistol') effects.trace(game.scoped && shooter === game.you ? muzzle.addScaledVector(direction, 8) : muzzle, best?.hit.point ?? wall?.point ?? origin.clone().addScaledVector(direction, 150), 0.006)
    if (best) {
      effects.blood(best.hit.point)
      if (best.hit.part.zone === 'head' && best.fighter.health > 0) shooter.headshots++
      if (best.fighter.hit(best.hit, direction, weapon)) {
        shooter.score++
        fell(best.fighter, shooter, `${weapon.name}${best.hit.part.zone === 'head' ? ', headshot' : ''}`)
      }
      game.bots.find((b) => b.fighter === best.fighter)?.bot.stagger()
    } else if (wall) {
      const { bullet } = weapon
      const mark = game.arena.settleMark(wall, bullet / 2)
      if (mark) marks.add(mark, bullet)
      if (wall.point.distanceTo(camera.position) < 40) effects.sparks(wall.point, wall.normal)
    }
  }

  /** The throw of whoever has a grenade in the hand and lets go of it, on purpose or dying. */
  const letGo = (by: Fighter) => {
    const { arena, you } = game
    const hand = by.rig.grenade.getWorldPosition(new Vector3())
    const from = arena.open(by.rig.eye, hand) ? hand : by.rig.eye.clone()
    const velocity = new Vector3()
    if (!by.life.dead) {
      if (by === you) velocity.copy(by.aim).setY(by.aim.y + 0.18).setLength(GRENADE.speed)
      else velocity.copy(lob(from, by.throwAt!))
    }
    const mesh = by.rig.grenade.clone()
    mesh.visible = true
    thrown.add(mesh)
    const kind = by.inHand!
    game.grenades.push({ by, kind, body: arena.toss(from, velocity, kind), mesh, at: from, fuse: { hand: GRENADE, smoke: SMOKE, flash: FLASH }[kind].fuse, last: kind === 'hand' ? GRENADE.hop.time : 0 })
    by.inHand = undefined
  }

  const explode = (by: Fighter, at: Vector3) => {
    const { arena, fighters, bots } = game
    const floor = arena.ground(at)
    at.y = Math.max(at.y, floor + 0.3)
    explosions.add(at, floor, camera.position)
    sfx.explosion(at.distanceTo(camera.position))
    marks.clear(at)
    for (const fighter of fighters) {
      if (fighter.life.dead || (fighter.team === by.team && fighter !== by)) continue
      const chest = fighter.rig.bone('Spine2').getWorldPosition(new Vector3())
      const damage = blastDamage(chest.distanceTo(at))
      if (!damage) continue
      // Behind something up to the chest or up to the head it is half, behind a wall nothing.
      const open = [chest, fighter.rig.eye].filter((point) => arena.reaches(at, point)).length
      if (!open) continue
      const killed = fighter.hurt(Math.round((damage * open) / 2), chest.clone().sub(at).setY(0).normalize())
      bots.find((b) => b.fighter === fighter)?.bot.stagger()
      if (!killed) continue
      if (fighter !== by) by.score++
      fell(fighter, by, 'hand grenade')
    }
    arena.blast(at)
  }

  /** A flash grenade goes off: whoever looks at it from close by sees nothing for a while, friend or foe. */
  const dazzle = (at: Vector3) => {
    const { arena, fighters, you } = game
    at.y = Math.max(at.y, arena.ground(at) + 0.15)
    explosions.dazzle(at, camera.position, arena.reaches(at, camera.position))
    debris.burst(at)
    sfx.bang(at.distanceTo(camera.position))
    for (let i = 0; i < 4; i++) effects.smoke(at, new Vector3().randomDirection())
    for (const fighter of fighters) {
      if (fighter.life.dead) continue
      const eye = fighter === you ? camera.position : fighter.rig.eye
      const distance = eye.distanceTo(at)
      const hidden = !arena.reaches(at, eye)
      const seconds = hidden ? 0 : flashSeconds(distance, fighter.aim.dot(at.clone().sub(eye).normalize()))
      fighter.blind = Math.max(fighter.blind, seconds)
      if (fighter !== you) continue
      if (seconds > 0 && glare.current) {
        game.dazzled = you.blind
        // What one saw last stays before the eyes, pale and washed out.
        gl.render(scene, camera)
        const { width, height } = glare.current
        const ctx = glare.current.getContext('2d')!
        ctx.globalAlpha = 1
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, width, height)
        ctx.globalAlpha = 0.22
        ctx.drawImage(gl.domElement, 0, 0, width, height)
      }
      if (seconds > 0 || distance < FLASH.ears.near) sfx.ring(seconds || FLASH.ears.seconds)
    }
  }

  const flyGrenades = (dt: number) => {
    const { arena, fighters } = game
    for (const fighter of fighters) {
      if (fighter.inHand && !fighter.rig.holding) letGo(fighter)
    }
    game.smoke.blow(dt)
    arena.step(dt)
    const gone = new Set<object>()
    for (const grenade of game.grenades) {
      const { body, mesh, at } = grenade
      grenade.fuse -= dt
      if (grenade.kind === 'hand' && grenade.fuse <= 0) {
        if (grenade.last === GRENADE.hop.time) {
          body.setGravityScale(0, true)
          body.setLinvel({ x: 0, y: GRENADE.hop.height / GRENADE.hop.time, z: 0 }, true)
        }
        grenade.last -= dt
      }
      at.copy(body.translation() as Vector3)
      mesh.position.copy(at)
      mesh.quaternion.copy(body.rotation() as Quaternion)
      if (grenade.kind === 'smoke') {
        const { x, y, z } = body.linvel()
        grenade.last = Math.hypot(x, y, z) < SMOKE.still ? grenade.last + dt : 0
        if (!grenade.cloud) {
          if (grenade.fuse > 0 && grenade.last < SMOKE.rest) continue
          grenade.cloud = game.smoke.open(at)
          sfx.smoke(at.distanceTo(camera.position))
        }
        if (game.smoke.clouds.includes(grenade.cloud)) continue
      } else if (grenade.kind === 'flash' ? grenade.fuse > 0 : grenade.last > 0) continue
      gone.add(grenade)
      arena.remove(body)
      thrown.remove(mesh)
      if (grenade.kind === 'hand') explode(grenade.by, at)
      if (grenade.kind === 'flash') dazzle(at)
    }
    game.grenades = game.grenades.filter((grenade) => !gone.has(grenade))
  }

  const footstep = (fighter: Fighter) => {
    const running = fighter.velocity.length() > 2.2 && !fighter.crouching
    const wet = game.arena.wet(fighter.position)
    let volume = wet ? (running ? 0.45 : 0.3) : running ? 0.4 : 0.25
    let side = 0
    if (fighter !== game.you) {
      const way = fighter.position.clone().setY(fighter.position.y + 1.6).sub(camera.position)
      const distance = way.length()
      if (distance > HEARD) return
      volume /= 1 + (distance / 6) ** 2
      side = 0.8 * way.normalize().dot(new Vector3().setFromMatrixColumn(camera.matrixWorld, 0))
    }
    sfx.step(wet ? 'water-step' : running ? 'running' : 'walk', volume, side)
  }

  const lineOfFire = () => {
    const caster = new Raycaster()
    caster.setFromCamera(new Vector2(), camera)
    return caster.ray
  }

  useFrame((_, rawDt) => {
    const g = game
    const { you, arena } = g
    // Paused while the mouse is free, frozen once the match is over.
    const real = document.pointerLockElement === gl.domElement && !g.over ? Math.min(rawDt, 0.05) : 0
    const elapsed = g.countdown > 0 ? 0 : real // everyone waits for the countdown
    g.countdown = Math.max(0, g.countdown - real)
    g.secondsLeft = Math.max(0, g.secondsLeft - elapsed)
    if (decided(g.fighters, settings.match, g.flags)) g.ending = Math.max(0, g.ending - elapsed)
    g.ending = Math.min(g.ending, g.secondsLeft)
    const dt = elapsed * MathUtils.lerp(0.15, 1, g.ending / ENDING)

    for (const fighter of g.fighters) {
      if (!fighter.returns(dt)) continue
      fighter.enter(arena.spawn(g.fighters.filter((f) => f.team !== fighter.team && f.health > 0).map((f) => f.position), 30, g.area(fighter)))
      say(named(fighter, ' ready to raid!'))
      teleports.add(fighter.position, fighter.character)
      if (fighter === you) g.arriving = ARRIVING.seconds
      if (fighter === you || fighter.position.distanceTo(camera.position) < 25) explosions.shine(fighter.position.clone().setY(fighter.position.y + 1.2), fighter.character === 'police' ? '#6db4ff' : '#ff7a45', 60)
    }

    const { dead } = you.life
    // Out for good, or whoever one watched is dead too: on to someone who is still in, a teammate if possible.
    if (!dead) g.watched = undefined
    else if (g.watched ? g.watched.life.dead : settings.match === 'deathmatch') g.watched = another(g.fighters.filter((f) => f.team === you.team)) ?? another(g.fighters)
    const { watched } = g
    if (dead || !you.weapon.zoom.length || you.rig.reloadLeft > 0) g.scoped = 0
    for (const fighter of g.fighters) {
      fighter.firstPerson = fighter === (watched ?? you) && !fighter.life.dead && (g.firstPerson || g.scoped > 0)
      fighter.rig.head.scale.setScalar(fighter.firstPerson ? 0.001 : 1)
    }

    const world: World = { arena, fighters: g.fighters, finds: finds.list, grenades: g.grenades.filter(({ kind }) => kind === 'hand').map(({ at }) => at), flashes: g.grenades.filter(({ kind }) => kind === 'flash').map(({ at }) => at), shoot, flags: g.flags.length ? g.flags : undefined }
    const away = (fighter: Fighter) => fighter.position.distanceTo(camera.position)
    // Full detail only for the three closest, everyone else shows the coarse body.
    const closest = g.bots.map((b) => b.fighter).sort((a, b) => away(a) - away(b)).slice(0, 3)
    for (const { fighter, bot } of g.bots) {
      fighter.rig.showDetail(closest.includes(fighter) && away(fighter) < 8)
      if (fighter.life.dead) continue
      fighter.rig.onEvent = (event) => event === 'step' && footstep(fighter)
      bot.update(dt, world)
      if (!fighter.rig.busy) pickUp(fighter)
    }

    const { firstPerson } = watched ?? you
    const held = (...codes: string[]) => codes.some((c) => g.keys.has(c))
    const axis = (plus: string, minus: string) => Number(held(plus)) - Number(held(minus))
    const walking = held('ShiftLeft', 'ShiftRight')
    you.crouching = held('ControlLeft', 'ControlRight', 'KeyC') && !you.rig.jumping
    if (!dead) {
      const wish = new Vector3(axis('KeyD', 'KeyA'), 0, axis('KeyS', 'KeyW'))
      wish.normalize().multiplyScalar((you.crouching ? CROUCH : walking ? WALK : RUN) * speedWith(you.weapon))
      you.rig.onEvent = (event) => {
        if (event === 'step') footstep(you)
        else if (event === 'land' && arena.wet(you.position)) sfx.step('water-step', 0.7)
        else sfx[event]()
        if (event === 'boltOpen') eject(you)
      }
      you.move(dt, wish)
      you.animate(dt)
    }

    if (dt > 0) flyGrenades(dt)
    finds.update(dt, arena)
    debris.update(dt)
    const standing = g.fighters.filter((f) => f.health > 0)
    if (dt > 0) {
      standing.forEach((a, i) => {
        for (const b of standing.slice(i + 1)) {
          const gap = a.position.clone().sub(b.position).setY(0)
          const overlap = ELBOW_ROOM - gap.length()
          if (overlap <= 0 || Math.abs(a.position.y - b.position.y) > 1.5) continue
          gap.setLength(overlap / 2)
          arena.move(a.position, gap)
          arena.move(b.position, gap.negate())
        }
      })
    }

    const around = (flag: Flag) => new Set(standing.filter((f) => Math.hypot(f.position.x - flag.at.x, f.position.z - flag.at.z) < REACH && f.position.y < 2).map((f) => f.team))
    if (g.ending === ENDING) for (const flag of g.flags) pull(flag, around(flag), dt)
    flagpoles.update(dt, g.teams)
    passWind(dt)

    // Every shot throws the aim up, and it swings back.
    const { kick } = g
    kick.upSpeed -= (120 * kick.up + 16 * kick.upSpeed) * dt
    kick.sideSpeed -= (120 * kick.side + 16 * kick.sideSpeed) * dt
    kick.up += kick.upSpeed * dt
    kick.side += kick.sideSpeed * dt
    if (!dead) {
      you.pitch = MathUtils.clamp(you.pitch + kick.upSpeed * dt, -1.1, 1.1)
      you.yaw += kick.sideSpeed * dt
    }
    you.rig.root.visible = !g.scoped
    const lens = camera as PerspectiveCamera
    g.arriving = Math.max(0, g.arriving - dt)
    lens.fov = g.scoped ? you.weapon.zoom[g.scoped - 1] : VIEW + ARRIVING.wide * (g.arriving / ARRIVING.seconds) ** 3
    lens.updateProjectionMatrix()
    const { aim } = you
    if (watched && firstPerson) {
      camera.position.copy(watched.rig.eye).addScaledVector(watched.aim, 0.02)
      camera.lookAt(camera.position.clone().add(watched.aim))
    } else if (watched) {
      const pivot = watched.position.clone().add(new Vector3(0, 1.7, 0))
      const back = new Vector3(0, 0.35, 1).applyAxisAngle(UP, watched.yaw).normalize()
      camera.position.copy(pivot).addScaledVector(back, Math.max(0.3, arena.sight(pivot, back, 3.5) - 0.2))
      camera.lookAt(pivot)
    } else if (dead) {
      const body = you.position.clone().add(new Vector3(0, 0.4, 0))
      const back = new Vector3(0, 2, 3).applyAxisAngle(UP, you.yaw).normalize()
      camera.position.copy(body).addScaledVector(back, Math.max(0.3, arena.sight(body, back, 3.6) - 0.2))
      camera.lookAt(body)
    } else if (firstPerson) {
      camera.position.copy(you.rig.eye).addScaledVector(aim, 0.02)
      if (g.scoped) {
        // Nobody holds a rifle perfectly still, least of all standing.
        const sway = you.crouching ? 0.0006 : 0.0014
        aim.applyAxisAngle(UP, sway * Math.sin(g.breath * 0.9)).setY(aim.y + sway * Math.sin(g.breath * 1.7))
        g.breath += dt
      }
      camera.lookAt(camera.position.clone().add(aim))
    } else {
      const shoulder = new Vector3(you.rig.leftHanded ? -0.5 : 0.5, 0, 0).applyAxisAngle(UP, you.yaw)
      const pivot = you.position.clone().add(shoulder).setY(you.rig.eye.y)
      camera.position.copy(pivot).addScaledVector(aim, -Math.max(0.3, arena.sight(pivot, aim.clone().negate(), 2.5) - 0.2))
      camera.position.y = Math.max(camera.position.y, you.position.y + 0.15)
      camera.lookAt(pivot.add(aim))
    }
    explosions.update(dt)
    explosions.shake(camera)
    camera.updateMatrixWorld()
    finds.label(lens)
    g.smoke.draw(camera, firstPerson ? 2 : 3.6)
    if (sun.current) {
      // The shadow only covers the surroundings, so it travels along.
      sun.current.target.position.copy(camera.position).setY(0)
      sun.current.position.copy(sun.current.target.position).add(SUN)
      sun.current.target.updateMatrixWorld()
    }

    if (g.trigger) {
      g.trigger = false
      if (dt > 0 && !dead && !you.rig.busy) {
        if (you.magazine === 0) you.reload()
        else you.pullTrigger()
      }
    }
    if (dt > 0 && you.fires()) {
      const { origin, direction } = lineOfFire()
      shoot(you, origin, direction)
    }
    g.flash = Math.max(0, g.flash - dt)
    if (flash.current) {
      g.shooter.rig.muzzle.getWorldPosition(flash.current.position)
      // Dim rather than hide the light: changing the light count recompiles every material.
      flash.current.intensity = g.flash > 0 ? (g.shooter.gun === 'pistol' ? 12 : 26) : 0
      flash.current.children[0].visible = g.flash > 0
    }
    effects.update(dt)
    teleports.update(dt)

    if (!training) {
      g.nextDrop -= dt
      if (g.nextDrop <= 0) {
        g.nextDrop += DROP_EVERY
        // One crate for every six fighters, and one more.
        g.drops++
        for (let i = 0; i <= Math.ceil(g.fighters.length / 6) && finds.list.filter((f) => f.ammo).length < MAX_CRATES; i++) {
          const spot = arena.nav.random()
          finds.addAmmo(new Vector3(spot.x, arena.ground(spot), spot.z), i === 0 ? 'pistol' : (['rifle', 'sniper', 'pistol'] as const)[(i + g.drops) % 3])
        }
      }
      g.over ||= g.ending === 0
    }

    g.nextView -= rawDt
    const centre = watched ?? you
    if (g.nextView <= 0) {
      g.nextView = 0.15
      // Teammates always, enemies only while someone of the team sees them.
      const team = standing.filter((f) => f.team === centre.team)
      g.onMinimap = standing.filter((f) => f.team === centre.team || team.some((mate) => mate.sees(f)))
      const { origin, direction } = lineOfFire()
      const { best } = aimedAt(you, origin, direction)
      const find = dead ? undefined : finds.near(you)
      const atFlag = dead ? undefined : g.flags.find((f) => Math.hypot(f.at.x - you.position.x, f.at.z - you.position.z) < REACH && you.position.y < 2)
      const copy = ({ name, character, team, health, respawnIn, score, headshots, killed, funds, spent }: Standing) => ({ name, character, team, health, respawnIn, score, headshots, killed, funds, spent })
      onView({
        countdown: Math.ceil(g.countdown),
        secondsLeft: Math.ceil(g.secondsLeft),
        you: copy(you),
        guns: GUN_KINDS.filter((kind) => you.guns.includes(kind)).map((kind) => ({ kind, magazine: you.loaded[kind], reserve: you.reserves[GUNS[kind].ammo] })),
        gun: you.gun,
        shots: you.weapon.modes[you.mode],
        room: { pistol: you.room('pistol'), rifle: you.room('rifle'), sniper: you.room('sniper') },
        scoped: g.scoped > 0,
        grenades: { ...you.grenades },
        medkits: you.medkits,
        standings: rank(g.fighters.map(copy), settings.match),
        log: g.log,
        flags: g.flags.map(({ letter, owner, hold }) => ({ letter, owner, hold })),
        atFlag: atFlag && { letter: atFlag.letter, contested: around(atFlag).size > 1 },
        shop: g.shop,
        shelf: g.shelf,
        watching: watched && { name: watched.name, character: watched.character },
        board: g.board,
        canPick: find && (find.gun ? GUNS[find.gun.kind].name : AMMO[find.ammo!].name.toLowerCase()),
        onTarget: !dead && best !== undefined && best.fighter.health > 0 && !arena.smoky(you.rig.eye, best.hit.point),
        ending: g.ending < ENDING,
        over: g.over,
      })
    }

    if (glare.current) {
      // White at first, then the world comes back.
      const left = you.blind / g.dazzled
      glare.current.style.opacity = String(Math.min(1, left * 1.7) ** 1.6)
      glare.current.style.visibility = left > 0 ? 'visible' : 'hidden'
    }

    if (minimap.current) overview.draw(minimap.current, centre, g.onMinimap, arena.loose, finds.list, g.flags, g.teams)

    if (hud.current) {
      const speed = you.velocity.length()
      const { jumping, reloadLeft, playing } = you.rig
      const state = dead ? 'dead' : jumping ? 'jump' : speed < 0.1 ? (you.crouching ? 'crouch' : 'idle') : you.crouching ? 'crouch walk' : walking ? 'walk' : 'run'
      hud.current.textContent = [
        `State   ${state}${reloadLeft > 0 ? ' + reload' : ''}  ${speed.toFixed(1)} m/s`,
        `Clip    ${playing}`,
        `View    ${g.firstPerson ? 'first person' : 'third person'}`,
        ...g.bots.map(({ fighter: f }) => `${f.name}  ${f.life.dead ? `respawns in ${f.respawnIn}` : `${f.health} health`}`),
      ].join('\n')
    }
  })

  return (
    <>
      <directionalLight
        ref={sun}
        intensity={2.2}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={22}
        shadow-camera-bottom={-22}
        shadow-camera-far={70}
        shadow-bias={-0.0005}
      />
      <primitive object={map} />
      <primitive object={game.arena.group} />
      {game.fighters.map((f) => (
        <primitive key={f.name} object={f.rig.root} />
      ))}
      <primitive object={effects.group} />
      <primitive object={teleports.group} />
      <primitive object={marks.group} />
      <primitive object={finds.group} />
      <primitive object={debris.group} />
      <primitive object={flagpoles.group} />
      <primitive object={walls} />
      <primitive object={thrown} />
      <primitive object={explosions.group} />
      <primitive object={game.smoke.group} />
      <pointLight ref={flash} color="#ffc56b" intensity={0} distance={6}>
        <mesh>
          <sphereGeometry args={[0.035, 8, 6]} />
          <meshBasicMaterial color="#ffe2a0" />
        </mesh>
      </pointLight>
    </>
  )
}
