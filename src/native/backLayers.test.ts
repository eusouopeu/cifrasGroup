import { describe, expect, it } from 'vitest'
import { closeTopLayer, pushLayer } from './backLayers'

describe('camadas do voltar', () => {
  it('fecha da última aberta para a primeira e avisa quando acabou', () => {
    const closed: string[] = []
    const removeSong = pushLayer(() => { closed.push('música'); removeSong() })
    const removePanel = pushLayer(() => { closed.push('painel'); removePanel() })
    expect(closeTopLayer()).toBe(true)
    expect(closeTopLayer()).toBe(true)
    expect(closeTopLayer()).toBe(false)
    expect(closed).toEqual(['painel', 'música'])
  })

  it('camada fechada por outro caminho sai da pilha', () => {
    const closed: string[] = []
    const removeA = pushLayer(() => { closed.push('a') })
    const removeB = pushLayer(() => { closed.push('b') })
    removeA()
    closeTopLayer()
    removeB()
    expect(closed).toEqual(['b'])
    expect(closeTopLayer()).toBe(false)
  })
})
