import assert from 'node:assert/strict'
import { test } from 'node:test'
import { leaves } from './pause.ts'

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0'

test('only Control + left click leaves the game', () => {
  assert.equal(leaves({ ctrlKey: true, button: 0 }, CHROME), true)
  assert.equal(leaves({ ctrlKey: false, button: 0 }, CHROME), false)
  assert.equal(leaves({ ctrlKey: true, button: 2 }, CHROME), false) // crouched, zooming
  assert.equal(leaves({ ctrlKey: true, button: 2 }, FIREFOX), true)
  assert.equal(leaves({ ctrlKey: false, button: 2 }, FIREFOX), false)
})
