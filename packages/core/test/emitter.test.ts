import { afterEach, beforeEach, expect, test } from 'vitest'

import Lenis from '../index'

let lenis: Lenis
let calls: string[]

beforeEach(() => {
  lenis = new Lenis()
  calls = []
})

afterEach(() => {
  lenis.destroy()
})

test('a callback removed by an earlier one is not called', () => {
  const second = () => {
    calls.push('second')
  }
  lenis.on('scroll', () => {
    calls.push('first')
    lenis.off('scroll', second)
  })
  lenis.on('scroll', second)
  lenis.on('scroll', () => {
    calls.push('third')
  })

  lenis.resize()
  expect(calls).toEqual(['first', 'third'])
})

test('a callback that removes itself does not skip the next one', () => {
  const off = lenis.on('scroll', () => {
    calls.push('once')
    off()
  })
  lenis.on('scroll', () => {
    calls.push('second')
  })

  lenis.resize()
  lenis.resize()
  expect(calls).toEqual(['once', 'second', 'second'])
})

test('destroying lenis in a callback stops the ones after it', () => {
  lenis.on('scroll', () => {
    calls.push('first')
    lenis.destroy()
  })
  lenis.on('scroll', () => {
    calls.push('second')
  })

  lenis.resize()
  expect(calls).toEqual(['first'])
})

test('a callback added by another one waits for the next scroll', () => {
  let added = false
  lenis.on('scroll', () => {
    calls.push('first')
    if (added) return
    added = true
    lenis.on('scroll', () => {
      calls.push('added')
    })
  })

  lenis.resize()
  expect(calls).toEqual(['first'])

  lenis.resize()
  expect(calls).toEqual(['first', 'first', 'added'])
})
