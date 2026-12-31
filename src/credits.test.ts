import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CREDITS } from './credits.ts'

test('every package the game is built with is credited', () => {
  const { dependencies, devDependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const credited = Object.values(CREDITS).flat().map((c) => c.name)
  for (const name of Object.keys({ ...dependencies, ...devDependencies })) assert.ok(credited.includes(name), `${name} is missing`)
})
