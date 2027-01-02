import { type Flag, holdsAll } from './flags.ts'

export type Character = 'police' | 'rioter'

/** The characters of each side, named as their models. */
export const LOOKS = { police: ['police', 'nl-police', 'za-police', 'jp-police', 'jo-police'], rioter: ['rioter', 'rioter-2', 'rioter-3', 'rioter-4', 'rioter-5'] } as const
export type Look = (typeof LOOKS)[Character][number]
export const NAMES: Record<Look, string> = {
  police: 'Slamet',
  'nl-police': 'Jeroen',
  'za-police': 'Lethabo',
  'jp-police': 'Takeshi',
  'jo-police': 'Khaled',
  rioter: 'Hoodie Guy',
  'rioter-2': 'Clown Man',
  'rioter-3': 'Black Mask',
  'rioter-4': 'Beanie Guy',
  'rioter-5': 'Black Hat',
}

/** How well the computer plays. Damage is the same at every level. */
export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert'

export interface Settings {
  character: Character
  /** Which of that side's characters the player is. */
  look: Look
  /** Infinity for the training ground. */
  minutes: number
  /** Deathmatch: the dead stay dead. Ranking: they come back. Flags: like ranking, but having every flag wins at once. */
  match: 'deathmatch' | 'ranking' | 'flags'
  /** Seconds until the dead come back, except in a deathmatch. */
  respawn: number
  /** Flags are always for teams. */
  mode: 'solo' | 'team'
  /** The hand that holds the player's weapon. */
  arm: 'right' | 'left'
  difficulty: Difficulty
  /** Opponents, 1 to 12. A team has as many fighters, the player included. */
  count: number
  /** USD everyone has when the match begins. */
  funds: number
  map: string
}

/** Seconds between death and return under New game, and the least of them for capture the flag. */
export const RESPAWNS = [5, 10, 30, 60, 90]
export const FLAG_RESPAWN = 30
export const FUNDS = [500, 1000, 2000]

export const TRAINING: Settings = { character: 'police', look: 'police', minutes: Infinity, match: 'ranking', respawn: 5, mode: 'solo', arm: 'right', difficulty: 'medium', count: 1, funds: 0, map: 'training' }

/** One line of the ranking. */
export interface Standing {
  name: string
  character: Character
  /** Fighters of the same team cannot hurt each other. In solo everyone has their own. */
  team: number
  health: number
  /** Whole seconds until respawn, 0 when alive or out for good. */
  respawnIn: number
  /** How many others this fighter killed. */
  score: number
  /** How many shots hit a living opponent in the head. */
  headshots: number
  /** How often this fighter was killed. */
  killed: number
  /** USD at the start of the match. */
  funds: number
  /** USD paid in the shop. */
  spent: number
}

const other = (character: Character): Character => (character === 'police' ? 'rioter' : 'police')

/** Who takes part, before the match has begun. */
export type Entrant = Pick<Standing, 'name' | 'character' | 'team' | 'funds'> & { look: Look }

/** Everyone in the match, the player first. Each computer is a random character of its side; those with the same one are numbered. */
export function roster({ character, look, mode, count, funds }: Settings): Entrant[] {
  const computer = (character: Character, team: number): Entrant => {
    const look = LOOKS[character][Math.floor(Math.random() * LOOKS[character].length)]
    return { name: NAMES[look], character, look, team, funds }
  }
  const numbered = (who: Entrant, _: number, all: Entrant[]) => {
    const same = all.filter((w) => w.look === who.look)
    return same.length > 1 ? { ...who, name: `${who.name} ${same.indexOf(who) + 1}` } : who
  }
  const you = { name: 'You', character, look, team: 0, funds }
  if (mode === 'team') {
    return [you, ...[...Array.from({ length: count - 1 }, () => computer(character, 0)), ...Array.from({ length: count }, () => computer(other(character), 1))].map(numbered)]
  }
  return [you, ...Array.from({ length: count }, (_, i) => computer(i % 2 ? character : other(character), i + 1)).map(numbered)]
}

/** USD in hand: those of the start, 200 for a headshot and 400 for a kill, so 600 for a deadly headshot, less what the shop took. */
export const money = ({ funds, headshots, score, spent }: Standing) => funds + 200 * headshots + 400 * score - spent

/** Best first. In a deathmatch whoever is still standing comes before the dead. */
export function rank<T extends Standing>(fighters: T[], match: Settings['match']): T[] {
  const alive = (f: Standing) => (match === 'deathmatch' ? Number(f.health > 0) : 0)
  return [...fighters].sort((a, b) => alive(b) - alive(a) || b.score - a.score || a.killed - b.killed || b.health - a.health)
}

/** Someone else to watch after one's own death: anyone still standing, and another one each time if there is another. */
export function another<T extends Standing>(fighters: T[], watched?: T): T | undefined {
  const standing = fighters.filter((f) => f.health > 0)
  const others = standing.filter((f) => f !== watched)
  return others[Math.floor(Math.random() * others.length)] ?? standing[0]
}

/** The winning team, or null for a draw. Most flags wins, a deathmatch goes to the team with more people standing; if that is even, the score decides. */
export function winningTeam(fighters: Standing[], match: Settings['match'], flags: Pick<Flag, 'owner'>[] = []) {
  const sum = (team: number, value: (f: Standing) => number) => fighters.filter((f) => f.team === team).reduce((n, f) => n + value(f), 0)
  const lead = (value: (f: Standing) => number) => sum(0, value) - sum(1, value)
  const held = (team: number) => flags.filter((f) => f.owner === team).length
  const by = held(0) - held(1) || (match === 'deathmatch' && lead((f) => Number(f.health > 0))) || lead((f) => f.score)
  return by === 0 ? null : by > 0 ? 0 : 1
}

/** The end before the timer: only one side is left in a deathmatch, or one team has every flag. */
export const decided = (fighters: Standing[], match: Settings['match'], flags: Flag[] = []) =>
  holdsAll(flags) !== null || (match === 'deathmatch' && new Set(fighters.filter((f) => f.health > 0).map((f) => f.team)).size <= 1)
