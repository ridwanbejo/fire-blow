import { type Flag, holdsAll } from './flags.ts'

export type Character = 'police' | 'rioter'

/** How well the computer plays. Damage is the same at every level. */
export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert'

export interface Settings {
  character: Character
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
  map: string
}

/** Seconds between death and return under New game, and the least of them for capture the flag. */
export const RESPAWNS = [5, 10, 30, 60, 90]
export const FLAG_RESPAWN = 30

export const TRAINING: Settings = { character: 'police', minutes: Infinity, match: 'ranking', respawn: 5, mode: 'solo', arm: 'right', difficulty: 'medium', count: 1, map: 'training' }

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
  /** USD paid in the shop. */
  spent: number
}

const NAMES: Record<Character, string> = { police: 'Police', rioter: 'Rioter' }
const other = (character: Character): Character => (character === 'police' ? 'rioter' : 'police')

/** Everyone in the match, the player first. */
export function roster({ character, mode, count }: Settings): Pick<Standing, 'name' | 'character' | 'team'>[] {
  const numbers = { police: 0, rioter: 0 }
  const computer = (character: Character, team: number) => ({ name: `${NAMES[character]} ${++numbers[character]}`, character, team })
  const you = { name: 'You', character, team: 0 }
  if (mode === 'team') {
    return [you, ...Array.from({ length: count - 1 }, () => computer(character, 0)), ...Array.from({ length: count }, () => computer(other(character), 1))]
  }
  return [you, ...Array.from({ length: count }, (_, i) => computer(i % 2 ? character : other(character), i + 1))]
}

/** USD in hand: 200 for a headshot and 400 for a kill, so 600 for a deadly headshot, less what the shop took. */
export const money = ({ headshots, score, spent }: Standing) => 200 * headshots + 400 * score - spent

/** Best first. In a deathmatch whoever is still standing comes before the dead. */
export function rank<T extends Standing>(fighters: T[], match: Settings['match']): T[] {
  const alive = (f: Standing) => (match === 'deathmatch' ? Number(f.health > 0) : 0)
  return [...fighters].sort((a, b) => alive(b) - alive(a) || b.score - a.score || a.killed - b.killed || b.health - a.health)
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
