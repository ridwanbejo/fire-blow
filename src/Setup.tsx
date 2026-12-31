import { type ReactNode, useState } from 'react'
import { MAPS } from './maps.ts'
import { type Character, FLAG_RESPAWN, FUNDS, LOOKS, type Look, RESPAWNS, type Settings } from './match.ts'
import { Screen } from './Menu.tsx'

const DEFAULTS: Settings = { character: 'police', look: 'police', minutes: 5, match: 'ranking', respawn: 5, mode: 'team', arm: 'right', difficulty: 'medium', count: 4, funds: FUNDS[0], map: MAPS[0] }

const ABOUT: Record<Settings['match'], string> = {
  deathmatch: 'One life each. The last ones standing win.',
  ranking: 'The killed come back. The highest score wins.',
  flags: 'Like ranking, in teams. Most flags wins, all five at once.',
}

const LOOK_NAMES: Record<Look, string> = { police: 'Police', 'nl-police': 'NL police', 'za-police': 'ZA police', rioter: 'Rioter 1', 'rioter-2': 'Rioter 2' }

function Choice<T extends string | number>({ label, about, className, value, options, off, onChange }: { label: string; about?: string; className?: string; value: T; options: [T, ReactNode][]; off?: (option: T) => boolean; onChange: (value: T) => void }) {
  return (
    <fieldset className={`choice ${className ?? ''}`}>
      <legend>{label}</legend>
      <div>
        {options.map(([option, text]) => (
          <label key={option}>
            <input type="radio" name={label} checked={value === option} disabled={off?.(option)} onChange={() => onChange(option)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
      {about && <p>{about}</p>}
    </fieldset>
  )
}

export function Setup({ last, onBegin, onBack }: { last?: Settings; onBegin: (settings: Settings) => void; onBack: () => void }) {
  const [settings, setSettings] = useState(last ?? DEFAULTS)
  const set = (change: Partial<Settings>) => setSettings({ ...settings, ...change })
  const { character, look, minutes, match, respawn, mode, arm, difficulty, count, funds, map } = settings
  const people = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
  return (
    <Screen className="setup">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          onBegin(settings)
        }}
      >
        <h1>New game</h1>
        <section className="side">
          <Choice<Character> label="Team" value={character} onChange={(character) => set({ character, look: LOOKS[character][0] })} options={[['police', 'Police'], ['rioter', 'Enemy']]} />
          <Choice<Look>
            label="Character"
            className="character"
            value={look}
            onChange={(look) => set({ look })}
            options={LOOKS[character].map((look) => [look, <><img src={`/menu/${look}.webp`} alt="" />{LOOK_NAMES[look]}</>])}
          />
        </section>
        <section className="rules">
          <Choice label="Timer" value={minutes} onChange={(minutes) => set({ minutes })} options={[[2, '2 min'], [5, '5 min'], [10, '10 min'], [15, '15 min']]} />
          <Choice
            label="Match"
            value={match}
            onChange={(match) => set(match === 'flags' ? { match, mode: 'team', respawn: Math.max(FLAG_RESPAWN, respawn) } : { match })}
            options={[['deathmatch', 'Deathmatch'], ['ranking', 'Ranking'], ['flags', 'Capture flag']]}
            about={ABOUT[match]}
          />
          {match !== 'deathmatch' && (
            <Choice
              label="Respawn after"
              value={respawn}
              onChange={(respawn) => set({ respawn })}
              options={RESPAWNS.map((s) => [s, `${s} s`])}
              off={(s) => match === 'flags' && s < FLAG_RESPAWN}
              about={match === 'flags' ? `At least ${FLAG_RESPAWN} s with flags.` : undefined}
            />
          )}
          {match !== 'flags' && (
            <Choice
              label="Mode"
              value={mode}
              onChange={(mode) => set({ mode })}
              options={[['solo', 'Solo'], ['team', 'Team']]}
              about={mode === 'solo' ? 'Royal rumble: everyone against everyone.' : 'Police against enemies.'}
            />
          )}
          <div className="pair">
            <Choice label="Arm" value={arm} onChange={(arm) => set({ arm })} options={[['right', 'Right arm'], ['left', 'Left arm']]} />
            <Choice label="Weather" value="clear" onChange={() => {}} options={[['clear', 'Clear sky']]} />
          </div>
          <Choice
            label="Difficulty"
            value={difficulty}
            onChange={(difficulty) => set({ difficulty })}
            options={[['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard'], ['expert', 'Expert']]}
          />
          <Choice label="Starting money" value={funds} onChange={(funds) => set({ funds })} options={FUNDS.map((usd) => [usd, `$${usd}`])} />
          <label className="choice count">
            <span>Players</span>
            <input type="range" min={1} max={12} value={count} onChange={(e) => set({ count: Number(e.target.value) })} />
            <output>
              {people(count, 'opponent')}
              {mode === 'team' && `, ${people(count - 1, 'teammate')}`}
            </output>
          </label>
        </section>
        <section className="map">
          <img className="eye" src={`/maps/${map}_eye.webp`} alt={`${map} at eye level`} />
          <Choice label="Map" value={map} onChange={(map) => set({ map })} options={MAPS.map((name) => [name, name])} />
          <img className="top" src={`/maps/${map}_top.webp`} alt={`${map} from above`} />
        </section>
        <footer>
          <button type="button" onClick={onBack}>
            Main menu
          </button>
          <button type="submit" className="begin">
            Begin
          </button>
        </footer>
      </form>
    </Screen>
  )
}
