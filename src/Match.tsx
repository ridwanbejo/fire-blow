import { Canvas, useFrame, useLoader } from '@react-three/fiber'
import { Suspense, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BackSide, LinearFilter, type Mesh, SRGBColorSpace, TextureLoader } from 'three'
import { asset } from './assets.ts'
import { sfx, unlockAudio } from './audio.ts'
import { type Line, MapGame, SHELVES, TrainingGame, type View } from './Game.tsx'
import { holdsAll } from './flags.ts'
import { type Character, type Settings, type Standing, money, rank, roster, winningTeam } from './match.ts'
import { Choices } from './Menu.tsx'
import { leaves } from './pause.ts'
import { AMMO, GRENADES, GUNS, GUN_KINDS, type GrenadeKind, MEDKIT } from './weapons.ts'

const CONTROLS = [
  ['W A S D', 'move'],
  ['Shift', 'walk (hold)'],
  ['Control or C', 'crouch (hold); C to shoot crouched'],
  ['Space', 'jump'],
  ['Mouse / trackpad', 'aim'],
  ['Left click', 'shoot (hold for full auto)'],
  ['Right click', 'scope: closer with each click, then off'],
  ['1 to 8', 'choose a gun (number beside its name)'],
  ['B', 'burst or full auto / single shots'],
  ['R', 'reload'],
  ['G', 'hand grenade (hold, let go to throw)'],
  ['T', 'smoke grenade (hold, let go to throw)'],
  ['F', 'flash grenade (hold, let go to throw)'],
  ['Q', 'use the medical kit'],
  ['E', 'pick up ammo or a gun'],
  ['H', 'open / close the shop'],
  ['Tab', 'show / hide the ranking'],
  ['V', 'third person / first person'],
  ['Mouse wheel', 'scroll the event log'],
  ['Space, when killed', "another player's view"],
  ['Control + left click', 'pause, and back into the game'],
  ['Esc', 'pause'],
]

/** The sky on a ball around the camera. As a scene background three.js would unfold it to a cube of three times the size. */
function Sky() {
  const url = asset('maps/clear_sky.jpg')
  const texture = useLoader(TextureLoader, url)
  texture.colorSpace = SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  const ball = useRef<Mesh>(null)
  useFrame(({ camera }) => ball.current?.position.copy(camera.position))
  useEffect(() => () => useLoader.clear(TextureLoader, url), [])
  return (
    <mesh ref={ball} scale={[-1, 1, 1]} renderOrder={-1}>
      <sphereGeometry args={[200, 48, 24]} />
      <meshBasicMaterial map={texture} side={BackSide} toneMapped={false} depthWrite={false} />
    </mesh>
  )
}

/** The ranking table: HP, how many each one killed, hits to the head, how often each one was killed, money left. */
function Ranking({ standings, champion }: { standings: Standing[]; champion?: boolean }) {
  return (
    <table className="ranking">
      <thead>
        <tr>
          <th>#</th>
          <th>Player</th>
          <th>HP</th>
          <th title="Others this player killed">Scores</th>
          <th title="Shots that hit an opponent's head">Headshots</th>
          <th title="Times this player was killed">Kills</th>
          <th title="The money at the start, 200 USD for a headshot, 400 USD for a kill, less what you bought">USD</th>
        </tr>
      </thead>
      <tbody>
        {standings.map((s, i) => (
          <tr key={s.name} className={`${s.character} ${s.name === 'You' ? 'you' : ''} ${s.health ? '' : 'out'}`}>
            <td>{i + 1}</td>
            <td>
              {s.name}
              {champion && i === 0 && <strong>Champion</strong>}
            </td>
            <td>{s.health || (s.respawnIn && !champion ? `back in ${s.respawnIn}` : 'dead')}</td>
            <td>{s.score}</td>
            <td>{s.headshots}</td>
            <td>{s.killed}</td>
            <td>${money(s)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const KINDS: [GrenadeKind, string][] = [['hand', 'Hand grenade'], ['smoke', 'Smoke grenade'], ['flash', 'Flash grenade']]
const amount = (n: number) => (n === Infinity ? '∞' : n)
const mode = (shots: number) => (shots === Infinity ? 'full auto' : shots > 1 ? `${shots}-round burst` : 'single')

/** The shelves, then a picture of everything on one. The mouse aims, so things are bought with the keys of the top row. */
function Shop({ view: { you, shelf, guns, room, grenades, medkits } }: { view: View }) {
  const open = shelf === undefined ? undefined : SHELVES[shelf]
  const goods = open?.goods.map((good) => {
    if ('ammo' in good) {
      const { name, rounds, price, capacity } = AMMO[good.ammo]
      return { name, picture: `${good.ammo}-ammo`, amount: `${rounds} rounds`, price, full: room[good.ammo] <= 0 && `Most you can carry: ${capacity}` }
    }
    if ('gun' in good) {
      const { name, magazine, reserve, price } = GUNS[good.gun]
      return { name, picture: `${good.gun}-rifle`, amount: `${magazine} + ${reserve} rounds`, price, full: guns.some(({ kind }) => kind === good.gun) && 'You have one' }
    }
    if ('medkits' in good) {
      const { price, max, health } = MEDKIT
      return { name: 'Medical kit', picture: 'medical-kit', amount: `+${health} health`, price, full: medkits >= max && 'You have one' }
    }
    const { max, price } = GRENADES[good.grenade]
    const has = grenades[good.grenade]
    return { name: KINDS.find(([kind]) => kind === good.grenade)![1], picture: `${good.grenade}-grenade`, amount: `You have ${has} of ${max}`, price, full: has >= max && `Most you can carry: ${max}` }
  })
  return (
    // Below the list of guns, however long it is.
    <aside className="shop" style={{ top: Math.max(300, 166 + 34 * guns.length) }}>
      <h2>
        {open?.name ?? 'Shop'} <span>${money(you)}</span>
      </h2>
      <ul>
        {!goods &&
          SHELVES.map(({ name, picture }, i) => (
            <li key={name}>
              <kbd>{i + 1}</kbd>
              <img src={asset(`shop/${picture}.webp`)} alt="" />
              <h3>{name}</h3>
            </li>
          ))}
        {goods?.map(({ name, picture, amount, price, full }, i) => (
          <li key={name} className={full || money(you) < price ? 'out' : ''}>
            <kbd>{i + 1}</kbd>
            <img src={asset(`shop/${picture}.webp`)} alt="" />
            <h3>{name}</h3>
            <p>{full || amount}</p>
            <b>${price}</b>
          </li>
        ))}
      </ul>
    </aside>
  )
}

/** Who killed whom and with what, who is waiting and who is back. Follows the latest line unless one has scrolled up. */
const Log = memo(function Log({ lines }: { lines: Line[] }) {
  const list = useRef<HTMLOListElement>(null)
  const following = useRef(true)
  useLayoutEffect(() => {
    if (following.current) list.current!.scrollTop = list.current!.scrollHeight
  }, [lines])
  useEffect(() => {
    // The mouse is captured while playing, so the wheel never reaches the box by itself.
    const wheel = (e: WheelEvent) => {
      if (!document.pointerLockElement) return
      e.preventDefault() // Ctrl is crouch, and with the wheel it would zoom the page
      const { scrollTop, scrollHeight, clientHeight } = list.current!
      const top = scrollTop + e.deltaY * (e.deltaMode ? 20 : 1) // some browsers count lines, not pixels
      list.current!.scrollTop = top
      following.current = top > scrollHeight - clientHeight - 4
    }
    window.addEventListener('wheel', wheel, { passive: false })
    return () => window.removeEventListener('wheel', wheel)
  }, [])
  return (
    <ol className="log" role="log" ref={list}>
      {lines.map(({ id, words }) => (
        <li key={id}>
          {words.map(({ text, side }, i) => (
            <span key={i} className={side}>
              {text}
            </span>
          ))}
        </li>
      ))}
    </ol>
  )
})

/** The screen turns red for a moment whenever health is lost, not when it comes back. */
function Hurt({ health }: { health: number }) {
  const [last, setLast] = useState(health)
  const [hits, setHits] = useState(0)
  if (health !== last) {
    setLast(health)
    if (health < last) setHits(hits + 1)
  }
  return hits > 0 && <div key={hits} className="hurt" />
}

/** Light that clears away when the player comes back. */
function Arrival({ health, side }: { health: number; side: Character }) {
  const [dead, setDead] = useState(health === 0)
  const [times, setTimes] = useState(0)
  if (dead !== (health === 0)) {
    setDead(!dead)
    if (dead) setTimes(times + 1)
  }
  return times > 0 && <div key={times} className={`arrival ${side}`} />
}

/** One tile per flag in the colour of its team. It fills as the flag goes up. */
function Flags({ view: { flags, atFlag, you }, sides }: { view: View; sides: Character[] }) {
  const here = flags.find((f) => f.letter === atFlag?.letter)
  const taken = here?.owner === you.team && Math.abs(here.hold) === 1
  return (
    <div className="flags">
      <ul>
        {flags.map(({ letter, owner, hold }) => (
          <li key={letter} className={`${owner === null ? '' : sides[owner]} ${letter === here?.letter ? 'here' : ''}`}>
            {letter}
            <div style={{ width: `${Math.abs(hold) * 100}%` }} />
          </li>
        ))}
      </ul>
      {here && <p role="status">{atFlag!.contested ? `Flag ${here.letter} is contested` : taken ? `Flag ${here.letter} is yours` : `Taking flag ${here.letter}`}</p>}
    </div>
  )
}

const STAMPS_LAND = [650, 1250] // ms, as in the `stamp` animation

function Results({ view, settings, onAgain, onExit }: { view: View; settings: Settings; onAgain: () => void; onExit: () => void }) {
  const winner = settings.mode === 'team' ? winningTeam(view.standings, settings.match, view.flags) : undefined
  const name = (team: number) => ((team === 0) === (settings.character === 'police') ? 'Police' : 'Enemy')
  const total = (team: number) => view.standings.filter((s) => s.team === team).reduce((n, s) => n + s.score, 0)
  const flags = (team: number) => view.flags.filter((f) => f.owner === team).length
  const [champion] = view.standings
  const [top] = rank(view.standings, 'ranking') // a deathmatch table starts with the survivors
  const [side, who, what] =
    winner === null
      ? ['draw', 'Draw', 'no winner']
      : winner !== undefined
        ? [name(winner) === 'Police' ? 'police' : 'rioter', name(winner), 'team wins']
        : [champion.character, champion.name, champion.name === 'You' ? 'win' : 'wins']
  useEffect(() => {
    const hits = STAMPS_LAND.slice(0, top.score ? 2 : 1).map((ms) => setTimeout(sfx.land, ms))
    return () => hits.forEach(clearTimeout)
  }, [])
  return (
    <div className="results">
      <header>
        <p>{holdsAll(view.flags) !== null ? 'All flags captured' : view.secondsLeft === 0 ? 'Time is up' : 'Match over'}</p>
        <h1 className={`stamp ${side} ${who.length > 6 ? 'long' : ''}`}>
          {who} <small>{what}</small>
        </h1>
        {top.score > 0 && (
          <h2 className={`stamp top ${top.character}`}>
            {top.name} <small>top scorer</small>
          </h2>
        )}
        {winner !== undefined && (
          <dl>
            {[0, 1].map((team) => (
              <div key={team} className={winner === team ? 'winner' : ''}>
                <dt>
                  {name(team)} team{winner === team && ', winner'}
                </dt>
                {settings.match === 'flags' && (
                  <dd>
                    {flags(team)} <small>flags</small>
                  </dd>
                )}
                <dd>
                  {total(team)} <small>scores</small>
                </dd>
              </div>
            ))}
          </dl>
        )}
        <Choices
          items={[
            { label: 'New game', onPick: onAgain },
            { label: 'Main menu', onPick: onExit },
          ]}
        />
      </header>
      <Ranking standings={view.standings} champion />
    </div>
  )
}

export function Match({ settings, onAgain, onExit }: { settings: Settings; onAgain: () => void; onExit: () => void }) {
  const hud = useRef<HTMLPreElement>(null)
  const minimap = useRef<HTMLCanvasElement>(null)
  const glare = useRef<HTMLCanvasElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [locked, setLocked] = useState(false)
  const [played, setPlayed] = useState(false)
  const [problem, setProblem] = useState('')
  const [view, setView] = useState<View>()
  const [entrants] = useState(() => roster(settings))
  const training = settings.minutes === Infinity
  const loaded = view !== undefined
  const over = view?.over ?? false

  useEffect(() => {
    const change = () => {
      const playing = document.pointerLockElement === canvas.current
      setLocked(playing)
      if (playing) setPlayed(true)
    }
    document.addEventListener('pointerlockchange', change)
    return () => document.removeEventListener('pointerlockchange', change)
  }, [])

  const start = useCallback(async () => {
    void unlockAudio()
    await canvas.current?.requestPointerLock()
  }, [])

  // Begin starts the match as soon as the map is there. If the browser wants another click, the pause screen asks for it.
  useEffect(() => {
    if (loaded && !training) start().catch(() => {})
  }, [loaded, training, start])
  useEffect(() => {
    if (over) document.exitPointerLock()
  }, [over])

  const resume = () =>
    start().then(
      () => setProblem(''),
      // Chrome refuses for about a second after Esc.
      () => setProblem('The browser did not capture the mouse. Wait a second and click again.'),
    )
  const paused = loaded && !over && !locked
  useEffect(() => {
    if (!paused) return
    const back = (e: MouseEvent) => void (leaves(e) && resume())
    // Whichever button of the menu is under the mouse stays unpressed.
    const swallow = (e: MouseEvent) => void (leaves(e) && e.stopPropagation())
    document.addEventListener('mousedown', back)
    document.addEventListener('click', swallow, true)
    return () => {
      document.removeEventListener('mousedown', back)
      document.removeEventListener('click', swallow, true)
    }
  }, [paused])
  const props = { settings, entrants, hud, minimap, glare, onView: setView }
  const minutes = view && `${Math.floor(view.secondsLeft / 60)}:${String(view.secondsLeft % 60).padStart(2, '0')}`

  return (
    <>
      <Canvas ref={canvas} shadows dpr={[1, 1.5]} camera={{ fov: 60, near: 0.05, far: 300 }}>
        <color attach="background" args={['#cfd6dd']} />
        <hemisphereLight args={['#ffffff', '#8a8f96', 1.8]} />
        <Suspense fallback={null}>
          {!training && <Sky />}
          {training ? <TrainingGame {...props} /> : <MapGame {...props} />}
        </Suspense>
      </Canvas>
      {!view && (
        <div className="loading">
          <img src={asset(training ? 'menu/key-art.webp' : `maps/${settings.map}_eye.webp`)} alt="" />
          <h1>{training ? 'Training ground' : settings.map}</h1>
          <p role="status">Loading</p>
          <div />
        </div>
      )}
      {view && !over && (
        <>
          <canvas className="glare" ref={glare} width={480} height={270} aria-hidden />
          {view.ending && <div className="ending" />}
          {view.countdown > 0 && (
            <p className="countdown" key={view.countdown} role="timer">
              {view.countdown}
            </p>
          )}
          {view.scoped ? <div className="scope" /> : <div className={`crosshair ${GUNS[view.gun].ammo} ${view.gun} ${view.onTarget ? 'on' : ''}`} />}
          <div className="status">
            <div className={`health ${view.you.health <= 25 ? 'low' : ''}`} role="meter" aria-label="Health" aria-valuemin={0} aria-valuemax={100} aria-valuenow={view.you.health}>
              <span>{view.you.health}</span>
              <div>
                <div style={{ width: `${view.you.health}%` }} />
              </div>
            </div>
            {view.guns.map(({ kind, magazine, reserve }) => (
              <p key={kind} className={`ammo ${kind === view.gun ? 'held' : ''}`}>
                {view.guns.length > 1 && <kbd>{GUN_KINDS.indexOf(kind) + 1}</kbd>}
                {GUNS[kind].name} <b>{magazine}</b> / {amount(reserve)}
                {kind === view.gun && GUNS[kind].modes.length > 1 && <small> {mode(view.shots)}</small>}
              </p>
            ))}
            <p className="ammo nades">
              Grenades:
              {KINDS.map(([kind, name]) => (
                <span key={kind}>
                  {name.split(' ')[0]} <b>{amount(view.grenades[kind])}</b>
                </span>
              ))}
            </p>
            <p className="ammo nades">
              Medical kit: <b>{amount(view.medkits)}</b>
              {view.medkits > 0 && view.you.health < 100 && <small>Q to use</small>}
            </p>
            {training && <pre className="hud" ref={hud} />}
          </div>
          <canvas className="minimap" ref={minimap} width={400} height={400} role="img" aria-label="Minimap: police blue, enemies red" />
          {!training && (
            <>
              <p className="timer" role="timer">
                {minutes}
              </p>
              {view.flags.length > 0 && <Flags view={view} sides={settings.character === 'police' ? ['police', 'rioter'] : ['rioter', 'police']} />}
              {view.board && (
                <aside className="board">
                  <Ranking standings={view.standings} />
                </aside>
              )}
            </>
          )}
          <Log lines={view.log} />
          {view.shop && <Shop view={view} />}
          <Hurt health={view.you.health} />
          <Arrival health={view.you.health} side={settings.character} />
          {view.canPick && (
            <p className="message take">
              <kbd>E</kbd> Take {view.canPick}
            </p>
          )}
          {view.you.health === 0 && (
            <div className={`message ${view.watching ? 'watching' : ''}`} role="status">
              {view.watching && (
                <p>
                  View of <b className={view.watching.character}>{view.watching.name}</b>
                </p>
              )}
              You were killed. {view.you.respawnIn > 0 ? `Respawning in ${view.you.respawnIn}` : 'You are out of this match.'}
              <small>
                <kbd>Space</kbd> {view.watching ? 'Another view' : "Another player's view"}
              </small>
            </div>
          )}
          {!locked && (
            <div className="start">
              <h1>{training ? 'Training ground' : 'Paused'}</h1>
              <Choices
                items={[
                  { label: training && !played ? 'Click to play' : 'Resume', onPick: resume },
                  { label: 'Main menu', onPick: onExit },
                ]}
              />
              {problem && <em role="alert">{problem}</em>}
              <dl className="keys">
                {CONTROLS.map(([key, action]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{action}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </>
      )}
      {view && over && <Results view={view} settings={settings} onAgain={onAgain} onExit={onExit} />}
    </>
  )
}
