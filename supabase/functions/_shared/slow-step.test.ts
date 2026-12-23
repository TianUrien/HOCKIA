import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import { slowStep } from './slow-step.ts'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

Deno.test('work that ends early shows no second step', async () => {
  let calls = 0
  const stop = slowStep(30, () => { calls++ })
  assertEquals(stop(), false)
  await wait(60)
  assertEquals(calls, 0)
})

Deno.test('slow work shows the step once, and stop reports it', async () => {
  let calls = 0
  const stop = slowStep(10, () => { calls++ })
  await wait(40)
  assertEquals(calls, 1)
  assertEquals(stop(), true)
  assertEquals(stop(), true)
  await wait(20)
  assertEquals(calls, 1)
})

Deno.test('the step runs in the request\'s own context', async () => {
  const channel = new AsyncLocalStorage<string[]>()
  const a: string[] = []
  const b: string[] = []
  const stopA = channel.run(a, () => slowStep(10, () => channel.getStore()?.push('a')))
  const stopB = channel.run(b, () => slowStep(10, () => channel.getStore()?.push('b')))
  await wait(40)
  stopA(); stopB()
  assertEquals(a, ['a'])
  assertEquals(b, ['b'])
})

Deno.test('a step that throws does not break the work', async () => {
  const stop = slowStep(5, () => { throw new Error('closed stream') })
  await wait(25)
  assertEquals(stop(), true)
})
