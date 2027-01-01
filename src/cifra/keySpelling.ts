/**
 * Transposição com a grafia do tom da música.
 *
 * Escolher sustenido ou bemol acorde por acorde misturava as duas grafias na
 * mesma cifra (D -> E dava Dbm e Gbm no lugar de C#m e F#m). Aqui o tom é
 * estimado uma vez e todos os acordes andam junto com a tônica.
 */
import { parseChord } from '../theory/chord'
import { keyName, letterStepsBetween, pcOf, preferFlatsForTonality, transposeNoteName } from '../theory/notes'
import { guessKeyModeFromSymbols } from './parse'

export type Transposer = (symbol: string, semitones: number) => string

export function keyTransposer(sequence: string[]): Transposer {
  const key = guessKeyModeFromSymbols(sequence)
  // a tônica com o nome que a própria cifra usa (Gb ou F#), senão o da armadura
  const own = key && sequence.map((s) => /^[A-G][#b]?/.exec(s)?.[0]).find((n) => n && pcOf(n) === key.pc)
  return (symbol, semitones) => {
    if (!key || semitones % 12 === 0) return symbol
    const c = parseChord(symbol)
    if (!c) return symbol
    const pc = (((key.pc + semitones) % 12) + 12) % 12
    const flats = preferFlatsForTonality(pc, key.minor)
    const steps = letterStepsBetween(own ?? keyName(key.pc, key.minor), keyName(pc, key.minor))
    const root = /^[A-Ga-g][#b♯♭]*/.exec(symbol)?.[0]
    if (!root) return symbol
    const out = transposeNoteName(root, semitones, steps, flats) + c.suffix
    if (c.bassPc === null) return out
    const bass = symbol.slice(symbol.lastIndexOf('/') + 1)
    return `${out}/${transposeNoteName(bass, semitones, steps, flats)}`
  }
}
