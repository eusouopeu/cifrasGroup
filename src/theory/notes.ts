/** Nomes e conversões de notas (pitch class 0 = C). */

export const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
export const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** "Bb", "F#", "Cbb" -> pitch class. null se não for nota. */
export function pcOf(name: string): number | null {
  const m = /^([A-Ga-g])([#b♯♭]*)$/.exec(name.trim())
  if (!m) return null
  let pc = LETTER_PC[m[1].toUpperCase()]
  for (const ch of m[2]) {
    if (ch === '#' || ch === '♯') pc += 1
    else pc -= 1
  }
  return ((pc % 12) + 12) % 12
}

export function nameOf(pc: number, preferFlats = false): string {
  const i = ((pc % 12) + 12) % 12
  return preferFlats ? FLAT_NAMES[i] : SHARP_NAMES[i]
}

/**
 * Tons com armadura de bemóis soam mais naturais escritos com bemol.
 * Usado para escolher a grafia ao transpor.
 */
export function preferFlatsForKey(keyPc: number): boolean {
  // F, Bb, Eb, Ab, Db, Gb
  return [5, 10, 3, 8, 1, 6].includes(((keyPc % 12) + 12) % 12)
}

/** Igual, mas considerando o modo: a armadura de um tom menor é a do relativo maior (C#m tem sustenidos). */
export function preferFlatsForTonality(pc: number, minor: boolean): boolean {
  return preferFlatsForKey(minor ? pc + 3 : pc)
}

/** Nome do tom com a grafia da armadura: "C#m", "Bbm", "Eb". */
export function keyName(pc: number, minor: boolean): string {
  return nameOf(pc, preferFlatsForTonality(pc, minor)) + (minor ? 'm' : '')
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B']
// grafias corretas mas que ninguém usa em cifra de violão
const ODD_NAMES = new Set(['E#', 'B#', 'Cb', 'Fb'])

/**
 * Move uma nota preservando a função dela no tom: a letra anda o mesmo número
 * de degraus que a tônica (em D -> E, Bm vira C#m e Bb vira C). Quando isso
 * pediria dobrado ou E#/Cb, usa o nome comum no tom de destino.
 */
export function transposeNoteName(name: string, semitones: number, letterSteps: number, preferFlats: boolean): string {
  const pc = pcOf(name)
  if (pc === null) return name
  const target = (((pc + semitones) % 12) + 12) % 12
  const letter = LETTERS[(((LETTERS.indexOf(name[0].toUpperCase()) + letterSteps) % 7) + 7) % 7]
  const diff = ((target - LETTER_PC[letter] + 18) % 12) - 6
  const spelled = diff === 0 ? letter : diff === 1 ? letter + '#' : diff === -1 ? letter + 'b' : null
  return spelled && !ODD_NAMES.has(spelled) ? spelled : nameOf(target, preferFlats)
}

/** Quantas letras separam dois nomes de nota (D -> E = 1). */
export function letterStepsBetween(from: string, to: string): number {
  return LETTERS.indexOf(to[0]) - LETTERS.indexOf(from[0])
}

export const INTERVAL_LABEL: Record<number, string> = {
  0: 'T', 1: 'b9', 2: '9', 3: 'b3', 4: '3', 5: '11', 6: 'b5', 7: '5', 8: '#5', 9: '13', 10: 'b7', 11: '7M',
}
