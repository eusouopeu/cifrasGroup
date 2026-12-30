/**
 * Relógio de prática: quanto do tempo com a música aberta conta como prática.
 *
 * Antes só contava o tempo com o metrônomo ligado, e quem toca sem ele nunca
 * saía do zero. Agora conta a música aberta na tela, com dois freios: depois de
 * IDLE_MS sem toque nem rolagem o relógio para (celular esquecido na estante, já
 * que a tela fica acesa), e abrir só para olhar (menos de MIN_SESSION_MS) não vira
 * sessão. Metrônomo e rolagem inteligente ligados contam sempre.
 *
 * Sem DOM nem timers: recebe os instantes de fora, para ser testável.
 */
export const IDLE_MS = 10 * 60_000
export const MIN_SESSION_MS = 60_000

export interface PracticeClock {
  /** toque, rolagem ou tecla */
  activity: (now: number) => void
  /** som ou escuta contínua ligados: conta mesmo sem ninguém encostar na tela */
  setPlaying: (playing: boolean, now: number) => void
  /** encerra a sessão e devolve a duração em ms (0 se curta demais) */
  finish: (now: number) => number
}

export function createPracticeClock(start: number, playing = false): PracticeClock {
  let total = 0
  let last = start
  let lastActivity = start

  const advance = (now: number) => {
    const until = playing ? now : Math.min(now, lastActivity + IDLE_MS)
    total += Math.max(0, until - last)
    last = Math.max(last, now)
  }

  return {
    activity(now) { advance(now); lastActivity = now },
    setPlaying(next, now) {
      if (next === playing) return
      advance(now)
      playing = next
      lastActivity = now
    },
    finish(now) {
      advance(now)
      const ms = total
      total = 0
      return ms >= MIN_SESSION_MS ? ms : 0
    },
  }
}
