import { expect, test } from 'vite-plus/test'

import { Emitter } from '../src/emitter'

test('a callback removed while emitting is not called for that emit', () => {
  const emitter = new Emitter()
  const calls: string[] = []
  let offSecond = () => {}

  emitter.on('scroll', () => {
    calls.push('first')
    offSecond()
  })
  offSecond = emitter.on('scroll', () => {
    calls.push('second')
  })

  emitter.emit('scroll')
  emitter.emit('scroll')

  expect(calls).toEqual(['first', 'first'])
})

test('a callback added while emitting waits for the next emit', () => {
  const emitter = new Emitter()
  const calls: string[] = []

  emitter.on('scroll', () => {
    calls.push('first')
    emitter.on('scroll', () => {
      calls.push('late')
    })
  })

  emitter.emit('scroll')
  expect(calls).toEqual(['first'])

  emitter.emit('scroll')
  expect(calls).toEqual(['first', 'first', 'late'])
})

test('event names that shadow Object.prototype members can be used', () => {
  const emitter = new Emitter()
  const calls: string[] = []

  emitter.on('toString', () => {
    calls.push('toString')
  })
  emitter.on('__proto__', () => {
    calls.push('__proto__')
  })

  emitter.emit('toString')
  emitter.emit('__proto__')

  expect(calls).toEqual(['toString', '__proto__'])
})
