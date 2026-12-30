import { describe, expect, it } from 'vitest'
import { createPracticeClock, IDLE_MS } from './practiceClock'

const MIN = 60_000

describe('createPracticeClock', () => {
  it('conta a música aberta sem metrônomo', () => {
    const c = createPracticeClock(0)
    c.activity(3 * MIN)
    expect(c.finish(8 * MIN)).toBe(8 * MIN)
  })

  it('abrir só para olhar não vira sessão', () => {
    expect(createPracticeClock(0).finish(30_000)).toBe(0)
  })

  it('para depois do tempo parado e retoma no toque seguinte', () => {
    const c = createPracticeClock(0)
    c.activity(2 * MIN)
    c.activity(60 * MIN)
    expect(c.finish(61 * MIN)).toBe(2 * MIN + IDLE_MS + MIN)
  })

  it('metrônomo ligado conta mesmo sem toque', () => {
    const c = createPracticeClock(0)
    c.setPlaying(true, MIN)
    c.setPlaying(false, 31 * MIN)
    expect(c.finish(32 * MIN)).toBe(32 * MIN)
  })

  it('não recupera o tempo parado ao ligar o metrônomo', () => {
    const c = createPracticeClock(0)
    c.setPlaying(true, 60 * MIN)
    expect(c.finish(61 * MIN)).toBe(IDLE_MS + MIN)
  })
})
