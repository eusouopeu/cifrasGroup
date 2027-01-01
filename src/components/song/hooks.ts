/**
 * Comportamentos da tela da música que não são desenho: rolagem automática,
 * loop de trecho, tela cheia e atalhos de teclado.
 *
 * Estavam todos dentro de SongView.tsx, misturados com o JSX de sete painéis.
 * Separados, cada um pode ser lido (e mudado) sem esbarrar nos outros.
 */
import { sectionAt, type CifraSection } from '../../cifra/sections'
import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { SongSettings } from '../../store/db'
import { createPracticeClock, type PracticeClock } from '../../store/practiceClock'
import { changesKeyManually, songSettingsPatch, type SongAction } from '../../store/songActions'

export type SongDispatch = (action: SongAction) => void

/**
 * Único ponto por onde as configurações da música mudam. Além de traduzir a
 * ação em patch (store/songActions.ts), guarda a regra de que mexer no tom à
 * mão desliga o nível 2 de simplificação — que é o app escolhendo o tom.
 */
export function useSongSettings(
  s: SongSettings,
  onChange: (patch: Partial<SongSettings>) => void,
  onLevel2Off: () => void,
): SongDispatch {
  return (action: SongAction) => {
    const patch = songSettingsPatch(s, action)
    if (changesKeyManually(action) && s.simplifyLevel === 2) {
      onChange({ ...patch, simplifyLevel: 1 })
      onLevel2Off()
      return
    }
    onChange(patch)
  }
}

/**
 * Rolagem automática da cifra, em pixels por segundo já calculados pelo
 * chamador (manual, na escala 0..SCROLL_MAX, ou derivada do bpm — ver
 * store/songActions.ts).
 */
export function useAutoScroll(scrollRef: RefObject<HTMLDivElement | null>, pxPerSecond: number): void {
  // a velocidade muda a cada ponto do slider (e a cada bpm quando sincronizada
  // com o metrônomo); num ref, o laço continua o mesmo em vez de ser derrubado
  // e recriado — refazer o efeito no meio da rolagem dava um solavanco
  const speedRef = useRef(pxPerSecond)
  speedRef.current = pxPerSecond
  const running = pxPerSecond > 0

  useEffect(() => {
    if (!running) return
    let raf = 0
    let last = performance.now()
    let acc = 0
    const tick = (now: number) => {
      const el = scrollRef.current
      // volta de background pode acumular vários segundos de diferença de
      // uma vez; sem isso a tela pula um trecho inteiro da letra
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      if (el) {
        acc += speedRef.current * dt
        const whole = Math.floor(acc)
        if (whole > 0) {
          el.scrollTop += whole
          acc -= whole
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [scrollRef, running])
}

/**
 * Altura real de uma linha da cifra renderizada, medida no DOM (distância
 * entre duas linhas consecutivas, o que já inclui o entrelinhas).
 *
 * É o que traduz "um compasso" em pixels na rolagem sincronizada com o bpm.
 * Medida, e não calculada a partir do tamanho da fonte, porque o entrelinhas
 * vem do CSS e a fonte é monoespaçada com métrica própria.
 */
export function useCifraLineHeight(scrollRef: RefObject<HTMLDivElement | null>, ...deps: unknown[]): number | null {
  const [lineHeight, setLineHeight] = useState<number | null>(null)
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => {
      const lines = el.querySelectorAll<HTMLElement>('[data-line-index]')
      if (lines.length < 2) { setLineHeight(null); return }
      const delta = lines[1].getBoundingClientRect().top - lines[0].getBoundingClientRect().top
      setLineHeight(delta > 0 ? delta : null)
    }
    measure()
    // trocar de orientação/tamanho de janela muda a quebra de linha e a altura
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRef, ...deps])
  return lineHeight
}

export interface SectionLoop {
  active: boolean
  /** linhas do trecho em loop (válido só com `active`) */
  startLine: number | null
  endLine: number | null
  toggle: () => void
  /** liga o loop num trecho já conhecido (chip de seção) e leva a rolagem até o início dele */
  loopRange: (start: number, end: number) => void
}

/** Rola a cifra até a linha `index`, deixando um respiro em cima. */
export function scrollToLine(el: HTMLElement, index: number): void {
  const line = el.querySelector<HTMLElement>(`[data-line-index="${index}"]`)
  if (!line) return
  el.scrollTop = Math.max(0, line.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - 8)
}

/** Índice da primeira linha visível no topo da área da cifra. */
export function topVisibleLine(el: HTMLElement): number | null {
  const top = el.getBoundingClientRect().top
  for (const line of el.querySelectorAll<HTMLElement>('[data-line-index]')) {
    if (line.getBoundingClientRect().bottom > top + 4) return Number(line.dataset.lineIndex)
  }
  return null
}

/**
 * Loop de trecho: o usuário seleciona um pedaço da letra e o app volta para o
 * início dele ao passar do fim. As marcas são índices de linha (não pixels),
 * então sobrevivem a mudança de fonte, orientação ou tablatura escondida.
 */
export function useSectionLoop(
  scrollRef: RefObject<HTMLDivElement | null>,
  warn: (message: string) => void,
  sections: CifraSection[] = [],
): SectionLoop {
  const [startLine, setStartLine] = useState<number | null>(null)
  const [endLine, setEndLine] = useState<number | null>(null)
  const [active, setActive] = useState(false)

  useEffect(() => {
    const el = scrollRef.current
    if (!el || !active || endLine === null) return
    // a posição em pixel das linhas marcadas é lida do DOM a cada evento de
    // scroll, em vez de guardada uma vez, então continua certa se o layout mudar
    const onScroll = () => {
      // a última linha pode estar fora da tela (tablatura escondida): vale a próxima visível
      const lines = [...el.querySelectorAll<HTMLElement>('[data-line-index]')]
      const endEl = lines.find((l) => Number(l.dataset.lineIndex) >= endLine) ?? lines[lines.length - 1]
      if (!endEl) return
      const elTop = el.getBoundingClientRect().top
      const endTop = endEl.getBoundingClientRect().top - elTop + el.scrollTop
      if (el.scrollTop < endTop) return
      const startEl = startLine !== null ? el.querySelector<HTMLElement>(`[data-line-index="${startLine}"]`) : null
      el.scrollTop = startEl ? startEl.getBoundingClientRect().top - elTop + el.scrollTop : 0
    }
    el.addEventListener('scroll', onScroll)
    return () => el.removeEventListener('scroll', onScroll)
  }, [scrollRef, active, startLine, endLine])

  const loopRange = (start: number, end: number) => {
    setStartLine(start)
    setEndLine(end)
    setActive(true)
    if (scrollRef.current) scrollToLine(scrollRef.current, start)
  }

  // 1º toque usa o texto selecionado na cifra como início/fim, 2º desativa —
  // sem precisar de um passo separado de "marcar". Sem seleção, repete a seção
  // ([Refrão], [Verso]…) que está no topo da tela, se a cifra tiver seções
  const toggle = () => {
    if (active) { setActive(false); return }
    const el = scrollRef.current
    const sel = window.getSelection()
    const range = sel && sel.rangeCount > 0 && !sel.isCollapsed ? sel.getRangeAt(0) : null
    const pick = 'Selecione o trecho da letra que quer repetir antes de tocar neste botão.'
    if (el && !range && sections.length > 0) {
      const top = topVisibleLine(el)
      const section = top === null ? null : sectionAt(sections, top) ?? sections[0]
      if (section && section.end > section.start) {
        loopRange(section.start, section.end)
        warn(`Repetindo ${section.label}.`)
        return
      }
    }
    if (!el || !range || !el.contains(range.commonAncestorContainer)) { warn(pick); return }
    const lineOf = (node: Node): HTMLElement | null =>
      (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[data-line-index]') ?? null
    const startEl = lineOf(range.startContainer)
    const endEl = lineOf(range.endContainer)
    if (!startEl || !endEl) { warn(pick); return }
    const a = Number(startEl.dataset.lineIndex)
    const b = Number(endEl.dataset.lineIndex)
    if (a === b) { warn('Selecione um trecho com mais de uma linha antes de tocar neste botão.'); return }
    setStartLine(Math.min(a, b))
    setEndLine(Math.max(a, b))
    setActive(true)
    sel?.removeAllRanges()
  }

  return { active, startLine, endLine, toggle, loopRange }
}


/**
 * Sessão de prática: a música aberta na tela, com ou sem metrônomo (as regras de
 * contagem estão em store/practiceClock.ts). Reportada ao sair da música, trocar
 * para a próxima da lista ou mandar o app para segundo plano — não a cada tick.
 */
export function usePracticeTracking(songId: string, playing: boolean, onSession: (ms: number) => void): void {
  const clockRef = useRef<PracticeClock | null>(null)
  const playingRef = useRef(playing)
  playingRef.current = playing
  const onSessionRef = useRef(onSession)
  onSessionRef.current = onSession

  useEffect(() => {
    // guardado aqui: na limpeza, o ref já aponta para a música seguinte
    const report = onSessionRef.current
    const start = () => { clockRef.current = createPracticeClock(performance.now(), playingRef.current) }
    const finish = () => {
      const ms = clockRef.current?.finish(performance.now()) ?? 0
      clockRef.current = null
      if (ms > 0) report(ms)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') finish()
      else if (!clockRef.current) start()
    }
    const onActivity = () => clockRef.current?.activity(performance.now())
    if (document.visibilityState === 'visible') start()
    document.addEventListener('visibilitychange', onVisibility)
    // captura: a rolagem da cifra (à mão ou automática) não borbulha até a janela
    const events = ['pointerdown', 'keydown', 'scroll'] as const
    for (const e of events) window.addEventListener(e, onActivity, { capture: true, passive: true })
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      for (const e of events) window.removeEventListener(e, onActivity, { capture: true })
      finish()
    }
  }, [songId])

  useEffect(() => { clockRef.current?.setPlaying(playing, performance.now()) }, [playing])
}

/** Atalhos de teclado: espaço toca/pausa, ←→ transpõem, ↑↓ ajustam a rolagem. */
export function useSongShortcuts(play: () => void, dispatch: SongDispatch): void {
  const playRef = useRef(play)
  playRef.current = play
  const dispatchRef = useRef(dispatch)
  dispatchRef.current = dispatch

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && /^(input|textarea|select)$/i.test(target.tagName)) return
      if (e.key === ' ') { e.preventDefault(); playRef.current() }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); dispatchRef.current({ type: 'transposeBy', semitones: -1 }) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); dispatchRef.current({ type: 'transposeBy', semitones: 1 }) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); dispatchRef.current({ type: 'scrollSpeedBy', delta: 1 }) }
      else if (e.key === 'ArrowDown') { e.preventDefault(); dispatchRef.current({ type: 'scrollSpeedBy', delta: -1 }) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
