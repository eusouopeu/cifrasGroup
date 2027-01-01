import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../store/db'
import { applyPalette, paletteById } from '../theory/palettes'
import { keyName } from '../theory/notes'
import { keyTransposer } from './keySpelling'
import { buildView } from './view'

const move = (seq: string, t: number) => seq.split(' ').map((s) => keyTransposer(seq.split(' '))(s, t)).join(' ')

describe('grafia ao transpor', () => {
  it('segue o tom da música, sem misturar sustenido e bemol', () => {
    expect(move('D A Bm G F#m A/C# D', 2)).toBe('E B C#m A G#m B/D# E')
    expect(move('G Em C D G', -2)).toBe('F Dm Bb C F')
    expect(move('Am F C G Am', 3)).toBe('Cm Ab Eb Bb Cm')
  })
  it('mantém a função de acordes emprestados', () => {
    expect(move('C Ab Bb C', 2)).toBe('D Bb C D')
  })
  it('nunca escreve E#, Cb ou dobrados', () => {
    for (let t = -11; t <= 11; t++) expect(move('C C# Db D Eb F#m7(b5) Ab/Gb Bb B C', t)).not.toMatch(/E#|B#|Cb|Fb|##|[A-G]bb/)
  })
  it('sem transposição devolve a cifra como veio', () => {
    expect(move('Db C# D', 0)).toBe('Db C# D')
  })
  it('paleta e nome do tom respeitam o sustenido', () => {
    expect(applyPalette('F#m', paletteById('melancolico'))).toBe('F#m7')
    expect(keyName(1, true)).toBe('C#m')
    expect(keyName(10, true)).toBe('Bbm')
  })
})

describe('troca manual de acorde', () => {
  const raw = 'C  Am  C\nla la la'
  it('acompanha a mudança de tom', () => {
    const overrides = { Am: 'Am7' }
    expect(buildView(raw, { ...DEFAULT_SETTINGS, overrides }).map.get('Am')).toBe('Am7')
    expect(buildView(raw, { ...DEFAULT_SETTINGS, overrides, transpose: 2 }).map.get('Am')).toBe('Bm7')
  })
})
